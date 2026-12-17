//! 桌面端更新元数据：走 OSS 托管的发布清单（`{base}/desktop/latest.json` 与
//! `{base}/desktop/<version>/manifest.json`，契约见 `service/download/runtime_manifest`），
//! 不访问 GitHub Release；清单必须携带 schemaVersion、正式版号与逐资产 SHA-256。

use std::time::Duration;

use serde::Deserialize;

use super::version::{current_version, is_newer, is_stable, pick_asset};
use crate::config;
use crate::AppHandle;

#[derive(Debug, Clone)]
pub(super) struct LatestRelease {
    pub(super) version: String,
    pub(super) tag: String,
    pub(super) published_at: String,
    pub(super) url: String,
    pub(super) asset_name: String,
    pub(super) digest: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseManifest {
    schema_version: u32,
    version: String,
    published_at: String,
    assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct ReleaseAsset {
    platform: String,
    arch: String,
    name: String,
    sha256: String,
}

impl ReleaseManifest {
    fn validate(self) -> Result<Self, String> {
        let version = semver::Version::parse(&self.version)
            .map_err(|error| format!("UPDATE_MANIFEST_INVALID: {error}"))?;
        if self.schema_version != 1 || !is_stable(&version) || self.assets.is_empty() {
            return Err("UPDATE_MANIFEST_INVALID: expected a stable release with assets".into());
        }
        time::OffsetDateTime::parse(
            &self.published_at,
            &time::format_description::well_known::Rfc3339,
        )
        .map_err(|error| format!("UPDATE_MANIFEST_INVALID: {error}"))?;
        let mut names = std::collections::HashSet::new();
        for asset in &self.assets {
            let valid_extension = match asset.platform.as_str() {
                "macos" => asset.name.ends_with(".dmg"),
                "windows" => asset.name.ends_with(".exe") || asset.name.ends_with(".msi"),
                "linux" => [".AppImage", ".deb", ".rpm"]
                    .iter()
                    .any(|ext| asset.name.ends_with(ext)),
                _ => false,
            };
            if !valid_extension
                || !matches!(asset.arch.as_str(), "x64" | "arm64" | "universal")
                || (asset.arch == "universal" && asset.platform != "macos")
                || !asset.name.contains(&format!("_{}_", self.version))
                || asset
                    .name
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '?' | '#' | '%'))
                || asset.name.contains("..")
                || !names.insert(&asset.name)
                || asset.sha256.len() != 64
                || !asset.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
            {
                return Err(format!(
                    "UPDATE_MANIFEST_INVALID: invalid asset {}",
                    asset.name
                ));
            }
        }
        Ok(self)
    }

    fn release_for(&self, current: &str, platform: &str, arch: &str) -> Option<LatestRelease> {
        if !is_newer(&self.version, current) {
            return None;
        }
        let assets: Vec<_> = self
            .assets
            .iter()
            .filter(|asset| {
                asset.platform == platform && (asset.arch == arch || asset.arch == "universal")
            })
            .collect();
        let names: Vec<_> = assets.iter().map(|asset| asset.name.clone()).collect();
        let name = pick_asset(&names)?;
        let asset = assets.into_iter().find(|asset| asset.name == name)?;
        Some(LatestRelease {
            version: self.version.clone(),
            tag: format!("v{}", self.version),
            published_at: self.published_at.clone(),
            url: format!(
                "{}/desktop/{}/{}",
                config::RUNTIME_DOWNLOAD_BASE_URL,
                self.version,
                asset.name
            ),
            asset_name: asset.name.clone(),
            digest: Some(asset.sha256.clone()),
        })
    }
}

/// macOS 的 `#[cfg(target_arch)]` 描述编译目标而非宿主 CPU（Rosetta 下仍是 x86_64），
/// 因此运行时探测 `sysctl hw.optional.arm64`；与 `version::host_is_aarch64` 同源实现。
#[cfg(target_os = "macos")]
fn host_is_aarch64() -> bool {
    static CACHE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *CACHE.get_or_init(|| {
        if cfg!(target_arch = "aarch64") {
            return true;
        }
        let mut value: i32 = 0;
        let mut size = std::mem::size_of::<i32>();
        let name = b"hw.optional.arm64\0";
        // SAFETY: 只读查询单个 i32 sysctl，指针与长度均指向本函数栈上的变量
        let code = unsafe {
            libc::sysctlbyname(
                name.as_ptr() as *const libc::c_char,
                &mut value as *mut i32 as *mut libc::c_void,
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        code == 0 && value == 1
    })
}

#[cfg(not(target_os = "macos"))]
fn host_is_aarch64() -> bool {
    cfg!(target_arch = "aarch64")
}

fn http_client(app: &AppHandle) -> Result<reqwest::Client, String> {
    config::proxy::http_client_builder(app)?
        .user_agent("Td-Agent")
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("UPDATE_CLIENT: {error}"))
}

async fn fetch_manifest(client: &reqwest::Client, url: &str) -> Result<ReleaseManifest, String> {
    let response = client
        .get(url)
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("UPDATE_MANIFEST_FETCH: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "UPDATE_MANIFEST_FETCH: unexpected status {}",
            response.status()
        ));
    }
    response
        .json::<ReleaseManifest>()
        .await
        .map_err(|error| format!("UPDATE_MANIFEST_INVALID: {error}"))?
        .validate()
}

