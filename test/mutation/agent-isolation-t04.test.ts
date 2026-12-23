import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t04.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards drive the registered native file tools, the agent file store and the owner API against a mutated copy of
// src/ and host/omo-bridge/; a surviving mutant fails the run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t04.guards.ts"), copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-bridge/agent-control.ts#statement-deletion#0#if (!read) throw new Error(\"native_read_definition_missing\");":
		"createReadOnlyTools of the native SDK always returns its read tool (the negation mutant of this line is killed because read is found), so the branch only names an impossible state; without it the same call still rejects, with a TypeError instead.",
	"host/omo-bridge/agent-control.ts#statement-deletion#0#return false;":
		"scanCopy's seen() then returns undefined instead of false; its only caller tests the result with `if (seen(parts)) return;`, where undefined and false take the same branch.",
	"host/omo-bridge/agent-control.ts#statement-deletion#0#return undefined;":
		"The last statement of startScan; an arrow function that ends without a return statement also returns undefined.",
	"host/omo-bridge/agent-control.ts#boolean-flip#1#rmSync(copy, { recursive: true, force: true });":
		"force only changes what happens when the path is missing; `copy` was created by mkdtempSync in the same call and nothing else removes it before this line.",
	"host/omo-bridge/agent-control.ts#boolean-flip#1#rmSync(scan.copy, { recursive: true, force: true });":
		"force only changes what happens when the path is missing; endScan deletes the map entry before removing the copy, so each copy is removed exactly once, and only endScan removes it.",
	"src/agent/file-core.ts#statement-deletion#0#if (fresh < 0) throw new AgentContentError(\"unsafe_path\", 400, errno());":
		"openat(fd, \".\") on the folder descriptor directory() just opened and checked cannot fail short of descriptor exhaustion, which no test (and no guard) can cause without breaking the runner itself.",
	"src/agent/file-core.ts#statement-deletion#0#if (code !== 0) throw new AgentContentError(\"list_failed\", 503, code);":
		"readdir(3) fails only with EBADF on an invalid stream or on an I/O error of the device; the stream comes from a successful fdopendir and no test can inject a device error, so the branch is unreachable in a run.",
	"src/agent/file-core.ts#statement-deletion#0#if (!(error instanceof AgentContentError)) throw error;":
		"In list() the guarded call is this.open, which throws only AgentContentError (component() and the openat failure both throw it), so the rethrow of any other error is unreachable.",
};

test("agent isolation todo 4 guards kill a seeded sample of code mutants of the knowledge file identity boundary", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 12));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t04_mutation_sample_empty");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t04-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 4: host/omo-bridge/agent-control.ts knowledge file I/O, apply_patch targets, MEMORY bootstrap and the grep/find/glob/ls descriptor copy; src/agent/file-core.ts move and list; src/agent/files.ts read, save and clone copy; src/agent/api.ts download, delete and restore",
		seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
