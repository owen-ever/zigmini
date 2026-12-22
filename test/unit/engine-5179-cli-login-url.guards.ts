import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_OUTPUTS, fakeClaudeCli, MANUAL_URL } from "../fixtures/fake-claude-cli.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 677: the engine signs a Claude CLI account in with `claude auth login --claudeai` and sends the copy-code address and the
// code question only after its reader (MANUAL_URL_LINE of claude-cli-auth.js) finds the CLI's "visit:" line. Stock 5.1.79 reads the
// address only on that same line; Claude Code 2.1.351 prints it on the next line, so the app's re-login stopped at "starting". The
// patch lets any whitespace, line breaks included, separate the two, as senpi 2026.12.19-12 does. Only claude-cli-auth.js changes:
// the gateway launcher runs the unbundled graph, and the bundle chunk with the same reader also holds a catalog that
// engine-5179-terra.guards.ts binds to stock. The guards run the patched claude-cli-auth.js against a fake CLI that prints each
// version's output; the RPC login on the whole engine runs in test/contract/accounts-relogin.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-cli-login-url.patch`;
const AUTH = `${SENPI}/core/extensions/builtin/anthropic-subscription/claude-cli-auth.js`;
const CRLF_OUTPUT = CLI_OUTPUTS["2.1.351"].replaceAll("\n", "\r\n");
const PASTE = "zgw677code#zgw677state";

type Outcome = { readonly outcome: string; readonly reason?: string };
interface Login { readonly result: Promise<Outcome>; submitCode(input: string): boolean }
interface Run { readonly manual: readonly string[]; readonly outcome: Outcome; readonly pasted: string | undefined }
export interface Modules {
	readonly login: (output: string, mode: "exit" | "code") => Promise<Run>;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const placed = await importPlaced(patched, [AUTH]);
	const start = placed[AUTH]!.startClaudeCliLogin as (options: Record<string, unknown>) => Login;
	return {
		// In `code` mode the first address passed on is answered with PASTE, as the gateway's code question would be.
		async login(output, mode) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-677-guard-"));
			try {
				const cli = fakeClaudeCli(join(dir, "cli"));
				cli.play(output, mode);
				const manual: string[] = [];
				const session: Login = start({
					executable: cli.executable, configDir: join(dir, "config"), parentEnv: { PATH: "/usr/bin:/bin" },
					method: "copy-code", idleTimeoutMs: 5_000, killGraceMs: 500,
					onManualUrl: (url: string) => {
						manual.push(url);
						if (mode === "code") session.submitCode(PASTE);
					},
				});
				return { manual, outcome: await session.result, pasted: cli.pasted() };
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
		integrity: () => patched.integrity([AUTH]),
	};
}

const addressOf = (name: string, output: string): Guard<Modules> => ({
	name: `5179 cli-login-url: ${name} passes the copy-code address on`,
	async run({ login }) {
		const run = await login(output, "exit");
		deepStrictEqual(run.manual, [MANUAL_URL]);
		deepStrictEqual(run.outcome, { outcome: "failed", reason: "unexpected_exit" });
	},
});

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	addressOf("Claude Code 2.1.351 output (the address on the line after visit:)", CLI_OUTPUTS["2.1.351"]),
	addressOf("Claude Code 2.1.321 output (the address on the visit: line)", CLI_OUTPUTS["2.1.321"]),
	addressOf("2.1.351 output with CRLF line ends", CRLF_OUTPUT),
	{
		name: "5179 cli-login-url: a copy-code login on 2.1.351 output takes the pasted code and ends signed in",
		async run({ login }) {
			const run = await login(CLI_OUTPUTS["2.1.351"], "code");
			deepStrictEqual(run.manual, [MANUAL_URL]);
			deepStrictEqual(run.outcome, { outcome: "success" });
			strictEqual(run.pasted, PASTE);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 cli-login-url patch binds claude-cli-auth.js to the manifest", run: ({ integrity }) => integrity() },
];

// The added reader line; each mutant narrows what may stand between "visit:" and the address.
export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: "+const MANUAL_URL_LINE = ", lines: 1 }];
const GAP = /\\s\*/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "address-on-visit-line-only", pattern: /:\\s\*/g, replace: () => ": " },
	{ name: "one-line-break-character", pattern: GAP, replace: () => "\\s?" },
	{ name: "line-break-required", pattern: GAP, replace: () => "\\n" },
];
