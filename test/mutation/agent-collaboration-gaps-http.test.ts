import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-gaps-http.guards.ts";

const targets = [
	{ file: "src/agent/api.ts", anchor: "this.files.save(id, value);", match: /this\.files\.save\(id, value\)/g,
		values: ["this.files.parse(value)", "this.files.save(this.files.create(value), value)"], guard: "Q-12 HTTP rename" },
	{ file: "src/agent/api.ts", anchor: "return this.changed(cloned);", match: /this\.changed\(cloned\)/g,
		values: ["this.changed(id)", "this.changed(cloned === id ? cloned : id)"], guard: "Q-12 HTTP clone" },
	{ file: "src/agent/api.ts", anchor: "throw new AgentApiError(409, \"agent_collaboration_busy\")", match: /this\.store\.agentCollaborationBusy\(this\.conversation\(id\)\.id\)/g,
		values: ["false", "this.store.agentCollaborationBusy(id)"], guard: "Q-12 HTTP delete" },
	{ file: "src/agent/api.ts", anchor: "this.store.advanceAgentLifecycle(id, this.store.ensureAgentLifecycle(id));", match: /this\.store\.advanceAgentLifecycle\(id, this\.store\.ensureAgentLifecycle\(id\)\)/g,
		values: ["this.store.ensureAgentLifecycle(id)", "void id"], guard: "Q-12 HTTP restore" },
	{ file: "src/hub.ts", anchor: "const current = () => this.omoStatus === \"ready\"", match: /const current = \(\) => /g,
		values: ["const current = () => true || ", "const current = () => rt.rotating || !rt.rotating || "], guard: "Q-12 a late frame" },
	{ file: "src/store.ts", anchor: "if (!grant.revoked || this.agentReaders(grant.grantId).length > 0) throw new CollaborationStoreError(\"artifact_busy\");", match: /!grant\.revoked/g,
		values: ["false", "grant.revoked === null"], guard: "Q-20 cleanup of a snapshot" },
	{ file: "src/agent/collaboration.ts", anchor: "if (artifact?.state === \"trashed\") return Response.json({ error: \"artifact_revoked\" }", match: /artifact\?\.state === "trashed"/g,
		values: ["false", "artifact?.state === \"committed\""], guard: "Q-20 after release" },
	{ file: "src/agent/api.ts", anchor: "if (grant.revoked || artifact.state === \"trashed\") throw new AgentApiError(410", match: /grant\.revoked \|\| artifact\.state === "trashed"/g,
		values: ["false", "grant.revoked && artifact.state === \"committed\""], guard: "Q-20 after release" },
	{ file: "src/agent/collaboration.ts", anchor: "return Response.json(receipt, { status: before.has(receipt.requestId)", match: /before\.has\(receipt\.requestId\) \? 200 : 202/g,
		values: ["202", "before.size < 0 ? 200 : 202"], guard: "Q-20 re-sending the old submission" },
	{ file: "src/agent/api.ts", anchor: "origin: copies.has(contentIdentity(stat))", match: /copies\.has\(contentIdentity\(stat\)\)/g,
		values: ["false", "!copies.has(contentIdentity(stat))"], guard: "Q-20 the source copy" },
] as const;

test("Q-12/Q-20 HTTP source mutations are killed by the gap assertions", async () => {
	// Given: a fresh seed (or ZGW_MUTATION_SEED to repeat a run) and one of two concrete mutations at each guarded line.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `gaps-http-${index}-${variant}`, pattern: target.match, replace: () => value })))
			.filter(m => m.operator.startsWith("gaps-http-"));
		expect(candidates.length).toBe(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const results: unknown[] = [], root = mkdtempSync(join(tmpdir(), "gaps-http-mutants-"));
	const checkout = new URL("../..", import.meta.url).pathname;
	try {
		// When: each isolated source copy receives a real mutation; the same guard first passes on the unmutated copy.
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy); cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-gaps-http.test.ts", "-t", guard], {
					env: { ...process.env, GAPS_HTTP_MUTATION_SOURCE: src, TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 30000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			expect(control.output).toMatch(/[1-9]\d* pass/);
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after; writeFileSync(file, lines.join("\n"));
			const observed = await run();
			const killed = observed.exit === 1 && /error: expect\(/.test(observed.output) && observed.signal === null;
			results.push({ id: mutant.id, file: mutant.file, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), guard, killed,
				output: killed ? undefined : observed.output.replaceAll(root, "<mutation-root>").replaceAll(checkout, "<checkout>/") });
			expect(killed, observed.output).toBe(true);
		}
		// Then: only assertion failures count; compiler, timeout and import failures do not. New cases: the guards plus this one.
		expect(selected.length / (GUARDS.length + 1)).toBeGreaterThanOrEqual(0.2);
		console.log("GAPS_HTTP_MUTATION_JSON", JSON.stringify({ seed, created: results.length, killed: results.length, survivors: 0, watchers: selected.length, newCases: GUARDS.length + 1, results }));
	} finally {
		console.log("GAPS_HTTP_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 290000);
