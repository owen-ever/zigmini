import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireTargets } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/attachment-candidate.guards.ts";

const SOURCE = join(import.meta.dir, "../fixtures/attachments/engine/candidate-paths.ts");
const EVIDENCE = join(import.meta.dir, "../../.omo/evidence/bug304-a96ee2a1");

const SPECS = [
	{ before: "env.ATTACHMENT_ENGINE_ROOT || undefined", after: ["undefined", "env.ATTACHMENT_ENGINE_CACHE || undefined"] },
	{ before: "env.ATTACHMENT_ENGINE_CACHE || join(temp, \"zgw-attachment-engine\")",
		after: ["join(temp, \"zgw-attachment-engine\")", "env.ATTACHMENT_ENGINE_CACHE || temp"] },
	{ before: "engineRoot: override ?? join(candidateRoot, \"omo\", \"5.1.51-zgw.4\")",
		after: ["engineRoot: join(candidateRoot, \"omo\", \"5.1.51-zgw.4\")", "engineRoot: override ?? join(candidateRoot, \"omo\", \"5.1.51\")"] },
	{ before: "if (!done()) throw error;", after: ["if (done()) throw error;", "throw error;", ""] },
	{ before: "\t\treturn await step();\n\t}\n}", after: ["\t\treturn undefined as T;\n\t}\n}"] },
	{ before: "\ttry {\n\t\treturn await step();", after: ["\ttry {\n\t\tawait step();\n\t\treturn await step();"] },
	// Bug 323: the cache completeness check.
	{ before: "\"omo.js\")) && exists(sdkExecutable(engine, platform, arch))",
		after: ["\"omo.js\")) || exists(sdkExecutable(engine, platform, arch))", "\"omo.js\"))", "\"omo.js\")) && !exists(sdkExecutable(engine, platform, arch))"] },
	{ before: "`claude-agent-sdk-${platform}-${arch}`, \"claude\"", after: ["\"claude-agent-sdk\", \"claude\"", "`claude-agent-sdk-${platform}-${arch}`"] },
];

// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
requireTargets(SPECS.map(({ before }) => ({ file: SOURCE, before })));

test("bug 304 candidate location: seeded actual-code mutants are killed", async () => {
	const seed = process.env.ATTACHMENT_CANDIDATE_MUTATION_SEED === undefined
		? randomBytes(4).readUInt32LE() : Number(process.env.ATTACHMENT_CANDIDATE_MUTATION_SEED);
	if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("invalid_mutation_seed");
	let state = seed;
	const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
	const source = readFileSync(SOURCE, "utf8");
	const root = mkdtempSync(join(tmpdir(), "bug304-mutants-"));
	console.log("BUG304_MUTATION_SEED", seed);
	const results: { index: number; before: string; after: string; killed: boolean; by: string | null }[] = [];
	const prepared = SPECS.map((spec, index) => {
		const after = spec.after[next() % spec.after.length];
		if (after === undefined) throw new Error(`mutation_change_missing:${index}`);
		const path = join(root, `mutant-${index}.ts`);
		writeFileSync(path, source.replace(spec.before, after));
		return { index, spec, after, path };
	});
	// Write every mutant before the first import: Bun caches the directory listing on first resolution.
	for (const { index, spec, after, path } of prepared) {
		const module = await import(path);
		let by: string | null = null;
		for (const guard of GUARDS) {
			try { await guard.run(module); }
			catch (error) { if (!(error instanceof Error)) throw error; by = guard.name; break; }
		}
		results.push({ index, before: spec.before, after, killed: by !== null, by });
	}
	const survivors = results.filter(result => !result.killed);
	const report = { seed, at: new Date().toISOString(), source: "test/fixtures/attachments/engine/candidate-paths.ts",
		mutants: results.length, survivors: survivors.length, equivalents: [], results };
	console.log("BUG304_MUTATIONS", JSON.stringify(report));
	mkdirSync(EVIDENCE, { recursive: true });
	writeFileSync(join(EVIDENCE, `mutation-seed${seed}.json`), `${JSON.stringify(report, null, 2)}\n`);
	expect(survivors).toEqual([]);
});
