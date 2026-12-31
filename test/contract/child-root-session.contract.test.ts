import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cancelHeavy } from "../../src/heavy-cancel.ts";
import { workOrder } from "../../src/heavy-capacity-publisher.ts";
import { heavyOwned, heavySlotsDir, type HeavySnapshot, readHeavySlots, readSessionHeader } from "../../src/heavy-slots.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import { startTerminalWorld, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { filesUnder, whenFile } from "../fixtures/child-transcript.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Bug 965: the first line of a sub task's session file names its root session (`spawnedBy`), and the gateway finds the owner of a sub
// task's heavy command by it. The engines 5.1.188-zgw.1 to 0.0.5-beta left it out, because the task tool could not read their version
// name. The heavy commands of sub tasks then stood on no work card, kept their old place when the work was moved to the front, and
// could not be cancelled by the parent or a sibling. Real engine host started like the production bridge, a real sub task, the
// repository's heavy-slot runner in this world's own slot folder; local scripted model only.

const ROOT = join(import.meta.dir, "../..");
const WORKER = "b965-worker";
const WAIT_MS = 60_000;
/** One build runs at a time, so a second one waits. */
const BUILD = [process.execPath, join(ROOT, "host/heavy-slot.ts"), "run", "build", "--", "/usr/bin/tail", "-f", "/dev/null"];
/** A sub task runs its commands through its eval tool. */
const shellCall = (command: string) => callLine("eval", { language: "js", summary: "b965 child command",
	code: `print("OUT:" + (await tool.bash(${JSON.stringify({ command })})).text);` });
const m = childModel();
let w: TerminalWorld;
let slots = "";
let holds = 0;

const sessionId = (path: string) => readSessionHeader(path).id;
const settings = (task: Record<string, unknown> = {}) => writeFileSync(join(w.dirs.home, ".omo", "omo.json"),
	JSON.stringify({ categories: { [WORKER]: { model: "openai/fixture-terminal" } }, task: { default_execution_mode: "process", ...task } }));

function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(label)), WAIT_MS); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The slot folder once `ready` holds; checked on every change below it. */
function whenSlots(ready: (snapshot: HeavySnapshot) => boolean, label: string): Promise<HeavySnapshot> {
	const done = Promise.withResolvers<HeavySnapshot>();
	const check = () => { const snapshot = readHeavySlots(slots); if (ready(snapshot)) done.resolve(snapshot); };
	const watcher = watch(slots, { recursive: true }, check);
	check();
	return bounded(done.promise, label).finally(() => watcher.close());
}

/** A background sub task of `parent`: its session file once it opened one, and the reason in its record when it ended without a turn. */
async function launch(parent: string, prompt: string) {
	const started = await w.exec(parent, "task", { category: WORKER, prompt, run_in_background: true });
	const id = String(started.details?.task_id ?? "");
	const record = filesUnder(w.dirs.agentDir, (path) => path.endsWith(`/tasks/${id}.json`))[0];
	if (record === undefined) throw new Error(`child_not_started:${started.text.slice(0, 400)}`);
	return { id, record,
		session: () => filesUnder(w.dirs.agentDir, (path) => path.includes(`/children/${id}/sessions/`) && path.endsWith(".jsonl"))[0],
		refusal: () => (JSON.parse(readFileSync(record, "utf8")) as { readonly error_message?: string }).error_message };
}
const spawnedBy = (file: string) => (JSON.parse(readFileSync(file, "utf8").split("\n", 1)[0]!) as { readonly spawnedBy?: unknown }).spawnedBy;

/** A sub task seen at its first model request; `calls` are the tools it then uses. A refused start fails with its reason. */
async function startChild(parent: string, calls = "") {
	const gate = `HOLD-b965-${++holds}`;
	const held = m.hold(gate);
	const child = await launch(parent, `${gate} ${calls}`);
	await Promise.race([held.arrived, whenFile(child.record, () => child.refusal() !== undefined, `child_turn_not_started:${gate}`, WAIT_MS)
		.then(() => { throw new Error(`child_refused:${child.refusal()}`); })]);
	const file = child.session();
	if (file === undefined) throw new Error(`child_session_file_missing:${child.id}`);
	return { id: child.id, file, release: () => held.release() };
}

async function rootSession() {
	const session = await w.open({ managed: false });
	const { durableSessionId, sessionFile } = await w.identity(session);
	return { session, id: durableSessionId, file: sessionFile };
}

