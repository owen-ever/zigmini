import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const GIT_ENV = { ...process.env, GIT_MASTER: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };

export function advisorGit(repo: string, args: readonly string[]): string {
	return execFileSync("git", ["-C", repo, ...args], { cwd: repo, env: GIT_ENV, encoding: "utf8" }).trim();
}

// Snapshot the common starting repository once per process. Each scenario
// gets its own index, refs, objects and working files, with no shared links.
let snapshot: ReadonlyMap<string, Uint8Array> | undefined;

export function populateAdvisorRepo(repo: string): void {
	if (snapshot === undefined) {
		const template = mkdtempSync(join(tmpdir(), "zgw-advisor-template-"));
		try {
			advisorGit(template, ["init", "-q", "-b", "main", "--template="]);
			mkdirSync(join(template, "src"));
			for (let index = 0; index < 8; index += 1)
				writeFileSync(join(template, "src", `f${index}.js`), `export const v${index} = ${index};\n`);
			advisorGit(template, ["add", "src"]);
			advisorGit(template, ["commit", "-q", "-m", "init"]);
			snapshot = new Map(readdirSync(template, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) => {
					const file = join(entry.parentPath, entry.name);
					return [file.slice(template.length + 1), readFileSync(file)] as const;
				}));
		} finally {
			rmSync(template, { recursive: true, force: true });
		}
	}
	for (const [name, bytes] of snapshot) {
		const file = join(repo, name);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, bytes);
	}
}
