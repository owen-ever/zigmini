import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CI_FILE, GUARDS, loadWorkflow, ROOT } from "./ci-workflow.guards.ts";

const ciPath = join(ROOT, CI_FILE);
const ciText = readFileSync(ciPath, "utf8");

function withCopy(text: string, check: (path: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-ci-workflow-"));
	try {
		const path = join(dir, "ci.yml");
		writeFileSync(path, text);
		check(path);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

for (const guard of GUARDS) test(`ci.yml: ${guard.name}`, () => guard.run(ciPath));

test("a copy that adds a dev push trigger fails the trigger guard", () => {
	const text = ciText.replace("  push:\n    branches: [main]\n", () => "  push:\n    branches: [main, dev]\n");
	expect(text).not.toBe(ciText);
	withCopy(text, (path) => expect(() => GUARDS[0]!.run(path)).toThrow());
});

test("a copy that lets the mutation job run on pull requests fails the mutation job guard", () => {
	const text = ciText.replace("    if: github.event_name == 'workflow_dispatch' && inputs.mutation == true\n",
		() => "    if: github.event_name == 'pull_request' || inputs.mutation == true\n");
	expect(text).not.toBe(ciText);
	withCopy(text, (path) => expect(() => GUARDS[3]!.run(path)).toThrow());
});

test("the contract job reads the engine pin from src/engine/compat.json", () => {
	const run = loadWorkflow(ciPath).jobs.contract!.steps!.map((step) => step.run ?? "").join("\n");
	expect(run).toContain("require('./src/engine/compat.json').omo");
	expect(ciText).not.toContain("test/contract/compat.json");
});

test("test:mutation stays a separate command outside test:all", () => {
	const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
	expect(scripts["test:mutation"]).toBe("bun scripts/mutation-run.ts");
	expect(scripts["test:all"]).not.toContain("test/mutation");
});
