/**
 * Documentation-only merge check (work 3680071a). When the target branch moves after a work's final test, the work
 * compares the tree it tested with the tree a merge would produce now; when only documentation differs, the full test
 * does not need to run again. The gateway reuses the same classifier for the "docs only" value of merge notices.
 */

/** Paths that no runtime code or test reads: top-level *.md, docs/, .omo/, and *.md under android/ or host/. */
export function isDocPath(path: string): boolean {
	if (path.startsWith("docs/") || path.startsWith(".omo/")) return true;
	if (!path.endsWith(".md")) return false;
	if (!path.includes("/")) return true;
	return path.startsWith("android/") || path.startsWith("host/");
}

export function splitPaths(paths: readonly string[]): { docs: string[]; code: string[] } {
	const docs: string[] = [];
	const code: string[] = [];
	for (const path of paths) (isDocPath(path) ? docs : code).push(path);
	return { docs, code };
}

export type MergeVerdict = "same" | "docs_only" | "code" | "conflict";

export interface MergeCheckResult {
	verdict: MergeVerdict;
	files: string[];
	docs: string[];
	code: string[];
	conflicts: string[];
}

export const MERGE_CHECK_EXIT = { noRetest: 0, retest: 1, error: 2, conflict: 3 } as const;

export function verdictExit(verdict: MergeVerdict): number {
	switch (verdict) {
		case "same":
		case "docs_only":
			return MERGE_CHECK_EXIT.noRetest;
		case "code":
			return MERGE_CHECK_EXIT.retest;
		case "conflict":
			return MERGE_CHECK_EXIT.conflict;
	}
}

async function git(repo: string, args: readonly string[]): Promise<{ code: number; lines: string[]; stderr: string }> {
	const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, lines: stdout.split("\n").map((line) => line.trim()).filter((line) => line !== ""), stderr: stderr.trim() };
}

function gitError(args: readonly string[], code: number, stderr: string): Error {
	return new Error(`git ${args.join(" ")} failed with exit ${code}: ${stderr}`);
}

export async function gitLines(repo: string, args: readonly string[]): Promise<string[]> {
	const result = await git(repo, args);
	if (result.code !== 0) throw gitError(args, result.code, result.stderr);
	return result.lines;
}

/** Files the branch changes since its merge base with the target. */
export async function branchFiles(repo: string, target: string, branch: string): Promise<string[]> {
	return await gitLines(repo, ["diff", "--name-only", `${target}...${branch}`]);
}

export async function mergeCheck(options: { repo: string; tested: string; branch?: string; target?: string }): Promise<MergeCheckResult> {
	const branch = options.branch ?? "HEAD";
	const target = options.target ?? "origin/dev";
	const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", branch, target];
	const merged = await git(options.repo, args);
	// git also exits 1 with no output for an unknown ref; a real conflict always prints the merged tree first.
	if (merged.code === 1 && merged.lines.length > 0) {
		const conflicts = [...new Set(merged.lines.slice(1))];
		return { verdict: "conflict", files: conflicts, docs: [], code: [], conflicts };
	}
	if (merged.code !== 0) throw gitError(args, merged.code, merged.stderr);
	const tree = merged.lines[0]!;
	const files = await gitLines(options.repo, ["diff", "--name-only", `${options.tested}^{tree}`, tree]);
	const { docs, code } = splitPaths(files);
	const verdict: MergeVerdict = files.length === 0 ? "same" : code.length === 0 ? "docs_only" : "code";
	return { verdict, files, docs, code, conflicts: [] };
}

export function summaryLine(result: MergeCheckResult): string {
	return `MERGE_CHECK_SUMMARY ${JSON.stringify({ verdict: result.verdict, files: result.files.length, docs: result.docs.length, code: result.code })}`;
}
