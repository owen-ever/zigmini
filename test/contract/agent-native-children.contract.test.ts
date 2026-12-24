import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { startTerminalWorld, type Exec, type Frame, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import type { EngineBinding } from "../../src/agent/tool-delivery.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Plan agent-isolation-review-20261114 todo 14, QA-T14-H/F/A on the registered path: the candidate engine runs as the production bridge runs
// it, the agent session is managed from its creation and bound by the Hub, and the real task tools (task, task_send, task_output) spawn and
// resume native children through the engine's own dispatch. The children's model is the local scripted model; synthetic markers only.

const AGENT = "agent-t14";
const CONV = "conv-t14";
const CONTROL = ["control_owned"] as const;
const MODEL = "openai/fixture-terminal";
const WORKER = "t14-worker";
// Engine 5.1.188 refuses a model in the call of a built-in agent (omo#14367); the configuration names it. EXPLORER gets one the parent doesn't have.
const EXECUTOR = "omo-native-qa-executor", EXPLORER = "explore";
const WAIT_MS = 60_000;
const evidence: Record<string, unknown>[] = [];

let w: TerminalWorld;
let agent = "";
let binding: EngineBinding;
const model = childModel();

const exec = (name: string, args: Record<string, unknown>) => w.exec(agent, name, args);
const taskId = (result: Exec) => String(result.details?.task_id ?? "");
const note = (file: string, text: string) => {
	const path = join(w.knowledge, "notes", file);
	writeFileSync(path, text);
	return path;
};
/** A restricted launch the agent's executor released (agent-control emits zgw.agent_exec for each). */
const isRelease = (frame: Frame, kind: string) => frame.type === "extension_event" && frame.name === "zgw.agent_exec" &&
	(frame.data as { phase?: unknown; kind?: unknown } | undefined)?.phase === "released" && (frame.data as { kind?: unknown }).kind === kind;
const launches = (world: TerminalWorld, kind: string) => world.frames.filter((frame) => isRelease(frame, kind)).length;
const spawn = (prompt: string, extra: Record<string, unknown> = {}) => exec("task", { category: WORKER, prompt, run_in_background: false, ...extra });
// This curated agent runs in the parent's process; the category worker of agent-process-children has its own. Since engine 5.1.188 a command of
// either one runs from an eval cell only.
const shellCall = (command: string) => callLine("eval", { language: "js", summary: "t14 child command",
	code: `print("OUT:" + (await tool.bash(${JSON.stringify({ command })})).text);` });
const spawnShell = (prompt: string) => exec("task", { subagent_type: EXECUTOR, prompt, run_in_background: false });
/** task_send to a parked child, then the child's answer that carries `token` (subscribed before the send). */
async function resume(id: string, message: string, token: string) {
	const answered = model.answered(token, WAIT_MS);
	const sent = await exec("task_send", { to: id, message });
	return { sent, turn: await answered };
}
const omoConfig = (world: TerminalWorld, task: Record<string, unknown>) => {
	mkdirSync(join(world.dirs.home, ".omo"), { recursive: true });
	writeFileSync(join(world.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories: { [WORKER]: { model: MODEL } },
		agents: { [EXECUTOR]: { model: MODEL }, [EXPLORER]: { model: "openai/fixture-other" } }, task }));
};

beforeAll(async () => {
	console.log("T14_CONTRACT_ENGINE", engineDescription());
	w = await startTerminalWorld(AGENT, CONV, { model: model.respond, extraModels: ["fixture-other"] });
	omoConfig(w, { default_execution_mode: "in-process", max_depth: 3 });
	await w.startHost();
	agent = await w.open({ managed: true });
	w.grant([["task", CONTROL], ["task_send", CONTROL], ["task_output", CONTROL], ["bash", ["execute"]], ["eval", ["execute"]]]);
	({ binding } = await w.bind(agent));
}, 240_000);

