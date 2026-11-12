import { afterAll, expect, test } from "bun:test";
import { AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type Mutant } from "../fixtures/mutation.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { GUARDS, loadSource, MUTATION_REGIONS } from "../unit/attachment-compose.guards.ts";
import { MACHINE_GUARDS, MACHINE_REGIONS, restoreDom } from "../unit/attachment-compose.machine.ts";

afterAll(restoreDom);
type Module = Awaited<ReturnType<typeof loadSource>>;
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);

async function surveil(label: string, guards: readonly Guard<Module>[], mutants: Mutant[], source: string, candidates: number, maxMutants: number, maxSeconds: number) {
	const results = [];
	// When: seeded operators change actual conditions of the browser source, not the fixture inputs.
	for (const mutant of mutants) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const changed = await loadSource(lines.join("\n"));
		const killedBy = [];
		for (const guard of guards) {
			try { await guard.run(changed); }
			catch (e) { if (!(e instanceof AssertionError)) throw e; killedBy.push(guard.name); }
		}
		results.push({ mutant, killedBy, survived: killedBy.length === 0 });
	}
	// Then: every mutant is killed by a behavioral assertion, not by import/type failure.
	console.log(label, JSON.stringify({ seed, candidates, control: "passed", results, excluded: [], maxMutants, maxSeconds }));
	expect(results.filter(r => r.survived)).toEqual([]);
}

test("attachment compose watchers kill seeded actual browser-source mutations", async () => {
	// Given: real source, seven behavioral watchers, and a new bounded reproducible seed.
	const source = await Bun.file(new URL("../../web/attachments.js", import.meta.url)).text();
	const control = await loadSource(source);
	for (const guard of GUARDS) await guard.run(control);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter(m => m.operator === "equality-flip");
	const mutants = sampleMutants(candidates, seed, 4);
	expect(mutants).toHaveLength(4);
	await surveil("ATTACHMENT_COMPOSE_MUTATION", GUARDS, mutants, source, candidates.length, 4, 20);
}, 20_000);

test("attachment host-file state machine watchers kill seeded actual browser-source mutations", async () => {
	// Given: real source, the state-machine watchers of plan item 7, and the same seed over every default operator.
	const source = await Bun.file(new URL("../../web/attachments.js", import.meta.url)).text();
	const control = await loadSource(source);
	for (const guard of MACHINE_GUARDS) await guard.run(control);
	const candidates = enumerateMutants(MACHINE_REGIONS);
	const mutants = sampleMutants(candidates, seed, 8);
	expect(mutants).toHaveLength(8);
	await surveil("ATTACHMENT_MACHINE_MUTATION", MACHINE_GUARDS, mutants, source, candidates.length, 8, 120);
}, 120_000);
