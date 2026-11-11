// Scratch evidence for verify-t7 F2: runs EVERY candidate mutant of MACHINE_REGIONS against MACHINE_GUARDS (not sampled).
// Not a product test and not part of any test command; it proves no seed can draw a surviving mutant.
import { afterAll, expect, test } from "bun:test";
import { AssertionError } from "node:assert";
import { enumerateMutants } from "../../../../../../test/fixtures/mutation.ts";
import { loadSource } from "../../../../../../test/unit/attachment-compose.guards.ts";
import { MACHINE_GUARDS, MACHINE_REGIONS, restoreDom } from "../../../../../../test/unit/attachment-compose.machine.ts";

afterAll(restoreDom);

test("every state-machine candidate mutant is killed", async () => {
	const source = await Bun.file(new URL("../../../../../../web/attachments.js", import.meta.url)).text();
	const control = await loadSource(source);
	for (const guard of MACHINE_GUARDS) await guard.run(control);
	const candidates = enumerateMutants(MACHINE_REGIONS);
	const results = [];
	for (const mutant of candidates) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const changed = await loadSource(lines.join("\n"));
		const killedBy = [];
		for (const guard of MACHINE_GUARDS) {
			try { await guard.run(changed); }
			catch (e) { if (!(e instanceof AssertionError)) throw e; killedBy.push(guard.name); }
		}
		results.push({ id: mutant.id, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), killedBy, survived: killedBy.length === 0 });
		console.log(`MUTANT_DONE ${results.length}/${candidates.length} L${mutant.line} ${mutant.operator} killedBy=${killedBy.length}`);
	}
	console.log("ATTACHMENT_MACHINE_MUTATION_ALL", JSON.stringify({ candidates: candidates.length, byOperator: Object.fromEntries(candidates.map(c => c.operator).reduce((m, o) => m.set(o, (m.get(o) ?? 0) + 1), new Map())), results }));
	expect(results.filter(r => r.survived)).toEqual([]);
}, 280_000);