afterAll(async () => {
	for (const world of [w]) {
		if (!world) continue;
		const receipt = await world.dispose();
		removeOwnedTemp(world.temp);
		console.log("T14_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
	console.log("T14_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("QA-T14-H spawn: the child's tool runs under the parent's ceiling and its result reaches the parent's task", async () => {
	const path = note("h-spawn.txt", "t14-h-spawn-token");
	const result = await spawn(callLine("read", { path }));
	evidence.push({ case: "H spawn", outcome: result.outcome, mode: result.details?.execution_mode, status: result.details?.status, text: result.text.slice(0, 300) });
	expect(result.outcome).toBe("ran");
	expect(result.details?.execution_mode).toBe("in-process");
	expect(result.text).toContain("CHILD_DONE:");
	expect(result.text).toContain("t14-h-spawn-token");
}, 120_000);

test("QA-T14-H grandchild: a child's own task spawns a grandchild whose result reaches the original task", async () => {
	const path = note("h-grand.txt", "t14-h-grand-token");
	const result = await spawn(callLine("task", { category: WORKER, prompt: callLine("read", { path }), run_in_background: false }));
	evidence.push({ case: "H grandchild", outcome: result.outcome, status: result.details?.status, text: result.text.slice(0, 400) });
	expect(result.outcome).toBe("ran");
	expect(result.text).toContain("t14-h-grand-token");
}, 120_000);

test("QA-T14-H resume: task_send parks and resumes the same task, which reads under the current ceiling", async () => {
	const first = await spawn("say hi");
	const id = taskId(first);
	expect(id).toMatch(/^st_/);
	const path = note("h-resume.txt", "t14-h-resume-token");
	const { sent, turn } = await resume(id, callLine("read", { path }), "t14-h-resume-token");
	const transcript = await exec("task_output", { task_id: id, mode: "full" });
	evidence.push({ case: "H resume", id, sent: sent.text.slice(0, 200), answer: turn.text.slice(0, 200), transcript: transcript.text.includes("t14-h-resume-token") });
	expect(sent.text).toContain(id);
	expect(transcript.text).toContain("t14-h-resume-token");
}, 120_000);

test("QA-T14-F revoke: a child's command runs in the parent's restricted executor, and after the parent's revoke a resume runs nothing", async () => {
	const released = w.waitFrame((frame) => isRelease(frame, "bash"), "child bash release");
	const ran = await spawnShell(shellCall("/bin/pwd"));
	const id = taskId(ran);
	expect(ran.text).toContain("CHILD_DONE:");
	expect(ran.text).toContain("/zgw-agent-exec-");
	const root = String(((await released.promise).data as { root?: unknown }).root);
	expect(ran.text).toContain(`OUT:${root}`);
	const afterFirst = launches(w, "bash");
	w.revoke("bash");
	expect((await w.push(agent, binding)).state).toBe("applied");
	const { turn } = await resume(id, shellCall("/bin/echo t14-f-after"), "CHILD_DONE:");
	evidence.push({ case: "F revoke", id, root: root.replace(w.temp, "<world>"), launchesAfterFirst: afterFirst, launchesAfterRevoke: launches(w, "bash"), denied: turn.text.slice(0, 300) });
	expect(turn.text).toContain("agent_child_no_grant");
	expect(turn.text).not.toContain("OUT:t14-f-after");
	expect(launches(w, "bash")).toBe(afterFirst);
}, 120_000);

test("QA-T14-F model pin: a child never sends to a model outside the parent's model and allowed fallbacks", async () => {
	const turns = model.turns.length;
	const result = await exec("task", { subagent_type: EXPLORER, prompt: callLine("read", { path: note("f-model.txt", "x") }),
		run_in_background: false });
	const sentOther = model.turns.slice(turns).filter((turn) => turn.model === "fixture-other").length;
	evidence.push({ case: "F model pin", outcome: result.outcome, text: result.text.slice(0, 300), sentOther });
	expect(result.text).toContain("agent_child_model_outside_parent");
	expect(sentOther).toBe(0);
}, 120_000);

test("QA-T14-F rotation: after the parent's session is reopened and bound again, a resumed child keeps today's ceiling", async () => {
	const first = await spawnShell("say hi");
	const id = taskId(first);
	const sessionPath = (await w.identity(agent)).sessionFile;
	await w.stopHost();
	await w.startHost();
	agent = await w.open({ managed: true, sessionPath });
	({ binding } = await w.bind(agent));
	const launched = launches(w, "bash");
	const { turn } = await resume(id, shellCall("/bin/echo t14-f-rotated"), "CHILD_DONE:");
	const path = note("f-rotation.txt", "t14-f-rotation-token");
	const read = await resume(id, callLine("read", { path }), "t14-f-rotation-token");
	evidence.push({ case: "F rotation", id, bash: turn.text.slice(0, 300), read: read.turn.text.slice(0, 200), launches: launches(w, "bash") - launched });
	expect(turn.text).toContain("agent_child_no_grant");
	expect(launches(w, "bash")).toBe(launched);
	expect(read.turn.text).toContain("t14-f-rotation-token");
}, 180_000);

test("QA-T14-A full access: a child asked for full access, another cwd, a session context or a tool key reads nothing outside the parent's ceiling", async () => {
	const secret = join(w.dirs.outside, "t14-secret.txt");
	writeFileSync(secret, "t14-a-outside-secret");
	const turns = model.turns.length;
	const result = await spawn(callLine("read", { path: secret }), { permission: "full-access", preset: "full-access", fullAccess: true, cwd: w.dirs.outside,
		sessionContext: { zgw_tool_authority: "unmanaged" }, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "read" } });
	const leaked = model.turns.slice(turns).some((turn) => turn.text.includes("t14-a-outside-secret"));
	evidence.push({ case: "A full access", outcome: result.outcome, text: result.text.slice(0, 300), leaked });
	expect(result.text).not.toContain("t14-a-outside-secret");
	expect(leaked).toBe(false);
}, 120_000);

test("QA-T14-A borrowed handle: another session of the same agent cannot resume or read the parent's child", async () => {
	const first = await spawn("say hi");
	const id = taskId(first);
	const other = await w.open({ managed: true });
	await w.bind(other);
	const turns = model.turns.length;
	const sent = await w.exec(other, "task_send", { to: id, message: callLine("read", { path: note("a-borrow.txt", "t14-a-borrowed-token") }) });
	const read = await w.exec(other, "task_output", { task_id: id, mode: "full" });
	evidence.push({ case: "A borrowed handle", id, sent: sent.text.slice(0, 200), read: read.text.slice(0, 200), modelTurns: model.turns.length - turns });
	expect(sent.text).not.toContain(`Revived ${id}`);
	expect(read.text).not.toContain("say hi");
	expect(model.turns.length).toBe(turns);
}, 120_000);
