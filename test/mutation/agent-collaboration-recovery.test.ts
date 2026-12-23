import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { RECOVERY_GUARDS } from "../unit/agent-collaboration-recovery.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const targets = [
	{ anchor: "WHERE state IN ('attempted','acknowledged') AND state NOT IN ('queued','rejected') AND quiesced=0", pattern: /state IN \('attempted','acknowledged'\) AND/g,
		values: ["state IN ('acknowledged') AND", "state IN ('attempted','acknowledged','consumed') AND"], guard: "T9 " },
	{ anchor: 'this.writeAgentRequest({ ...request, state: "unresolved_delivery", revision: request.revision + 1 }, request.revision);', pattern: /state: "unresolved_delivery"/g,
		values: ['state: "interrupted"', 'state: "waiting_peer"'], guard: "never replayed" },
	{ anchor: "SELECT 1 FROM agent_requests WHERE requester_conv=?1 AND state IN ${AGENT_REQUEST_OPEN_SQL}", pattern: /state IN \$\{AGENT_REQUEST_OPEN_SQL\}/g,
		values: ["state NOT IN ('completed','failed','interrupted','version_conflict')", "state IN ${AGENT_REQUEST_FINAL_SQL}"], guard: "delete is refused" },
	// The same check for the conversation that was asked: the lookup has one line for each side.
	{ anchor: "SELECT 1 FROM agent_requests WHERE target_conv=?1 AND state IN ${AGENT_REQUEST_OPEN_SQL}", pattern: /state IN \$\{AGENT_REQUEST_OPEN_SQL\}/g,
		values: ["state NOT IN ('completed','failed','interrupted','version_conflict')", "state IN ${AGENT_REQUEST_FINAL_SQL}"], guard: "delete is refused" },
] as const;

test("source mutation guards reject delivery-recovery regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "src/store.ts", anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `recovery-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("recovery-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "recovery-mutants-")), results: unknown[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy);
			cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../host/omo-bridge", import.meta.url), join(copy, "host/omo-bridge"), { recursive: true });
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-recovery.test.ts", "-t", guard], {
					env: { ...process.env, RECOVERY_MUTATION_SOURCE: src, TMPDIR: copy }, stdout: "pipe", stderr: "pipe", timeout: 15000,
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
			console.log("RECOVERY_MUTATION_CASE", JSON.stringify({ ...mutant, control: control.exit, killed,
				output: observed.output.replaceAll(root, "<mutation-root>").replaceAll(new URL("../..", import.meta.url).pathname, "<checkout>/") }));
			// Then: only a behavior assertion kill counts, never compile/import/timeout failure.
			expect(killed, observed.output).toBe(true);
		}
		expect(selected.length / RECOVERY_GUARDS.length).toBeGreaterThanOrEqual(0.2);
		console.log("RECOVERY_MUTATION_RESULT", JSON.stringify({ seed, controls: results.length, kills: results.length, survivors: 0,
			watchers: selected.length, newCases: RECOVERY_GUARDS.length }));
	} finally {
		console.log("RECOVERY_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		removeOwnedTemp(root);
	}
}, 240000);