beforeAll(async () => {
	console.log("B965_CONTRACT_ENGINE", engineDescription());
	w = await startTerminalWorld("agent-b965", "conv-b965", { model: (body) => m.respond(body) });
	// The daemon that runs a sub task takes over HOME, but not ZIGMINI_HOME, so its commands use the slot folder of the default install.
	slots = heavySlotsDir({ HOME: w.dirs.home });
	mkdirSync(slots, { recursive: true });
	mkdirSync(join(w.dirs.home, ".omo"), { recursive: true });
	settings();
	await w.startHost();
}, 300_000);

afterAll(async () => {
	if (!w) return;
	const receipt = await w.dispose();
	removeOwnedTemp(w.temp);
	console.log("B965_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
}, 120_000);

test("965: the first line of a sub task's session file names its parent, its root session and its task", async () => {
	const root = await rootSession();
	const child = await startChild(root.session);
	child.release();
	expect(spawnedBy(child.file)).toEqual({ parentSessionId: root.id, rootSessionId: root.id, taskId: child.id });
	expect(readSessionHeader(child.file).root).toBe(root.id);
}, 180_000);

test("965: a sub task's heavy command belongs to its root work: on the card, in the order, and for a cancel by the parent or a sibling", async () => {
	const root = await rootSession();
	const other = await rootSession();
	const sibling = await startChild(root.session);
	sibling.release();
	const holder = Bun.spawn(BUILD, { cwd: w.dirs.work, stdin: "ignore", stdout: "ignore", stderr: "ignore",
		env: { PATH: process.env.PATH, HOME: w.dirs.home, TMPDIR: w.dirs.tmp } });
	const cancel = (pid: number, file?: string) => cancelHeavy(slots, pid, { env: file === undefined ? {} : { PI_SESSION_FILE: file }, notice: () => {} });
	try {
		await whenSlots(({ holders, waiting }) => [...holders, ...waiting].some(({ pid }) => pid === holder.pid), "holder_not_in_a_slot");
		for (const caller of [root.file, sibling.file]) {
			const child = await startChild(root.session, shellCall(BUILD.join(" ")));
			child.release();
			const name = child.file.split("/").at(-1);
			const snapshot = await whenSlots(({ waiting }) => waiting.some(({ session }) => session === name), "child_command_not_waiting");
			const { pid } = snapshot.waiting.find(({ session }) => session === name)!;
			expect(heavyOwned(snapshot, root.file, sessionId).waiting.map((wait) => wait.pid)).toEqual([pid]);
			expect(heavyOwned(snapshot, other.file, sessionId).waiting).toEqual([]);
			const works = [{ id: "work-b965", sessionPath: root.file, createdAt: "2026-12-31T00:00:00.000Z" }];
			expect(workOrder(snapshot, { works, priorities: new Map([["work-b965", 0]]), sessionId }).get(pid)?.priority).toBe(0);
			expect(await cancel(pid, other.file)).toBe(4);
			expect(await cancel(pid, caller)).toBe(0);
			await whenSlots(({ holders, waiting }) => ![...holders, ...waiting].some((command) => command.pid === pid), "child_command_not_ended");
		}
	} catch (error) {
		console.log("B965_CONTRACT_STATE", JSON.stringify({ slots: readdirSync(slots), turns: m.turns.slice(-4).map(({ tools, call, text }) => ({ tools, call, text })) }).replaceAll(w.temp, "<world>"));
		throw error;
	} finally {
		const { holders, waiting } = readHeavySlots(slots);
		await Promise.all([...holders, ...waiting].map(({ pid }) => cancel(pid)));
		await whenSlots((left) => left.holders.length + left.waiting.length === 0, "commands_left");
		await bounded(holder.exited, "holder_not_ended").finally(() => holder.kill("SIGKILL"));
	}
}, 300_000);

// The version name decides only about the start, so this looks at the start.
test("965: with task.allowedProviders set a sub task on a listed provider is not refused at its start", async () => {
	settings({ allowedProviders: ["openai"] });
	try {
		const root = await rootSession();
		const child = await launch(root.session, "hello");
		const opened = () => { const file = child.session(); return file !== undefined && sessionId(file) !== null ? file : undefined; };
		await whenFile(child.record, () => opened() !== undefined || child.refusal() !== undefined, "child_neither_opened_nor_refused", WAIT_MS);
		const file = opened();
		if (file === undefined) throw new Error(`child_refused:${child.refusal()}`);
		expect(spawnedBy(file)).toEqual({ parentSessionId: root.id, rootSessionId: root.id, taskId: child.id });
	} finally {
		settings();
	}
}, 180_000);
