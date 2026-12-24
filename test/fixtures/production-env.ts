// Bugs 306/309: a work session of an installed gateway inherits its launchd service environment (src/cli/launchd.ts
// serviceEnvironment and slotBridgeSpec, src/runtime/paths.ts). These values name the production install's runtime slot
// and its files, so a test child that inherits them runs as that slot (a bridge exits 0 when the slot is not starting)
// or uses the installed gateway's files. Tests that need a slot or a path set it explicitly after this scrub.
// Bug 756: a work session also inherits the installed gateway's port, so a test engine called that gateway.
import { withoutGuardEnv } from "../../src/security/git-guard.ts";

export const PRODUCTION_INSTALL_ENV: readonly string[] = [
	"ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE", "ZIGMINI_LAUNCHD_PREFIX", "ZGW_PORT", "ZGW_WORK_URL",
	"ZGW_DATA_DIR", "ZGW_TRANSCRIPT_DIR", "ZGW_MEDIA_DIR", "ZGW_VOICE_SETTING_FILE",
	"ZGW_SECURITY_CHECK_FILE", "ZGW_REPO_SECURITY_CHECK_FILE", "ZGW_FORMAL_VERIFICATION_FILE", "ZGW_FORMAL_TOOLS_DIR",
	"ZGW_OMO_TOKEN_FILE", "ZGW_OMO_SOCKET", "ZGW_OMO_SESSION_DIR",
];

// Work 4e1eada5: a test child of a gateway session also drops the git security guard entries; tests commit in their own
// temporary repositories (some on purpose with private-looking values) and are not pushes to a remote.
export function withoutProductionInstall(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	const copy: Record<string, string | undefined> = withoutGuardEnv(env);
	for (const key of PRODUCTION_INSTALL_ENV) delete copy[key];
	return copy;
}
