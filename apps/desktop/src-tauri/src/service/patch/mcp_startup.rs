use sha2::{Digest, Sha256};
use std::path::Path;

use crate::utils::{patch_core_file, patch_dsh, PatchOutcome};

const MCP_INDEX_JS: &str = "node_modules/@deepseek-ai/dsh-mcp-client/lib/index.js";
const READY_ANCHOR: &str = "\tconst outcome = await connection.ready;";
const READY_PATCHED: &str = r#"	// issue #1022: non-strict MCP connections must not block Host readiness.
	if (!config.failOnStartupError) {
		connection.ready.catch((error) => ctx.logger.error(`mcp-client(${config.serverName}): background startup failed: ${String(error)}`));
		return;
	}
	const outcome = await connection.ready;"#;

const OAUTH_SOURCE: &str = include_str!("mcp_oauth.mjs");
const OAUTH_IMPORT: &str = "import * as desktopMcpSdk from \"@modelcontextprotocol/client\";\n";
const TRANSPORT_ANCHOR: &str = r#"			await record.wire.connect(resolved, remaining(), auth?.fetch, auth === void 0 ? void 0 : {
				...auth.authProvider,
				token: async () => binding.remember(await auth.authProvider.token())
			});"#;
const TRANSPORT_PATCHED: &str = r#"			const desktopMcpAuthProvider = auth === void 0 && resolved.transport === "streamable-http" && ctx.get("credentials") !== void 0 ? desktopMcpOAuth(desktopMcpSdk, ctx.get("credentials")).provider(resolved) : void 0;
			await record.wire.connect(resolved, remaining(), auth?.fetch, auth === void 0 ? desktopMcpAuthProvider === void 0 ? void 0 : {
				...desktopMcpAuthProvider,
				token: async () => binding.remember(await desktopMcpAuthProvider.token())
			} : {
				...auth.authProvider,
				token: async () => binding.remember(await auth.authProvider.token())
			});"#;

const NEGOTIATION_ANCHOR: &str = "versionNegotiation: { mode: \"auto\" }";
const CONNECT_ANCHOR: &str = "await generation.connect(transport);";
const CONNECT_PATCHED: &str = r#"try {
				await generation.connect(transport);
			} catch (error) {
				if (disposed || config.transport !== "streamable-http" || generation.transport !== void 0 || !(error instanceof desktopMcpSdk.SdkHttpError) || error.code !== desktopMcpSdk.SdkErrorCode.EraNegotiationFailed || error.status !== 500) throw error;
				transport = createTransport(config, ctx.credentials);
				await generation.connect(transport, { prior: { kind: "legacy" } });
			}"#;

fn patch_source(source: &str) -> PatchOutcome {
    if source.matches(CONNECT_PATCHED).count() > 1 {
        return PatchOutcome::AnchorMissing;
    }
    let normalized = source.replacen(CONNECT_PATCHED, CONNECT_ANCHOR, 1);
    let outcome = if normalized.contains(OAUTH_IMPORT) || normalized.contains("desktopMcpOAuth") {
        patch_oauth_source(&normalized)
    } else {
        patch_fresh(&normalized)
    };
    let base = match outcome {
        PatchOutcome::Patched(patched) => patched,
        PatchOutcome::AlreadyPatched => normalized,
        missing => return missing,
    };
    let patched = if base.contains(NEGOTIATION_ANCHOR) {
        if base.matches(NEGOTIATION_ANCHOR).count() != 1
            || base.matches(CONNECT_ANCHOR).count() != 1
            || !base.starts_with(OAUTH_IMPORT)
        {
            return PatchOutcome::AnchorMissing;
        }
        base.replacen(CONNECT_ANCHOR, CONNECT_PATCHED, 1)
    } else {
        if source.contains(CONNECT_PATCHED) {
            return PatchOutcome::AnchorMissing;
        }
        base
    };
    if patched == source {
        PatchOutcome::AlreadyPatched
    } else {
        PatchOutcome::Patched(patched)
    }
}

fn patch_fresh(source: &str) -> PatchOutcome {
    if source.matches(READY_ANCHOR).count() != 1 || source.matches(TRANSPORT_ANCHOR).count() != 1 {
        return PatchOutcome::AnchorMissing;
    }
    let patched = source
        .replacen(READY_ANCHOR, READY_PATCHED, 1)
        .replacen(TRANSPORT_ANCHOR, TRANSPORT_PATCHED, 1);
    PatchOutcome::Patched(format!("{OAUTH_IMPORT}{patched}\n{OAUTH_SOURCE}"))
}

