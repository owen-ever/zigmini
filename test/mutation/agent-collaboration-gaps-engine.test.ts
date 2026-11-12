import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";

const CONTRACT = "test/contract/agent-collaboration-gaps-engine.contract.test.ts";
const NEW_CASES = 7;
const targets = [
	{ file: "src/agent/collaboration-session.ts", anchor: 'if (error instanceof OmoCommandError && error.code === "version_conflict")',
		pattern: /error\.code === "version_conflict"/g, values: ["false", 'error.code === "binding_conflict"'], guard: "Q-13 a definition reload" },
	{ file: "src/store.ts", anchor: "if (origin && origin.definitionSha !== binding.definitionSha)",
		pattern: /origin\.definitionSha !== binding\.definitionSha/g, values: ["false", "origin.definitionSha === binding.definitionSha"], guard: "Q-13 a cold restore" },
	{ file: "host/omo-bridge/agent-collaboration-files.ts", anchor: 'if (!output && (kind !== "read" ||',
		pattern: /kind !== "read" \|\| /g, values: ['kind === "edit" || ', "false || "], guard: "Q-16 collaboration writes" },
	{ file: "src/decisions.ts", anchor: "const convs = new Set([decision.ownerConv, ...this.store.agentDecisionDependents(id)]);",
		pattern: /, \.\.\.this\.store\.agentDecisionDependents\(id\)/g, values: ["", ", ...this.store.agentDecisionDependents(id).slice(0, 1)"],
		// .slice(1) only drops Q-07's first dependent, the asking conversation itself; test/mutation/agent-collaboration-questions.test.ts watches it.
		guard: "Q-07 a child request under an open owner question" },
	{ file: "src/store.ts", anchor: "WHERE d.id<>? AND (d.status IN ('pending','needs_review')",
		pattern: /d\.status IN \('pending','needs_review'\)/g, values: ["d.status IN ('needs_review')", "d.status IN ('expired','needs_review')"],
		guard: "Q-07 a child request under an open owner question" },
	{ file: "src/agent/collaboration.ts", anchor: "if (call.binding.activationId !== null) {",
		pattern: /call\.binding\.activationId !== null/g, values: ["false", "call.binding.activationId === null"], guard: "Q-01 a peer's first call" },
] as const;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("source mutation guards reject engine gap regressions in the real engine contracts", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `gaps-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("gaps-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const checkout = new URL("../..", import.meta.url).pathname;
	const root = mkdtempSync(join(tmpdir(), "gaps-mutants-")), results: unknown[] = [];
	const copy = (name: string) => {
		const dir = join(root, name);
		mkdirSync(dir);
		for (const part of ["src", "host", "assets", "scripts", "test", "package.json", "bunfig.toml"]) cpSync(join(checkout, part), join(dir, part), { recursive: true });
		symlinkSync(join(checkout, "node_modules"), join(dir, "node_modules"));
		return dir;
	};
	const run = async (dir: string, pattern: string) => {
		const child = Bun.spawn([process.execPath, "test", CONTRACT, "-t", pattern], { cwd: dir, env: process.env, stdout: "pipe", stderr: "pipe", timeout: 200000 });
		const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		return { exit, output: stdout + stderr, signal: child.signalCode };
	};
	const clean = (text: string) => text.replaceAll(root, "<mutation-root>").replaceAll(checkout, "<checkout>/");
	try {
		// Given: the unmutated copy passes every watched contract, so the copy itself is valid.
		const guards = [...new Set(selected.map(item => item.guard))];
		const control = await run(copy("control"), guards.map(escape).join("|"));
		expect(control.exit, clean(control.output)).toBe(0);
		for (const guard of guards) expect(control.output).toContain(`(pass) ${guard}`);
		for (const { mutant, guard } of selected) {
			// When: an isolated copy receives the selected production source mutation.
			const dir = copy(mutant.operator), file = join(dir, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(file, lines.join("\n"));
			const observed = await run(dir, escape(guard));
			// Then: only the watched contract failing on a behavior assertion or an unmet state wait counts as a kill.
			const killed = observed.exit === 1 && observed.signal === null && observed.output.includes(`(fail) ${guard}`) &&
				/error: expect\(|error: timeout waiting for /.test(observed.output) && !/SyntaxError|Cannot find module|is not defined/.test(observed.output);
			results.push({ id: mutant.id, line: mutant.line, after: mutant.after.trim(), killed });
			console.log("GAPS_MUTATION_CASE", JSON.stringify({ file: mutant.file, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), guard, killed,
				output: killed ? undefined : clean(observed.output).slice(-4000) }));
			expect(killed, clean(observed.output).slice(-4000)).toBe(true);
		}
		const watchers = new Set(selected.map(item => item.guard)).size;
		expect(watchers / NEW_CASES).toBeGreaterThanOrEqual(0.2);
		console.log("GAPS_MUTATION_RESULT", JSON.stringify({ seed, controls: 1, mutants: selected.length, kills: results.length, survivors: 0, watchers, newCases: NEW_CASES }));
	} finally {
		console.log("GAPS_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 290000);
