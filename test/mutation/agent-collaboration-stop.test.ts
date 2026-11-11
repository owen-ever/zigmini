import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-stop.guards.ts";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const variant = (from: string, to: string, guard: string) => ({ pattern: new RegExp(escape(from), "g"), to, guard });
const RPC = "F2-1 a dispatch whose get_state RPC fails", STALE = "F2-1 a dispatch whose session open goes stale",
	STOP = "F2-2 a user stop of a running peer execution", REFUSE = "F2-2 a stop records nothing", ROOT = "F2-2 only a reply to a root requester";
const targets = [
	{ file: "src/hub.ts", anchor: "if (generation !== this.generation || this.omoStatus !== \"ready\" || error instanceof MaintenanceError ||", variants: [
		variant("generation !== this.generation ||", "generation === this.generation ||", RPC),
		variant("this.omoStatus !== \"ready\" || error", "this.omoStatus === \"ready\" || error", RPC)] },
	{ file: "src/hub.ts", anchor: "(error instanceof Error && DISPATCH_NOT_READY.has(error.message))) {", variants: [
		variant("&& DISPATCH_NOT_READY.has(error.message))", "&& !DISPATCH_NOT_READY.has(error.message))", RPC),
		variant("(error instanceof Error && DISPATCH_NOT_READY.has(error.message))", "(error instanceof Error)", RPC)] },
	{ file: "src/hub.ts", anchor: "console.info(`collaboration dispatch (${convId}) not ready: ${errorMessage(error)}`);", variants: [
		variant("console.info(", "void (", STALE),
		variant(") not ready: ", ") ready: ", STALE)] },
	{ file: "src/hub.ts", anchor: "this.emit(convId, \"agent.collaboration.blocked\", { code: error instanceof CollaborationStoreError ? error.code : \"dispatch_failed\" });", variants: [
		variant("\"dispatch_failed\"", "\"dispatch_unknown\"", RPC),
		variant("this.emit(convId, \"agent.collaboration.blocked\"", "void (convId, \"agent.collaboration.blocked\"", RPC)] },
	{ file: "src/store.ts", anchor: "if (!activation || activation.targetConv !== convId || this.agentBinding(convId)?.activationId !== activationId || activation.quiesced ||", variants: [
		variant("?.activationId !== activationId", "?.activationId === activationId", STOP),
		variant("|| activation.quiesced ||", "|| !activation.quiesced ||", STOP)] },
	{ file: "src/store.ts", anchor: "if (!request || agentRequestTerminal(request.state) || request.state === \"cancel_requested\") return null;", variants: [
		variant("request.state === \"cancel_requested\") return null", "request.state !== \"cancel_requested\") return null", STOP),
		variant(" || request.state === \"cancel_requested\") return null", ") return null", REFUSE)] },
	{ file: "src/store.ts", anchor: "return this.cancelAgentRequestTree(request, { expectedRevision: request.revision, reason });", variants: [
		variant("expectedRevision: request.revision,", "expectedRevision: request.revision + 1,", STOP),
		variant("request.revision, reason }", "request.revision, reason: \"owner_cancelled\" }", STOP)] },
	{ file: "src/store.ts", anchor: "return activation?.direction === \"reply\" && this.agentExecutionRequest(activation) === null;", variants: [
		variant("direction === \"reply\"", "direction !== \"reply\"", ROOT),
		variant("this.agentExecutionRequest(activation) === null", "this.agentExecutionRequest(activation) !== null", ROOT)] },
] as const;
const COPY = ["src", "web", "host", "scripts", "assets", "package.json"];
const ROOT_DIR = new URL("../..", import.meta.url).pathname;

test("source mutation guards reject dropped dispatch failures and stop-without-cancel regressions", async () => {
	// Given: a fresh reproducible seed selects one of two real source changes per watched invariant.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.variants.map((v, n) => ({ name: `stop-${index}-${n}`, pattern: v.pattern, replace: () => v.to })))
			.filter(mutant => mutant.operator.startsWith(`stop-${index}-`));
		expect(candidates).toHaveLength(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.variants[Number(mutant.operator.split("-")[2])]!.guard };
	});
	const root = mkdtempSync(join(tmpdir(), "stop-mutants-")), results: { id: string; guard: string; killed: boolean }[] = [];
	try {
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator);
			mkdirSync(copy);
			for (const path of COPY) cpSync(join(ROOT_DIR, path), join(copy, path), { recursive: true });
			symlinkSync(join(ROOT_DIR, "node_modules"), join(copy, "node_modules"));
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-stop.test.ts", "-t", guard], {
					cwd: ROOT_DIR, env: { ...process.env, STOP_MUTATION_SOURCE: join(copy, "src"), TMPDIR: copy },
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
			console.log("STOP_MUTATION_CASE", JSON.stringify({ ...mutant, guard, control: control.exit, killed,
				failure: observed.output.split("\n").filter(line => /^error: |^\(fail\)/.test(line)).slice(0, 4)
					.map(line => line.replaceAll(root, "<mutation-root>").replaceAll(ROOT_DIR, "<checkout>/")) }));
			expect(killed, observed.output).toBe(true);
		}
		const watchers = new Set(selected.map(item => item.guard)).size;
		expect(watchers / GUARDS.length).toBeGreaterThanOrEqual(0.2);
		console.log("STOP_MUTATION_RESULT", JSON.stringify({ seed, mutants: results.length, kills: results.filter(r => r.killed).length,
			survivors: results.filter(r => !r.killed).length, watchers, unitCases: GUARDS.length }));
	} finally {
		console.log("STOP_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 900000);
