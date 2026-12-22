import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { QUESTION_GUARDS } from "../unit/agent-collaboration-questions.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const targets = [
	{ anchor: '(activation.direction === "owner_answer" && request.state === "waiting_owner")',
		pattern: /\(activation\.direction === "owner_answer" && request\.state === "waiting_owner"\)/g,
		values: ["false", '(activation.direction === "reply")'], guard: "resumes the asking request once" },
	{ anchor: "(d.status='submitted' AND COALESCE(d.command_id,'') NOT LIKE 'collaboration:%')",
		pattern: /NOT LIKE 'collaboration:%'/g, values: ["LIKE 'collaboration:%'", "NOT LIKE 'collaboration-answer:%'"], guard: "resumes the asking request once" },
	{ anchor: 'if (activation.direction === "owner_answer") this.deliverCollaborationAnswer(activation.id);',
		pattern: /activation\.direction === "owner_answer"/g, values: ["false", 'activation.direction === "request"'], guard: "resumes the asking request once" },
	{ anchor: "} else if (!control && linked) {", pattern: /!control && linked/g,
		values: ["false", "!control && !linked"], guard: "resumes the asking request once" },
	// Bug 454: a request keeps waiting for the owner exactly as long as one of its owner answers is still queued.
	{ anchor: 'const answerQueued = this.agentActivations(request.id).some(row => row.direction === "owner_answer" && row.state === "queued");',
		pattern: /row\.direction === "owner_answer" && row\.state === "queued"/g,
		values: ["false", 'row.direction === "owner_answer" && row.state === "consumed"'], guard: "late consumption evidence" },
	{ anchor: 'const state = answerQueued ? "waiting_owner" : "running";', pattern: /answerQueued \? "waiting_owner" : "running"/g,
		values: ['"running"', '"waiting_owner"'], guard: "two answered questions both reach the request" },
	// Dropping a dependent the owner conversation does not already cover: only a tree whose first queued input is elsewhere sees it.
	{ file: "src/decisions.ts", anchor: "const convs = new Set([decision.ownerConv, ...this.store.agentDecisionDependents(id)]);",
		pattern: /\.\.\.this\.store\.agentDecisionDependents\(id\)/g,
		values: ["...this.store.agentDecisionDependents(id).slice(1)", "...this.store.agentDecisionDependents(id).filter(conv => conv === decision.ownerConv)"],
		guard: "wakes the asking conversation and every other conversation" },
] as const;

test("source mutation guards reject owner-question regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "file" in target ? target.file : "src/store.ts", anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `questions-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("questions-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "questions-mutants-")), results: unknown[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy);
			cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../host/omo-bridge", import.meta.url), join(copy, "host/omo-bridge"), { recursive: true });
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-questions.test.ts", "-t", guard], {
					env: { ...process.env, QUESTIONS_MUTATION_SOURCE: src, TMPDIR: copy }, stdout: "pipe", stderr: "pipe", timeout: 15000,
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
			console.log("QUESTIONS_MUTATION_CASE", JSON.stringify({ ...mutant, control: control.exit, killed,
				output: observed.output.replaceAll(root, "<mutation-root>").replaceAll(new URL("../..", import.meta.url).pathname, "<checkout>/") }));
			// Then: only a behavior assertion kill counts, never compile/import/timeout failure.
			expect(killed, observed.output).toBe(true);
		}
		expect(selected.length / QUESTION_GUARDS.length).toBeGreaterThanOrEqual(0.2);
		console.log("QUESTIONS_MUTATION_RESULT", JSON.stringify({ seed, controls: results.length, kills: results.length, survivors: 0,
			watchers: selected.length, newCases: QUESTION_GUARDS.length }));
	} finally {
		console.log("QUESTIONS_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		removeOwnedTemp(root);
	}
}, 240000);
