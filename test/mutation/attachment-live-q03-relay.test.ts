import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-relay.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const payload = JSON.stringify({ model: "claude-opus-5-5", messages: [] });
type Relay = typeof import("../fixtures/attachments/runtime/live-q03-relay.ts");

async function load(relaySource: string, policySource: string): Promise<Relay> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = relaySource.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, relaySource);
	const js = transpiler.transformSync(linked);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

async function guard(module: Relay): Promise<void> {
	let forwards = 0;
	const relay = module.createQ03Relay(async () => { forwards += 1; return new Response("ok"); }, "synthetic");
	const post = (url: string) => fetch(url, { method: "POST", headers: { authorization: ["Bearer", "synthetic"].join(" ") }, body: payload });
	try {
		assert.equal((await post(`${relay.origin}/v1/messages`)).status, 200);
		assert.equal((await post(`${relay.origin}/v1/messages?beta=true`)).status, 200);
		assert.equal((await post(`${relay.origin}/v1/messages?beta=false`)).status, 403);
		assert.equal((await post(`${relay.origin}/v1/other`)).status, 403);
		assert.equal((await post(`${relay.origin}/v1/messages?extra=1`)).status, 403);
		assert.equal((await fetch(`${relay.origin}/v1/messages`)).status, 403);
		assert.equal((await fetch(`${relay.origin}/v1/messages`, {
			method: "POST", headers: { authorization: ["Bearer", "synthetic"].join(" "), "x-api-key": "synthetic" }, body: payload,
		})).status, 403);
		assert.equal((await fetch(`${relay.origin}/v1/messages`, {
			method: "POST", headers: { authorization: ["Bearer", "synthetiX"].join(" ") }, body: payload,
		})).status, 403);
		assert.equal(forwards, 2);
	} finally { relay.close(); }
}

test("Q03 relay rejects seeded mutations to the request route", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-relay.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	await guard(await load(source, policy));
	const operators: readonly MutationOperator[] = [
		{ name: "skip-api-key", pattern: /request\.headers\.has\("x-api-key"\)/g, replace: () => "false" },
	];
	const candidates = enumerateMutants([
		{ file, anchor: "if (url.pathname !==", lines: 1 },
		{ file, anchor: 'if (request.headers.has("x-api-key")', lines: 1 },
		{ file, anchor: "if (authorization.length !==", lines: 2 },
	], operators).filter((mutant) => ["equality-flip", "logical-flip", "negation-removal", "skip-api-key"].includes(mutant.operator));
	const sample = sampleMutants(candidates, seed, 5);
	expect(sample).toHaveLength(5);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { await guard(await load(lines.join("\n"), policy)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_RELAY_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
