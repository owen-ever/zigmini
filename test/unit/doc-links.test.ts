// Plan Todo 31: every relative Markdown link in the repository docs points at a file that exists, and a `#section`
// part points at a real heading (GitHub anchor rules). The `zigmini <command>` mentions in the public README and in the
// setup guides (docs/setup.md and docs/setup-windows.md, where the install steps and the command tables are) exist in
// `zigmini --help`.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const SCOPE = /^(README(\.ko)?\.md|AGENTS\.md|THIRD_PARTY_NOTICES\.md|(docs|host|android)\/.+\.md)$/;

export interface BrokenLink { readonly file: string; readonly target: string; readonly reason: "missing_file" | "missing_heading" }

/** Fenced blocks and inline code are not links. */
function withoutFences(text: string): string {
	return text.replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, "");
}

function withoutCode(text: string): string {
	return withoutFences(text).replace(/`[^`\n]*`/g, "");
}

/** GitHub heading anchor: lower case, punctuation dropped (letters, digits, `-`, `_` and spaces kept), spaces to `-`. */
export function slug(heading: string): string {
	return heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/ /g, "-");
}

export function anchors(markdown: string): Set<string> {
	const seen = new Map<string, number>();
	const result = new Set<string>();
	for (const match of withoutFences(markdown).matchAll(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm)) {
		const base = slug(match[1] ?? "");
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		result.add(count === 0 ? base : `${base}-${count}`);
	}
	return result;
}

/** The README names the dark pictures by their address on GitHub, because npm leaves a relative `srcset` as it is. */
const ON_GITHUB = "https://raw.githubusercontent.com/owen-ever/zigmini/main/";

/** The targets of the Markdown links and of the pictures in `<img src>` and `<source srcset>`. */
function targetsOf(markdown: string): string[] {
	const text = withoutCode(markdown);
	return [...text.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g), ...text.matchAll(/<(?:img|source)\b[^>]*?\ssrc(?:set)?="([^"]*)"/g)].map((match) => match[1] ?? "");
}

export function brokenLinks(root: string, files: readonly string[]): BrokenLink[] {
	const broken: BrokenLink[] = [];
	for (const file of files) {
		for (const target of targetsOf(readFileSync(join(root, file), "utf8"))) {
			if (target.startsWith(ON_GITHUB)) {
				if (!existsSync(join(root, target.slice(ON_GITHUB.length)))) broken.push({ file, target, reason: "missing_file" });
				continue;
			}
			if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) continue;
			const hash = target.indexOf("#");
			const pathPart = decodeURIComponent(hash === -1 ? target : target.slice(0, hash));
			const anchor = hash === -1 ? null : decodeURIComponent(target.slice(hash + 1));
			const path = resolve(root, dirname(file), pathPart);
			if (!existsSync(path)) {
				broken.push({ file, target, reason: "missing_file" });
				continue;
			}
			if (anchor === null || !path.endsWith(".md") || statSync(path).isDirectory()) continue;
			if (!anchors(readFileSync(path, "utf8")).has(anchor.toLowerCase())) broken.push({ file, target, reason: "missing_heading" });
		}
	}
	return broken;
}

function trackedDocs(): string[] {
	const run = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "*.md"], { cwd: ROOT });
	if (run.exitCode !== 0) throw new Error(`git ls-files failed: ${run.stderr.toString()}`);
	return run.stdout.toString().split("\0").filter((file) => SCOPE.test(file) && existsSync(join(ROOT, file)));
}

describe("doc links (Todo 31)", () => {
	test("every relative link in README, AGENTS.md, docs, host and android resolves", () => {
		const files = trackedDocs();
		expect(files).toContain("README.md");
		expect(files).toContain("README.ko.md");
		expect(files).toContain("docs/setup.md");
		expect(files).toContain("docs/setup-windows.md");
		expect(files).toContain("docs/operator.md");
		expect(brokenLinks(ROOT, files)).toEqual([]);
	});

	test("a link to a heading that does not exist is reported, and so is a picture that does not exist", () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-doc-links-"));
		try {
			writeFileSync(join(dir, "a.md"), "# 제목\n\n## 업데이트 절차 (PR과 CI)\n\n[ok](b.md#운영-배포) [ok2](a.md#업데이트-절차-pr과-ci) [bad](b.md#없는-절) [gone](c.md) `[code](c.md)`\n"
				+ `<source media="(prefers-color-scheme: dark)" srcset="${ON_GITHUB}b.md"><img src="b.md" alt="ok" width="100%">\n`
				+ `<source media="(prefers-color-scheme: dark)" srcset="${ON_GITHUB}dark.svg"><img src="light.svg" alt="gone">\n`);
			writeFileSync(join(dir, "b.md"), "## 운영 배포\n");
			expect(brokenLinks(dir, ["a.md"])).toEqual([
				{ file: "a.md", target: "b.md#없는-절", reason: "missing_heading" },
				{ file: "a.md", target: "c.md", reason: "missing_file" },
				{ file: "a.md", target: `${ON_GITHUB}dark.svg`, reason: "missing_file" },
				{ file: "a.md", target: "light.svg", reason: "missing_file" },
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("duplicate headings get GitHub's -1 suffix", () => {
		expect([...anchors("# 설치\n## 설치\n```\n# 코드\n```\n")]).toEqual(["설치", "설치-1"]);
	});

	test("every `zigmini <command>` in the public README and setup guides exists in `zigmini --help`", () => {
		const help = Bun.spawnSync(["bun", join(ROOT, "src/cli/main.ts"), "--help"], { cwd: ROOT });
		expect(help.exitCode).toBe(0);
		const helpText = help.stdout.toString();
		const commands = new Set([...helpText.matchAll(/^ {2}([a-z][a-z-]*)\b/gm)].map((m) => m[1]));
		const readme = ["README.md", "docs/setup.md", "docs/setup-windows.md"].map((file) => readFileSync(join(ROOT, file), "utf8")).join("\n");
		const used = [...readme.matchAll(/\bzigmini ([a-z-][a-z-]*)/g)].map((m) => m[1] ?? "");
		expect(used.length).toBeGreaterThan(5);
		for (const word of used) {
			if (word.startsWith("--")) expect(helpText).toContain(word);
			else expect(commands.has(word) ? word : `missing: ${word}`).toBe(word);
		}
	});
});
