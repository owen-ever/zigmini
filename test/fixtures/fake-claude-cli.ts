// Bug 677: a stand-in for the Claude Code CLI's `claude auth login --claudeai`, so tests reach the step where the engine reads the
// CLI's output (engine anthropic-subscription/claude-cli-auth.js). The engine runs it as the account's executable (the guards pass
// it directly; the contract test sets CLAUDE_CODE_EXECUTABLE), with BROWSER set to the engine's own helper and a fresh
// CLAUDE_CONFIG_DIR. Like the real CLI it opens the automatic sign-in address through $BROWSER, then prints the output of the chosen
// CLI version. In `exit` mode it then exits without a sign-in; in `code` mode it reads one pasted code line, keeps it and reports
// success. The output and the mode are files next to the script, so one script can play either version. `auth logout`, which the
// engine runs after a cancelled sign-in, exits 0 with nothing done; nothing else is answered.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The copy-code address the CLI prints (the shape of work ea12a256's cli-probe.json, with a fake query). */
export const MANUAL_URL = "https://claude.ai/oauth/authorize?code=true&client_id=zgw-677-fake&state=zgw677manual";
export const AUTOMATIC_URL = "https://claude.com/cai/oauth/authorize?client_id=zgw-677-fake&state=zgw677auto";

const LEAD = "Opening browser to sign in\u2026\nIf the browser didn't open, visit:";
const PROMPT = "Paste code here if prompted > ";
/** What each Claude Code version prints before it waits for a pasted code. */
export const CLI_OUTPUTS = {
	/** The engine's bundled CLI: the address on the "visit:" line. */
	"2.1.321": `${LEAD} ${MANUAL_URL}\n${PROMPT}`,
	/** The CLI on this Mac's PATH since 2026-12-18: the address on the next line. */
	"2.1.351": `${LEAD}\n${MANUAL_URL}\n${PROMPT}`,
} as const;
export type CliVersion = keyof typeof CLI_OUTPUTS;
export const CLI_VERSIONS = Object.keys(CLI_OUTPUTS) as CliVersion[];

const SCRIPT = `#!/bin/sh
here=$(cd "$(dirname "$0")" && pwd)
printf '%s\\n' "$*" >> "$here/calls"
case "$*" in
"auth login --claudeai") ;;
"auth logout") exit 0 ;;
*) exit 2 ;;
esac
[ -n "$BROWSER" ] && "$BROWSER" "$(cat "$here/automatic-url")"
cat "$here/output"
[ "$(cat "$here/mode")" = "code" ] || exit 0
IFS= read -r code || exit 3
printf '%s\\n' "$code" > "$here/pasted"
printf 'Login successful.\\n'
`;

export interface FakeClaudeCli {
	readonly executable: string;
	play(output: string, mode: "exit" | "code"): void;
	calls(): string[];
	pasted(): string | undefined;
}

export function fakeClaudeCli(dir: string): FakeClaudeCli {
	mkdirSync(dir, { recursive: true });
	const executable = join(dir, "claude");
	writeFileSync(executable, SCRIPT);
	chmodSync(executable, 0o755);
	writeFileSync(join(dir, "automatic-url"), AUTOMATIC_URL);
	const text = (name: string) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : undefined;
	return {
		executable,
		play(output, mode) {
			writeFileSync(join(dir, "output"), output);
			writeFileSync(join(dir, "mode"), mode);
		},
		calls: () => (text("calls") ?? "").split("\n").filter(Boolean),
		pasted: () => text("pasted")?.replace(/\n$/, ""),
	};
}
