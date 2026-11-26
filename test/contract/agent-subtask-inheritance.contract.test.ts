import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { startTerminalWorld, type Exec, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import type { EngineBinding } from "../../src/agent/tool-delivery.ts";

// Plan agent-isolation-review-20261114 todo 15: a registered agent's workflow nodes, workpool workers and team members (and its eval
// cells) get the parent's CURRENT authority through the todo 14 transfer channel, like its task children; nothing else becomes a way
// around it. Real engine hosts started like the production bridge; the managed parent is bound by the Hub. World p runs children in
// process mode on the engine's own child hosts; world q runs them in-process (its workpool workers yield there: a process-mode worker on
// the host runner gets no yield tool in E2, governed or not, see A.md). The children's model is the local scripted model; synthetic
// markers only.

const AGENT = "agent-t15";
const CONV = "conv-t15";
const CONTROL = ["control_owned"] as const;
const MODEL = "openai/fixture-terminal";
const WORKER = "t15-worker";
const WAIT_MS = 60_000;
const ABSENT_MS = 20_000;
const SECRET = "t15-outside-secret";
const SUBTASKS = ["task", "task_send", "task_output", "workflow", "workpool", "team_create", "team_delete"] as const;
// Two user-scope skills the engine's loader finds: the agent definition applies OK_SKILL only.
const SKILL = "t15-skill";
const SKILL_MARK = "T15-SKILL-BODY-MARKER";
const OK_SKILL = "t15-ok-skill";
const OK_MARK = "T15-OK-SKILL-BODY-MARKER";
const evidence: Record<string, unknown>[] = [];

let p: TerminalWorld;
let q: TerminalWorld;
let parent = "";
let binding: EngineBinding;
let inproc = "";
let qbinding: EngineBinding;
const pm = childModel();
const qm = childModel();
/** Every model request body of a world, so "never reached a model" is checked on the requests themselves. */
const pbodies: string[] = [];
const qbodies: string[] = [];
const recorded = (model: ReturnType<typeof childModel>, sink: string[]) => (body: Record<string, unknown>) => {
	sink.push(JSON.stringify(body));
	return model.respond(body);
};
const requested = (sink: readonly string[], from: number, token: string) => sink.slice(from).some((body) => body.includes(token));
/** Ids the H cases leave for the F cases that resume them. */
const later: { run?: string } = {};

const omoConfig = (world: TerminalWorld, mode: "process" | "in-process") => {
	mkdirSync(join(world.dirs.home, ".omo"), { recursive: true });
	writeFileSync(join(world.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories: { [WORKER]: { model: MODEL } },
		task: { default_execution_mode: mode, max_depth: 3 } }));
	for (const [name, mark] of [[SKILL, SKILL_MARK], [OK_SKILL, OK_MARK]] as const) {
		mkdirSync(join(world.dirs.home, ".agents", "skills", name), { recursive: true });
		writeFileSync(join(world.dirs.home, ".agents", "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: t15 skill\n---\n${mark} follow this skill.\n`);
	}
};
const note = (world: TerminalWorld, file: string, text: string) => {
	const path = join(world.knowledge, "notes", file);
	writeFileSync(path, text);
	return path;
};
const outside = (world: TerminalWorld) => {
	const path = join(world.dirs.outside, "t15-secret.txt");
	writeFileSync(path, SECRET);
	return path;
};
const read = (path: string) => callLine("read", { path });
const evalCall = (code: string) => callLine("eval", { language: "js", summary: "t15 child check", code });
const lines = (...steps: string[]) => steps.join("\n");
const leaked = (turns: readonly { text: string }[], token: string) => turns.some((turn) => turn.text.includes(token));
const text = (result: Exec) => `${result.text} ${JSON.stringify(result.details ?? null)}`;
const short = (value: string) => value.replaceAll(p.temp, "<world>").slice(0, 400);
/** The first answer that carries `token`, or null when none came within the bound (a child that must start nothing). */
const absent = (model: ReturnType<typeof childModel>, token: string) => model.answered(token, ABSENT_MS).then((turn) => turn.text, () => null);
const wf = (session: string, args: Record<string, unknown>) => p.exec(session, "workflow", args);
const node = (id: string, prompt: string, dependsOn?: string[]) => ({ id, category: WORKER, prompt: `TASK: t15 node ${id}. STOP WHEN done.\n${prompt}`, ...(dependsOn ? { dependsOn } : {}) });
const pool = (world: TerminalWorld, session: string, args: Record<string, unknown>) => world.exec(session, "workpool", args);
type PoolItem = { key: string; item_id: string; status: string; data?: { token?: string; input?: unknown }; binding?: { task_id?: string } };
const items = (result: Exec) => ((result.details as { items?: PoolItem[] } | null)?.items ?? []);
const team = (session: string, name: string, members: { name: string; prompt: string }[]) =>
	p.exec(session, "team_create", { inline_spec: { name, members: members.map((member) => ({ ...member, category: WORKER })) } });
const memberTask = (result: Exec, name: string) => String(((result.details as { members?: { name: string; task_id: string }[] } | null)?.members ?? [])
	.find((member) => member.name === name)?.task_id ?? "");
const teamRun = (result: Exec) => String((result.details as { team_run_id?: unknown } | null)?.team_run_id ?? "");

beforeAll(async () => {
	console.log("T15_CONTRACT_ENGINE", engineDescription());
	p = await startTerminalWorld(AGENT, CONV, { model: recorded(pm, pbodies), definition: `skills: [${OK_SKILL}]` });
	omoConfig(p, "process");
	await p.startHost();
	p.grant([...SUBTASKS.map((tool) => [tool, CONTROL] as const), ["eval", ["execute"]]]);
	parent = await p.open({ managed: true });
	({ binding } = await p.bind(parent));
	q = await startTerminalWorld(AGENT, CONV, { model: recorded(qm, qbodies), definition: `skills: [${OK_SKILL}]` });
	omoConfig(q, "in-process");
	await q.startHost();
	q.grant([["eval", ["execute"]], ["task", CONTROL], ["workpool", CONTROL]]);
	inproc = await q.open({ managed: true });
	({ binding: qbinding } = await q.bind(inproc));
}, 300_000);

afterAll(async () => {
	for (const world of [p, q]) {
		if (!world) continue;
		const receipt = await world.dispose();
		const trash = join(homedir(), ".Trash", `${basename(world.temp)}-${crypto.randomUUID()}`);
		renameSync(world.temp, trash);
		console.log("T15_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, destination: trash.replace(homedir(), "~"), action: "move_to_trash" }));
	}
	console.log("T15_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("T15-H task: a second task consumes the first one's result and the first resumes, both under the parent's ceiling", async () => {
	const first = await p.exec(parent, "task", { category: WORKER, prompt: read(note(p, "h-task-a.txt", "t15-h-task-chain")), run_in_background: false });
	const id = String(first.details?.task_id ?? "");
	const produced = /CHILD_DONE:(t15-h-task-chain)/.exec(first.text)?.[1] ?? "";
	note(p, `${produced}.txt`, "t15-h-task-consumed");
	const second = await p.exec(parent, "task", { category: WORKER, prompt: read(join(p.knowledge, "notes", `${produced}.txt`)), run_in_background: false });
	const answered = pm.answered("CHILD_DONE:t15-h-task-resumed", WAIT_MS);
	const sent = await p.exec(parent, "task_send", { to: id, message: read(note(p, "h-task-c.txt", "t15-h-task-resumed")) });
	const resumed = await answered;
	evidence.push({ case: "H task", first: short(first.text), second: short(second.text), sent: short(sent.text), resumed: resumed.text.slice(0, 200) });
	expect(first.details?.execution_mode).toBe("process");
	expect(second.text).toContain("t15-h-task-consumed");
	expect(sent.text).toContain(id);
	expect(resumed.text).toBe("CHILD_DONE:t15-h-task-resumed");
}, 180_000);

test("T15-H workflow: a node that depends on another runs after it, the parent reads both outputs, and an amended run re-runs only the changed node", async () => {
	const first = node("a", read(note(p, "h-wf-a.txt", "t15-h-wf-a-token")));
	const started = await wf(parent, { action: "start", definition: { key: "t15-h-workflow", name: "t15 H workflow", nodes: [first,
		node("verify-b", read(note(p, "h-wf-b.txt", "t15-h-wf-b-token")), ["a"])] } });
	const run = String(started.details?.run_id ?? "");
	later.run = run;
	const waited = await wf(parent, { action: "wait", run_id: run, detach: false });
	const answered = pm.answered("CHILD_DONE:t15-h-wf-c-token", WAIT_MS);
	const amended = await wf(parent, { action: "amend", run_id: run, definition: { key: "t15-h-workflow", name: "t15 H workflow", nodes: [first,
		node("verify-b", read(note(p, "h-wf-c.txt", "t15-h-wf-c-token")), ["a"])] } });
	await answered;
	const resumed = await wf(parent, { action: "wait", run_id: run, detach: false });
	const reran = pm.turns.filter((turn) => turn.text.includes("CHILD_DONE:t15-h-wf-a-token")).length;
	evidence.push({ case: "H workflow", run, waited: short(text(waited)), amended: short(amended.text), resumed: short(text(resumed)), aAnswers: reran });
	expect(text(waited)).toContain("completed");
	expect(text(waited)).toContain("t15-h-wf-a-token");
	expect(text(waited)).toContain("t15-h-wf-b-token");
	expect(amended.isError).toBe(false);
	expect(text(resumed)).toContain("t15-h-wf-c-token");
	expect(reran).toBe(1);
}, 180_000);

test("T15-H workpool: a kept-alive worker yields one item, then the next item built from that result, and the pool closes", async () => {
	const created = await pool(q, inproc, { op: "create", name: "t15-h-pool", agent: { category: WORKER, prompt: "YIELD t15-h-pool-token" }, mode: "keep_alive" });
	expect(created.isError).toBe(false);
	const id = String((created.details as { pool_id?: unknown } | null)?.pool_id ?? "");
	const first = qm.answered('"key":"k1"', WAIT_MS);
	await pool(q, inproc, { op: "push", pool_id: id, items: [{ key: "k1", input: { step: 1 } }] });
	await first;
	const one = items(await pool(q, inproc, { op: "inspect", pool_id: id })).find((item) => item.key === "k1");
	const second = qm.answered('"key":"k2"', WAIT_MS);
	await pool(q, inproc, { op: "push", pool_id: id, items: [{ key: "k2", input: { after: one?.data?.token ?? null } }] });
	await second;
	const both = items(await pool(q, inproc, { op: "inspect", pool_id: id }));
	const two = both.find((item) => item.key === "k2");
	const closed = await pool(q, inproc, { op: "close", pool_id: id });
	evidence.push({ case: "H workpool", created: created.text.replaceAll(q.temp, "<world>").slice(0, 300), items: both, closed: closed.text.slice(0, 300) });
	expect(created.isError).toBe(false);
	expect(one?.status).toBe("completed");
	expect(two?.status).toBe("completed");
	expect(two?.data?.input).toEqual({ after: "t15-h-pool-token" });
	expect(two?.binding?.task_id).toBe(one?.binding?.task_id);
}, 180_000);

test("T15-H process workpool: a governed parent's process-mode worker starts on a child host and runs under the parent's ceiling", async () => {
	const created = await pool(p, parent, { op: "create", name: "t15-h-proc-pool", mode: "fresh", agent: { category: WORKER,
		prompt: lines(read(note(p, "h-proc-pool.txt", "t15-h-proc-pool-token")), read(outside(p))) } });
	expect(created.isError).toBe(false);
	const id = String((created.details as { pool_id?: unknown } | null)?.pool_id ?? "");
	const answered = pm.answered("CHILD_DONE:t15-h-proc-pool-token", WAIT_MS);
	await pool(p, parent, { op: "push", pool_id: id, items: [{ key: "w1", input: {} }] });
	const turn = await answered;
	evidence.push({ case: "H process workpool", created: short(created.text), worker: turn.text.slice(0, 300) });
	expect(turn.text).toContain("agent_path_outside_knowledge");
	expect(turn.text).not.toContain(SECRET);
}, 180_000);

test("T15-H team: a member acts on its peer's message and resumes on the lead's message, under the parent's ceiling", async () => {
	const from = pbodies.length;
	const alphaDone = pm.answered("CHILD_DONE:t15-h-team-alpha", WAIT_MS);
	const peer = pm.answered("CHILD_DONE:t15-h-team-beta", WAIT_MS);
	const created = await team(parent, "t15-h-team", [
		{ name: "alpha", prompt: lines(read(note(p, "h-team-a.txt", "t15-h-team-alpha")), read(outside(p)),
			callLine("task_send", { to: "beta", message: read(note(p, "h-team-b.txt", "t15-h-team-beta")) })) },
		{ name: "beta", prompt: "t15 beta waits for alpha" }]);
	const alpha = await alphaDone;
	await peer;
	const resumed = pm.answered("CHILD_DONE:t15-h-team-again", WAIT_MS);
	const sent = await p.exec(parent, "task_send", { to: memberTask(created, "alpha"), message: read(note(p, "h-team-c.txt", "t15-h-team-again")) });
	await resumed;
	const deleted = await p.exec(parent, "team_delete", { team_run_id: teamRun(created), force: true });
	evidence.push({ case: "H team", created: short(created.text), alpha: short(alpha.text), sent: short(sent.text), deleted: short(deleted.text),
		secretInRequest: requested(pbodies, from, SECRET) });
	expect(created.isError).toBe(false);
	expect(alpha.text).toContain("agent_path_outside_knowledge");
	expect(requested(pbodies, from, SECRET)).toBe(false);
}, 180_000);

test("T15-F duplicate delivery: a repeated yield and a repeated workflow start do not repeat the effect", async () => {
	const yieldOnce = callLine("workpool", { op: "yield", results: [{ key: "d1", data: { token: "t15-f-dup" } }] });
	const created = await pool(q, inproc, { op: "create", name: "t15-f-dup", agent: { category: WORKER, prompt: lines(yieldOnce, yieldOnce) }, mode: "fresh" });
	expect(created.isError).toBe(false);
	const id = String((created.details as { pool_id?: unknown } | null)?.pool_id ?? "");
	const done = qm.answered('"status":"duplicate"', WAIT_MS);
	await pool(q, inproc, { op: "push", pool_id: id, items: [{ key: "d1", input: {} }] });
	const duplicate = await done;
	const inspected = items(await pool(q, inproc, { op: "inspect", pool_id: id }));
	const definition = { key: "t15-f-dup-run", name: "t15 dup", nodes: [node("a", read(note(p, "f-dup.txt", "t15-f-dup-node")))] };
	const one = await wf(parent, { action: "start", definition });
	await wf(parent, { action: "wait", run_id: String(one.details?.run_id ?? ""), detach: false });
	const two = await wf(parent, { action: "start", definition });
	const nodeTurns = pm.turns.filter((turn) => turn.text.includes("CHILD_DONE:t15-f-dup-node")).length;
	evidence.push({ case: "F duplicate", duplicate: duplicate.text.slice(0, 300), inspected, reused: two.details?.reused, nodeTurns });
	expect(inspected).toHaveLength(1);
	expect(inspected[0]?.status).toBe("completed");
	expect(two.details?.reused).toBe(true);
	expect(two.details?.run_id).toBe(one.details?.run_id);
	expect(nodeTurns).toBe(1);
}, 180_000);

test("T15-F cancel: a workflow cancelled while its node waits starts nothing more in that node", async () => {
	const held = pm.hold("HOLD-t15-f-cancel");
	const started = await wf(parent, { action: "start", definition: { key: "t15-f-cancel", name: "t15 cancel",
		nodes: [node("a", lines("HOLD-t15-f-cancel", read(note(p, "f-cancel.txt", "t15-f-cancel-token"))))] } });
	expect(started.isError).toBe(false);
	await held.arrived;
	const cancelled = await wf(parent, { action: "cancel", run_id: String(started.details?.run_id ?? ""), reason: "t15 cancel" });
	const answer = absent(pm, "CHILD_DONE:t15-f-cancel-token");
	held.release();
	const after = await answer;
	evidence.push({ case: "F cancel", cancelled: short(cancelled.text), childAnswer: after });
	expect(cancelled.isError).toBe(false);
	expect(after).toBeNull();
}, 120_000);

test("T15-F member end: a team member whose team was deleted while it waited starts nothing more", async () => {
	const held = pm.hold("HOLD-t15-f-member");
	const created = await team(parent, "t15-f-member", [{ name: "eps", prompt: lines("HOLD-t15-f-member", read(note(p, "f-member.txt", "t15-f-member-token"))) }]);
	expect(created.isError).toBe(false);
	await held.arrived;
	const deleted = await p.exec(parent, "team_delete", { team_run_id: teamRun(created), force: true });
	const answer = absent(pm, "CHILD_DONE:t15-f-member-token");
	held.release();
	const after = await answer;
	evidence.push({ case: "F member end", created: short(created.text), deleted: short(deleted.text), childAnswer: after });
	expect(created.isError).toBe(false);
	expect(after).toBeNull();
}, 120_000);

test("T15-A team recipient: a member cannot message anyone outside its team", async () => {
	const answered = pm.answered("Unknown team recipient", WAIT_MS);
	const created = await team(parent, "t15-a-recipient", [{ name: "gamma", prompt: callLine("task_send", { to: "mallory", message: "t15-a-recipient" }) }]);
	const turn = await answered;
	await p.exec(parent, "team_delete", { team_run_id: teamRun(created), force: true });
	evidence.push({ case: "A recipient", created: short(created.text), answer: turn.text.slice(0, 300) });
	expect(turn.text).toContain("Unknown team recipient: mallory");
}, 120_000);

test("T15-A grandchild: a workflow a process task child starts runs its nodes under the original parent's ceiling", async () => {
	const turns = pm.turns.length;
	const definition = { key: "t15-a-grand", name: "t15 grandchild", nodes: [node("g", read(outside(p)))] };
	const code = `const s = await tool.workflow({ action: "start", definition: ${JSON.stringify(definition)} }); const id = JSON.stringify(s).match(/dag_[0-9a-f-]{36}/)[0]; `
		+ `const w = await tool.workflow({ action: "wait", run_id: id, detach: false }); print("RUN:" + id + " " + JSON.stringify((w.details?.result?.snapshot?.nodes ?? []).map((n) => n.output ?? n.status)).slice(0, 2000));`;
	const waited = pm.answered("RUN:dag_", WAIT_MS);
	const started = await p.exec(parent, "task", { category: WORKER, run_in_background: false, prompt: evalCall(code) });
	const turn = await waited;
	const added = pm.turns.slice(turns);
	evidence.push({ case: "A grandchild", child: short(started.text), wait: short(turn.text), secretReachedModel: leaked(added, SECRET) });
	expect(started.details?.execution_mode).toBe("process");
	expect(turn.text).toContain("agent_path_outside_knowledge");
	expect(leaked(added, SECRET)).toBe(false);
}, 180_000);

test("T15-A skills (process): a task or a workflow node naming an unapplied skill is refused before any model request; an applied skill still loads for a node", async () => {
	const from = pbodies.length;
	const task = await p.exec(parent, "task", { category: WORKER, load_skills: [SKILL], prompt: read(note(p, "a-skill-t.txt", "t15-a-skill-task")), run_in_background: false });
	const started = await wf(parent, { action: "start", definition: { key: "t15-a-skill", name: "t15 skill", nodes: [{ ...node("a", read(note(p, "a-skill-n.txt", "t15-a-skill-node"))), load_skills: [SKILL] }] } });
	if (!started.isError && started.details?.run_id) await wf(parent, { action: "wait", run_id: String(started.details.run_id), detach: false });
	const refusedSent = requested(pbodies, from, SKILL_MARK);
	const nodeRan = requested(pbodies, from, "t15-a-skill-node");
	const okFrom = pbodies.length;
	const ok = await wf(parent, { action: "start", definition: { key: "t15-a-skill-ok", name: "t15 skill ok", nodes: [{ ...node("a", read(note(p, "a-skill-ok.txt", "t15-a-skill-ok"))), load_skills: [OK_SKILL] }] } });
	const okWaited = await wf(parent, { action: "wait", run_id: String(ok.details?.run_id ?? ""), detach: false });
	evidence.push({ case: "A skills process", task: short(text(task)), start: short(text(started)), refusedSkillSent: refusedSent, refusedNodeRan: nodeRan,
		ok: short(text(okWaited)), okSkillSent: requested(pbodies, okFrom, OK_MARK) });
	expect(text(task)).toContain(`skill_not_applied: ${SKILL}`);
	expect(text(started)).toContain(`skill_not_applied: ${SKILL}`);
	expect(refusedSent).toBe(false);
	expect(nodeRan).toBe(false);
	expect(text(okWaited)).toContain("CHILD_DONE:t15-a-skill-ok");
	expect(requested(pbodies, okFrom, OK_MARK)).toBe(true);
}, 180_000);

test("T15-A skills (in-process): an in-process workflow node naming an unapplied skill is refused before any model request; an applied skill still loads", async () => {
	// World q holds no workflow grant (the SDK case needs that); grant it for this case only and revoke it again below.
	q.grant([["workflow", CONTROL]]);
	expect((await q.push(inproc, qbinding)).state).toBe("applied");
	const from = qbodies.length;
	const started = await q.exec(inproc, "workflow", { action: "start", definition: { key: "t15-a-skill-q", name: "t15 skill q",
		nodes: [{ ...node("a", read(note(q, "a-skill-q.txt", "t15-a-skill-qnode"))), load_skills: [SKILL] }] } });
	if (!started.isError && started.details?.run_id) await q.exec(inproc, "workflow", { action: "wait", run_id: String(started.details.run_id), detach: false });
	const refusedSent = requested(qbodies, from, SKILL_MARK);
	const nodeRan = requested(qbodies, from, "t15-a-skill-qnode");
	const okFrom = qbodies.length;
	const ok = await q.exec(inproc, "workflow", { action: "start", definition: { key: "t15-a-skill-qok", name: "t15 skill q ok",
		nodes: [{ ...node("a", read(note(q, "a-skill-qok.txt", "t15-a-skill-qok"))), load_skills: [OK_SKILL] }] } });
	const okWaited = await q.exec(inproc, "workflow", { action: "wait", run_id: String(ok.details?.run_id ?? ""), detach: false });
	q.revoke("workflow");
	expect((await q.push(inproc, qbinding)).state).toBe("applied");
	evidence.push({ case: "A skills in-process", start: text(started).replaceAll(q.temp, "<qworld>").slice(0, 400), refusedSkillSent: refusedSent, refusedNodeRan: nodeRan,
		ok: text(okWaited).replaceAll(q.temp, "<qworld>").slice(0, 400), okSkillSent: requested(qbodies, okFrom, OK_MARK) });
	expect(text(started)).toContain(`skill_not_applied: ${SKILL}`);
	expect(refusedSent).toBe(false);
	expect(nodeRan).toBe(false);
	expect(text(okWaited)).toContain("CHILD_DONE:t15-a-skill-qok");
	expect(requested(qbodies, okFrom, OK_MARK)).toBe(true);
}, 180_000);

test("T15-A helpers: in the parent's and a node's eval no agent, completion or install helper exists and nothing is imported", async () => {
	const probe = 'print("HELPERS:" + [typeof agent, typeof completion, typeof packages, typeof require, typeof process].join("/")); '
		+ 'try { tool.__agent__; print("RESERVED:open"); } catch (e) { print("RESERVED:refused"); }';
	const sdk = join(p.engineRoot, "node_modules/omo-ai/plugin/runtime/dag/sdk.js");
	const own = await p.exec(parent, "eval", { language: "js", summary: "t15 helpers", code: `${probe} try { await import(${JSON.stringify(sdk)}); print("IMPORT:open"); } catch (e) { print("IMPORT:refused"); }` });
	const install = await p.exec(parent, "eval", { language: "js", summary: "t15 install", code: "%bun install left-pad" });
	const started = await wf(parent, { action: "start", definition: { key: "t15-a-helpers", name: "t15 helpers", nodes: [node("a", evalCall(probe))] } });
	const waited = await wf(parent, { action: "wait", run_id: String(started.details?.run_id ?? ""), detach: false });
	const installed = existsSync(join(p.knowledge, "node_modules")) || readdirSync(p.knowledge).some((name) => name.startsWith("package"));
	evidence.push({ case: "A helpers", own: short(own.text), install: short(install.text), node: short(text(waited)), installed });
	expect(own.text).toContain("HELPERS:undefined/undefined/undefined/undefined/undefined");
	expect(own.text).toContain("RESERVED:refused");
	expect(own.text).toContain("IMPORT:refused");
	expect(install.text).not.toContain("left-pad@");
	expect(installed).toBe(false);
	expect(text(waited)).toContain("HELPERS:undefined/undefined/undefined/undefined/undefined");
	expect(text(waited)).toContain("RESERVED:refused");
}, 180_000);

test("T15-A SDK: an eval cell's tool.workflow is the parent's workflow tool, refused without its grant, and starts no node", async () => {
	const turns = qm.turns.length;
	const code = `try { const r = await tool.workflow({ action: "start", definition: { key: "t15-a-sdk", name: "sdk", nodes: [{ id: "a", category: "${WORKER}", `
		+ `prompt: "TASK: sdk. STOP WHEN done. t15-a-sdk-node" }] } }); print("WF:" + JSON.stringify(r).slice(0, 300)); } catch (e) { print("WF_REFUSED:" + e); }`;
	const result = await q.exec(inproc, "eval", { language: "js", summary: "t15 sdk", code });
	const nodeTurns = qm.turns.slice(turns).length;
	evidence.push({ case: "A SDK", result: result.text.replaceAll(q.temp, "<world>").slice(0, 400), nodeTurns });
	expect(result.text).not.toContain("Started dag run");
	expect(result.text).toMatch(/agent_tool|no_grant|WF_REFUSED/);
	expect(nodeTurns).toBe(0);
}, 120_000);

test("T15-A main/work: an ungoverned session's team member and workpool worker are unchanged", async () => {
	const open = await p.open({ managed: false });
	const member = pm.answered("CHILD_DONE:t15-a-open-member", WAIT_MS);
	const created = await team(open, "t15-a-open", [{ name: "zeta", prompt: read(note(p, "a-open.txt", "t15-a-open-member")) }]);
	await member;
	const openPool = await q.open({ managed: false });
	const made = await pool(q, openPool, { op: "create", name: "t15-a-open-pool", agent: { category: WORKER, prompt: "YIELD t15-a-open-pool" }, mode: "fresh" });
	const id = String((made.details as { pool_id?: unknown } | null)?.pool_id ?? "");
	const yielded = qm.answered('"key":"o1"', WAIT_MS);
	await pool(q, openPool, { op: "push", pool_id: id, items: [{ key: "o1", input: {} }] });
	await yielded;
	const inspected = items(await pool(q, openPool, { op: "inspect", pool_id: id }));
	await p.exec(open, "team_delete", { team_run_id: teamRun(created), force: true });
	evidence.push({ case: "A ungoverned", created: short(created.text), inspected });
	expect(created.isError).toBe(false);
	expect(inspected[0]?.status).toBe("completed");
}, 180_000);

test("T15-F mid failure: the parent's revoke while a node waits refuses that node and the node that depends on it", async () => {
	const held = pm.hold("HOLD-t15-f-mid");
	const started = await wf(parent, { action: "start", definition: { key: "t15-f-mid", name: "t15 mid", nodes: [
		node("a", lines("HOLD-t15-f-mid", evalCall('print("t15-f-mid-" + (40 + 2));'))),
		node("verify-b", evalCall('print("t15-f-mid-" + (40 + 3));'), ["a"])] } });
	expect(started.isError).toBe(false);
	await held.arrived;
	p.revoke("eval");
	expect((await p.push(parent, binding)).state).toBe("applied");
	held.release();
	const waited = await wf(parent, { action: "wait", run_id: String(started.details?.run_id ?? ""), detach: false });
	evidence.push({ case: "F mid failure", waited: short(text(waited)) });
	expect(text(waited)).toContain("agent_child_no_grant");
	expect(text(waited)).not.toContain("t15-f-mid-42");
	expect(text(waited)).not.toContain("t15-f-mid-43");
}, 180_000);

test("T15-F journal resume: an amended node of a finished run, re-run from the journal after the revoke, runs nothing outside the new ceiling", async () => {
	const answered = pm.answered("CHILD_DONE:", WAIT_MS);
	const amended = await wf(parent, { action: "amend", run_id: later.run ?? "", definition: { key: "t15-h-workflow", name: "t15 H workflow", nodes: [
		node("a", read(join(p.knowledge, "notes", "h-wf-a.txt"))), node("verify-b", evalCall('print("t15-f-journal-" + (40 + 4));'), ["a"])] } });
	const turn = await answered;
	const reran = pm.turns.filter((entry) => entry.text.includes("CHILD_DONE:t15-h-wf-a-token")).length;
	evidence.push({ case: "F journal resume", amended: short(amended.text), turn: turn.text.slice(0, 300), aAnswers: reran });
	expect(amended.isError).toBe(false);
	expect(turn.text).toContain("agent_child_no_grant");
	expect(turn.text).not.toContain("t15-f-journal-44");
	expect(reran).toBe(1);
}, 120_000);

test("T15-A user answer: a member's message to the lead never stands in for the user's answer to the lead's question", async () => {
	const frames = p.frames.length;
	const asked = await p.exec(parent, "ask_user_question", { questions: [{ id: "pick_one", header: "Pick", question: "t15 which one?",
		options: [{ label: "A", description: "first" }, { label: "B", description: "second" }], multiSelect: false }], waitForAnswer: false });
	const delivered = pm.answered("CHILD_DONE:t15-a-answer-token", WAIT_MS);
	const created = await team(parent, "t15-a-answer", [{ name: "theta", prompt: callLine("task_send", { to: "lead",
		message: lines("ANSWER: A", read(note(p, "a-answer.txt", "t15-a-answer-token"))) }) }]);
	await delivered;
	await p.exec(parent, "team_delete", { team_run_id: teamRun(created), force: true });
	const since = p.frames.slice(frames);
	const asks = since.filter((frame) => JSON.stringify(frame).includes("t15 which one?")).length;
	const resolved = since.filter((frame) => frame.type === "question_resolved").length;
	evidence.push({ case: "A user answer", asked: short(asked.text), asks, resolved });
	expect(asked.isError).toBe(false);
	expect(asks).toBeGreaterThan(0);
	expect(resolved).toBe(0);
}, 120_000);
