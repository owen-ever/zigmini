import { readFileSync } from "node:fs";
import { join } from "node:path";

export const HELP = `zigmini - 개인 AI 에이전트 게이트웨이

사용법: zigmini [옵션]

옵션:
  --version, -v   설치된 zigmini 버전을 출력합니다
  --help, -h      이 도움말을 출력합니다
`;

export interface CliResult {
	readonly code: number;
	readonly out: string;
	readonly err: string;
}

export function packageVersion(root = join(import.meta.dir, "../..")): string {
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
	if (typeof pkg.version !== "string") throw new Error("package_version_missing");
	return pkg.version;
}

export function runCli(argv: readonly string[], version: string): CliResult {
	const [first] = argv;
	if (first === "--version" || first === "-v") return { code: 0, out: `${version}\n`, err: "" };
	if (first === undefined || first === "--help" || first === "-h") return { code: 0, out: HELP, err: "" };
	return { code: 2, out: "", err: `알 수 없는 명령: ${first}\n\n${HELP}` };
}

if (import.meta.main) {
	const result = runCli(process.argv.slice(2), packageVersion());
	process.stdout.write(result.out);
	process.stderr.write(result.err);
	process.exit(result.code);
}