fn patch_oauth_source(source: &str) -> PatchOutcome {
    if [TRANSPORT_PATCHED, READY_PATCHED]
        .iter()
        .any(|anchor| source.matches(anchor).count() != 1)
    {
        return PatchOutcome::AnchorMissing;
    }
    let Some(start) = source.find(
        "\nimport { createHash as oauthHash, randomBytes as oauthRandom } from 'node:crypto'\n",
    ) else {
        return PatchOutcome::AnchorMissing;
    };
    let (prefix, helper) = source.split_at(start + 1);
    if !prefix.starts_with(OAUTH_IMPORT)
        || prefix.matches(OAUTH_IMPORT).count() != 1
        || source.matches("export function desktopMcpOAuth(sdk, credentials) {").count() != 1
    {
        return PatchOutcome::AnchorMissing;
    }
    if helper == OAUTH_SOURCE {
        return PatchOutcome::AlreadyPatched;
    }
    if [
        "d2f9d978bb36c9324556af502fa92a45fe83e72818427b4d9969b8a23b376974",
        "9aa1dc3cf7c75f913688b411607a2858c38a4a96132c5ba3c60630581d3333b9",
    ]
    .contains(&format!("{:x}", Sha256::digest(helper.as_bytes())).as_str())
    {
        PatchOutcome::Patched(format!("{prefix}{OAUTH_SOURCE}"))
    } else {
        PatchOutcome::AnchorMissing
    }
}

pub fn apply_at(core_dir: &Path) -> Result<(), String> {
    patch_core_file(core_dir, MCP_INDEX_JS, patch_source)
}

pub fn apply(app_handle: &crate::AppHandle) -> Result<(), String> {
    patch_dsh(app_handle, MCP_INDEX_JS, patch_source)
}

#[cfg(test)]
mod tests {
    use super::*;

    const OAUTH_1101: &str = include_str!("../../../../../../tests/fixtures/mcp-oauth-1101.mjs");
    const OAUTH_BEFORE_JSON: &str =
        include_str!("../../../../../../tests/fixtures/mcp-oauth-before-json.mjs");

    fn pristine() -> String {
        format!("async function startConnection(ctx, config, policy, status, oauth) {{\n{TRANSPORT_ANCHOR}\nconst inject = [\"tools\"];\n\tctx.effect(() => dispose, \"mcp-client.connection\");\n{READY_ANCHOR}\n\tif (outcome.error !== void 0 && config.failOnStartupError) throw new Error(\"failed\");\n}}")
    }

    fn oauth_prefix() -> String {
        format!(
            "{OAUTH_IMPORT}async function startConnection(ctx, config, policy, status, oauth) {{\n{TRANSPORT_PATCHED}\nconst inject = [\"tools\"];\n\tctx.effect(() => dispose, \"mcp-client.connection\");\n{READY_PATCHED}\n\tif (outcome.error !== void 0 && config.failOnStartupError) throw new Error(\"failed\");\n}}"
        )
    }

    #[test]
    fn patches_pristine_source_with_oauth_and_readiness() {
        let PatchOutcome::Patched(patched) = patch_source(&pristine()) else {
            panic!("expected patch")
        };
        assert!(patched.starts_with(OAUTH_IMPORT));
        assert!(patched.contains(TRANSPORT_PATCHED));
        assert!(patched.contains(READY_PATCHED));
        assert!(patched.ends_with(OAUTH_SOURCE));
        assert_eq!(patched.matches(OAUTH_SOURCE).count(), 1);
        assert_eq!(patch_source(&patched), PatchOutcome::AlreadyPatched);
    }

    #[test]
    fn negotiation_fallback_patches_once_and_stays_idempotent() {
        let source = oauth_prefix().replacen(
            "const inject = [\"tools\"];",
            &format!("{NEGOTIATION_ANCHOR}\n{CONNECT_ANCHOR}\nconst inject = [\"tools\"];"),
            1,
        ) + OAUTH_SOURCE;
        let PatchOutcome::Patched(patched) = patch_source(&source) else {
            panic!("expected negotiation fallback patch")
        };
        assert_eq!(patched.matches(CONNECT_PATCHED).count(), 1);
        assert_eq!(patch_source(&patched), PatchOutcome::AlreadyPatched);
        assert_eq!(
            patch_source(
                &source.replacen(CONNECT_ANCHOR, &format!("{CONNECT_ANCHOR}\n{CONNECT_ANCHOR}"), 1)
            ),
            PatchOutcome::AnchorMissing
        );
    }

