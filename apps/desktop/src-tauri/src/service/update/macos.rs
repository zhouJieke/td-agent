use std::ffi::{CString, OsStr};
use std::fs::File;
use std::os::unix::{ffi::OsStrExt, process::CommandExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

const HELPER_ARGUMENT: &str = "--install-macos-update";
const STAGING_PREFIX: &str = ".dsh-update-";

#[derive(Deserialize)]
struct BundleInfo {
    #[serde(rename = "CFBundleIdentifier")]
    identifier: String,
    #[serde(rename = "CFBundleShortVersionString")]
    version: String,
    #[serde(rename = "CFBundleExecutable")]
    executable: String,
}

#[derive(Deserialize, Serialize)]
struct InstallRequest {
    target: PathBuf,
    version: String,
    identifier: String,
    processes: Vec<(u32, u64)>,
    restart: bool,
    failure_title: String,
    failure_message: String,
}

pub(super) struct PreparedUpdate {
    directory: tempfile::TempDir,
    helper: PathBuf,
    request: InstallRequest,
}

fn command(program: &str, arguments: &[&OsStr]) -> Result<String, String> {
    let mut child = Command::new(program)
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("UPDATE_INSTALL_COMMAND: {program}: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(180);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(50));
            }
            result => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "UPDATE_INSTALL_COMMAND: {program} timed out or failed: {result:?}"
                ));
            }
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|error| format!("UPDATE_INSTALL_COMMAND: {program}: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "UPDATE_INSTALL_COMMAND: {program}: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    ))
}

fn bundle_info(app: &Path) -> Result<BundleInfo, String> {
    for directory in [
        app.to_path_buf(),
        app.join("Contents"),
        app.join("Contents/MacOS"),
    ] {
        if !std::fs::symlink_metadata(directory).is_ok_and(|metadata| metadata.is_dir()) {
            return Err(
                "UPDATE_BUNDLE_INVALID: application directories must not be symbolic links".into(),
            );
        }
    }
    let plist = app.join("Contents/Info.plist");
    if !std::fs::symlink_metadata(&plist).is_ok_and(|metadata| metadata.is_file()) {
        return Err("UPDATE_BUNDLE_INVALID: missing application metadata".into());
    }
    let output = command(
        "/usr/bin/plutil",
        &[
            "-convert".as_ref(),
            "json".as_ref(),
            "-o".as_ref(),
            "-".as_ref(),
            plist.as_os_str(),
        ],
    )?;
    let info: BundleInfo =
        serde_json::from_str(&output).map_err(|error| format!("UPDATE_BUNDLE_INVALID: {error}"))?;
    if info.executable.is_empty()
        || Path::new(&info.executable).components().count() != 1
        || !matches!(
            Path::new(&info.executable).components().next(),
            Some(std::path::Component::Normal(_))
        )
        || !std::fs::symlink_metadata(app.join("Contents/MacOS").join(&info.executable))
            .is_ok_and(|metadata| metadata.is_file())
    {
        return Err("UPDATE_BUNDLE_INVALID: invalid application executable".into());
    }
    Ok(info)
}

fn validate_version(
    current: &BundleInfo,
    candidate: &BundleInfo,
    expected: &str,
) -> Result<(), String> {
    if candidate.identifier != current.identifier || candidate.version != expected {
        return Err(
            "UPDATE_BUNDLE_MISMATCH: application identity or version does not match the update"
                .into(),
        );
    }
    if !super::version::is_newer(expected, &current.version)
        || !super::version::parse_version(expected)
            .is_some_and(|version| super::version::is_stable(&version))
    {
        return Err("UPDATE_VERSION_REJECTED: the update must be a newer stable version".into());
    }
    Ok(())
}

