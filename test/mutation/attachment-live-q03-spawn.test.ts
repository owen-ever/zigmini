import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { realpathSync } from "node:fs";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-spawn.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const root = realpathSync(process.cwd());
const protectedHome = realpathSync("/tmp");
const binary = realpathSync(process.execPath);
const relay = "http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001";
const signal = new AbortController().signal;
const input = { command: binary, args: ["--version"], cwd: root,
	env: { HOME: root, ANTHROPIC_BASE_URL: relay, ATTACHMENT_Q03_INTERNAL: "synthetic" }, signal };
type Spawner = typeof import("../fixtures/attachments/runtime/live-q03-spawn.ts");

async function load(source: string, policySource: string): Promise<Spawner> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

function guard(module: Spawner): void {
	const calls: { command: string; args: string[]; env: Record<string, string | undefined> }[] = [];
	const wrapped = module.createQ03Spawner(binary, root, relay, protectedHome, (command, args, options) => {
		calls.push({ command, args, env: options.env });
		return "ok";
	});
	assert.equal(wrapped(input), "ok");
	assert.equal(calls[0]?.command, "/usr/bin/sandbox-exec");
	assert.match(calls[0]?.args[1] ?? "", /remote ip "localhost:43210"/);
	const profile = calls[0]?.args[1] ?? "";
	assert.match(profile, /\(deny file-read\*\)\(allow file-read\* \(literal "\/"\)\)/);
	assert.ok(profile.includes(`(deny file-read* (subpath ${JSON.stringify(protectedHome)}))`));
	assert.equal(Object.hasOwn(calls[0]?.env ?? {}, "ATTACHMENT_Q03_INTERNAL"), false);
	assert.equal(calls[0]?.env.TMPDIR, root);
	assert.equal(calls[0]?.env.CLAUDE_CODE_TMPDIR, root);
	assert.equal(calls[0]?.env.CLAUDE_TMPDIR, root);
	for (const changed of [
		{ command: "/usr/bin/true" }, { cwd: "/" }, { env: { HOME: "/", ANTHROPIC_BASE_URL: relay } },
		{ env: { HOME: root, ANTHROPIC_BASE_URL: "https://example.test" } },
	]) assert.throws(() => wrapped({ ...input, ...changed }));
	assert.throws(() => module.createQ03Spawner(binary, root, relay, root, () => {}));
	assert.equal(calls.length, 1);
}

const operators: readonly MutationOperator[] = [
	{ name: "skip-binary-check", pattern: /canonical\(command\) !== binary/g, replace: () => "false" },
	{ name: "skip-cwd-check", pattern: /!withinRoot\(cwd\)/g, replace: () => "false" },
	{ name: "skip-home-check", pattern: /!withinRoot\(env\.HOME\)/g, replace: () => "false" },
	{ name: "skip-relay-check", pattern: /env\.ANTHROPIC_BASE_URL !== relay/g, replace: () => "false" },
	{ name: "skip-sandbox", pattern: /"\/usr\/bin\/sandbox-exec"/g, replace: () => "binary" },
	{ name: "allow-all-loopback", pattern: /localhost:\$\{port\}/g, replace: () => "localhost:*" },
	{ name: "skip-home-read-denial", pattern: /deny file-read\*/g, replace: () => "allow file-read*" },
	{ name: "keep-internal-env", pattern: /if \(key\.startsWith\("ATTACHMENT_Q03_"\)\) delete env\[key\];/g, replace: () => "" },
	{ name: "allow-overlap", pattern: /root === home \|\| root\.startsWith\(`\$\{home\}\$\{sep\}`\) \|\| home\.startsWith\(`\$\{root\}\$\{sep\}`\)/g, replace: () => "false" },
	{ name: "skip-temp-dir", pattern: /env\.TMPDIR = root/g, replace: () => 'env.TMPDIR = "/"' },
	{ name: "skip-claude-temp-dir", pattern: /env\.CLAUDE_CODE_TMPDIR = root/g, replace: () => 'env.CLAUDE_CODE_TMPDIR = "/"' },
	{ name: "skip-claude-alias-dir", pattern: /env\.CLAUDE_TMPDIR = root/g, replace: () => 'env.CLAUDE_TMPDIR = "/"' },
];

test("Q03 child spawner detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-spawn.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([{ file, anchor: "export function createQ03Spawner" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 4);
	expect(sample).toHaveLength(4);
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
	console.log("Q03_SPAWN_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
