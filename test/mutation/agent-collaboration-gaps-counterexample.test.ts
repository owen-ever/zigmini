import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";

// Mutation watcher of the T12-QF real-engine counterexample: each run picks, with a fresh seed, one of two source changes
// per invariant the counterexample relies on, and the contract must fail on a behavior assertion for every one of them.
const CONTRACT = "test/contract/agent-collaboration-gaps-counterexample.contract.test.ts";
const GUARD = "T12-QF early B result";
const targets = [
	{ file: "src/store.ts", anchor: "if (!parent || (!agentRequestTerminal(parent.state) && parent.state !== \"cancel_requested\")) this.newAgentActivation(completed, \"reply\", message.seq);",
		pattern: /if \(!parent \|\| /g, values: ["if (parent || ", "if (!parent && "] },
	{ file: "src/hub.ts", anchor: "blocker.kind === \"main_turn\" || (!forced && (blocker.kind === \"dialog\"",
		pattern: /blocker\.kind === "main_turn" \|\| /g, values: ["false || ", "blocker.kind === \"dialog\" || "] },
	{ file: "src/store.ts", anchor: "if (activation.state === \"consumed\") return activation;",
		pattern: /activation\.state === "consumed"\) return activation;/g, values: ["false) return activation;", "activation.state === \"acknowledged\") return activation;"] },
] as const;

test("source mutation guards reject regressions the T12-QF counterexample watches", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `t12-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("t12-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return mutant;
	});
	const checkout = new URL("../..", import.meta.url).pathname;
	const root = mkdtempSync(join(tmpdir(), "t12-mutants-")), results: unknown[] = [];
	const copy = (name: string) => {
		const dir = join(root, name);
		mkdirSync(dir);
		for (const part of ["src", "host", "assets", "scripts", "test", "package.json", "bunfig.toml"]) cpSync(join(checkout, part), join(dir, part), { recursive: true });
		symlinkSync(join(checkout, "node_modules"), join(dir, "node_modules"));
		return dir;
	};
	const run = async (dir: string) => {
		const child = Bun.spawn([process.execPath, "test", CONTRACT, "-t", GUARD], { cwd: dir, env: process.env, stdout: "pipe", stderr: "pipe", timeout: 200000 });
		const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		return { exit, output: stdout + stderr, signal: child.signalCode };
	};
	const clean = (text: string) => text.replaceAll(root, "<mutation-root>").replaceAll(checkout, "<checkout>/");
	try {
		// Given: the unmutated copy passes the watched contract, so the copy itself is valid.
		const control = await run(copy("control"));
		expect(control.exit, clean(control.output)).toBe(0);
		expect(control.output).toContain(`(pass) ${GUARD}`);
		// When: each isolated copy receives its selected production source mutation; the copies run side by side within the file limit.
		const observations = await Promise.all(selected.map(mutant => {
			const dir = copy(mutant.operator), file = join(dir, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(file, lines.join("\n"));
			return run(dir);
		}));
		for (const [index, mutant] of selected.entries()) {
			const observed = observations[index]!;
			// Then: only the watched contract failing on a behavior assertion or an unmet state wait counts as a kill.
			const killed = observed.exit === 1 && observed.signal === null && observed.output.includes(`(fail) ${GUARD}`) &&
				/error: expect\(|error: timeout waiting for /.test(observed.output) && !/SyntaxError|Cannot find module|is not defined/.test(observed.output);
			results.push({ id: mutant.id, line: mutant.line, after: mutant.after.trim(), killed });
			console.log("T12_MUTATION_CASE", JSON.stringify({ file: mutant.file, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), killed,
				output: killed ? undefined : clean(observed.output).slice(-4000) }));
			expect(killed, clean(observed.output).slice(-4000)).toBe(true);
		}
		console.log("T12_MUTATION_RESULT", JSON.stringify({ seed, controls: 1, mutants: selected.length, kills: results.length, survivors: 0 }));
	} finally {
		console.log("T12_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 900000);
