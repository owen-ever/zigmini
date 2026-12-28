// Bug 606: a work session of an installed gateway inherits the variables of its launchd service, its engine and the git guard. A test
// child that gets them runs as the installed gateway's slot, opens its app port or waits for the engine's key. A list of names to
// remove lets every new variable through until somebody adds it (bugs 306, 309, 756), so this is the list of names that stay.
import { cleanEnv } from "../../src/heavy-slot.ts";
import type { Env } from "../../src/runtime/paths.ts";
import { accountHome, productionHomes } from "./isolated-home.ts";

const HOMES = ["ZIGMINI_HOME", "ZGW_HOME"] as const;

/** What a person, CI or a runner script gives a test run, besides the variables of cleanEnv. A variable one test sets for its child needs no entry. */
export const TEST_INPUTS: readonly string[] = [
	// How the run itself behaves: no heavy slot of its own in CI or inside a slot, and where the security baseline is.
	"CI", "ZGW_HEAVY_SLOT", "ZGW_HEAVY_SLOTS", "ZGW_SECURITY_BASELINE", "ZGW_SECURITY_BASELINE_FILE", "ZIGMINI_PRIVATE_STRINGS",
	// Engines and other code under test.
	"ZGW_OMO_BIN", "ZGW_ENGINE_SOURCE", "ZGW_CONTRACT_ENGINE_CACHE", "ZIGMINI_ENGINE_ARTIFACT", "ZGW_STORE_OLD_ENGINE", "ZGW_STORE_NEW_ENGINE",
	"ZGW_SCHEMA_BASELINE_ENGINE", "ZGW_SCHEMA_BASELINE_PACKAGE", "ZGW_SCHEMA_CANDIDATE_ENGINE", "ZGW_SCHEMA_CANDIDATE_PACKAGE",
	"ZGW_COMPACTION_BASELINE", "ZGW_COMPACTION_IDLE_BASELINE", "ZGW_COMPACTION_SOURCE_ROOT", "ZGW_RECOVERY_SOURCE_ROOT", "ZGW_DOCUMENT_NATIVE_CACHE",
	"AGENT_TOOL_ENGINE_SOURCE", "ATTACHMENT_ENGINE_ROOT", "ATTACHMENT_GATEWAY_ENTRY", "ATTACHMENT_UI_CANDIDATE_ROOT", "ECHO_GATEWAY_ENTRY",
	"COLLAB_TOOL_SOURCE", "FINAL_REPLY_SOURCE", "HUB_CLOSED_SOURCE", "TERMINAL_SOURCE", "TASK26_APP_COMMIT", "T10_TYPESCRIPT_PACKAGE", "T10_AST_GREP_SG",
	// Seeds and limits.
	"ZGW_TEST_SEED", "ZGW_MUTATION_SEED", "ZGW_MUTATION_COUNT", "ZGW_MUTATION_SLICE", "ZGW_MUTATION_ID", "ZGW_MUTATION_BUDGET_MS", "ZGW_MUTATION_MUTANT_MS",
	"ZGW_MUTATION_BUN", "ZGW_MUTATION_TMP", "ZGW_MUTATION_ANCHORS_ONLY", "ZGW_MUTATION_MODEL_SEED", "ZGW_MUTATION_MODEL_COUNT",
	"ATTACHMENT_MUTATION_SEED", "ATTACHMENT_CANDIDATE_MUTATION_SEED", "ATTACHMENT_RUNTIME_MUTANTS", "ATTACHMENT_RUNTIME_RULES",
	"DOCKER_TIMEOUT_MUTATION_SEED", "ZGW_COMPACTION_LIVE_OFFLINE_LIMIT", "ZGW_TEST_SESSION_RUNTIME",
	// Where a run writes its evidence.
	"ZGW_MUTATION_EVIDENCE_DIR", "ZGW_TEST_EVIDENCE_DIR", "ZGW_AGENT_TOOL_EVIDENCE_DIR", "ZGW_REQUEST_RULES_EVIDENCE_DIR", "ZGW_RESTART_EVIDENCE_DIR",
	"ZGW_T12_EVIDENCE_DIR", "ZGW_COMPACTION_EVIDENCE_DIR", "ZGW_COMPACTION_PACKAGE_EVIDENCE", "ZGW_COMPACTION_RUNTIME_EVIDENCE",
	"ZGW_COMPACTION_LIVE_OFFLINE_EVIDENCE", "ZGW_ACCOUNTS_QA_DIR", "ZGW_SCHEMA_QA_OUT", "ZGW_SCHEMA_QA_WEB_EVIDENCE", "ATTACHMENT_EVIDENCE_DIR",
	"ATTACHMENT_QA_EVIDENCE", "ATTACHMENT_KEEP_CACHE", "ATTACHMENT_KEEP_CORPUS",
	// Checks a person starts by hand: screens, a live model, a phone.
	"ATTACHMENT_Q03_AUTH_PATH", "ATTACHMENT_Q03_ENGINE_ROOT", "ATTACHMENT_Q03_HOST_SANDBOX", "ATTACHMENT_BROWSER_NO_PDF", "ATTACHMENT_FIXTURE_PORT",
	"COMPACTION_LIVE_ACCOUNT_LABEL", "COMPACTION_LIVE_ACCOUNT_RECEIPT", "COMPACTION_LIVE_AUTH_PATH", "COMPACTION_LIVE_CANDIDATE_RECEIPT",
	"ZGW_SCHEMA_QA_WEB_CONTROL_FILE", "INBOX_UI_PORT", "TRANSITION_UI_PORT", "ZGW_ANDROID_READY_FIFO", "ZGW_QA_PAGE_HOST", "ZGW_DRAFT295_CLEANUP_PROBE",
	"ZGW_SECURITY_QA_ANDROID_SDK", "ZGW_SECURITY_QA_RECEIPT_FAILURE", "ZGW_URL", "ZGW_VOICE_FILE",
	"ZGW_TEST_CACHE_LIFETIME_MS",
];

/**
 * `env` without what a test run must not get from its caller. The child of a test keeps everything: its environment comes from a
 * clean process plus what that test set on purpose. guardSpawn gives each such child ZGW_TAILSCALE_ROOT; no service or session has it.
 * A zigmini home stays only when it is not an installed gateway's: dropping an isolated one would send the run to the real one.
 */
export function withoutProductionInstall(env: Env, userHome: string = accountHome()): Record<string, string | undefined> {
	if (env.ZGW_TAILSCALE_ROOT) return { ...env };
	const clean: Record<string, string | undefined> = { ...cleanEnv(env) };
	for (const key of TEST_INPUTS) if (env[key] !== undefined) clean[key] = env[key];
	const installed = productionHomes(userHome);
	for (const key of HOMES) if (env[key] && !installed.includes(env[key])) clean[key] = env[key];
	return clean;
}

/** Cleans this process once, before it starts anything, so a child started from process.env is clean as well. */
export function cleanTestProcess(env: Record<string, string | undefined> = process.env): void {
	const clean = withoutProductionInstall(env);
	// Windows names ignore case: all deletes go first, so removing Path cannot remove the kept PATH.
	for (const key of Object.keys(env)) if (!(key in clean)) delete env[key];
	Object.assign(env, clean);
}
