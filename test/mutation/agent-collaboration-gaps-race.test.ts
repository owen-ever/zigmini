import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-gaps-race.guards.ts";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const variant = (from: string, to: string, guard: string) => ({ pattern: new RegExp(escape(from), "g"), to, guard });
const Q08 = "Q-08 race reply-first", STEER = "Q-11 late cancel after an owner steer", TREE = "Q-11 cancel receipt reports the state",
	CLAIM = "Q-11 queued claim wins over a cancel", Q19 = "Q-19 missing, failed, unknown and cancel_requested",
	ROOT_FIRST = "Q-08 race root-first", QUEUED_CANCEL = "Q-11 queued cancel wins", ACTIVE_CANCEL = "Q-11 active cancel wins", ACTIVE_RESULT = "Q-11 active result commit wins";
const targets = [
	{ file: "src/store.ts", anchor: "AND id<>? AND state IN ('attempted','acknowledged','consumed','unknown') AND quiesced=0\").get(binding.convId, activation.id))", variants: [
		variant("quiesced=0\").get(binding.convId", "quiesced=1\").get(binding.convId", Q08),
		variant("AND id<>? AND state IN ('attempted'", "AND id=? AND state IN ('attempted'", ROOT_FIRST)] },
	{ file: "src/store.ts", anchor: "const targetConv = direction === \"reply\" ? request.requesterConv : request.targetConv;", variants: [
		variant("direction === \"reply\" ?", "direction !== \"reply\" ?", Q08),
		variant("? request.requesterConv :", "? request.targetConv :", Q08)] },
	{ file: "src/store.ts", anchor: ".filter(id => id !== request.id);", variants: [
		variant("id !== request.id", "id === request.id", TREE),
		variant("id !== request.id", "id !== \"\"", TREE)] },
	{ file: "src/store.ts", anchor: "if (current.activationId !== null && binding.activationId === null && binding.ownerInputRevision > current.ownerInputRevision) {", variants: [
		variant("binding.ownerInputRevision > current", "binding.ownerInputRevision < current", STEER),
		variant("binding.activationId === null &&", "binding.activationId !== null &&", STEER)] },
	{ file: "web/collaboration.js", anchor: "if (state === \"completed\") return \"ok\";", variants: [
		variant("state === \"completed\"", "isTerminal(state)", Q19),
		variant("state === \"completed\"", "state !== null", Q19)] },
	{ file: "src/store.ts", anchor: "\"SELECT data FROM agent_activations WHERE state IN ('attempted','acknowledged') AND quiesced=0\"", variants: [
		variant("('attempted','acknowledged')", "('attempted','acknowledged','unknown')", Q19),
		variant("('attempted','acknowledged')", "('attempted','acknowledged','consumed')", Q19)] },
	{ file: "src/store.ts", anchor: "if (request.revision !== input.expectedRevision || agentRequestTerminal(request.state)) throw", variants: [
		variant("agentRequestTerminal(request.state)) throw", "(agentRequestTerminal(request.state) && request.state !== \"interrupted\")) throw", STEER),
		variant("request.revision !== input.expectedRevision ||", "false ||", CLAIM)] },
	{ file: "src/store.ts", anchor: "if (request.state === \"cancel_requested\") {", variants: [
		variant("request.state === \"cancel_requested\"", "false", ACTIVE_CANCEL),
		variant("request.state === \"cancel_requested\"", "request.state === \"cancelled\"", ACTIVE_CANCEL)] },
	{ file: "src/store.ts", anchor: "if (request.state !== \"result_preparing\" || request.resultId !== null) return none;", variants: [
		variant("request.state !== \"result_preparing\"", "request.state === \"result_preparing\"", ACTIVE_RESULT),
		variant("request.resultId !== null", "request.resultId === null", ACTIVE_RESULT)] },
	{ file: "src/store.ts", anchor: "this.closeQueuedAgentInputs(child.id);", variants: [
		variant("this.closeQueuedAgentInputs(child.id);", "void 0;", QUEUED_CANCEL),
		variant("this.closeQueuedAgentInputs(child.id);", "this.closeQueuedAgentInputs(child.parentId ?? \"\");", QUEUED_CANCEL)] },
] as const;
const COPY = ["src", "web", "host", "scripts", "assets", "package.json"];
const ROOT = new URL("../..", import.meta.url).pathname;

test("source mutation guards reject collaboration race and long-wait regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.variants.map((v, n) => ({ name: `gaps-${index}-${n}`, pattern: v.pattern, replace: () => v.to })))
			.filter(mutant => mutant.operator.startsWith(`gaps-${index}-`));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.variants[Number(mutant.operator.split("-")[2])]!.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "gaps-race-mutants-")), results: { id: string; guard: string; killed: boolean }[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator);
			mkdirSync(copy);
			for (const path of COPY) cpSync(join(ROOT, path), join(copy, path), { recursive: true });
			symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-gaps-race.test.ts", "-t", guard], {
					cwd: ROOT, env: { ...process.env, GAPS_RACE_MUTATION_SOURCE: join(copy, "src"), GAPS_RACE_MUTATION_WEB: join(copy, "web"), TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 60000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			expect(control.output).toContain("1 pass");
			// When: an isolated copy receives the selected production source mutation.
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(file, lines.join("\n"));
			const observed = await run();
			// Then: only the watcher's behavior failure counts, never a load error or a timeout.
			const killed = observed.exit === 1 && observed.signal === null && /\(fail\) /.test(observed.output) && /\berror: /.test(observed.output) &&
				!/SyntaxError|Cannot find module|Unexpected token|timed out/.test(observed.output);
			results.push({ id: mutant.id, guard, killed });
			console.log("GAPS_RACE_MUTATION_CASE", JSON.stringify({ ...mutant, guard, control: control.exit, killed,
				failure: observed.output.split("\n").filter(line => /^error: |^\(fail\)/.test(line)).slice(0, 4)
					.map(line => line.replaceAll(root, "<mutation-root>").replaceAll(ROOT, "<checkout>/")) }));
			expect(killed, observed.output).toBe(true);
		}
		const watchers = new Set(selected.map(item => item.guard)).size;
		expect(watchers / GUARDS.length).toBeGreaterThanOrEqual(0.2);
		console.log("GAPS_RACE_MUTATION_RESULT", JSON.stringify({ seed, mutants: results.length, kills: results.filter(r => r.killed).length,
			survivors: results.filter(r => !r.killed).length, watchers, unitCases: GUARDS.length }));
	} finally {
		console.log("GAPS_RACE_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 900000);