pub(super) async fn fetch_latest_release(
    app: &AppHandle,
) -> Result<Option<LatestRelease>, String> {
    if !super::version::supports_stable_updates(&app.config().identifier) {
        return Err(
            "UPDATE_CHANNEL_UNSUPPORTED: nightly builds do not support stable updates".into(),
        );
    }
    let url = format!("{}/desktop/latest.json", config::RUNTIME_DOWNLOAD_BASE_URL);
    let manifest = fetch_manifest(&http_client(app)?, &url).await?;
    let arch = if host_is_aarch64() { "arm64" } else { "x64" };
    Ok(manifest.release_for(&current_version(), std::env::consts::OS, arch))
}

pub(super) async fn fetch_tag_published_at(
    app: &AppHandle,
    tag: &str,
) -> Result<Option<String>, String> {
    let version = tag.trim_start_matches('v');
    let Ok(parsed) = semver::Version::parse(version) else {
        return Ok(None);
    };
    if !is_stable(&parsed) {
        return Ok(None);
    }
    let url = format!(
        "{}/desktop/{version}/manifest.json",
        config::RUNTIME_DOWNLOAD_BASE_URL
    );
    let manifest = fetch_manifest(&http_client(app)?, &url).await?;
    if manifest.version != version {
        return Err("UPDATE_MANIFEST_INVALID: historical version mismatch".into());
    }
    Ok(Some(manifest.published_at))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn fixture() -> serde_json::Value {
        let (platform, ext) = match std::env::consts::OS {
            "macos" => ("macos", "dmg"),
            "windows" => ("windows", "exe"),
            _ => ("linux", "AppImage"),
        };
        serde_json::json!({
            "schemaVersion": 1,
            "version": "1.0.1",
            "publishedAt": "2026-11-30T04:00:00Z",
            "assets": [{
                "platform": platform,
                "arch": "x64",
                "name": format!("问小达_1.0.1_x64.{ext}"),
                "sha256": "a".repeat(64)
            }]
        })
    }

    #[test]
    fn newer_release_uses_oss_versioned_url_and_required_digest() {
        let manifest = serde_json::from_value::<ReleaseManifest>(fixture())
            .unwrap()
            .validate()
            .unwrap();
        let release = manifest
            .release_for("1.0.0", std::env::consts::OS, "x64")
            .unwrap();
        assert_eq!(release.version, "1.0.1");
        assert_eq!(release.tag, "v1.0.1");
        assert_eq!(release.published_at, "2026-11-30T04:00:00Z");
        assert_eq!(
            release.url,
            format!(
                "https://tdcunchu.oss-cn-beijing.aliyuncs.com/td-agent/desktop/1.0.1/{}",
                release.asset_name
            )
        );
        assert_eq!(release.digest, Some("a".repeat(64)));
    }

    #[test]
    fn unchanged_older_or_wrong_arch_releases_are_not_offered() {
        let manifest = serde_json::from_value::<ReleaseManifest>(fixture())
            .unwrap()
            .validate()
            .unwrap();
        for (current, arch) in [("1.0.1", "x64"), ("1.1.0", "x64"), ("1.0.0", "arm64")] {
            assert!(manifest
                .release_for(current, std::env::consts::OS, arch)
                .is_none());
        }
    }

    #[test]
    fn invalid_manifest_fails_instead_of_disabling_integrity_checks() {
        for (pointer, value) in [
            ("/schemaVersion", serde_json::json!(2)),
            ("/version", serde_json::json!("1.0.1-rc.1")),
            ("/publishedAt", serde_json::json!("yesterday")),
            ("/assets/0/sha256", serde_json::json!("")),
            ("/assets/0/sha256", serde_json::json!("z".repeat(64))),
            (
                "/assets/0/name",
                serde_json::json!("../问小达_1.0.1_x64.dmg"),
            ),
            ("/assets/0/name", serde_json::json!("问小达_1.0.1_%2f.exe")),
            ("/assets/0/platform", serde_json::json!("android")),
            ("/assets/0/arch", serde_json::json!("x86")),
        ] {
            let mut value_fixture = fixture();
            *value_fixture.pointer_mut(pointer).unwrap() = value;
            assert!(
                serde_json::from_value::<ReleaseManifest>(value_fixture)
                    .unwrap()
                    .validate()
                    .is_err(),
                "{pointer}"
            );
        }
    }

    #[tokio::test]
    async fn fetch_reports_http_and_json_errors_and_never_follows_redirects() {
        for (status, body, prefix) in [
            ("404 Not Found", "missing", "UPDATE_MANIFEST_FETCH:"),
            ("302 Found", "", "UPDATE_MANIFEST_FETCH:"),
            ("200 OK", "broken json", "UPDATE_MANIFEST_INVALID:"),
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let response = format!("HTTP/1.1 {status}\r\nLocation: /other\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            let server = tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = [0; 2048];
                socket.read(&mut request).await.unwrap();
                socket.write_all(response.as_bytes()).await.unwrap();
            });
            let client = reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(2))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap();
            let error = fetch_manifest(&client, &format!("http://{address}/latest.json"))
                .await
                .unwrap_err();
            assert!(error.starts_with(prefix), "{error}");
            server.await.unwrap();
        }
    }
}
