use crate::{config, service::patch};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufWriter, Cursor, Write};
use std::path::Path;
use zip::ZipArchive;

pub(super) fn pack(buffer: &[u8], staging: &Path) -> io::Result<()> {
    let mut zip = ZipArchive::new(Cursor::new(buffer))?;
    let scratch = tempfile::tempdir_in(staging)?;
    let mut targets = HashSet::new();
    let mut names = HashSet::new();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index)?;
        let name = entry.name().trim_end_matches('/').to_owned();
        if name.contains(['\\', ':', '\0'])
            || name.split('/').any(|part| matches!(part, "" | "." | ".."))
            || !names.insert(name.clone())
            || entry
                .unix_mode()
                .is_some_and(|mode| mode & 0o170000 == 0o120000)
        {
            return Err(io::Error::other("invalid core ZIP entry"));
        }
        if entry.is_dir() {
            continue;
        }
        let relative = name
            .strip_prefix("node_modules/@deepseek-ai/dsh/")
            .unwrap_or(&name);
        if (relative.starts_with("node_modules/@deepseek-ai/")
            && (relative.ends_with("/lib/index.js") || relative.ends_with("/lib/client.js")))
            || relative == "node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js"
        {
            let path = scratch.path().join(&name);
            fs::create_dir_all(
                path.parent()
                    .ok_or_else(|| io::Error::other("invalid patch path"))?,
            )?;
            io::copy(&mut entry, &mut File::create_new(path)?)?;
            targets.insert(name);
        }
    }
    patch::apply_all_at(scratch.path()).map_err(io::Error::other)?;
    let mut tree = json!({"files": {}});
    let mut offset = 0u64;
    let mut files = Vec::new();
    for index in 0..zip.len() {
        let entry = zip.by_index(index)?;
        let name = entry.name().trim_end_matches('/');
        let mut node = &mut tree;
        for part in name.split('/') {
            node = node
                .get_mut("files")
                .and_then(Value::as_object_mut)
                .ok_or_else(|| io::Error::other("invalid core ZIP hierarchy"))?
                .entry(part)
                .or_insert_with(|| json!({"files": {}}));
        }
        if entry.is_dir() {
            continue;
        }
        if node["files"]
            .as_object()
            .is_none_or(|children| !children.is_empty())
        {
            return Err(io::Error::other("conflicting core ZIP paths"));
        }
        let patched = targets.contains(name).then(|| scratch.path().join(name));
        let size = match &patched {
            Some(path) => path.metadata()?.len(),
            None => entry.size(),
        };
        *node = json!({"size": size, "offset": offset.to_string()});
        offset = offset
            .checked_add(size)
            .ok_or_else(|| io::Error::other("core too large"))?;
        files.push((index, patched, size));
    }
    let archive = staging.join(config::CORE_ASAR_FILENAME);
    let mut writer = BufWriter::new(File::create_new(&archive)?);
    let header = serde_json::to_vec(&tree)?;
    let len = u32::try_from(header.len()).map_err(io::Error::other)?;
    let padded = len
        .checked_add(11)
        .ok_or_else(|| io::Error::other("header too large"))?
        & !3;
    for field in [4, padded, padded - 4, len] {
        writer.write_all(&field.to_le_bytes())?;
    }
    writer.write_all(&header)?;
    writer.write_all(&[0; 3][..(padded - 8 - len) as usize])?;
    for (index, patched, size) in files {
        let written = match patched {
            Some(path) => io::copy(&mut File::open(path)?, &mut writer)?,
            None => io::copy(&mut zip.by_index(index)?, &mut writer)?,
        };
        if written != size {
            return Err(io::Error::other("core ZIP size mismatch"));
        }
    }
    writer.flush()?;
    drop(writer);
    scratch.close()?;
    if !config::core_entry_exists(&archive.join("node_modules/@deepseek-ai/dsh/lib/bin.js"))
        || config::asar::read_json(&archive.join("package.json")).is_none()
    {
        return Err(io::Error::other("missing core entry or manifest"));
    }
    log::info!(
        "CORE_ASAR: packed {} entries into {} bytes",
        zip.len(),
        archive.metadata()?.len()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a verified Windows release ZIP"]
    fn pack_windows_release() {
        let bytes = fs::read(std::env::var_os("DSH_WINDOWS_ZIP").unwrap()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        pack(&bytes, dir.path()).unwrap();
        let archive = dir.path().join(config::CORE_ASAR_FILENAME);
        let mcp = config::asar::read_file(
            &archive.join("node_modules/@deepseek-ai/dsh-mcp-client/lib/index.js"),
        )
        .unwrap();
        assert!(String::from_utf8(mcp).unwrap().contains("desktopMcpOAuth"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        let runtime =
            crate::service::workflow::test_runtime_executable().expect("bundled Electron");
        let output = std::process::Command::new(runtime)
            .env("ELECTRON_RUN_AS_NODE", "1")
            .arg("-e")
            .arg(
                r#"const fs = require('node:fs');
                const entry = fs.realpathSync.native(process.argv[1]);
                const load = require('node:module').createRequire(entry);
                const manifest = load('@deepseek-ai/dsh/package.json');
                const boot = load.resolve('@deepseek-ai/dsh/profile-boot');
                if (!fs.readFileSync(boot).length || !manifest.version) process.exit(1);
                import(require('node:url').pathToFileURL(boot).href).then(module => {
                    if (typeof module.runProfile !== 'function') process.exit(1);
                });"#,
            )
            .arg(archive.join("node_modules/@deepseek-ai/dsh/lib/bin.js"))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    #[test]
    fn packs_nested_files_and_rejects_unsafe_or_incomplete_input() {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in [
            ("package.json", "{}"),
            ("node_modules/@deepseek-ai/dsh/lib/bin.js", "main()"),
            ("assets/中文", "data"),
        ] {
            zip.start_file(name, zip::write::FileOptions::default())
                .unwrap();
            zip.write_all(bytes.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        let dir = tempfile::tempdir().unwrap();
        pack(&bytes, dir.path()).unwrap();
        let archive = dir.path().join(config::CORE_ASAR_FILENAME);
        assert_eq!(
            config::asar::read_file(&archive.join("assets/中文")).unwrap(),
            b"data"
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        for path in ["../bad", "package.json"] {
            let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file(path, zip::write::FileOptions::default())
                .unwrap();
            let bad = zip.finish().unwrap().into_inner();
            let dir = tempfile::tempdir().unwrap();
            assert!(pack(&bad, dir.path()).is_err());
        }
    }
}
