import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireTargets, sampleMutants } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Q-10 restart watchers: every boundary case of test/contract/agent-collaboration-gaps-restart.contract.test.ts must
// kill one seeded production mutant that runs inside the real restarted gateway process.
const ROOT = new URL("../..", import.meta.url).pathname;
const CONTRACT = "test/contract/agent-collaboration-gaps-restart.contract.test.ts";
type Edit = { readonly file: string; readonly find: string; readonly replace: string };
type Candidate = { readonly id: string; readonly edits: readonly Edit[] };
const UNCERTAIN = "INDEXED BY agent_activations_running WHERE state IN ('attempted','acknowledged') AND state NOT IN ('queued','rejected') AND quiesced=0";
const boundaries: readonly { readonly test: string; readonly candidates: readonly Candidate[] }[] = [
	{ test: "Q-10 SIGKILL before the admission commit", candidates: [
		{ id: "admission-autocommit", edits: [
			{ file: "src/store.ts", find: "acceptAgentRequest(input: AgentRequestInput, binding: CollaborationBinding, gate: CollaborationGate): AgentReceipt {\n\t\treturn this.db.transaction(() => {",
				replace: "acceptAgentRequest(input: AgentRequestInput, binding: CollaborationBinding, gate: CollaborationGate): AgentReceipt {\n\t\treturn (() => {" },
			{ file: "src/store.ts", find: "\t\t\ttestCrashPoint(\"collaboration.admission.before-commit\");\n\t\t\treturn receipt;\n\t\t}).immediate();",
				replace: "\t\t\ttestCrashPoint(\"collaboration.admission.before-commit\");\n\t\t\treturn receipt;\n\t\t})();" },
		] },
	] },
	{ test: "Q-10 SIGKILL after the admission commit", candidates: [
		{ id: "recovery-skips-dispatch", edits: [{ file: "src/hub.ts", find: "\t\t\t\tvoid this.dispatchCollaboration(conv.id);\n\t\t\t} catch (error) {", replace: "\t\t\t} catch (error) {" }] },
		{ id: "recovery-marks-queued-unknown", edits: [{ file: "src/store.ts", find: UNCERTAIN, replace: "WHERE state IN ('queued','attempted','acknowledged') AND quiesced=0" }] },
	] },
	{ test: "Q-10 SIGKILL right after the collaboration input RPC write", candidates: [
		{ id: "recovery-ignores-attempted", edits: [{ file: "src/store.ts", find: UNCERTAIN, replace: "WHERE state IN ('acknowledged') AND quiesced=0" }] },
		{ id: "recovery-interrupts-uncertain", edits: [{ file: "src/store.ts",
			find: "state: \"unresolved_delivery\", revision: request.revision + 1 }, request.revision);\n\t\t\t\t}\n\t\t\t\tthis.appendEvent(activation.targetConv, \"agent.collaboration.delivery_unknown\"",
			replace: "state: \"interrupted\", revision: request.revision + 1 }, request.revision);\n\t\t\t\t}\n\t\t\t\tthis.appendEvent(activation.targetConv, \"agent.collaboration.delivery_unknown\"" }] },
	] },
	{ test: "Q-10 SIGKILL right after the result commit", candidates: [
		{ id: "recovery-leaves-finished-turn-open", edits: [{ file: "src/hub.ts", find: "\t\t\t\tif (!streaming) await this.settleMainTurn(conv.id, sessionId);\n", replace: "" }] },
		{ id: "result-commit-drops-reply", edits: [{ file: "src/store.ts", find: "this.newAgentActivation(completed, \"reply\", message.seq);", replace: "void completed;" }] },
	] },
];
// Bug 752: the edits of every boundary, not only of the sampled ones, and before the control. The anchor check of
// scripts/mutation-select.ts stops here.
requireTargets(boundaries.flatMap(({ candidates }) => candidates.flatMap(({ edits }) => edits.map(({ file, find }) => ({ file, before: find })))));