fn signing_requirement(app: &Path, identifier: &str) -> Result<String, String> {
    let signature = command(
        "/usr/bin/codesign",
        &["-dv".as_ref(), "--verbose=4".as_ref(), app.as_os_str()],
    )?;
    let team = signature
        .lines()
        .find_map(|line| line.strip_prefix("TeamIdentifier="))
        .filter(|team| team.len() == 10 && team.bytes().all(|byte| byte.is_ascii_alphanumeric()))
        .ok_or("UPDATE_SIGNATURE_INVALID: current application needs a Developer ID signature")?;
    if identifier.is_empty()
        || !identifier
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".-".contains(&byte))
    {
        return Err("UPDATE_SIGNATURE_INVALID: invalid bundle identifier".into());
    }
    Ok(format!(
        "anchor apple generic and identifier \"{identifier}\" and certificate leaf[subject.OU] = \"{team}\" and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists"
    ))
}

fn verify_signature(app: &Path, requirement: &str) -> Result<(), String> {
    let requirement = format!("={requirement}");
    command(
        "/usr/bin/codesign",
        &[
            "--verify".as_ref(),
            "--deep".as_ref(),
            "--strict".as_ref(),
            "-R".as_ref(),
            requirement.as_ref(),
            app.as_os_str(),
        ],
    )
    .map_err(|error| format!("UPDATE_SIGNATURE_INVALID: {error}"))?;
    command(
        "/usr/sbin/spctl",
        &[
            "--assess".as_ref(),
            "--type".as_ref(),
            "execute".as_ref(),
            app.as_os_str(),
        ],
    )
    .map_err(|error| format!("UPDATE_NOTARIZATION_INVALID: {error}"))?;
    Ok(())
}

fn installed_bundle(executable: &Path) -> Result<PathBuf, String> {
    let app = executable.parent()
        .filter(|path| path.file_name() == Some(OsStr::new("MacOS")))
        .and_then(Path::parent)
        .filter(|path| path.file_name() == Some(OsStr::new("Contents")))
        .and_then(Path::parent)
        .filter(|path| path.extension() == Some(OsStr::new("app")))
        .ok_or("UPDATE_INSTALL_LOCATION: run the installed application from a writable Applications folder")?;
    let app = app
        .canonicalize()
        .map_err(|error| format!("UPDATE_INSTALL_LOCATION: {error}"))?;
    if app.starts_with("/Volumes")
        || app
            .components()
            .any(|component| component.as_os_str() == "AppTranslocation")
    {
        return Err("UPDATE_INSTALL_LOCATION: move the application to a writable Applications folder before updating".into());
    }
    Ok(app)
}

struct MountedImage(tempfile::TempDir);

impl Drop for MountedImage {
    fn drop(&mut self) {
        if let Err(error) = command(
            "/usr/bin/hdiutil",
            &["detach".as_ref(), self.0.path().as_os_str()],
        ) {
            log::warn!("UPDATE_UNMOUNT: {error}");
            let _ = command(
                "/usr/bin/hdiutil",
                &[
                    "detach".as_ref(),
                    "-force".as_ref(),
                    self.0.path().as_os_str(),
                ],
            );
        }
    }
}