    #[test]
    fn pristine_patch_rejects_missing_or_duplicate_anchors() {
        for anchor in [TRANSPORT_ANCHOR, READY_ANCHOR] {
            assert_eq!(
                patch_source(&pristine().replace(anchor, "")),
                PatchOutcome::AnchorMissing,
                "missing anchor: {anchor}"
            );
            assert_eq!(
                patch_source(&pristine().replacen(anchor, &format!("{anchor}\n{anchor}"), 1)),
                PatchOutcome::AnchorMissing,
                "duplicate anchor: {anchor}"
            );
        }
        assert_eq!(patch_source("upstream changed"), PatchOutcome::AnchorMissing);
    }

    #[test]
    fn upgrades_known_oauth_helpers_without_changing_core_wiring() {
        for helper in [OAUTH_1101, OAUTH_BEFORE_JSON] {
            assert!(helper != OAUTH_SOURCE, "upgrade requires a newer OAuth helper");
            let source = format!("{}{helper}", oauth_prefix());
            let PatchOutcome::Patched(patched) = patch_source(&source) else {
                panic!("expected OAuth helper upgrade");
            };
            assert_eq!(patched, format!("{}{OAUTH_SOURCE}", oauth_prefix()));
            assert_eq!(patched.matches(OAUTH_SOURCE).count(), 1);
            assert!(!patched.contains(helper));
            assert_eq!(patch_source(&patched), PatchOutcome::AlreadyPatched);
        }
    }

    #[test]
    fn current_oauth_helper_is_idempotent_with_complete_wiring() {
        let source = format!("{}{OAUTH_SOURCE}", oauth_prefix());
        assert_eq!(patch_source(&source), PatchOutcome::AlreadyPatched);
    }

    #[test]
    fn oauth_patches_reject_missing_or_duplicate_wiring() {
        let source = format!("{}{OAUTH_SOURCE}", oauth_prefix());
        for anchor in [OAUTH_IMPORT, TRANSPORT_PATCHED, READY_PATCHED] {
            assert_eq!(
                patch_source(&source.replacen(anchor, "", 1)),
                PatchOutcome::AnchorMissing,
                "missing anchor: {anchor}"
            );
            assert_eq!(
                patch_source(&source.replacen(anchor, &format!("{anchor}\n{anchor}"), 1)),
                PatchOutcome::AnchorMissing,
                "duplicate anchor: {anchor}"
            );
        }
        assert_eq!(
            patch_source(&format!("const upstream = true;\n{source}")),
            PatchOutcome::AnchorMissing
        );
    }

    #[test]
    fn oauth_patches_reject_unknown_or_unbounded_helpers() {
        for helper in [OAUTH_1101, OAUTH_BEFORE_JSON, OAUTH_SOURCE] {
            let prefix = oauth_prefix();
            for (case, tail) in [
                ("trailing declaration", format!("{helper}\nconst upstream = 1;\n")),
                ("trailing function", format!("{helper}\nfunction upstream() {{}}\n")),
                ("duplicate helper", format!("{helper}{helper}")),
                ("trimmed helper", helper.trim_end().to_owned()),
                ("truncated helper", helper[..helper.len() - 2].to_owned()),
                (
                    "unknown helper",
                    helper.replace("const attempts = new Map()", "const attempts = new WeakMap()"),
                ),
            ] {
                assert_eq!(
                    patch_source(&format!("{prefix}{tail}")),
                    PatchOutcome::AnchorMissing,
                    "unrecognized helper: {case}"
                );
            }
        }
    }

    #[test]
    fn legacy_wiring_is_left_untouched() {
        let legacy = format!(
            "{OAUTH_IMPORT}function createTransport(config, credentials) {{\ncase \"streamable-http\": return new StreamableHTTPClientTransport(new URL(config.url), {{ authProvider: desktopMcpOAuth(desktopMcpSdk, credentials).provider(config), requestInit: {{ headers: config.headers }} }});\n}}\nconst inject = [\"tools\", \"credentials\"];\n{READY_PATCHED}\n{OAUTH_SOURCE}"
        );
        assert_eq!(patch_source(&legacy), PatchOutcome::AnchorMissing);
    }

    #[test]
    fn patch_read_failure_is_reported_before_launch() {
        let core = tempfile::tempdir().unwrap();
        let target = core.path().join(MCP_INDEX_JS);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(target, [0xff]).unwrap();
        let error = apply_at(core.path()).expect_err("unreadable MCP file must fail");
        assert!(error.starts_with("DSH_PATCH_READ:"));
    }
}
