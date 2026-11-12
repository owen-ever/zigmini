import { test, expect } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, RELATIONAL_FLIP, sampleMutants, type Mutant } from "../fixtures/mutation.ts";

type Policy = typeof import("../fixtures/attachments/runtime/live-q03-policy.ts");
const file = "test/fixtures/attachments/runtime/live-q03-policy.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const request = { provider: "anthropic-subscription", model: "claude-opus-5-5", method: "POST", path: "/v1/messages" };
const answer = {
	fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
	mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"],
	rotated: ["BLUE ORCHID SEVEN"],
};

async function load(source: string): Promise<Policy> {
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(source);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function boundaryGuard(policy: Policy): void {
	const budget = new policy.Q03Budget();
	for (const changed of [
		{ provider: "anthropic" }, { model: "claude-sonnet-5-5" }, { method: "GET" }, { path: "/v1/other" },
	]) assert.throws(() => budget.admit({ ...request, ...changed }), policy.Q03BoundaryError);
	assert.equal(budget.used, 0);
	for (let index = 0; index < 3; index++) budget.admit(request);
	assert.throws(() => budget.admit(request), policy.Q03BoundaryError);
	assert.equal(budget.used, 3);
}

function answerGuard(policy: Policy): void {
	assert.equal(policy.validQ03Answer(answer), true);
	assert.doesNotThrow(() => assert.equal(policy.validQ03Answer(null), false));
	assert.equal(policy.validQ03Answer(Object.assign([], answer)), false);
	assert.equal(policy.validQ03Answer({ ...answer, rotated: [] }), false);
	assert.equal(policy.validQ03Answer({ ...answer, rotated: ["OTHER"] }), false);
	assert.equal(policy.validQ03Answer({ ...answer, mixed: ["NATIVE HEADER 829"] }), false);
	assert.equal(policy.validQ03Answer({ ...answer, fourPage: ["NATIVE ORCHID 742"] }), false);
	assert.equal(policy.validQ03Answer({ ...answer, extra: [] }), false);
}

async function surveil(label: string, source: string, candidates: Mutant[], guard: (policy: Policy) => void): Promise<void> {
	const sample = sampleMutants(candidates, seed, Math.min(6, candidates.length));
	expect(sample.length).toBeGreaterThan(0);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const changed = await load(lines.join("\n"));
		let killed = false;
		try { guard(changed); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log(label, JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
}

test("Q03 request boundary detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	boundaryGuard(await load(source));
	const candidates = enumerateMutants([
		{ file, anchor: 'if (Reflect.get(value, "provider")', lines: 2 },
		{ file, anchor: "if (this.admitted >= MAX_REQUESTS)", lines: 1 },
	], [RELATIONAL_FLIP]).filter((mutant) => ["equality-flip", "logical-flip", "relational-flip"].includes(mutant.operator));
	await surveil("Q03_BOUNDARY_MUTATION", source, candidates, boundaryGuard);
});

test("Q03 semantic answer check detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	answerGuard(await load(source));
	const candidates = enumerateMutants([
		{ file, anchor: "export function validQ03Answer", lines: 7 },
	]).filter((mutant) => ["equality-flip", "logical-flip"].includes(mutant.operator));
	await surveil("Q03_ANSWER_MUTATION", source, candidates, answerGuard);
});
