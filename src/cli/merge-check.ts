import { MERGE_CHECK_EXIT, mergeCheck, summaryLine, verdictExit } from "../merge/classify.ts";

const USAGE = "zigmini merge-check --tested <sha> [--branch HEAD] [--target origin/dev] [--repo <dir>]";
const FLAGS = { "--tested": "tested", "--branch": "branch", "--target": "target", "--repo": "repo" } as const;

export function parseMergeCheckArgs(argv: readonly string[], cwd: string): { repo: string; tested: string; branch: string; target: string } | { error: string } {
	const options = { repo: cwd, tested: "", branch: "HEAD", target: "origin/dev" };
	for (let i = 0; i < argv.length; i += 2) {
		const flag = argv[i]!;
		const key = FLAGS[flag as keyof typeof FLAGS];
		if (key === undefined) return { error: `unknown option: ${flag}\nusage: ${USAGE}` };
		const value = argv[i + 1];
		if (value === undefined || value === "" || value.startsWith("--")) return { error: `${flag} requires a value\nusage: ${USAGE}` };
		options[key] = value;
	}
	if (options.tested === "") return { error: `--tested is required\nusage: ${USAGE}` };
	return options;
}

export async function runMergeCheck(argv: readonly string[], io: { cwd: string; out(text: string): void; err(text: string): void }): Promise<number> {
	const options = parseMergeCheckArgs(argv, io.cwd);
	if ("error" in options) {
		io.err(`${options.error}\n`);
		return MERGE_CHECK_EXIT.error;
	}
	let result;
	try {
		result = await mergeCheck({ ...options, log: (line) => io.err(`${line}\n`) });
	} catch (error) {
		io.err(`merge-check: ${error instanceof Error ? error.message : String(error)}\n`);
		return MERGE_CHECK_EXIT.error;
	}
	io.out(`${summaryLine(result)}\n`);
	switch (result.verdict) {
		case "same":
		case "docs_only":
			io.out("다시 시험하지 않아도 됩니다. dev 머지 전 zigmini scan은 그대로 합니다.\n");
			if (result.versions.length > 0) io.out(`버전 값만 바뀐 파일:\n${result.versions.map((file) => `  ${file}\n`).join("")}`);
			break;
		case "code":
			io.out(`코드가 바뀌었습니다. 최종 시험을 다시 돌립니다.\n${result.code.map((file) => `  ${file}\n`).join("")}`);
			break;
		case "conflict":
			io.out(`머지 충돌이 있습니다. 충돌을 풀고 최종 시험을 다시 돌립니다.\n${result.conflicts.map((file) => `  ${file}\n`).join("")}`);
			break;
	}
	return verdictExit(result.verdict);
}
