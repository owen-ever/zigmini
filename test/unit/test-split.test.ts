import { expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as split from "../../scripts/test-split.ts";
import { importClosure } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { GUARDS, ROOT, SCRIPT_FILE } from "./test-split.guards.ts";

for (const guard of GUARDS) test(`test split: ${guard.name}`, () => guard.run(split));

test("bug 270: the repository timing list names existing test files with their bugs, and both suites keep every file", () => {
	const list = split.parseTimingList(readFileSync(join(ROOT, split.LIST_FILE), "utf8"));
	expect(list.length).toBeGreaterThan(0);
	for (const suite of ["unit", "contract"] as const) {
		const files = split.suiteFiles(ROOT, suite);
		const work = split.plan(files, list, suite);
		expect([...work.shared, ...work.alone].sort()).toEqual([...files].sort());
		expect(work.alone.length).toBeGreaterThan(0);
	}
	const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>;
	expect(scripts["test:all"]).toBe("bun scripts/tree-check.ts sh -c 'tsc --noEmit && bun scripts/test-split.ts unit && bun scripts/test-split.ts contract'");
	expect(scripts["test:contract"]).toBe("bun scripts/test-split.ts contract");
});

/**
 * Bug 469: a copy of the script with a small unit suite whose files leave temp folders. Each file prints the folder it
 * made. The copy's ZGW_OMO_BIN skips the contract engine build.
 */
async function splitRun(files: Record<string, string>, stop: boolean) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-test-split-copy-")));
	try {
		for (const path of [SCRIPT_FILE, ...importClosure(ROOT, [SCRIPT_FILE])]) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			cpSync(join(ROOT, path), join(root, path));
		}
		mkdirSync(join(root, "test/unit"), { recursive: true });
		writeFileSync(join(root, split.LIST_FILE), "[]");
		for (const [name, body] of Object.entries(files)) writeFileSync(join(root, "test/unit", name), body);
		const child = Bun.spawn([process.execPath, join(root, SCRIPT_FILE), "unit"],
			{ cwd: root, env: { ...process.env, ZGW_OMO_BIN: "/usr/bin/false" }, stdout: "pipe", stderr: "pipe" });
		let out = "";
		const decoder = new TextDecoder();
		for await (const chunk of child.stdout) {
			out += decoder.decode(chunk, { stream: true });
			// The signal goes after the file has made its folder, so the folder exists when the run is stopped.
			if (stop && out.includes("LEFT ") && out.includes("\n", out.indexOf("LEFT "))) { child.kill("SIGTERM"); stop = false; }
		}
		const code = await child.exited;
		const run = /TEST_SPLIT temp (\S+)/.exec(out)?.[1];
		return { code, out, run, left: [...out.matchAll(/LEFT (\S+)/g)].map((match) => match[1]!) };
	} finally {
		removeOwnedTemp(root);
	}
}

const leaves = (end: string, limit = "") => `import { test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("leaves a temp folder", async () => {
	const dir = mkdtempSync(join(tmpdir(), "collaboration-store-"));
	writeFileSync(join(dir, "gateway.sqlite"), "left");
	console.log("LEFT " + dir);
	${end}
}${limit});
`;

test("bug 469: a failing run and a test stopped by its time limit leave nothing in the run temp folder", async () => {
	const result = await splitRun({ "a.test.ts": leaves("throw new Error('fails');"), "b.test.ts": leaves("await new Promise(() => {});", ", 200") }, false);
	expect(result.code).toBe(1);
	expect(result.run).toStartWith("/tmp/zgw-test-");
	expect(result.left).toHaveLength(2);
	for (const dir of result.left) expect(dir.startsWith(`${result.run}/`) || dir.startsWith(`/private${result.run}/`)).toBe(true);
	expect(existsSync(result.run!)).toBe(false);
	expect(result.out).toContain("TEST_SPLIT temp removed");
}, 60_000);

test("bug 469: a run stopped by SIGTERM removes its temp folder after the running file exits", async () => {
	const result = await splitRun({ "a.test.ts": leaves("await new Promise(() => {});", ", 60_000") }, true);
	expect(result.code).toBe(143);
	expect(result.left).toHaveLength(1);
	expect(existsSync(result.run!)).toBe(false);
	expect(result.out).toContain("TEST_SPLIT temp removed");
}, 60_000);
