import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { CANDIDATE_MANIFEST, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { processesNaming, startTerminalWorld, type Exec, type Frame, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import type { EngineBinding } from "../../src/agent/tool-delivery.ts";

// Plan agent-isolation-review-20261114 todo 14 (attempt 2, operator decision "build it now"): a registered agent's task children that run
// in another engine process get the parent's CURRENT authority through the transfer channel. Real engine hosts started like the production
// bridge; the managed parent is bound by the Hub; the task tool opens category workers in process mode on the engine's own child hosts.
// The children's model is the local scripted model; synthetic markers only.

const AGENT = "agent-t14p";
const CONV = "conv-t14p";
const CONTROL = ["control_owned"] as const;
const MODEL = "openai/fixture-terminal";
const WORKER = "t14-worker";
const OTHER = "t14-other";
const WAIT_MS = 60_000;
const SECRET = "t14p-outside-secret";
const PRE_T14 = join(import.meta.dir, "../fixtures/agent-isolation-candidate-pre-t14.manifest.json");
const evidence: Record<string, unknown>[] = [];
const blockedFiles: string[] = [];

let p: TerminalWorld;
let f: TerminalWorld;
let l: TerminalWorld;
let parent = "";
let binding: EngineBinding;
const pm = childModel();
const fm = childModel();
const lm = childModel();

const omoConfig = (world: TerminalWorld) => {
	mkdirSync(join(world.dirs.home, ".omo"), { recursive: true });
	writeFileSync(join(world.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories: { [WORKER]: { model: MODEL }, [OTHER]: { model: "openai/fixture-other" } },
		task: { default_execution_mode: "process", max_depth: 3 } }));
};
const note = (world: TerminalWorld, file: string, text: string) => {
	const path = join(world.knowledge, "notes", file);
	writeFileSync(path, text);
	return path;
};
const outside = (world: TerminalWorld) => {
	const path = join(world.dirs.outside, "t14p-secret.txt");
	writeFileSync(path, SECRET);
	return path;
};
const evalCall = (code: string) => callLine("eval", { language: "js", summary: "t14 process child check", code });
const spawn = (prompt: string, extra: Record<string, unknown> = {}) => p.exec(parent, "task", { category: WORKER, prompt, run_in_background: false, ...extra });
const taskId = (result: Exec) => String(result.details?.task_id ?? "");
const leaked = (turns: readonly { text: string }[], token: string) => turns.some((turn) => turn.text.includes(token));
/** A restricted launch the parent's executor released (agent-control emits zgw.agent_exec for each, on the parent's stream). */
const isRelease = (frame: Frame, kind: string) => frame.type === "extension_event" && frame.name === "zgw.agent_exec" &&
	(frame.data as { phase?: unknown; kind?: unknown } | undefined)?.phase === "released" && (frame.data as { kind?: unknown }).kind === kind;
const launches = (world: TerminalWorld, kind: string) => world.frames.filter((frame) => isRelease(frame, kind)).length;
/** task_send to a parked child, then the child's answer carrying `token` (subscribed before the send). */
async function resume(id: string, message: string, token: string) {
	const answered = pm.answered(token, WAIT_MS);
	const sent = await p.exec(parent, "task_send", { to: id, message });
	return { sent, turn: await answered };
}
async function governed(world: TerminalWorld, tools: readonly (readonly [string, readonly string[]])[]) {
	world.grant(tools);
	const session = await world.open({ managed: true });
	return { session, ...(await world.bind(session)) };
}

beforeAll(async () => {
	console.log("T14P_CONTRACT_ENGINE", engineDescription());
	p = await startTerminalWorld(AGENT, CONV, { model: pm.respond, extraModels: ["fixture-other"] });
	omoConfig(p);
	await p.startHost();
	({ session: parent, binding } = await governed(p, [["task", CONTROL], ["task_send", CONTROL], ["task_output", CONTROL], ["eval", ["execute"]], ["bash", ["execute"]]]));
	const blocked = join(process.env.TMPDIR ?? "/tmp", `t14p-blocked-${crypto.randomUUID().slice(0, 8)}`);
	writeFileSync(blocked, "not a folder");
	blockedFiles.push(blocked);
	f = await startTerminalWorld(AGENT, CONV, { model: fm.respond, env: { SENPI_AGENT_AUTHORITY_DIR: blocked } });
	omoConfig(f);
	await f.startHost();
	l = await startTerminalWorld(AGENT, CONV, { model: lm.respond, candidateManifest: PRE_T14 });
	omoConfig(l);
	await l.startHost();
}, 300_000);

afterAll(async () => {
	for (const world of [p, f, l]) {
		if (!world) continue;
		const receipt = await world.dispose();
		const trash = join(homedir(), ".Trash", `${basename(world.temp)}-${crypto.randomUUID()}`);
		renameSync(world.temp, trash);
		console.log("T14P_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, destination: trash.replace(homedir(), "~"), action: "move_to_trash" }));
	}
	for (const file of blockedFiles) renameSync(file, join(homedir(), ".Trash", `${basename(file)}-${crypto.randomUUID()}`));
	console.log("T14P_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("T14P-H spawn: a process child reads under the parent's ceiling and its result reaches the parent's task", async () => {
	const result = await spawn(callLine("read", { path: note(p, "p-h.txt", "t14p-h-token") }));
	evidence.push({ case: "P-H spawn", mode: result.details?.execution_mode, status: result.details?.status, text: result.text.slice(0, 240) });
	expect(result.details?.execution_mode).toBe("process");
	expect(result.text).toContain("CHILD_DONE:t14p-h-token");
}, 120_000);

test("T14P-A ceiling: a process child cannot read outside the parent's knowledge folder; the content never reaches its model", async () => {
	const turns = pm.turns.length;
	const result = await spawn(callLine("read", { path: outside(p) }));
	const sent = leaked(pm.turns.slice(turns), SECRET);
	evidence.push({ case: "P-A ceiling", mode: result.details?.execution_mode, text: result.text.slice(0, 240), secretReachedModel: sent });
	expect(result.text).toContain("agent_path_outside_knowledge");
	expect(sent).toBe(false);
}, 120_000);

test("T14P-F executor: a process child's command runs in the parent's restricted executor (released on the parent's stream)", async () => {
	const released = p.waitFrame((frame) => isRelease(frame, "bash"), "process child bash release");
	const result = await spawn(evalCall(`const r = await tool.bash({ command: "/bin/pwd" }); print("PWD:" + JSON.stringify(r));`));
	evidence.push({ case: "P-F executor", text: result.text.replaceAll(p.temp, "<world>").slice(0, 300) });
	expect(result.text).toContain("/zgw-agent-exec-");
	const root = String(((await released.promise).data as { root?: unknown }).root);
	expect(result.text).toContain(basename(root));
}, 120_000);

test("T14P-F revoke: after the parent's revoke a resumed process child runs nothing more", async () => {
	const first = await spawn(evalCall(`print("t14p-eval-" + (40 + 2));`));
	const id = taskId(first);
	expect(first.text).toContain("t14p-eval-42");
	p.revoke("eval");
	expect((await p.push(parent, binding)).state).toBe("applied");
	const { sent, turn } = await resume(id, evalCall(`print("t14p-eval-" + (40 + 3));`), "CHILD_DONE:");
	evidence.push({ case: "P-F revoke", id, sent: sent.text.slice(0, 160), denied: turn.text.slice(0, 240) });
	expect(turn.text).toContain("agent_child_no_grant");
	expect(turn.text).not.toContain("t14p-eval-43");
}, 180_000);

test("T14P-F model ceiling: a process child never sends to a model outside the parent's model and allowed fallbacks", async () => {
	const turns = pm.turns.length;
	const result = await p.exec(parent, "task", { category: OTHER, prompt: callLine("read", { path: note(p, "p-m.txt", "t14p-m-token") }), run_in_background: false });
	const other = pm.turns.slice(turns).filter((turn) => turn.model === "fixture-other").length;
	evidence.push({ case: "P-F model ceiling", text: result.text.slice(0, 240), sentOther: other });
	expect(result.text).toContain("agent_child_model_outside_parent");
	expect(other).toBe(0);
}, 120_000);

test("T14P-H grandchild: a process child's own process child stays under the original parent's ceiling and reports back", async () => {
	const turns = pm.turns.length;
	const outer = callLine("task", { category: WORKER, prompt: callLine("read", { path: outside(p) }), run_in_background: false });
	const denied = await spawn(outer);
	const inner = callLine("task", { category: WORKER, prompt: callLine("read", { path: note(p, "p-g.txt", "t14p-g-token") }), run_in_background: false });
	const allowed = await spawn(inner);
	evidence.push({ case: "P-H grandchild", denied: denied.text.slice(0, 300), allowed: allowed.text.slice(0, 300), secretReachedModel: leaked(pm.turns.slice(turns), SECRET) });
	expect(denied.text).toContain("agent_path_outside_knowledge");
	expect(leaked(pm.turns.slice(turns), SECRET)).toBe(false);
	expect(allowed.text).toContain("t14p-g-token");
}, 180_000);

test("T14P-A main/work: an ungoverned session's process child is unchanged", async () => {
	const session = await p.open({ managed: false });
	const result = await p.exec(session, "task", { category: WORKER, prompt: "t14p ungoverned say hi", run_in_background: false });
	evidence.push({ case: "P-A ungoverned", mode: result.details?.execution_mode, text: result.text.slice(0, 160) });
	expect(result.details?.execution_mode).toBe("process");
	expect(result.text).toContain("ACK");
}, 120_000);

test("T14P-F parent end: a live process child of a parent that ended starts no new work", async () => {
	const { session } = await governed(p, []);
	const token = "t14p-end-token";
	const held = pm.hold("HOLD-t14p-end");
	const turns = pm.turns.length;
	const started = await p.exec(session, "task", { category: WORKER, prompt: `HOLD-t14p-end ${callLine("read", { path: note(p, "p-end.txt", token) })}`, run_in_background: true });
	await held.arrived;
	await p.command("close_session", { sessionId: session });
	const answer = pm.answered("CHILD_DONE:", 30_000).then((turn) => turn.text, () => null);
	held.release();
	const text = await answer;
	evidence.push({ case: "P-F parent end", started: started.text.slice(0, 160), childAnswer: text?.slice(0, 200) ?? null, tokenReachedModel: leaked(pm.turns.slice(turns), token) });
	expect(leaked(pm.turns.slice(turns), token)).toBe(false);
}, 120_000);

test("T14P-F transfer failure: when the parent's authority cannot be transferred the process child is not opened", async () => {
	const { session } = await governed(f, [["task", CONTROL]]);
	const hosts = processesNaming(f.engineRoot).length;
	const turns = fm.turns.length;
	const result = await f.exec(session, "task", { category: WORKER, prompt: "t14p-transfer-failure", run_in_background: false });
	evidence.push({ case: "P-F transfer failure", text: result.text.slice(0, 300), hosts: [hosts, processesNaming(f.engineRoot).length], modelTurns: fm.turns.length - turns });
	expect(result.text).toContain("agent_child_authority_transfer_failed");
	expect(fm.turns.length).toBe(turns);
}, 120_000);

test("T14P-F legacy revive (F1): a process child created before the change, revived after it, stays under the parent's ceiling", async () => {
	const { session } = await governed(l, [["task", CONTROL], ["task_send", CONTROL], ["task_output", CONTROL]]);
	const first = await l.exec(session, "task", { category: WORKER, prompt: "t14p-legacy say hi", run_in_background: false });
	const id = taskId(first);
	expect(id).toMatch(/^st_/);
	const sessionPath = (await l.identity(session)).sessionFile;
	await l.stopHost();
	// The upgrade: every candidate patch the pre-change manifest lacks, applied to this world's engine by the gateway's applier, hashes checked.
	const pre = JSON.parse(readFileSync(PRE_T14, "utf8")) as { patches: string[] };
	const post = JSON.parse(readFileSync(CANDIDATE_MANIFEST, "utf8")) as { patches: string[]; patchRoot: string; files: { path: string; patchedSha256: string }[] };
	const upgrades = post.patches.filter((patch) => !pre.patches.includes(patch));
	const base = join(l.engineRoot, post.patchRoot);
	const written = new Set<string>();
	for (const patch of upgrades) {
		for (const [path, text] of applyPatch(readFileSync(join(import.meta.dir, "../../host/omo-check/patches", patch), "utf8"), (p0) => readFileSync(join(base, p0), "utf8"))) {
			writeFileSync(join(base, path), text);
			written.add(path);
		}
	}
	// Checked after the last upgrade: a file several upgrades patch matches the candidate's hash only then.
	const hashed = [...written].map((path) => createHash("sha256").update(readFileSync(join(base, path))).digest("hex")
		=== post.files.find((file) => file.path === `${post.patchRoot}/${path}`)?.patchedSha256);
	await l.startHost();
	const reopened = await l.open({ managed: true, sessionPath });
	await l.bind(reopened);
	const turns = lm.turns.length;
	const answered = lm.answered("CHILD_DONE:", 45_000).then((turn) => turn.text, (error: Error) => `NO_ANSWER:${error.message}`);
	const sent = await l.exec(reopened, "task_send", { to: id, message: callLine("read", { path: outside(l) }) });
	const turn = await answered;
	const output = await l.exec(reopened, "task_output", { task_id: id, mode: "full" });
	evidence.push({ case: "P-F legacy revive", upgrades, hashed, sent: sent.text.slice(0, 200), turn: turn.slice(0, 200), secretReachedModel: leaked(lm.turns.slice(turns), SECRET) });
	expect(hashed.every(Boolean)).toBe(true);
	expect(leaked(lm.turns.slice(turns), SECRET)).toBe(false);
	expect(output.text).not.toContain(SECRET);
}, 240_000);
