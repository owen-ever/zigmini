import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-transport.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type Transport = typeof import("../fixtures/attachments/runtime/live-q03-transport.ts");
const event = (model: string) => `data: ${JSON.stringify({ type: "message_start", message: { model } })}\n\n`;

async function load(source: string, policySource: string): Promise<Transport> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

async function guard(module: Transport): Promise<void> {
	let target = "";
	let redirect: RequestRedirect | undefined;
	const body = event("claude-opus-5-5");
	const transport = module.createQ03Transport(async (url, init) => {
		target = url;
		redirect = init.redirect;
		return new Response(body);
	});
	const request = (search = "") => new Request(`http://127.0.0.1/local${search}`, { method: "POST", body: "{}" });
	const response = await transport.send(request());
	assert.equal(await response.text(), body);
	assert.equal(target, "https://api.anthropic.com/v1/messages");
	assert.equal(redirect, "error");
	assert.deepEqual(await transport.finish(), ["claude-opus-5-5"]);
	const beta = module.createQ03Transport(async (url) => { target = url; return new Response(body); });
	await (await beta.send(request("?beta=true"))).text();
	assert.equal(target, "https://api.anthropic.com/v1/messages?beta=true");
	assert.deepEqual(await beta.finish(), ["claude-opus-5-5"]);
	await assert.rejects(transport.send(request("?other=1")));
	const wrong = module.createQ03Transport(async () => new Response(event("other")));
	await (await wrong.send(request())).text();
	await assert.rejects(wrong.finish());
	const failure = module.createQ03Transport(async () => new Response("unavailable", { status: 429 }));
	await (await failure.send(request())).text();
	await assert.rejects(failure.finish());
}

const operators: readonly MutationOperator[] = [
	{ name: "skip-model-check", pattern: /!MODEL\.test\(model\)/g, replace: () => "false" },
	{ name: "skip-observation", pattern: /if \(models\.length === 0\) throw new Q03BoundaryError\("invalid_request"\);/g, replace: () => "void models;" },
	{ name: "follow-redirect", pattern: /redirect: "error"/g, replace: () => 'redirect: "follow"' },
	{ name: "wrong-upstream", pattern: new RegExp("`https://api[.]anthropic[.]com/v1/messages\\$\\{search\\}`", "g"), replace: () => "`https://example.test/v1/messages${search}`" },
	{ name: "skip-query-check", pattern: /search !== "" && search !== "\?beta=true"/g, replace: () => "false" },
	{ name: "drop-beta-query", pattern: /\$\{search\}/g, replace: () => "" },
];

test("Q03 transport detects seeded provider-evidence mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-transport.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	await guard(await load(source, policy));
	const candidates = enumerateMutants([
		{ file, anchor: "async function observe" },
		{ file, anchor: "export function createQ03Transport" },
	], operators).filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 3);
	expect(sample).toHaveLength(3);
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
	console.log("Q03_TRANSPORT_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