function apply(src: string, candidate: Candidate): () => void {
	const originals = new Map<string, string>();
	for (const edit of candidate.edits) {
		const path = join(src, "..", edit.file);
		const text = originals.has(path) ? readFileSync(path, "utf8") : (() => { const t = readFileSync(path, "utf8"); originals.set(path, t); return t; })();
		const at = text.indexOf(edit.find);
		if (at < 0) throw new TypeError(`mutation_anchor_missing ${candidate.id} ${edit.file}`);
		if (text.indexOf(edit.find, at + 1) >= 0) throw new TypeError(`mutation_anchor_not_unique ${candidate.id} ${edit.file}`);
		writeFileSync(path, text.slice(0, at) + edit.replace + text.slice(at + edit.find.length));
	}
	return () => { for (const [path, text] of originals) writeFileSync(path, text); };
}

test("source mutation watchers kill restart regressions at every Q-10 boundary", async () => {
	// Given: a fresh reproducible seed selects one real production change per boundary.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = boundaries.map((boundary, index) => {
		const mutant = sampleMutants([...boundary.candidates], seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { boundary, mutant };
	});
	console.log("RESTART_MUTATION_SELECTED", JSON.stringify(selected.map(s => ({ test: s.boundary.test, mutant: s.mutant.id }))));
	const root = mkdtempSync(join(tmpdir(), "restart-mutants-")), src = join(root, "src"), results: unknown[] = [];
	try {
		for (const dir of ["src", "host", "web", "assets", "scripts"]) cpSync(join(ROOT, dir), join(root, dir), { recursive: true });
		for (const file of ["package.json", "bunfig.toml", "tsconfig.json"]) cpSync(join(ROOT, file), join(root, file));
		symlinkSync(join(ROOT, "node_modules"), join(root, "node_modules"));
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "ZGW_RESTART_EVIDENCE_DIR"));
		const run = async (filter: string) => {
			const child = Bun.spawn([process.execPath, "test", CONTRACT, "-t", filter], { cwd: ROOT,
				env: { ...env, RESTART_MUTATION_SOURCE: src, RESTART_WAIT_MS: "30000" }, stdout: "pipe", stderr: "pipe", timeout: 120_000 });
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			return { exit, output: stdout + stderr, signal: child.signalCode };
		};
		const clean = (text: string) => text.replaceAll(root, "<mutation-root>").replaceAll(ROOT, "<checkout>/").replaceAll(tmpdir(), "<tmp>");
		const control = await run("Q-10");
		expect(control.exit, clean(control.output).slice(-4000)).toBe(0);
		for (const { boundary, mutant } of selected) {
			// When: the isolated copy receives the selected mutation and only that boundary's case runs against it.
			const restore = apply(src, mutant);
			let observed: Awaited<ReturnType<typeof run>>;
			try { observed = await run(boundary.test); } finally { restore(); }
			// Then: only an expect() failure of that exact case counts; a crash, import failure or kill does not.
			const killed = observed.exit === 1 && observed.signal === null && /error: expect\(/.test(observed.output) && observed.output.includes(`(fail) ${boundary.test}`);
			results.push({ test: boundary.test, mutant: mutant.id, killed });
			console.log("RESTART_MUTATION_CASE", JSON.stringify({ seed, test: boundary.test, mutant: mutant.id, edits: mutant.edits, killed,
				output: clean(observed.output).split("\n").filter(line => /^\(fail\)|^\(pass\)|error: expect|Expected|Received|^\s+[-+] /.test(line)).slice(0, 40) }));
			expect(killed, clean(observed.output).slice(-4000)).toBe(true);
		}
		console.log("RESTART_MUTATION_RESULT", JSON.stringify({ seed, control: control.exit, kills: results.length, survivors: 0, watchers: selected.length, newCases: boundaries.length }));
	} finally {
		console.log("RESTART_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		removeOwnedTemp(root);
	}
}, 290_000);
