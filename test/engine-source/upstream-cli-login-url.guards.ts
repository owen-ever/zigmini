import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import { CLI_OUTPUTS, fakeClaudeCli, MANUAL_URL } from "../fixtures/fake-claude-cli.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Bug 677: the engine sends the copy-code address of a Claude CLI sign-in only after MANUAL_URL_LINE finds it in the CLI's
// output. Claude Code 2.1.351 prints the address on the line after "visit:", which the 5.1.79 reader missed; the
// cli-login-url patch let any whitespace, line breaks included, stand between them. senpi 2026.12.23-4 has the same reader
// (anthropic-subscription/claude-cli-auth.ts:44). These guards are the old guards of
// the old engine-5179-cli-login-url guards on the unmodified source: the real startClaudeCliLogin against the fake CLI
// of test/fixtures/fake-claude-cli.ts. Each fails if claude-cli-auth.ts:44 narrows the gap between "visit:" and the address.
const LOGIN_READER = "packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/claude-cli-auth.ts";
const CRLF_OUTPUT = CLI_OUTPUTS["2.1.351"].replaceAll("\n", "\r\n");
const PASTE = "zgw677code#zgw677state";

type Outcome = { readonly outcome: string; readonly reason?: string };
interface Login { readonly result: Promise<Outcome>; submitCode(input: string): boolean }
interface Run { readonly manual: readonly string[]; readonly outcome: Outcome; readonly pasted: string | undefined }
export interface Modules {
	readonly login: (output: string, mode: "exit" | "code") => Promise<Run>;
}

export async function load(): Promise<Modules> {
	const placed = await importPlaced(upstreamSource("senpi"), [LOGIN_READER]);
	const start = placed[LOGIN_READER]!.startClaudeCliLogin as (options: Record<string, unknown>) => Login;
	return {
		// In `code` mode the first address passed on is answered with PASTE, as the gateway's code question would be.
		async login(output, mode) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-677-upstream-"));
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
	};
}

const addressOf = (name: string, output: string): Guard<Modules> => ({
	name: `upstream cli-login-url: ${name} passes the copy-code address on`,
	async run({ login }) {
		const run = await login(output, "exit");
		deepStrictEqual(run.manual, [MANUAL_URL]);
		deepStrictEqual(run.outcome, { outcome: "failed", reason: "unexpected_exit" });
	},
});

export const GUARDS: readonly Guard<Modules>[] = [
	addressOf("Claude Code 2.1.351 output (the address on the line after visit:)", CLI_OUTPUTS["2.1.351"]),
	addressOf("Claude Code 2.1.321 output (the address on the visit: line)", CLI_OUTPUTS["2.1.321"]),
	addressOf("2.1.351 output with CRLF line ends", CRLF_OUTPUT),
	{
		name: "upstream cli-login-url: a copy-code login on 2.1.351 output takes the pasted code and ends signed in",
		async run({ login }) {
			const run = await login(CLI_OUTPUTS["2.1.351"], "code");
			deepStrictEqual(run.manual, [MANUAL_URL]);
			deepStrictEqual(run.outcome, { outcome: "success" });
			strictEqual(run.pasted, PASTE);
		},
	},
];
