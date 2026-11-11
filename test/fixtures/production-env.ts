// Bugs 306/309: a work session of an installed gateway inherits its launchd service environment (src/cli/launchd.ts
// serviceEnvironment and slotBridgeSpec, src/runtime/paths.ts). These values name the production install's runtime slot
// and its files, so a test child that inherits them runs as that slot (a bridge exits 0 when the slot is not starting)
// or uses the installed gateway's files. Tests that need a slot or a path set it explicitly after this scrub.
export const PRODUCTION_INSTALL_ENV: readonly string[] = [
	"ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE", "ZIGMINI_LAUNCHD_PREFIX",
	"ZGW_DATA_DIR", "ZGW_TRANSCRIPT_DIR", "ZGW_MEDIA_DIR", "ZGW_SCHEDULE_FILE", "ZGW_VOICE_SETTING_FILE",
	"ZGW_SECURITY_CHECK_FILE", "ZGW_REPO_SECURITY_CHECK_FILE", "ZGW_FORMAL_VERIFICATION_FILE", "ZGW_FORMAL_TOOLS_DIR",
	"ZGW_OMO_TOKEN_FILE", "ZGW_NOTION_TOKEN_FILE", "ZGW_OMO_SOCKET", "ZGW_OMO_SESSION_DIR",
];

export function withoutProductionInstall(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	const copy: Record<string, string | undefined> = { ...env };
	for (const key of PRODUCTION_INSTALL_ENV) delete copy[key];
	return copy;
}
