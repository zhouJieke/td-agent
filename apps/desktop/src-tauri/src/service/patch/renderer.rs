//! renderer 一行导出补丁：给活动核心的 dsh-client-ui-renderer 补上 SlotOutlet 导出。
//!
//! dsh-tauri-ui 插件的设置侧边栏依赖 `<SlotOutlet>`（任意槽渲染入口）。官方
//! renderer 的 `lib/client.js` 只导出 `{apply, inject}`——SlotOutlet 实现完整
//! 却未公开，上游也没提供跨键渲染 API（插件只能 shadow 官方条目再自己渲染他人
//! 声明的槽，而这必须经过 SlotOutlet）。补丁在文件末尾的 `return module.exports`
//! 前插入一句 `exports.SlotOutlet=SlotOutlet;`——0.3 产物是压缩单行，关键字不再
//! 独占一行且不带分号；旧版换行布局（关键字行首带缩进与分号）同样命中。
//!
//! 目标选择：**活动核心**（本地核心或预打包核心），读写与幂等判定统一交给
//! [`crate::utils::patch_dsh`]；本模块只提供纯函数式补丁判定 [`patch_source`]。
//!
//! 幂等与容错：
//! - 目标已含 `exports.SlotOutlet` 即跳过——上游将来自己导出（或已提的一行 PR
//!   合入）后本模块自动退休，零维护；
//! - 文件缺失或锚点（`return module.exports`）因上游布局变更而找不到 → 跳过
//!   并告警，不阻断启动——插件侧另有降级（SlotOutlet 不可用时保留官方设置 dialog，
//!   绝不白屏）。
//!
//! 挂点：`service::workflow::launch` 启动 dsh 进程前，与 win_inspector / ensure_*
//! 自愈链同一位置（最佳努力，失败只告警）。

use std::path::Path;

use crate::utils::{patch_core_file, patch_dsh, PatchOutcome};

/// 导出锚点的关键字（0.3 压缩产物里不带分号、不独占一行；旧版换行布局同样匹配）。
const ANCHOR_KEYWORD: &str = "return module.exports";

/// 注入的导出句（压缩形态，直接贴在锚点前，与 0.3 产物风格一致）。
const EXPORT_STATEMENT: &str = "exports.SlotOutlet=SlotOutlet;";

/// 相对活动核心安装目录的 renderer `lib/client.js` 包内路径。
const RENDERER_CLIENT_JS: &str = "node_modules/@deepseek-ai/dsh-client-ui-renderer/lib/client.js";

/// 幂等补丁逻辑的纯函数部分（便于单测，不触碰文件系统）。
///
/// 定位 `return module.exports`（必须全文件唯一），在其紧邻之前插入导出句——
/// 0.3 压缩产物里关键字与前后语句同处一行，按行首插入会切进上一条语句，故改为
/// 紧贴关键字插入；锚点前半行必须是纯空白或以 `;` 收尾，防止命中字符串字面量
/// 或表达式内部的同形文本。
fn patch_source(source: &str) -> PatchOutcome {
    if source.contains("exports.SlotOutlet") {
        return PatchOutcome::AlreadyPatched;
    }
    let Some(at) = locate_return_module_exports(source) else {
        return PatchOutcome::AnchorMissing;
    };
    let mut patched = source.to_string();
    patched.insert_str(at, EXPORT_STATEMENT);
    PatchOutcome::Patched(patched)
}

/// 定位 `return module.exports` 的字节偏移；歧义或疑似字符串内命中时返回 `None`。
fn locate_return_module_exports(source: &str) -> Option<usize> {
    if source.matches(ANCHOR_KEYWORD).count() != 1 {
        return None;
    }
    let at = source.find(ANCHOR_KEYWORD)?;
    let line_start = source[..at]
        .rfind('\n')
        .map(|i| i + 1)
        .unwrap_or(0);
    let prefix = source[line_start..at].trim_end();
    if prefix.is_empty() || prefix.ends_with(';') {
        return Some(at);
    }
    None
}

/// 对活动核心的 dsh-client-ui-renderer `lib/client.js` 应用补丁（幂等）。
/// 返回 Err 表示读/写失败；文件缺失、已打过、锚点变更均静默跳过（Ok）。
/// 对显式给定的核心安装目录施加本补丁（E2E 编排复用，无需运行中的桌面端）。
pub fn apply_at(core_dir: &Path) -> Result<(), String> {
    patch_core_file(core_dir, RENDERER_CLIENT_JS, patch_source)
}
pub fn apply(app_handle: &crate::AppHandle) -> Result<(), String> {
    patch_dsh(app_handle, RENDERER_CLIENT_JS, patch_source)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 0.3 压缩产物末尾（单行、`return module.exports` 不带分号）。
    const TAIL: &str = "exports.SlotRegistry=SlotRegistry;exports.apply=apply;exports.inject=inject;return module.exports}});\n//# sourceMappingURL=client.js.map";

    /// 旧版换行布局（关键字行首带缩进、带分号），仍要能命中。
    const TAIL_TAB: &str = "\t\t//#endregion\n\t\texports.apply = apply;\n\t\texports.inject = inject;\n\t\treturn module.exports;\n\t}\n});\n";

    #[test]
    fn patch_inserts_export_before_return() {
        match patch_source(TAIL) {
            PatchOutcome::Patched(patched) => {
                assert!(patched.contains(
                    "exports.inject=inject;exports.SlotOutlet=SlotOutlet;return module.exports}}"
                ));
            }
            other => panic!("expected Patched, got {other:?}"),
        }
    }

    #[test]
    fn patch_still_matches_indented_legacy_layout() {
        match patch_source(TAIL_TAB) {
            PatchOutcome::Patched(patched) => {
                assert!(patched.contains(
                    "\t\texports.SlotOutlet=SlotOutlet;return module.exports;\n"
                ));
            }
            other => panic!("expected Patched, got {other:?}"),
        }
    }

    #[test]
    fn patch_skips_anchor_inside_string_literal() {
        let source = "\t\tconst banner = \"see return module.exports; below\";\n";
        assert_eq!(patch_source(source), PatchOutcome::AnchorMissing);
    }

    #[test]
    fn patch_skips_ambiguous_anchor() {
        let source = format!("{TAIL}{TAIL}");
        assert_eq!(patch_source(&source), PatchOutcome::AnchorMissing);
    }

    #[test]
    fn patch_is_idempotent() {
        let PatchOutcome::Patched(patched) = patch_source(TAIL) else {
            panic!("expected Patched");
        };
        assert_eq!(patch_source(&patched), PatchOutcome::AlreadyPatched);
    }

    #[test]
    fn patch_skips_when_anchor_missing() {
        let altered = "\t\texports.apply = apply;\n\t\texports.inject = inject;\n";
        assert_eq!(patch_source(altered), PatchOutcome::AnchorMissing);
    }
}
