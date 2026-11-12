import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { RESULT_GUARDS } from "../unit/agent-collaboration-results.guards.ts";

const targets = [
	{ anchor: 'if ((request.state !== "running" && request.state !== "result_preparing") || this.agentRequestBlocked(request.id) ||', pattern: /request\.state !== "running" &&/g,
		values: ['request.state === "running" &&', 'request.state !== "interrupted" &&'], guard: "settles without a result" },
	{ anchor: 'state: "interrupted", revision: request.revision + 1, cancelReason: "result_missing"', pattern: /cancelReason: "result_missing"/g,
		values: ["cancelReason: null", 'cancelReason: "cancelled"'], guard: "settles without a result" },
	{ anchor: "if (prior.toolCallId !== input.toolCallId || collaborationDigest(", pattern: /collaborationDigest\(\{ \.\.\.prior, expectedRevision: 0 \}\) !== collaborationDigest\(\{ \.\.\.input, expectedRevision: 0 \}\)/g,
		values: ["false", "prior.text.length < 0"], guard: "repeated submission" },
	{ anchor: 'if (request.state !== "result_preparing" || request.resultId !== null) return none;', pattern: /request\.state !== "result_preparing" \|\| request\.resultId !== null/g,
		values: ["false", "request.resultId !== null && false"], guard: "commits only after its activation settles" },
] as const;

test("source mutation guards reject result-commit regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "src/store.ts", anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `results-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("results-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "results-mutants-")), results: unknown[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy);
			cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../host/omo-bridge", import.meta.url), join(copy, "host/omo-bridge"), { recursive: true });
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-results.test.ts", "-t", guard], {
					env: { ...process.env, RESULTS_MUTATION_SOURCE: src, TMPDIR: copy }, stdout: "pipe", stderr: "pipe", timeout: 15000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			// When: an isolated copy receives the selected production source mutation.
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(file, lines.join("\n"));
			const observed = await run();
			const killed = observed.exit === 1 && /error: expect\(/.test(observed.output) && observed.signal === null;
			results.push({ id: mutant.id, control: control.exit, killed });
			console.log("RESULTS_MUTATION_CASE", JSON.stringify({ ...mutant, control: control.exit, killed,
				output: observed.output.replaceAll(root, "<mutation-root>").replaceAll(new URL("../..", import.meta.url).pathname, "<checkout>/") }));
			// Then: only a behavior assertion kill counts, never compile/import/timeout failure.
			expect(killed, observed.output).toBe(true);
		}
		expect(selected.length / RESULT_GUARDS.length).toBeGreaterThanOrEqual(0.2);
		console.log("RESULTS_MUTATION_RESULT", JSON.stringify({ seed, controls: results.length, kills: results.length, survivors: 0,
			watchers: selected.length, newCases: RESULT_GUARDS.length }));
	} finally {
		console.log("RESULTS_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 240000);
