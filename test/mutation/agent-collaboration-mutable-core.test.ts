import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-mutable-core.guards.ts";

test("mutable guards kill fresh seeded real-source changes", async () => {
	// Given bounded source changes, each tied to a direct observable regression.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const file = "src/agent/file-core.ts";
	const cases = [
		{ id: "root-close-ownership", anchor: "catch (error) { closeSync(this.fd); throw error; }", before: "closeSync(this.fd);", after: "void 0;", guard: "mutable B1 closes acquired descriptors after root fstat failure" },
		{ id: "ancestor-close-ownership", anchor: "catch (error) { closeSync(fd); throw error; }", occurrence: 2, before: "closeSync(fd);", after: "void 0;", guard: "mutable B1 closes acquired descriptors after first ancestor fstat failure" },
		{ id: "truncate", anchor: "if (!created) ftruncateSync", before: "ftruncateSync(fd, 0)", after: "void 0", guard: "mutable overwrite" },
		{ id: "expected-version", anchor: "if (expected && (expected.ancestry", before: "expected &&", after: "false &&", guard: "mutable stale size" },
		{ id: "ancestor-version", anchor: "if (expected && (expected.ancestry", before: "expected.ancestry !== ancestry", after: "false", guard: "mutable stale ancestor" },
		{ id: "admission", anchor: "try { input.beforeMutation(); }", before: "input.beforeMutation()", after: "void 0", guard: "mutable denied callback leaves file" },
		{ id: "nofollow", anchor: "const fd = native().openat(parent", before: "flags | constants.O_NOFOLLOW", after: "flags", guard: "mutable rejects leaf symlink" },
		{ id: "create-admission", anchor: "create();", before: "create();", after: "void 0;", guard: "mutable denied callback leaves missing" },
		{ id: "exclusive", anchor: "fd = this.open(parent, name, constants.O_RDWR | constants.O_NONBLOCK |", before: " | constants.O_EXCL", after: "", guard: "mutable exclusive create" },
		{ id: "root-link", anchor: "if (!identity(this.rootIdentity", before: "!identity(this.rootIdentity, fstatSync(root, { bigint: true }))", after: "false", guard: "mutable detects root replacement" },
		{ id: "read-size", anchor: "dev: before.dev, ino: before.ino", before: "size: before.size", after: "size: before.size + 1n", guard: "mutable read returns" },
		{ id: "admission-recheck", anchor: "verify(before);", occurrence: 1, before: "verify(before);", after: "void 0;", guard: "mutable detects leaf replacement" },
	];
	const lines = readFileSync(join(import.meta.dir, "../..", file), "utf8").split("\n");
	const mutants = cases.map(item => {
		const indices = lines.flatMap((line, index) => line.includes(item.anchor) ? [index] : []);
		const index = indices[item.occurrence ?? 0];
		const before = index === undefined ? undefined : lines[index];
		if (index === undefined || before === undefined || !before.includes(item.before)) throw new TypeError(`mutation_anchor_missing:${item.id}`);
		return { id: item.id, file, line: index + 1, operator: "mutable-contract-regression", before,
			after: before.replace(item.before, item.after) } satisfies Mutant;
	});
	const selected = [...mutants.slice(0, 9), ...sampleMutants(mutants.slice(9), seed, 2)];
	console.log(`MUTATION_SEED seed=${seed}`);
	console.log("MUTABLE_CREATED", JSON.stringify({ seed, candidates: mutants.length, selected, exclusions: [] }));
	const results: MutantResult[] = [];
	// When the existing runner copies and really changes each selected source line.
	for (const mutant of selected) {
		const item = cases.find(candidate => candidate.id === mutant.id);
		if (!item) throw new TypeError("mutation_case_missing");
		const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-mutable-core.guards.ts"),
			copy: ["src/agent/file-core.ts", "src/media.ts"], only: item.guard, timeoutMs: 20_000 };
		await runControl(mutant, spec);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log("MUTABLE_MUTANT", JSON.stringify(result));
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(`${GUARDS.find(guard => guard.name.startsWith(item.guard))?.name}:`)).toBe(true);
		expect(result.killedBy).toMatch(/Expected|Missing expected|Got unwanted exception/);
	}
	// Then assertion kills, not loader crashes, compiler failures or timeout kills, cover >=20%.
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`))).map(guard => guard.name);
	const survivors = results.filter(result => result.verdict !== "killed");
	console.log("MUTABLE_SUMMARY", JSON.stringify({ seed, results, survivors, equivalent: [], watchers,
		denominator: GUARDS.length + 1, ratio: watchers.length / (GUARDS.length + 1) }));
	expect(survivors).toHaveLength(0);
	expect(watchers.length / (GUARDS.length + 1)).toBeGreaterThanOrEqual(0.2);
}, 240_000);
