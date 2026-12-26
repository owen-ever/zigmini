import { bareCommand, textKey } from "./heavy-schedule.ts";
import { type GitRunner, runGit } from "./heavy-turn.ts";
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

function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * `text` is commandText (the home folder as `~`); `home` writes the worktree paths of git the same way. Git on Windows writes `/` in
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
