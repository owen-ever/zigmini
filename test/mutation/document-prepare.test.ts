import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { GUARDS } from "../unit/document-prepare.guards.ts";
import { requireTargets } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const rules = [
	{ before: "fatal: true", changes: ["fatal: false", "fatal: Boolean(0)"], watcher: 0 },
	{ before: 'text.includes("\\0")', changes: ["false", "text.length < 0"], watcher: 1 },
	{ before: "bytes + size > 48 * 1024", changes: ["bytes + size > 49 * 1024", "bytes + size > 50 * 1024"], watcher: 2 },
	{ before: "lines >= lineLimit", changes: ["lines > lineLimit", "lines > lineLimit + 1"], watcher: 3 },
	{ before: "cursor.originalSha256 !== document.originalSha256", changes: ["false", 'cursor.originalSha256 === ""'], watcher: 4 },
	{ before: "input.byteLength > 10 * 1024 * 1024", changes: ["input.byteLength > 11 * 1024 * 1024", "input.byteLength > 12 * 1024 * 1024"], watcher: 5 },
] as const;
// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
requireTargets(rules.map(({ before }) => ({ file: "src/attachments/prepare.ts", before, repeats: true })));

test("fresh seed selects bounded actual document source mutants with six independent watchers", async () => {
	// Given: one clean control and six independently observable guard families.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	const repo = join(import.meta.dir, "../.."), root = mkdtempSync(join(tmpdir(), "document-prepare-mutants-"));
	const source = join(repo, "src/attachments/prepare.ts"), text = readFileSync(source, "utf8");
	const results: unknown[] = [];
	async function run(target: string): Promise<readonly string[]> {
		const child = Bun.spawn([process.execPath, join(repo, "test/fixtures/attachments/documents/mutant.ts"), target],
			{ stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: root } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
		try {
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			assert.equal(exit, 0, stderr.replaceAll(homedir(), "~"));
			const line = stdout.split("\n").find(line => line.startsWith("DOCUMENT_MUTANT_VERDICT "));
			assert(line, "missing complete child verdict");
			const parsed: unknown = JSON.parse(line.slice("DOCUMENT_MUTANT_VERDICT ".length));
			assert(typeof parsed === "object" && parsed !== null && "killedBy" in parsed);
			assert(Array.isArray(parsed.killedBy) && parsed.killedBy.every(name => typeof name === "string"));
			return parsed.killedBy;
		} finally { clearTimeout(timer); child.kill(); await child.exited; }
	}
	try {
		assert.deepEqual(await run(source), []);
		// When: the selected production expressions change in owned generated candidates.
		for (const [index, rule] of rules.entries()) {
			const after = rule.changes[(seed >>> index) & 1];
			assert(after);
			const targetRoot = join(root, `candidate-${index}`);
			mkdirSync(targetRoot);
			const target = join(targetRoot, "prepare.ts");
			copyFileSync(source, target);
			// Generated mutant artifact only. The production worktree and frozen source remain unchanged.
			writeFileSync(target, text.replaceAll(rule.before, after));
			const killedBy = await run(target);
			const expected = GUARDS[rule.watcher];
			assert(expected);
			assert(killedBy.includes(expected.name), `survived:${rule.before}`);
			results.push({ before: rule.before, after, occurrences: text.split(rule.before).length - 1, killedBy });
		}
		// Then: six of nineteen authored behavioral/runner cases detect actual source changes.
		console.log("DOCUMENT_MUTATION_JSON", JSON.stringify({ seed, control: "passed", mutations: results,
			killed: results.length, survivors: 0, timeouts: 0, equivalents: [], watchers: 6, cases: 19 }));
	} finally {
		const exact = realpathSync(root);
		assert(exact.startsWith(`${realpathSync(tmpdir())}/document-prepare-mutants-`));
		console.log("DOCUMENT_CLEANUP", JSON.stringify({ source: exact.replaceAll(homedir(), "~"), action: "remove" }));
		removeOwnedTemp(exact);
	}
}, 100_000);
