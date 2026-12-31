import { readFileSync, statSync } from "node:fs";
import { ALARM_WRAPPER, bareCommand, TEMP_FOLDER, textKey } from "./heavy-schedule.ts";
import { commandText, userHome } from "./heavy-slots.ts";
import { type GitRunner, runGit } from "./heavy-turn.ts";
import type { Env } from "./runtime/paths.ts";
import { isWindows } from "./runtime/platform.ts";
import { tildeHome } from "./security/terms.ts";

/**
 * Improvement 741: which runs count as the same command when their memory and CPU are compared. commandKey, which the
 * expected times use, reads the text alone: one type check in two worktrees has two keys when a path is in the text, and
 * `tsc --noEmit` has one key in every project. Here the project and the folder inside it belong to the command, while the
 * worktree and the numbers of a time limit do not. Only the hash is kept, so a record names no path and no command.
 */

/** An option of `timeout` may have a value of its own (`-k 9`, `-s KILL`), which the time follows. */
const LIMIT_WRAPPER = /(?:\S*\/)?perl -e '?alarm shift; exec @ARGV'? \d+ |(?<=^|\s)g?timeout (?:-\S+ (?:[A-Z\d]\S* (?=\d))?)*\d+(?:\.\d+)?[smhd]? /g;
const LIMIT_OPTION = /--timeout[= ]\d+/g;

/** A file in a temp folder, up to the end of its word. */
const TEMP_FILE = new RegExp(String.raw`(?<=^|[\s'"(])${TEMP_FOLDER}[^\s'"\x60;&|()<>]+`, "gi");
/** The text before a program that is started by its own name: nothing, the end of another command, or the `-c` of a shell. */
const STARTS = /(?:^|(?<!>)[;&|(]\s*|\s-\w*c\s+)['"]?$/;
/**
 * The text before a file that a program runs: a shell or a language with its options, or a program that starts another one. An option may
 * have a word of its own (`-eo pipefail`). After `-c` comes a command and no file, and `python3 -` reads no file either.
 */
const RUNS = new RegExp(String.raw`(?:^|[\s;&|(/\\'"])(?:(?:ba|z|da|k|fi)?sh|bun|node|deno|python[\d.]*|ruby|perl|osascript|pwsh|powershell|cmd|nohup|exec|time|nice|caffeinate|setsid|env)`
	+ String.raw`(?:\.exe)?['"]?\s+(?:-(?!\w*c\s)\S+\s+(?:\w+\s+)?|/[a-z]\s+|\w+=\S*\s+|(?:run|test)\s+)*['"]?$`, "i");
/** `--smol a.ts` runs the file and `--reporter-outfile a.xml` writes it: behind a long option only a script name is a script. */
const LONG_OPTION = /\s--\S+\s+['"]?$/;
const SCRIPT_NAME = /\.(?:[cm]?[jt]sx?|(?:ba|z)?sh|py|rb|pl|ps1|bat|cmd)$/i;

/** Null for anything but a readable file: its name then has to do, as before bug 994. */
function contentHash(path: string): string | null {
	try {
		return statSync(path).isFile() ? textKey(readFileSync(path)) : null;
	} catch {
		return null;
	}
}

/**
 * Bug 994: `text` with every temp script that the command runs named by its content. Agents write a script into a new temp folder for each
 * run, so its path cannot tell commands apart, and by its name alone every `sweep.sh` was one command: after one of them had taken
 * 28.3 GiB, each of them waited until nothing else ran. A file that is only an argument is not read, because a log or an output has
 * other content after every run.
 */
export function scriptText(text: string, home: string | undefined, hash: (path: string) => string | null = contentHash): string {
	return text.replace(TEMP_FILE, (path, at: number) => {
		const before = text.slice(0, at).replace(ALARM_WRAPPER, "").replace(LIMIT_WRAPPER, "");
		const runs = STARTS.test(before) || (RUNS.test(before) && (!LONG_OPTION.test(before) || SCRIPT_NAME.test(path)));
		const content = runs ? hash(home ? path.replace(/^~/, () => home) : path) : null;
		return content === null ? path : `<script ${content}>`;
	});
}

/** The text from which both keys of a command are made: the time by commandKey, the memory by useKey. */
export function keyText(command: readonly string[], env: Env): string {
	return scriptText(commandText(command, env), userHome(env));
}

function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * `text` is keyText (the home folder as `~`); `home` writes the worktree paths of git the same way. Git on Windows writes `/` in
 * a path where a command may have `\`, and there letter case does not matter.
 */
export async function useKey(text: string, cwd: string, home: string | undefined, run: GitRunner = runGit, platform: string = process.platform): Promise<string> {
	const git = async (...args: string[]) => {
		const answer = await run(cwd, ["--no-optional-locks", ...args]).catch(() => null);
		return answer?.code === 0 ? answer.stdout.split("\n") : [];
	};
	const [place, worktrees] = await Promise.all([
		git("rev-parse", "--path-format=absolute", "--git-common-dir", "--show-prefix"),
		git("worktree", "list", "--porcelain"),
	]);
	const roots = worktrees.filter((line) => line.startsWith("worktree ")).map((line) => line.slice("worktree ".length))
		.map((root) => home ? tildeHome(root, home, platform) : root).sort((a, b) => b.length - a.length);
	let bare = isWindows(platform) ? text.replaceAll("\\", "/") : text;
	for (const root of roots) bare = bare.replace(new RegExp(`${escaped(root)}(?=$|[^\\w.-])`, isWindows(platform) ? "gi" : "g"), () => "<repo>");
	bare = bareCommand(bare.replace(LIMIT_WRAPPER, "")).replace(LIMIT_OPTION, "--timeout <n>");
	const [project = cwd, folder = ""] = place;
	return textKey(JSON.stringify([project, folder, bare]));
}
