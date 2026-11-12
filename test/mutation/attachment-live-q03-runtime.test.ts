import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-runtime.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type Runtime = typeof import("../fixtures/attachments/runtime/live-q03-runtime.ts");

async function load(source: string, policySource: string): Promise<Runtime> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

function guard(module: Runtime): void {
	let calls = 0;
	const prototype = {
		stream(_model: unknown) { calls += 1; return "stream"; },
		streamSimple(_model: unknown) { calls += 1; return "simple"; },
	};
	const binding = module.installQ03ModelGuard(prototype);
	try {
		const approved = { provider: "anthropic-subscription", id: "claude-opus-5-5" };
		assert.doesNotThrow(() => assert.equal(prototype.stream(approved), "stream"));
		assert.doesNotThrow(() => assert.equal(prototype.streamSimple(approved), "simple"));
		for (const model of [
			null,
			Object.assign([], approved),
			{ provider: "openai", id: "claude-opus-5-5" },
			{ provider: "anthropic-subscription", id: "other" },
		]) {
			assert.throws(() => prototype.stream(model), { code: "invalid_request" });
			assert.throws(() => prototype.streamSimple(model), { code: "invalid_request" });
		}
		assert.equal(calls, 2);
	} finally { binding.restore(); }
}

test("Q03 native model guard detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-runtime.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([{ file, anchor: "if (model === null", lines: 2 }])
		.filter((mutant) => ["equality-flip", "logical-flip"].includes(mutant.operator));
	const sample = sampleMutants(candidates, seed, 6);
	expect(sample).toHaveLength(6);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { guard(await load(lines.join("\n"), policy)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_RUNTIME_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