pub(super) fn prepare(
    installer: &Path,
    version: &str,
    identifier: &str,
    report: impl Fn(super::install::InstallStage),
) -> Result<PreparedUpdate, String> {
    let executable =
        std::env::current_exe().map_err(|error| format!("UPDATE_INSTALL_LOCATION: {error}"))?;
    let target = installed_bundle(&executable)?;
    let current = bundle_info(&target)?;
    if current.identifier != identifier {
        return Err("UPDATE_BUNDLE_MISMATCH: running application identity does not match".into());
    }
    let requirement = signing_requirement(&target, identifier)?;
    verify_signature(&target, &requirement)?;
    let parent = target
        .parent()
        .ok_or("UPDATE_INSTALL_LOCATION: application has no parent")?;
    let directory = tempfile::Builder::new()
        .prefix(STAGING_PREFIX)
        .tempdir_in(parent)
        .map_err(|error| {
            format!("UPDATE_INSTALL_PERMISSION: cannot write to the application folder: {error}")
        })?;
    report(super::install::InstallStage::Mount);
    let mount = tempfile::Builder::new()
        .prefix(".update-mount-")
        .tempdir_in(
            installer
                .parent()
                .ok_or("UPDATE_FILE: installer has no parent")?,
        )
        .map_err(|error| format!("UPDATE_FILE: {error}"))?;
    command(
        "/usr/bin/hdiutil",
        &[
            "attach".as_ref(),
            "-readonly".as_ref(),
            "-nobrowse".as_ref(),
            "-noautoopen".as_ref(),
            "-mountpoint".as_ref(),
            mount.path().as_os_str(),
            installer.as_os_str(),
        ],
    )?;
    let mounted = MountedImage(mount);
    let candidates: Vec<_> = std::fs::read_dir(mounted.0.path())
        .map_err(|error| format!("UPDATE_BUNDLE_INVALID: {error}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("UPDATE_BUNDLE_INVALID: {error}"))?
        .into_iter()
        .filter(|entry| entry.path().extension() == Some(OsStr::new("app")))
        .collect();
    if candidates.len() != 1 || !candidates[0].file_type().is_ok_and(|kind| kind.is_dir()) {
        return Err("UPDATE_BUNDLE_INVALID: installer must contain exactly one application".into());
    }
    let candidate = candidates[0].path();
    report(super::install::InstallStage::Signature);
    validate_version(&current, &bundle_info(&candidate)?, version)?;
    verify_signature(&candidate, &requirement)?;
    report(super::install::InstallStage::Stage);
    let staged = directory.path().join("replacement.app");
    command(
        "/usr/bin/ditto",
        &[candidate.as_os_str(), staged.as_os_str()],
    )?;
    validate_version(&current, &bundle_info(&staged)?, version)?;
    verify_signature(&staged, &requirement)?;
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(sysinfo::UpdateKind::Always),
    );
    let processes: Vec<_> = system
        .processes()
        .values()
        .filter(|process| {
            process.pid().as_u32() == std::process::id()
                || process.exe().is_some_and(|path| path.starts_with(&target))
        })
        .map(|process| (process.pid().as_u32(), process.start_time()))
        .collect();
    if !processes.iter().any(|(pid, _)| *pid == std::process::id()) {
        return Err("UPDATE_INSTALL_PROCESS: cannot identify the running application".into());
    }
    let helper_bundle = directory.path().join("helper.app");
    command(
        "/usr/bin/ditto",
        &[target.as_os_str(), helper_bundle.as_os_str()],
    )?;
    verify_signature(&helper_bundle, &requirement)?;
    let helper = helper_bundle
        .join("Contents/MacOS")
        .join(&current.executable);
    Ok(PreparedUpdate {
        directory,
        helper,
        request: InstallRequest {
            target,
            version: version.into(),
            identifier: identifier.into(),
            processes,
            restart: true,
            failure_title: crate::config::i18n::t("update.install_failed_title"),
            failure_message: crate::config::i18n::t("update.install_failed_message"),
        },
    })
}

impl PreparedUpdate {
    pub(super) fn start(mut self, restart: bool, log_directory: &Path) -> Result<(), String> {
        self.request.restart = restart;
        let request_path = self.directory.path().join("request.json");
        std::fs::write(
            &request_path,
            serde_json::to_vec(&self.request).map_err(|error| format!("UPDATE_FILE: {error}"))?,
        )
        .map_err(|error| format!("UPDATE_FILE: {error}"))?;
        let log = File::create(log_directory.join("macos-install.log"))
            .map_err(|error| format!("UPDATE_FILE: {error}"))?;
        let mut child = Command::new(&self.helper)
            .arg(HELPER_ARGUMENT)
            .arg(&request_path)
            .process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::from(
                log.try_clone()
                    .map_err(|error| format!("UPDATE_FILE: {error}"))?,
            ))
            .stderr(Stdio::from(log))
            .spawn()
            .map_err(|error| format!("UPDATE_INSTALL_START: {error}"))?;
        let deadline = Instant::now() + Duration::from_secs(10);
        while !self.directory.path().join("ready").is_file() {
            if !matches!(child.try_wait(), Ok(None)) || Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err("UPDATE_INSTALL_START: installer failed to start; see updates/macos-install.log".into());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.directory.keep();
        Ok(())
    }
}

fn swap_bundles(target: &Path, staged: &Path) -> Result<(), String> {
    for path in [target, staged] {
        if !std::fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_dir()) {
            return Err("UPDATE_INSTALL_REPLACE: expected real application directories".into());
        }
    }
    let target = CString::new(target.as_os_str().as_bytes())
        .map_err(|error| format!("UPDATE_INSTALL_PATH: {error}"))?;
    let staged = CString::new(staged.as_os_str().as_bytes())
        .map_err(|error| format!("UPDATE_INSTALL_PATH: {error}"))?;
    // SAFETY: 两条路径均为存活的 NUL 终止字符串；交换由内核原子完成，避免断电留下空安装目录。
    if unsafe { libc::renamex_np(target.as_ptr(), staged.as_ptr(), libc::RENAME_SWAP) } != 0 {
        return Err(format!(
            "UPDATE_INSTALL_REPLACE: {}",
            std::io::Error::last_os_error()
        ));
    }
    Ok(())
}

