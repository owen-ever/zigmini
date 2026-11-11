import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-admission.guards.ts";
import { RESERVATION_GUARDS } from "../fixtures/agent-collaboration-admission-reservations.ts";

const targets = [
	{ anchor: '?? sources.find((source) => source.origin !== undefined)', pattern: /source\.origin !== undefined/g,
		values: ['source.origin === "work_update"', "false"], guard: "authored source remains" },
	{ anchor: "ORDER BY json_extract(data,'$.inputSeq'),id", pattern: /ORDER BY json_extract\(data,'\$\.inputSeq'\),id/g,
		values: ["ORDER BY json_extract(data,'$.inputSeq') DESC,id", "ORDER BY -json_extract(data,'$.inputSeq'),id"], guard: "FIFO rejects" },
	{ anchor: "if (!isDeepStrictEqual(this.agentBinding(binding.convId), input.previousBinding))", pattern: /!isDeepStrictEqual\(this\.agentBinding\(binding\.convId\), input\.previousBinding\)/g,
		values: ["false", "binding.inputId.length === 0"], guard: "binding CAS rejects" },
	{ anchor: "source.native_identity && stored?.entryId", pattern: /source\.native_identity && stored\?\.entryId !== native\.entry\.entryId/g,
		values: ["false", "native.entry.entryId.length === 0"], guard: "consumption requires the actual" },
	{ anchor: 'this.writeAgentRequest({ ...request, state: "interrupted"', pattern: /state: "interrupted"/g,
		values: ['state: "running"', 'state: "waiting_peer"'], guard: "owner replacement interrupts" },
	{ anchor: "if (!gate.permissionOutcome ||", pattern: /!isDeepStrictEqual\(gate\.permissionOutcome\(this\.db, outcome\.decisionId\), outcome\)/g,
		values: ["false", "outcome.continuationId.length === 0"], guard: "permission outcome rejects every" },
	{ anchor: "? data.input_id === clientInputId : data.wire_message === text", pattern: /data\.input_id === clientInputId/g,
		values: ["true", "data.input_id.length > 0"], guard: "authored source remains" },
	{ anchor: 'if (typeof input !== "string" && (!isDeepStrictEqual(fresh, input.fresh)', pattern: /!isDeepStrictEqual\(fresh, input\.fresh\)/g,
		values: ["false", "fresh.inputId.length === 0"], guard: "artifact admission rejects an unapproved" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: 'if (saved.state !== "reserved") return', pattern: /saved\.state !== "reserved"/g,
		values: ["false", 'saved.state === "reserved"'], guard: "R1 armed but unconsumed" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "record(entry.message) && entry.message.clientInputId", pattern: /entry\.message\.clientInputId === identity\.inputId/g,
		values: ["false", "entry.message.clientInputId === undefined"], guard: "R1 persisted input" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "if (!saved || !isDeepStrictEqual(saved.identity, identity)", pattern: /!isDeepStrictEqual\(saved\.identity, identity\)/g,
		values: ["false", "identity.convId.length === 0"], guard: "R1 foreign identity" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "this.retiredClientInputs.delete(identity.inputId);", pattern: /this\.retiredClientInputs\.delete\(identity\.inputId\)/g,
		values: ["this.retiredClientInputs.has(identity.inputId)", "this.retiredClientInputs.size"], guard: "R1 exact unsent release" },
	{ file: "src/agent/collaboration-session.ts", anchor: "const unclaimed = activation ?", pattern: /activation\.state === "queued" && activation\.binding === null && activation\.inputId === inputId/g,
		values: ["true", "activation.inputId === inputId"], guard: "R1 gateway release follows durable claim evidence when committed=true" },
	{ file: "src/agent/collaboration-session.ts", anchor: "if (reservationId && reserved && unclaimed)", pattern: /reservationId && reserved && unclaimed/g,
		values: ["false", "reservationId && reserved && !unclaimed"], guard: "R1 gateway release follows durable claim evidence when committed=false" },
	{ file: "host/omo-bridge/agent-collaboration.ts", anchor: "this.bound?.reservationId && this.reservations.get", pattern: /this\.reservations\.get\(this\.bound\.reservationId\)\?\.state !== "armed"/g,
		values: ["false", "this.reservations.size < 0"], guard: "R1 reservation grants no tool capability" },
] as const;

test("source mutation guards reject admission invariant regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: "file" in target ? target.file : "src/store.ts", anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `admission-${index}-${variant}`, pattern: target.pattern, replace: () => value })))
			.filter(mutant => mutant.operator.startsWith("admission-"));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "admission-mutants-")), results: unknown[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy);
			cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../host/omo-bridge", import.meta.url), join(copy, "host/omo-bridge"), { recursive: true });
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-admission.test.ts", "-t", guard], {
					env: { ...process.env, ADMISSION_MUTATION_SOURCE: src, ADMISSION_MUTATION_NATIVE: join(copy, "host/omo-bridge/agent-collaboration.ts"), TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 15000,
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
			const result = { ...mutant, control: control.exit, killed,
				output: observed.output.replaceAll(root, "<mutation-root>").replaceAll(new URL("../..", import.meta.url).pathname, "<checkout>/") };
			results.push({ id: mutant.id, control: control.exit, killed });
			console.log("ADMISSION_MUTATION_CASE", JSON.stringify(result));
			// Then: only a behavior assertion kill counts, never compile/import/timeout failure.
			expect(killed, observed.output).toBe(true);
		}
		expect(selected.length / (GUARDS.length + RESERVATION_GUARDS.length + 9)).toBeGreaterThanOrEqual(0.2);
		console.log("ADMISSION_MUTATION_RESULT", JSON.stringify({ seed, controls: results.length, kills: results.length,
			survivors: 0, watchers: selected.length, newCases: GUARDS.length + RESERVATION_GUARDS.length + 9 }));
	} finally {
		console.log("ADMISSION_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		console.log("ADMISSION_MUTATION_ROOT_TO_TRASH", root);
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
		// All mutation children exited above. Preserve this run's supervisor root before the stock runner's removeTemp.
		const supervisorRoot = process.env.ZGW_MUTATION_TMP;
		if (supervisorRoot !== undefined) {
			expect(supervisorRoot).toMatch(/^\/(?:private\/)?tmp\/zgw-mutant-run-[^/]+$/);
			console.log("ADMISSION_SUPERVISOR_ROOT_TO_TRASH", supervisorRoot);
			const supervisorTrash = Bun.spawn(["/usr/bin/trash", supervisorRoot], { stdout: "ignore", stderr: "pipe" });
			const [supervisorExit, supervisorError] = await Promise.all([supervisorTrash.exited, new Response(supervisorTrash.stderr).text()]);
			expect(supervisorExit, supervisorError).toBe(0);
		}
	}
}, 240000);
