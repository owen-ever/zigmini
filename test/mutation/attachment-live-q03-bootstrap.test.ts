import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-bootstrap.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const origin = "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001";
const now = 2_000_000;
const sandboxSpawn = () => "sandboxed";
const credential = {
	type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
	expires: 4_102_444_800_000,
	accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 900_001 }],
};
type Bootstrap = typeof import("../fixtures/attachments/runtime/live-q03-bootstrap.ts");

async function load(source: string, policySource: string, authSource: string, sdkSource: string): Promise<Bootstrap> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const url = (text: string) => `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(text)).toString("base64")}`;
	const policy = url(policySource);
	const auth = url(authSource.replace('"./live-q03-policy.ts"', JSON.stringify(policy)));
	const sdk = url(sdkSource.replace('"./live-q03-policy.ts"', JSON.stringify(policy)));
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy))
		.replace('"./live-q03-auth.ts"', JSON.stringify(auth))
		.replace('"./live-q03-sdk.ts"', JSON.stringify(sdk));
	assert.notEqual(linked, source);
	return import(url(linked));
}

async function guard(module: Bootstrap): Promise<void> {
	const memory: { getStoragePath(): string | undefined } = { getStoragePath: () => undefined };
	const originalCreate = (): { getStoragePath(): string | undefined } => ({ getStoragePath: () => "file" });
	const auth = { create: originalCreate, inMemory: (_data: unknown) => memory };
	let lane: (() => unknown) | undefined;
	let refresher: (() => Promise<never>) | undefined;
	let query: ((input: { prompt: unknown; options: Readonly<Record<string, unknown>> }) => unknown) | undefined;
	let createServer: ((options: unknown) => unknown) | undefined;
	const binding = module.installQ03Bindings(auth, {
		overrideAuthLaneBoundary: (value) => { lane = value.createStore; refresher = value.refresher; },
		resetAuthLaneBoundary: () => { lane = undefined; refresher = undefined; },
	}, {
		getSdkBoundary: () => ({ query: (input: unknown) => input, createSdkMcpServer: (options: unknown) => options }),
		overrideSdkBoundary: (value) => { query = value.query; createServer = value.createSdkMcpServer; },
		resetSdkBoundary: () => { query = undefined; createServer = undefined; },
	}, credential, origin, now, sandboxSpawn);
	try {
		assert.equal(auth.create(), memory);
		assert.equal(lane?.(), memory);
		assert.equal(typeof refresher, "function");
		if (!refresher) throw new Error("q03_refresher_missing");
		await assert.rejects(refresher(), (error: unknown) =>
			error !== null && typeof error === "object" && Reflect.get(error, "code") === "credential_unavailable");
		assert.equal(typeof query, "function");
		assert.throws(() => query?.({ prompt: "", options: { model: "other" } }));
		assert.deepEqual(createServer?.({ name: "custom-tools", tools: [{ name: "other" }, { name: "zgw_attachment_read" }] }),
			{ name: "custom-tools", tools: [{ name: "zgw_attachment_read" }] });
	} finally { binding.restore(); }
	assert.equal(auth.create, originalCreate);
	assert.equal(lane, undefined);
	assert.equal(query, undefined);
	assert.equal(createServer, undefined);
}

const operators: readonly MutationOperator[] = [
	{ name: "skip-auth-binding", pattern: /auth\.create = \(\) => memory;/g, replace: () => "void memory;" },
	{ name: "wrong-lane-store", pattern: /createStore: \(\) => memory,/g, replace: () => 'createStore: () => ({ getStoragePath: () => "file" }),' },
	{ name: "skip-refresh-denial", pattern: /refresher: async \(\) => \{ throw new Q03BoundaryError\("credential_unavailable"\); \},/g, replace: () => "refresher: async () => undefined," },
	{ name: "skip-sdk-binding", pattern: /query: restricted,/g, replace: () => "query: original.query," },
	{ name: "skip-server-restriction", pattern: /restrictQ03McpServer\(original\.createSdkMcpServer, options\)/g, replace: () => "original.createSdkMcpServer(options)" },
	{ name: "skip-query-restriction", pattern: /restrictQ03Sdk\(\(input\) => original\.query\(input\), origin, sandboxSpawn, observe\)/g, replace: () => "(input) => original.query(input)" },
];

test("Q03 bootstrap detects seeded source mutations", async () => {
	const directory = "../fixtures/attachments/runtime/";
	const source = await Bun.file(new URL(`${directory}live-q03-bootstrap.ts`, import.meta.url)).text();
	const policy = await Bun.file(new URL(`${directory}live-q03-policy.ts`, import.meta.url)).text();
	const auth = await Bun.file(new URL(`${directory}live-q03-auth.ts`, import.meta.url)).text();
	const sdk = await Bun.file(new URL(`${directory}live-q03-sdk.ts`, import.meta.url)).text();
	await guard(await load(source, policy, auth, sdk));
	const candidates = enumerateMutants([{ file, anchor: "export function installQ03Bindings" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 3);
	expect(sample).toHaveLength(3);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { await guard(await load(lines.join("\n"), policy, auth, sdk)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_BOOTSTRAP_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