fn replace_bundle(
    target: &Path,
    staged: &Path,
    verify: impl Fn(&Path) -> Result<(), String>,
    launch: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    verify(staged)?;
    swap_bundles(target, staged)?;
    if let Err(error) = verify(target).and_then(|()| launch(target)) {
        swap_bundles(target, staged).map_err(|rollback| {
            format!(
                "UPDATE_INSTALL_ROLLBACK: {error}; {rollback}; backup: {}",
                staged.display()
            )
        })?;
        return Err(format!(
            "UPDATE_INSTALL_RESTORED: previous application restored: {error}"
        ));
    }
    Ok(())
}

fn wait_for_exit(processes: &[(u32, u64)], timeout: Duration) -> Result<(), String> {
    let pids: Vec<_> = processes
        .iter()
        .map(|(pid, _)| Pid::from_u32(*pid))
        .collect();
    let mut system = System::new();
    let deadline = Instant::now() + timeout;
    loop {
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&pids),
            true,
            ProcessRefreshKind::nothing(),
        );
        let running = processes.iter().any(|(pid, started)| {
            system.process(Pid::from_u32(*pid)).is_some_and(|process| {
                process.start_time() == *started
                    && process.status() != sysinfo::ProcessStatus::Zombie
            })
        });
        if !running {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(
                "UPDATE_INSTALL_BUSY: application did not exit; previous application was kept"
                    .into(),
            );
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn install(request_path: &Path) -> Result<(), String> {
    let request_path = request_path
        .canonicalize()
        .map_err(|error| format!("UPDATE_INSTALL_PATH: {error}"))?;
    let directory = request_path
        .parent()
        .ok_or("UPDATE_INSTALL_PATH: missing staging directory")?;
    let request: InstallRequest = serde_json::from_slice(
        &std::fs::read(&request_path).map_err(|error| format!("UPDATE_FILE: {error}"))?,
    )
    .map_err(|error| format!("UPDATE_FILE: {error}"))?;
    if request_path.file_name() != Some(OsStr::new("request.json"))
        || !directory
            .file_name()
            .is_some_and(|name| name.to_string_lossy().starts_with(STAGING_PREFIX))
        || request.target.parent() != directory.parent()
        || request.target.canonicalize().as_ref().ok() != Some(&request.target)
        || request.target.extension() != Some(OsStr::new("app"))
        || request.processes.is_empty()
    {
        return Err("UPDATE_INSTALL_PATH: invalid application update request".into());
    }
    let lock_path = directory
        .parent()
        .ok_or("UPDATE_INSTALL_PATH: missing application folder")?
        .join(".dsh-update.lock");
    let lock = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(lock_path)
        .map_err(|error| format!("UPDATE_INSTALL_LOCK: {error}"))?;
    lock.try_lock()
        .map_err(|error| format!("UPDATE_INSTALL_BUSY: {error}"))?;
    std::fs::write(directory.join("ready"), b"ready")
        .map_err(|error| format!("UPDATE_FILE: {error}"))?;
    wait_for_exit(&request.processes, Duration::from_secs(120))?;
    let current = bundle_info(&request.target)?;
    if current.identifier != request.identifier {
        return Err("UPDATE_BUNDLE_MISMATCH: installed application identity changed".into());
    }
    let requirement = signing_requirement(&request.target, &request.identifier)?;
    verify_signature(&request.target, &requirement)?;
    let staged = directory.join("replacement.app");
    let result = replace_bundle(
        &request.target,
        &staged,
        |app| {
            validate_version(&current, &bundle_info(app)?, &request.version)?;
            verify_signature(app, &requirement)
        },
        |app| {
            if request.restart {
                command("/usr/bin/open", &["-n".as_ref(), app.as_os_str()])?;
            }
            Ok(())
        },
    );
    if let Err(error) = &result {
        if request.restart && error.starts_with("UPDATE_INSTALL_RESTORED:") {
            let _ = command(
                "/usr/bin/open",
                &["-n".as_ref(), request.target.as_os_str()],
            );
        }
        return result;
    }
    if let Err(error) = std::fs::remove_dir_all(directory) {
        eprintln!("UPDATE_INSTALL_CLEANUP: {}: {error}", directory.display());
    }
    println!("UPDATE_INSTALL_COMPLETED: {}", request.version);
    Ok(())
}

pub(crate) fn run_helper() -> Option<Result<(), String>> {
    let mut arguments = std::env::args_os().skip(1);
    if arguments.next().as_deref() != Some(OsStr::new(HELPER_ARGUMENT)) {
        return None;
    }
    Some(match (arguments.next(), arguments.next()) {
        (Some(path), None) => {
            let result = install(Path::new(&path));
            if let Err(error) = &result {
                eprintln!("{error}");
                let path = Path::new(&path);
                if path
                    .parent()
                    .is_some_and(|directory| directory.join("ready").is_file())
                {
                    let request = std::fs::read(path)
                        .ok()
                        .and_then(|bytes| serde_json::from_slice::<InstallRequest>(&bytes).ok());
                    if let Some(request) = request {
                        let message = format!("{}\n{error}", request.failure_message);
                        let _ = command("/usr/bin/osascript", &[
                            "-e".as_ref(),
                            "on run argv\ndisplay alert (item 1 of argv) message (item 2 of argv) as critical buttons {\"OK\"} default button \"OK\" giving up after 60\nend run".as_ref(),
                            request.failure_title.as_ref(), message.as_ref(),
                        ]);
                    }
                }
            }
            result
        }
        _ => Err("UPDATE_INSTALL_PATH: expected exactly one update request".into()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn bundles() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("问小达 old ' ; $.app");
        let staged = root.path().join("new.app");
        for (path, version) in [(&target, "1.0.3"), (&staged, "1.0.4")] {
            std::fs::create_dir_all(path.join("Contents/MacOS")).unwrap();
            let info = serde_json::json!({
                "CFBundleIdentifier": "dsh-tauri",
                "CFBundleShortVersionString": version,
                "CFBundleExecutable": "launcher",
            });
            std::fs::write(path.join("Contents/Info.plist"), info.to_string()).unwrap();
            std::fs::write(path.join("Contents/MacOS/launcher"), version).unwrap();
        }
        (root, target, staged)
    }

    fn accepts_new_bundle(path: &Path) -> Result<(), String> {
        let info = bundle_info(path)?;
        if info.version != "1.0.4" {
            return Err("UPDATE_BUNDLE_MISMATCH: expected 1.0.4".into());
        }
        Ok(())
    }

    #[test]
    fn replacement_swaps_the_actual_bundle_and_launches_the_original_path() {
        let (_root, target, staged) = bundles();
        let launches = Cell::new(0);
        replace_bundle(&target, &staged, accepts_new_bundle, |path| {
            assert_eq!(path, target);
            assert_eq!(
                std::fs::read_to_string(path.join("Contents/MacOS/launcher")).unwrap(),
                "1.0.4"
            );
            launches.set(launches.get() + 1);
            Ok(())
        })
        .unwrap();
        assert_eq!(bundle_info(&target).unwrap().version, "1.0.4");
        assert_eq!(bundle_info(&staged).unwrap().version, "1.0.3");
        assert_eq!(launches.get(), 1);
    }

    #[test]
    fn failed_verification_keeps_the_installed_application_and_does_not_launch() {
        let (_root, target, staged) = bundles();
        let launches = Cell::new(0);
        let error = replace_bundle(
            &target,
            &staged,
            |_| Err("UPDATE_SIGNATURE_INVALID: rejected".into()),
            |_| {
                launches.set(launches.get() + 1);
                Ok(())
            },
        )
        .unwrap_err();
        assert_eq!(error, "UPDATE_SIGNATURE_INVALID: rejected");
        assert_eq!(bundle_info(&target).unwrap().version, "1.0.3");
        assert_eq!(launches.get(), 0);
    }

    #[test]
    fn failed_verification_after_the_swap_restores_the_previous_application() {
        let (_root, target, staged) = bundles();
        let error = replace_bundle(
            &target,
            &staged,
            |path| {
                if path == target {
                    Err("UPDATE_SIGNATURE_INVALID: changed".into())
                } else {
                    accepts_new_bundle(path)
                }
            },
            |_| panic!("must not launch an unverified bundle"),
        )
        .unwrap_err();
        assert!(error.starts_with("UPDATE_INSTALL_RESTORED:"), "{error}");
        assert_eq!(bundle_info(&target).unwrap().version, "1.0.3");
        assert_eq!(bundle_info(&staged).unwrap().version, "1.0.4");
    }

    #[test]
    fn failed_launch_restores_the_previous_executable() {
        let (_root, target, staged) = bundles();
        let error = replace_bundle(&target, &staged, accepts_new_bundle, |_| {
            Err("UPDATE_INSTALL_COMMAND: launch failed".into())
        })
        .unwrap_err();
        assert!(error.starts_with("UPDATE_INSTALL_RESTORED:"), "{error}");
        assert_eq!(
            std::fs::read_to_string(target.join("Contents/MacOS/launcher")).unwrap(),
            "1.0.3"
        );
    }

    #[test]
    fn missing_replacement_keeps_the_installed_bundle() {
        let (_root, target, staged) = bundles();
        std::fs::remove_dir_all(&staged).unwrap();
        let error = replace_bundle(&target, &staged, |_| Ok(()), |_| panic!("must not launch"))
            .unwrap_err();
        assert!(error.starts_with("UPDATE_INSTALL_REPLACE:"), "{error}");
        assert_eq!(bundle_info(&target).unwrap().version, "1.0.3");
    }

    #[test]
    fn mismatched_identity_or_manifest_version_is_rejected() {
        let (_root, target, staged) = bundles();
        let current = bundle_info(&target).unwrap();
        let mut candidate = bundle_info(&staged).unwrap();
        assert!(
            validate_version(&current, &candidate, "1.0.5")
                .unwrap_err()
                .starts_with("UPDATE_BUNDLE_MISMATCH:")
        );
        candidate.identifier = "other-app".into();
        assert!(
            validate_version(&current, &candidate, "1.0.4")
                .unwrap_err()
                .starts_with("UPDATE_BUNDLE_MISMATCH:")
        );
    }

    #[test]
    fn same_older_or_prerelease_versions_are_rejected() {
        let (_root, target, staged) = bundles();
        let current = bundle_info(&target).unwrap();
        let mut candidate = bundle_info(&staged).unwrap();
        for version in ["1.0.3", "1.0.2", "1.0.4-rc.1", "1.0.4+other"] {
            candidate.version = version.into();
            let error = validate_version(&current, &candidate, version).unwrap_err();
            assert!(
                error.starts_with("UPDATE_VERSION_REJECTED:"),
                "{version}: {error}"
            );
        }
    }

    #[test]
    fn bundle_executable_traversal_and_symlinks_are_rejected() {
        let (_root, _target, staged) = bundles();
        for name in ["../launcher", "/usr/bin/true", "", ".", ".."] {
            let value = serde_json::json!({"CFBundleIdentifier": "dsh-tauri", "CFBundleShortVersionString": "1.0.4", "CFBundleExecutable": name});
            std::fs::write(staged.join("Contents/Info.plist"), value.to_string()).unwrap();
            assert!(
                bundle_info(&staged)
                    .err()
                    .unwrap()
                    .starts_with("UPDATE_BUNDLE_INVALID:"),
                "{name}"
            );
        }
        let value = serde_json::json!({"CFBundleIdentifier": "dsh-tauri", "CFBundleShortVersionString": "1.0.4", "CFBundleExecutable": "link"});
        std::fs::write(staged.join("Contents/Info.plist"), value.to_string()).unwrap();
        std::os::unix::fs::symlink("/usr/bin/true", staged.join("Contents/MacOS/link")).unwrap();
        assert!(
            bundle_info(&staged)
                .err()
                .unwrap()
                .starts_with("UPDATE_BUNDLE_INVALID:")
        );
    }

    #[test]
    fn unsigned_applications_are_rejected_by_the_real_system_verifier() {
        let (_root, _target, staged) = bundles();
        let error = verify_signature(&staged, "anchor apple generic").unwrap_err();
        assert!(error.starts_with("UPDATE_SIGNATURE_INVALID:"), "{error}");
    }

    #[test]
    fn real_signed_code_must_match_the_requirement_and_pass_application_assessment() {
        let executable = Path::new("/usr/bin/true");
        let error = verify_signature(executable, "identifier \"com.apple.true\"").unwrap_err();
        assert!(error.starts_with("UPDATE_NOTARIZATION_INVALID:"), "{error}");
        let error = verify_signature(executable, "identifier \"dsh-tauri\"").unwrap_err();
        assert!(error.starts_with("UPDATE_SIGNATURE_INVALID:"), "{error}");
    }

    #[test]
    fn temporary_translocated_and_non_bundle_launches_are_rejected() {
        let (_root, target, _staged) = bundles();
        assert_eq!(
            installed_bundle(&target.join("Contents/MacOS/launcher")).unwrap(),
            target.canonicalize().unwrap()
        );
        let translocation = target
            .parent()
            .unwrap()
            .join("AppTranslocation/Another.app/Contents/MacOS");
        std::fs::create_dir_all(&translocation).unwrap();
        for path in [
            translocation.join("launcher"),
            target.parent().unwrap().join("launcher"),
        ] {
            assert!(
                installed_bundle(&path)
                    .unwrap_err()
                    .starts_with("UPDATE_INSTALL_LOCATION:")
            );
        }
    }

    #[test]
    fn an_alive_process_blocks_replacement_without_killing_it() {
        let pid = Pid::from_u32(std::process::id());
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            ProcessRefreshKind::nothing(),
        );
        let started = system.process(pid).unwrap().start_time();
        let error = wait_for_exit(&[(pid.as_u32(), started)], Duration::ZERO).unwrap_err();
        assert!(error.starts_with("UPDATE_INSTALL_BUSY:"), "{error}");
        wait_for_exit(&[(pid.as_u32(), started + 1)], Duration::ZERO).unwrap();
    }

    #[test]
    fn helper_rejects_requests_outside_the_installation_folder() {
        let (root, target, _staged) = bundles();
        let directory = tempfile::Builder::new()
            .prefix(STAGING_PREFIX)
            .tempdir_in(root.path())
            .unwrap();
        let request = InstallRequest {
            target: target.join("other.app"),
            version: "1.0.4".into(),
            identifier: "dsh-tauri".into(),
            processes: vec![(std::process::id(), 0)],
            restart: false,
            failure_title: String::new(),
            failure_message: String::new(),
        };
        let request_path = directory.path().join("request.json");
        std::fs::write(&request_path, serde_json::to_vec(&request).unwrap()).unwrap();
        assert!(
            install(&request_path)
                .unwrap_err()
                .starts_with("UPDATE_INSTALL_PATH:")
        );
        assert!(!directory.path().join("ready").exists());
        assert_eq!(bundle_info(&target).unwrap().version, "1.0.3");
    }
}
