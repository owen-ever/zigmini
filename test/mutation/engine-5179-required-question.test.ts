import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { enumerateMutants, sampleMutants, type Mutant, type MutationOperator } from "../fixtures/mutation.ts";

const root = join(import.meta.dir, "../..");
const file = "host/omo-check/patches/omo-5.1.79-required-question-safe-point.patch";
const patch = readFileSync(join(root, file), "utf8");
const prefix = "@code-yeongyu/senpi/dist/";
const candidate = join(omoUnderTest(), "../../..");
const stock = join(candidate, "../5.1.79/node_modules");
const installed = join(candidate, "node_modules", prefix);
const modules = [
	"core/turn-deadline.js", "core/extensions/builtin/ask-user/registry.js", "core/session-activity.js",
	"core/lifecycle-wait-items.js", "modes/rpc/session-drain.js", "modes/rpc/handoff-activity.js", "modes/rpc/session-path-key.js",
];
const operators: MutationOperator[] = [
	{ name: "expire-through-question", pattern: /kind === "inactivity" && hasPendingRequiredQuestion/g, replace: () => 'false && hasPendingRequiredQuestion' },
	{ name: "do-not-restore-lease", pattern: /requiredListeners\.get\(sessionId\)\?\.\(\);/g, replace: () => "void 0;" },
	{ name: "admit-other-tools", pattern: /\[\.\.\.calls\]\.every\(\(id\) => required\.has\(id\)\)/g, replace: () => "true" },
	{ name: "ignore-session-work", pattern: /\|\| snapshot\.hasSessionWork/g, replace: () => "|| false" },
	{ name: "reject-all-question-waits", pattern: /return "question";/g, replace: () => 'return "busy";' },
];
const regions = [
	{ anchor: "+const requiredListeners", lines: 33 },
	{ anchor: '+        if (kind === "inactivity" && hasPendingRequiredQuestion', lines: 1 },
	{ anchor: "+        if (!snapshot.isStreaming", lines: 10 },
].map((region) => ({ file, ...region }));
const candidates = enumerateMutants(regions, operators).filter((m) =>
	m.before.startsWith("+") && operators.some((operator) => operator.name === m.operator));
const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
const sample = sampleMutants(candidates, seed, 5);
const results: { id: string; before: string; after: string; killed: boolean; failedTests: string[] }[] = [];

async function run(mutant?: Mutant) {
	const diff = patch.split("\n");
	if (mutant) diff[mutant.line - 1] = mutant.after;
	const exercised = diff.join("\n").split(/(?=^--- a\/)/m).filter((section) =>
		modules.some((name) => section.startsWith(`--- a/${prefix}${name}\n`))).join("");
	const patched = applyPatch(exercised, (path) => readFileSync(join(stock, path), "utf8"));
	const dir = mkdtempSync(join(tmpdir(), "zgw-511-mutant-"));
	try {
		for (const name of modules) {
			const target = join(dir, name);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, patched.get(prefix + name) ?? readFileSync(join(installed, name), "utf8"));
		}
		const child = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "15", process.execPath, "test",
			"test/unit/engine-5179-required-question.test.ts"], {
			cwd: root, env: { ...process.env, ZGW_QUESTION_GUARD_DIST: dir }, stdout: "ignore", stderr: "pipe",
		});
		const [exit, errors] = await Promise.all([child.exited, new Response(child.stderr).text()]);
		const failedTests = errors.split("\n").filter((line) => line.startsWith("(fail)")).map((line) => line.replace(/ \[[^\]]+\]$/, ""));
		if (exit !== 0 && (failedTests.length === 0 || !errors.includes("error: expect(")))
			throw new Error(`mutation runner did not reach an assertion (exit ${exit}): ${errors}`);
		return { exit, failedTests };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

beforeAll(async () => {
	expect(sample).toHaveLength(5);
	expect((await run()).exit).toBe(0);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
});

for (const mutant of sample) test(`kills ${mutant.operator} at patch line ${mutant.line}`, async () => {
	const { exit, failedTests } = await run(mutant);
	const result = { id: mutant.id, before: mutant.before, after: mutant.after, killed: exit !== 0, failedTests };
	results.push(result);
	console.log(`MUTANT ${JSON.stringify(result)}`);
	expect(result.killed).toBe(true);
});

afterAll(() => {
	const survivors = results.filter(({ killed }) => !killed);
	const summary = { seed, candidates: candidates.map(({ id }) => id), results, survivors };
	console.log(`MUTATION_RESULT ${JSON.stringify(summary)}`);
	const evidence = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (evidence) writeFileSync(join(evidence, `required-question-seed${seed}.json`), `${JSON.stringify(summary, null, 2)}\n`);
});
