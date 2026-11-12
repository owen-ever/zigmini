import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-env.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type Environment = typeof import("../fixtures/attachments/runtime/live-q03-env.ts");

async function load(source: string): Promise<Environment> {
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(source);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Environment): void {
	const env = {
		PATH: "/synthetic/bin", USER: "synthetic", LOGNAME: "synthetic", SHELL: "/bin/sh",
		TMPDIR: "/synthetic/tmp", LANG: "en_US.UTF-8",
		OPENAI_API_KEY: "synthetic-private", ANTHROPIC_API_KEY: "synthetic-private",
		CLAUDE_CODE_OAUTH_TOKEN: "synthetic-private", HTTP_PROXY: "synthetic-private",
		NODE_OPTIONS: "synthetic-private", HOME: "/synthetic/home",
	};
	assert.deepEqual(module.isolatedQ03Environment(env), {
		PATH: env.PATH, USER: env.USER, LOGNAME: env.LOGNAME, SHELL: env.SHELL, TMPDIR: env.TMPDIR, LANG: env.LANG,
	});
	assert.deepEqual(module.isolatedQ03Environment({ PATH: env.PATH, USER: undefined }), { PATH: env.PATH });
}

async function surveil(label: string, names: readonly string[]): Promise<void> {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-env.ts", import.meta.url)).text();
	guard(await load(source));
	const operators: MutationOperator[] = names.map((name) => ({
		name: `allow-${name}`, pattern: /"PATH", "USER"/g, replace: () => `"${name}", "PATH", "USER"`,
	}));
	const candidates = enumerateMutants([{ file, anchor: "export function isolatedQ03Environment" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 2);
	expect(sample).toHaveLength(2);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { guard(await load(lines.join("\n"))); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log(label, JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
}

test("Q03 environment detects seeded credential inheritance mutations", async () => {
	await surveil("Q03_ENV_CREDENTIAL_MUTATION", ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]);
});

test("Q03 environment detects seeded host-control inheritance mutations", async () => {
	await surveil("Q03_ENV_HOST_MUTATION", ["HTTP_PROXY", "NODE_OPTIONS", "HOME"]);
});
