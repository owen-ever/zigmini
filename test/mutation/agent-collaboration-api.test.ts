import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-api.guards.ts";

const targets = [
	{ file: "src/agent/collaboration-session.ts", anchor: "if (session.nonces.has(nonce))", match: /session\.nonces\.has\(nonce\)/g,
		values: ["false", "session.nonces.size < 0"], guard: "one use nonce rejects" },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (!this.listed(listed, session.lease)", match: /!this\.listed\(listed, session\.lease\)/g,
		values: ["false", "listed === undefined"], guard: "native retirement prevents" },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (this.sessions.get(session.binding.convId)", match: /!session\.lease\.current\(\)/g,
		values: ["false", "session.lease.current === undefined"], guard: "owner steer during evidence" },
	{ file: "src/agent/collaboration-admission.ts", anchor: "!Array.isArray(collaboration.targets)", match: /!collaboration\.targets\.includes\(recipient\)/g,
		values: ["false", "collaboration.targets.length < 0"], guard: "directed target revocation" },
	{ file: "src/agent/collaboration.ts", anchor: "if (!record(value) || Object.keys", match: /Object\.keys\(value\)\.some\(key => !allowed\.includes\(key\)\)/g,
		values: ["false", "Object.keys(value).length < 0"], guard: "wire rejects parent" },
	{ file: "src/agent/collaboration.ts", anchor: "if (request.requesterConv !== conv", match: /request\.requesterConv !== conv && request\.targetConv !== conv/g,
		values: ["false", 'conv === ""'], guard: "existing foreign participant" },
	{ file: "src/agent/collaboration-session.ts", anchor: "anchored = message.clientInputId", match: /native\.inputEntryId === entry\.id/g,
		values: ["true", "entry.id.length > 0"], guard: "native consumed receipt must match" },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (prior && collaborationRecord(prior.data)", match: /prior\.data\.payloadSha !== payloadSha/g,
		values: ["false", "payloadSha.length === 0"], guard: "logical operation cannot change" },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (wire &&", match: /wire\.data\.logicalCallId !== logical/g,
		values: ["false", "logical.length === 0"], guard: "native wire key cannot map" },
	{ file: "src/agent/collaboration.ts", anchor: "? await artifacts.readReviewed<Shown>({ ...args, readOperationId: call.operationId }", match: /readOperationId: call\.operationId/g,
		values: ["readOperationId: crypto.randomUUID()", 'readOperationId: `fresh-${crypto.randomUUID()}`'], guard: "raw retry keeps" },
] as const;

test("API source mutations are killed by boundary assertions", async () => {
	// Given: a fresh seed and two concrete source mutations at each guarded boundary.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `api-${index}-${variant}`, pattern: target.match, replace: () => value })))
			.filter(m => m.operator.startsWith("api-"));
		expect(candidates.length).toBe(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const results: unknown[] = [], root = mkdtempSync(join(tmpdir(), "api-mutants-"));
	try {
		// When: each isolated source copy receives a real mutation; control runs the same guard first.
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy); cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-api.test.ts", "-t", guard], {
					env: { ...process.env, API_MUTATION_SOURCE: src, TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 15000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after; writeFileSync(file, lines.join("\n"));
			const observed = await run();
			const killed = observed.exit === 1 && /error: expect\(/.test(observed.output) && observed.signal === null;
			results.push({ ...mutant, control: control.exit, killed,
				output: observed.output.replaceAll(root, "<mutation-root>").replaceAll(new URL("../..", import.meta.url).pathname, "<checkout>/") });
			expect(killed, observed.output).toBe(true);
		}
		// Then: only assertion failures count; compiler, timeout and import failures do not.
		// Count twelve native HTTP/input/file/role/lifecycle scenarios plus this mutation case conservatively.
		expect(selected.length / (GUARDS.length + 13)).toBeGreaterThanOrEqual(0.2);
		console.log("API_MUTATION_JSON", JSON.stringify({ seed, created: results.length, killed: results.length, survivors: 0, watchers: selected.length, newCases: GUARDS.length + 13, results }));
	} finally {
		console.log("API_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		console.log("API_MUTATION_ROOT_TO_TRASH", root);
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 180000);
