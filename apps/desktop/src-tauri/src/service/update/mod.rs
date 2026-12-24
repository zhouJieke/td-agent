mod about;
mod install;
#[cfg(target_os = "macos")]
mod macos;
mod meta;
mod pending;
pub(crate) mod version;

pub use about::{about, DesktopAboutInfo};
// DesktopDownloadProgress 为对外公开的事件载荷类型（当前链路未直接引用，属有意保留）。
#[allow(unused_imports)]
pub use install::{check, download, open_installer, DesktopDownloadProgress, DesktopUpdateInfo};
pub use pending::launch_pending_installer;
pub(crate) use pending::installer_path as pending_installer_path;
#[cfg(target_os = "macos")]
pub(crate) use macos::run_helper as run_macos_update_helper;

/// 应用启动时的安装包缓存维护：按当前版本回收旧安装包、超期/超额交接副本与
/// 强杀残留的下载半成品。
///
/// 与「检查更新」解耦执行（issue #1722）：清理是纯本地文件操作，不能依赖自动
/// 更新开关或 GitHub 可达，否则关闭自动更新的用户永远回收不了上一轮更新占用
/// 的磁盘。
pub fn prune_cached_installers(app_handle: &crate::AppHandle) {
    install::prune_old_installers(app_handle);
}

/// 是否为发行版仓库构建（见 [`version`] 的 `DISTRO_MANAGED`），前端据此提示改用包管理器更新。
pub fn distro_managed() -> bool {
    version::DISTRO_MANAGED
}

/// 自动更新（静默下载后退出时自动安装）是否生效。
///
/// 唯一真值是设置页「自动更新」开关：关闭后只剩用户显式发起的链路（「检查更新」
/// 与对话框里的「立即更新」），退出时不会拿已下载的安装包替换本应用（issue #1132）。
pub(super) fn auto_update_enabled(app_handle: &crate::AppHandle) -> bool {
    crate::config::get_store_dat_setting(app_handle).auto_update
}

/// 丢弃「待安装」标记（用户关闭自动更新时调用）。
///
/// 只在退出时按当前设置判断还不够：用户关掉开关、退出前又打开，旧的已下载安装包
/// 会立刻重新变成「退出即安装」——那正是开关要避免的未经确认替换。
pub fn clear_pending_installer(app_handle: &crate::AppHandle) {
    pending::set(app_handle, None);
}

const REPO_URL: &str = "https://github.com/zhouJieke/td-agent";
/// 版权信息（与 tauri.conf.json bundle.copyright 保持一致）
const COPYRIGHT: &str = "Copyright © 2026 Deepseek Harness Desktop contributors";
/// AppData 下安装包存放目录名
const UPDATES_DIR: &str = "updates";
const DOWNLOAD_TIMEOUT_SECS: u64 = 1800;
