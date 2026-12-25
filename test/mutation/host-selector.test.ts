import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, root, safe, temporary } from "../fixtures/attachments/host-selector/harness.ts";
import { requireTargets } from "../fixtures/mutation.ts";

const rules = [
	{ language: "ts", before: "p.scopeKey !== scopeKey(s)", changes: ["false", "p.scopeKey.length === 0"],
		guard: "surveillance scope principal draft conversation recipient and generation are exact" },
	{ language: "ts", before: "if (existing) {", changes: ["if (existing && false) {", "if (existing && existing.fingerprint.length === 0) {"],
		guard: "surveillance retry returns original receipt without rereading changed source" },
	{ language: "ts", before: 'source.format === "pdf" && !prefix.equals(Buffer.from("%PDF-"))',
		changes: ["false", 'source.format === "pdf" && prefix.length === 0'],
		guard: "surveillance PDF magic rejects invalid source without publishing original" },
	{ language: "ts", before: 'Buffer.from("original\\0"), 0x00000004)',
		changes: ['Buffer.from("original\\0"), 0)', 'Buffer.from("original\\0"), 0x00000000)'],
		guard: "surveillance exclusive atomic publication cannot overwrite an existing original" },
	{ language: "swift", before: "O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC",
		changes: ["O_RDONLY | O_NONBLOCK | O_CLOEXEC", "O_RDONLY | 0 | O_NONBLOCK | O_CLOEXEC"],
		guard: "surveillance leaf nofollow refuses a symlink even with matching target identity" },
	{ language: "swift", before: "O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)",
		changes: ["O_RDONLY | O_DIRECTORY | O_CLOEXEC)", "O_RDONLY | O_DIRECTORY | 0 | O_CLOEXEC)"],
		guard: "surveillance ancestor nofollow refuses a swapped alias to the same listed inode" },
	{ language: "swift", before: "guard before == expected else",
		changes: ["guard before.size > 0, expected.size > 0 else", "guard before.nlink == expected.nlink else"],
		guard: "surveillance real subscribed open boundary refuses replacement with zero outside bytes" },
	{ language: "swift", before: "guard total <= before.size else { throw SelectorFailure.changed }",
		changes: ["guard total <= before.size else { throw SelectorFailure.limit }", "guard total > 0 else { throw SelectorFailure.changed }"],
		guard: "surveillance source growth at copy boundary reports file_changed without a chunk" },
	{ language: "swift", before: "guard before == after, total == before.size, total > 0 else",
		changes: ["guard total > 0 else", "guard total == before.size, total > 0 else"],
		guard: "surveillance same descriptor mutation after first chunk refuses successful completion" },
	{ language: "ts", before: "if (!published) discard(directory);",
		changes: ["if (published && !published) discard(directory);", "if (published) discard(directory);"],
		guard: "surveillance source modified during copy fails and leaves no partial bytes" },
] as const;
const FILES = { ts: "src/attachments/host-selector.ts", swift: "host/document-reader/HostSelector.swift" } as const;
// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
requireTargets(rules.map(({ language, before }) => ({ file: FILES[language], before, repeats: true })));

test("fresh bounded actual selector code mutations are killed by real native surfaces", async () => {
	// Given: a new seed on every invocation, or the printed seed for exact replay.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32);
	let state = seed || 1;
	const temp = temporary();
	const results: unknown[] = [];
	const watchers = new Set<string>();
	console.log("SELECTOR_MUTATION_SEED", seed);
	try {
		for (const [index, rule] of rules.entries()) {
			state ^= state << 13; state ^= state >>> 17; state ^= state << 5; state >>>= 0;
			const after = rule.changes[state % rule.changes.length]; assert(after !== undefined);
			const sourceFile = FILES[rule.language];
			const original = readFileSync(join(root, sourceFile), "utf8");
			// The directory flags also occur at the static slash root. Mutate the first
			// openat occurrence only; preserve all frozen Protocol.swift source bytes.
			const changed = original.replace(rule.before, after);
			assert.notEqual(original, changed);
			const candidate = join(temp, `candidate-${index}.${rule.language}`);
			// Generated mutant artifact, not an authored repository source edit.
			writeFileSync(candidate, changed);
			const suite = rule.language === "ts" ? "test/unit/host-selector.test.ts" : "test/native/host-selector.test.ts";
			const sourceEnv = rule.language === "ts" ? { HOST_SELECTOR_TS_SOURCE: candidate } : { HOST_SELECTOR_SOURCE: candidate };
			const filter = `^${rule.guard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
			// When: the unchanged guard executes the actual changed module/compiled Swift.
			const child = Bun.spawn([process.execPath, "test", suite, "-t", filter], {
				cwd: root, env: { ...process.env, ...sourceEnv }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			let timedOut = false;
			const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, 120_000);
			let exit: number, output: string;
			try {
				const result = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				exit = result[0]; output = safe(result[1] + result[2]);
			} finally { clearTimeout(timer); child.kill(); await child.exited; }
			console.log("SELECTOR_MUTATION_RAW", index, output);
			// Then: a real named behavioral failure, never a compile error or timeout.
			assert.equal(timedOut, false, `timeout is not a mutation kill: ${index}`);
			assert(output.includes('SELECTOR_BUILD {"target":') && output.includes('"exit":0}'), `native build missing: ${index}`);
			assert.equal(exit, 1, `surviving mutation ${index}`);
			assert(/\b1 fail\b/.test(output) && output.includes(rule.guard), `wrong failure ${index}`);
			watchers.add(rule.guard);
			results.push({ index, sourceFile, before: rule.before, after,
				sourceSha256: new Bun.CryptoHasher("sha256").update(original).digest("hex"),
				mutantSha256: new Bun.CryptoHasher("sha256").update(changed).digest("hex"),
				killedBy: rule.guard, exit, timedOut });
		}
		assert(watchers.size / 29 >= 0.2);
		console.log("SELECTOR_MUTATION_RESULT", JSON.stringify({ seed, cases: 29, watcherCases: watchers.size,
			mutations: results, killed: results.length, survived: 0, timeouts: 0, equivalent: [] }));
	} finally { cleanup(); }
}, 1_100_000);
