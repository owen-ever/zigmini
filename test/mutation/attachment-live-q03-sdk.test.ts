import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, RELATIONAL_FLIP, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-sdk.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const suffix = "/00000000-0000-4000-8000-000000000001";
const origin = `http://127.0.0.1:43210${suffix}`;
const sandboxSpawn = () => "sandboxed";
type Sdk = typeof import("../fixtures/attachments/runtime/live-q03-sdk.ts");

async function load(sdkSource: string, policySource: string): Promise<Sdk> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = sdkSource.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, sdkSource);
	const js = transpiler.transformSync(linked);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Sdk): void {
	assert.doesNotThrow(() => module.restrictQ03Sdk(() => {}, `http://127.0.0.1:1${suffix}`, sandboxSpawn));
	for (const invalid of [
		`https://127.0.0.1:1234${suffix}`,
		`http://other.test:1234${suffix}`,
		`http://127.0.0.1:0${suffix}`,
		`http://u@127.0.0.1:1234${suffix}`,
		`http://:p@127.0.0.1:1234${suffix}`,
		`http://127.0.0.1:1234${suffix}?extra=1`,
		`http://127.0.0.1:1234${suffix}#extra`,
		"http://127.0.0.1:1234/not-a-uuid",
	]) assert.throws(() => module.restrictQ03Sdk(() => {}, invalid, sandboxSpawn));
	let starts = 0;
	const wrapped = module.restrictQ03Sdk(() => { starts += 1; }, origin, sandboxSpawn);
	assert.throws(() => wrapped({ prompt: "", options: { model: "wrong" } }));
	assert.equal(starts, 0);
}

test("Q03 SDK origin boundary detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-sdk.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([
		{ file, anchor: 'if (url.protocol !== "http:"', lines: 3 },
	], [RELATIONAL_FLIP]).filter((mutant) => ["equality-flip", "logical-flip", "relational-flip", "negation-removal"].includes(mutant.operator));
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
	console.log("Q03_SDK_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});

test("Q03 SDK built-in tool restriction detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-sdk.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	const check = (module: Sdk) => {
		const wrapped = module.restrictQ03Sdk((input) => input, origin, sandboxSpawn);
		const result = wrapped({ prompt: "", options: { model: "claude-opus-5-5", tools: ["Bash"], env: { ENABLE_TOOL_SEARCH: "true", CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "0" } } });
		assert.deepEqual(result.options.tools, []);
		assert.equal(Reflect.get(result.options.env ?? {}, "ENABLE_TOOL_SEARCH"), "false");
		assert.equal(Reflect.get(result.options.env ?? {}, "CLAUDE_CODE_DISABLE_TERMINAL_TITLE"), "1");
	};
	check(await load(source, policy));
	const operators: readonly MutationOperator[] = [
		{ name: "allow-builtin", pattern: /tools: \[\],/g, replace: () => 'tools: ["Bash"],' },
		{ name: "enable-tool-search", pattern: /ENABLE_TOOL_SEARCH: "false"/g, replace: () => 'ENABLE_TOOL_SEARCH: "true"' },
		{ name: "enable-terminal-title", pattern: /CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1"/g, replace: () => 'CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "0"' },
	];
	const candidates = enumerateMutants([{ file, anchor: "export function restrictQ03Sdk" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 3);
	expect(sample).toHaveLength(3);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { check(await load(lines.join("\n"), policy)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_SDK_TOOLS_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});

test("Q03 SDK custom tool restriction detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-sdk.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	const check = (module: Sdk) => {
		const attachment = { name: "zgw_attachment_read" };
		const other = { name: "zgw_work_report" };
		const create = (options: unknown) => options;
		assert.deepEqual(module.restrictQ03McpServer(create, { name: "custom-tools", tools: [other, attachment] }),
			{ name: "custom-tools", tools: [attachment] });
		assert.throws(() => module.restrictQ03McpServer(create, { name: "custom-tools", tools: [other] }));
		assert.throws(() => module.restrictQ03McpServer(create, { name: "custom-tools", tools: [attachment, attachment] }));
	};
	check(await load(source, policy));
	const operators: readonly MutationOperator[] = [
		{ name: "select-other-tool", pattern: /Reflect\.get\(tool, "name"\) === "zgw_attachment_read"/g,
			replace: () => 'Reflect.get(tool, "name") !== "zgw_attachment_read"' },
		{ name: "skip-unique-tool", pattern: /allowed\.length !== 1/g, replace: () => "false" },
		{ name: "bypass-tool-filter", pattern: /tools: allowed/g, replace: () => "tools: tools" },
	];
	const candidates = enumerateMutants([{ file, anchor: "export function restrictQ03McpServer" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 3);
	expect(sample).toHaveLength(3);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { check(await load(lines.join("\n"), policy)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_SDK_CUSTOM_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
