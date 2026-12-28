import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerAnchors, enumerateMutants, runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-artifacts.guards.ts";
import { BOUNDARIES } from "../unit/agent-collaboration-artifacts-boundaries.guards.ts";
import { API_GUARDS } from "../unit/agent-collaboration-artifacts-api.guards.ts";
import { MUTATION_REGIONS as API_REGIONS } from "../unit/agent-api.guards.ts";

test("artifact guards kill seeded source changes at the filesystem and grant boundaries", async () => {
	// Given real source replacements and the existing isolated mutation runner.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const core = "src/agent/file-core.ts";
	const artifacts = "src/agent/artifacts.ts";
	console.log("T3_API_REGISTRATION", JSON.stringify({ candidates: enumerateMutants(API_REGIONS).length }));
	const cases = [
		{ id: "hardlink-check", file: core, anchor: "if (!before.isFile()", before: "before.nlink !== 1n", after: "false", guard: "artifact file core refuses linked files", boundary: false },
		{ id: "collision-number", file: core, anchor: "if (ordinal === 1)", before: "ordinal === 1", after: "ordinal <= 2", guard: "sealed bytes survive caller mutation", boundary: false },
		{ id: "exact-file-limit", file: core, anchor: "publish(input: ContentPublication)", offset: 1, before: "> MEDIA_MAX_BYTES", after: ">= MEDIA_MAX_BYTES", guard: "artifact file core enforces ten MiB", boundary: false },
		{ id: "scoped-copy", file: artifacts, anchor: 'if (artifact.storageClass === "scoped_document")', before: 'artifact.storageClass === "scoped_document"', after: "false", guard: "scoped stage waits for authority", boundary: true },
		{ id: "operation-count", file: artifacts, anchor: "if (input.length > 10", before: "input.length > 10", after: "input.length > 11", guard: "result rejects operation limits", boundary: true },
		{ id: "exclusive-publication", file: core, anchor: "if (native().renameExclusive(parent", before: "native().exclusive", after: "0", guard: "sealed bytes survive caller mutation", boundary: false },
		{ id: "symlink-check", file: core, anchor: "const fd = native().openat(parent", before: "flags | constants.O_NOFOLLOW", after: "flags", guard: "artifact file core refuses linked files", boundary: false },
		{ id: "digest-before-seal", file: artifacts, anchor: "if (digest(bytes) !== expected", before: "digest(bytes) !== expected", after: "false", guard: "stage digest mismatch leaves no accepted artifact", boundary: false },
		{ id: "managed-path", file: artifacts, anchor: 'part === ".collaboration"', before: 'part === ".collaboration"', after: "false", guard: "managed path restaging", boundary: true },
		{ id: "name-cap", file: core, anchor: "Buffer.byteLength(name + character)", before: "> 180", after: "> 3", guard: "sealed bytes survive caller mutation", boundary: false },
		{ id: "read-digest", file: artifacts, anchor: "bytes.byteLength !== artifact.bytes", before: "digest(bytes) !== artifact.sha256", after: "false", guard: "tampered sealed bytes", boundary: true },
		{ id: "copy-origin", file: "src/agent/api.ts", anchor: "copies.has(contentIdentity(stat))", before: "copies.has(contentIdentity(stat))", after: "false", guard: "file origin follows copy identity", boundary: false },
	];
	const mutants = cases.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const index = lines.findIndex(line => line.includes(item.anchor)) + (item.offset ?? 0);
		const before = lines[index];
		if (before === undefined || !before.includes(item.before)) throw new TypeError(`mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "boundary-regression", before, after: before.replace(item.before, item.after) } satisfies Mutant;
	});
	// Bug 752: every text above was found; the anchor check of scripts/mutation-select.ts stops here.
	answerAnchors(mutants.length);
	const origin = mutants.at(-1);
	if (!origin) throw new TypeError("origin_mutant_missing");
	const selected = [...mutants.slice(0, 6), origin, ...sampleMutants(mutants.slice(6, -1), seed, 2)];
	console.log(`MUTATION_SEED seed=${seed}`);
	console.log("T3_CREATED", JSON.stringify({ seed, candidates: mutants.length, selected, exclusions: [] }));
	const results: MutantResult[] = [];
	// When each selected source condition changes in its own copied tree.
	for (const mutant of selected) {
		const item = cases.find(candidate => candidate.id === mutant.id);
		if (!item) throw new TypeError("mutation_case_missing");
		const api = item.id === "copy-origin";
		const spec = { module: join(import.meta.dir, api ? "../unit/agent-collaboration-artifacts-api.guards.ts" : item.boundary ? "../unit/agent-collaboration-artifacts-boundaries.guards.ts" : "../unit/agent-collaboration-artifacts.guards.ts"),
			guards: api ? ["API_GUARDS"] : item.boundary ? ["BOUNDARIES"] : ["GUARDS"], only: item.guard, timeoutMs: 20_000 };
		await runControl(mutant, spec);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log("T3_MUTANT", JSON.stringify(result));
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(item.guard)).toBe(true);
	}
	// Then real assertion kills, not compiler errors/timeouts, cover at least 20% of the new cases.
	const watchers = [...GUARDS, ...BOUNDARIES, ...API_GUARDS].filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	const denominator = GUARDS.length + BOUNDARIES.length + API_GUARDS.length + 1;
	console.log("T3_MUTATION", JSON.stringify({ seed, results, survivors: results.filter(result => result.verdict !== "killed"),
		equivalent: [], watchers: watchers.map(guard => guard.name), denominator, ratio: watchers.length / denominator }));
	expect(watchers.length / denominator).toBeGreaterThanOrEqual(0.2);
}, 240_000);
