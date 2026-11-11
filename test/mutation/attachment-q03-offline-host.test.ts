import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type Q03 = typeof import("../fixtures/attachments/runtime/live-q03.ts");

async function load(source: string): Promise<Q03> {
	const base = new URL("../fixtures/attachments/runtime/live-q03.ts", import.meta.url);
	const linked = source
		.replace(/from "(\.{1,2}\/[^"]+)"/g, (_match, relative: string) =>
			`from ${JSON.stringify(new URL(relative, base).href)}`)
		.replace('new URL("../../../../", import.meta.url)', `new URL("../../../../", ${JSON.stringify(base.href)})`);
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(linked);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

async function guard(module: Q03): Promise<void> {
	await assert.rejects(
		module.runConfiguredQ03({ candidateRoot: "/missing", authPath: "/missing", hostNetworkSandbox: true }),
		(error: unknown) => error instanceof Error && Reflect.get(error, "code") === "invalid_request",
	);
}

test("Q03 experimental host isolation rejects live-call source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03.ts", import.meta.url)).text();
	await guard(await load(source));
	const condition = /options\.hostNetworkSandbox && !options\.offlineTransport/g;
	const operators: readonly MutationOperator[] = [
		{ name: "skip-offline-guard", pattern: condition, replace: () => "false" },
		{ name: "invert-host-check", pattern: condition, replace: () => "!options.hostNetworkSandbox && !options.offlineTransport" },
		{ name: "invert-transport-check", pattern: condition, replace: () => "options.hostNetworkSandbox && !!options.offlineTransport" },
	];
	const candidates = enumerateMutants([{ file, anchor: "export async function runConfiguredQ03", lines: 2 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 2);
	expect(sample).toHaveLength(2);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { await guard(await load(lines.join("\n"))); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_OFFLINE_HOST_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});

test("Q03 detects mutations that remove the unverified live-host block", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03.ts", import.meta.url)).text();
	const liveGuard = async (module: Q03): Promise<void> => {
		await assert.rejects(
			module.runConfiguredQ03({ candidateRoot: "/missing", authPath: "/missing" }),
			(error: unknown) => error instanceof Error && Reflect.get(error, "code") === "host_network_unverified",
		);
	};
	await liveGuard(await load(source));
	const condition = /!options\.offlineTransport(?=\) throw new Q03BoundaryError\("host_network_unverified"\))/g;
	const operators: readonly MutationOperator[] = [
		{ name: "skip-live-host-block", pattern: condition, replace: () => "false" },
		{ name: "invert-live-host-block", pattern: condition, replace: () => "!!options.offlineTransport" },
	];
	const candidates = enumerateMutants([{ file, anchor: "function requireSyntheticTransport", lines: 3 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 1);
	expect(sample).toHaveLength(1);
	const mutant = sample[0];
	if (!mutant) throw new Error("missing_live_host_mutant");
	const lines = source.split("\n");
	expect(lines[mutant.line - 1]).toBe(mutant.before);
	lines[mutant.line - 1] = mutant.after;
	let killed = false;
	try { await liveGuard(await load(lines.join("\n"))); }
	catch (error) {
		if (!(error instanceof AssertionError)) throw error;
		killed = true;
	}
	console.log("Q03_LIVE_HOST_MUTATION", JSON.stringify({
		seed, candidates: candidates.length, sampled: 1, results: [{ id: mutant.id, killed }], excluded: [],
	}));
	expect(killed).toBe(true);
});

test("Q03 detects mutations that let a live run mix in a synthetic transport", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03.ts", import.meta.url)).text();
	const mixGuard = async (module: Q03): Promise<void> => {
		await assert.rejects(
			module.runConfiguredQ03({
				candidateRoot: "/missing", authPath: "/missing", liveTransport: true,
				offlineTransport: async () => new Response(null, { status: 500 }),
			}),
			(error: unknown) => error instanceof Error && Reflect.get(error, "code") === "invalid_request",
		);
	};
	await mixGuard(await load(source));
	const condition = /options\.liveTransport === true && options\.offlineTransport/g;
	const operators: readonly MutationOperator[] = [
		{ name: "skip-mix-guard", pattern: condition, replace: () => "false" },
		{ name: "invert-live-flag", pattern: condition, replace: () => "options.liveTransport !== true && options.offlineTransport" },
		{ name: "invert-offline-flag", pattern: condition, replace: () => "options.liveTransport === true && !options.offlineTransport" },
	];
	const candidates = enumerateMutants([{ file, anchor: "export async function runConfiguredQ03", lines: 3 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 2);
	expect(sample).toHaveLength(2);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { await mixGuard(await load(lines.join("\n"))); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_LIVE_MIX_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
