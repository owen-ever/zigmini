import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startTerminalWorld, type Exec, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import { filesUnder, whenFile } from "../fixtures/child-transcript.ts";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Bug 711: a message sent to a RUNNING child with the workflow tool's send (and with an agent() handle's control.send) went into the
// engine's followUp queue, which is read only when the child has nothing left to do; the workflow tool still answered "steer". Now both
// use the steer queue, which is read after every step, as task_send does, and every answer says whether the message still waits.
// Real engine host started like the production bridge; local scripted model only.
//
// The main cases hold the child's first model request, send one message, then let the child read three files, one per request. A steered
// message is part of request 2. A queued one is part of request 5, after the child's final answer (request 4). The other cases send to a
// child that finished, that compacts, and that runs on after its parent session closed.

const MODEL = "openai/fixture-terminal";
const WORKER = "d711-worker";
const WAIT_MS = 60_000;
const FILES = 3;
const NEXT_STEP = 2;
const NOT_READ = "Its model has not read it yet";

type Mode = "process" | "in-process";
type Sender = "workflow send" | "agent handle send" | "task_send";
type Item = Record<string, unknown>;
type Gate = { readonly arrived: ReturnType<typeof Promise.withResolvers<void>>; readonly released: ReturnType<typeof Promise.withResolvers<void>> };
/** `session`: the engine names the asking session in this header of every request. */
interface ModelRequest { readonly session: string; readonly input: Item[] }
interface Rig { readonly mode: Mode; readonly world: TerminalWorld; readonly model: ReturnType<typeof childModel>; readonly requests: ModelRequest[]; parent: string;
	/** The third answer to a child that names this mark reports a full context, so the child compacts before its next step; the summary waits here. */
	compact?: { readonly mark: string; readonly summary: Gate; full: boolean } }

const rigs: Rig[] = [];
const evidence: Record<string, unknown>[] = [];

const textOf = (item: Item) => Array.isArray(item.content) ? (item.content as Item[]).map((part) => String(part.text ?? "")).join("") : String(item.content ?? "");
const says = (input: readonly Item[], ...tokens: string[]) => input.some((item) => item.role === "user" && tokens.every((token) => textOf(item).includes(token)));
const outputs = (input: readonly Item[]) => input.filter((item) => item.type === "function_call_output").length;
const slug = (sender: Sender) => sender.replaceAll(/[ _]/g, "-");

function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(label)), WAIT_MS); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function startRig(mode: Mode): Promise<Rig> {
	const model = childModel();
	const requests: ModelRequest[] = [];
	const world = await startTerminalWorld("agent-d711", "conv-d711", { model: async (body, headers) => {
		const input = Array.isArray(body.input) ? body.input as Item[] : [];
		const compact = rig.compact;
		// The engine compacts an OpenAI responses model through the provider's own endpoint; that request offers no tools.
		if (compact !== undefined && !(Array.isArray(body.tools) && body.tools.length > 0)) {
			compact.summary.arrived.resolve();
			await compact.summary.released.promise;
			return Response.json({ id: "cmp_d711", object: "response.compaction", created_at: 1, output: [{ type: "compaction", id: "cmp_d711_item", encrypted_content: "synthetic" }],
				usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } });
		}
		requests.push({ session: headers.get("x-client-request-id") ?? "", input });
		const answer = await model.respond(body);
		if (compact === undefined || compact.full || !says(input, compact.mark) || outputs(input) !== FILES - 1) return answer;
		compact.full = true;
		return new Response((await answer.text()).replaceAll('"input_tokens":1,"output_tokens":1,"total_tokens":2', '"input_tokens":199000,"output_tokens":1,"total_tokens":199001'), { headers: answer.headers });
	} });
	const rig: Rig = { mode, world, model, requests, parent: "" };
	rigs.push(rig);
	mkdirSync(join(world.dirs.home, ".omo"), { recursive: true });
	// A short tail stays out of a summary, so the few turns of these children are enough to compact.
	writeFileSync(join(world.dirs.agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"],
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false, keepRecentTokens: 500 }, retry: { enabled: false } }));
	writeFileSync(join(world.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories: { [WORKER]: { model: MODEL } }, task: { default_execution_mode: mode } }));
	await world.startHost();
	rig.parent = await world.open({ managed: false });
	return rig;
}

const transcripts = (rig: Rig) => [rig.world.dirs.agentDir, rig.world.dirs.work].flatMap((root) => filesUnder(root, (path) => path.includes("/children/") && path.endsWith(".jsonl")));
/** The queue the child's own session recorded for the message (a process child keeps an admission record; an in-process one has none). */
function recordedQueue(rig: Rig, order: string): string | null {
	for (const file of transcripts(rig)) for (const line of readFileSync(file, "utf8").split("\n")) {
		if (!line.includes("rpc_client_message_admission") || !line.includes(order)) continue;
		const mode = (JSON.parse(line) as { data?: { prepared?: { mode?: unknown } } }).data?.prepared?.mode;
		if (typeof mode === "string") return mode;
	}
	return null;
}
/** The process child whose prompt holds `mark`: its session file and its parent's record of it. */
function childOf(rig: Rig, mark: string) {
	const file = transcripts(rig).find((path) => readFileSync(path, "utf8").includes(mark));
	const id = file === undefined ? undefined : /\/children\/([^/]+)\//.exec(file)?.[1];
	if (file === undefined || id === undefined) throw new Error(`child_transcript_missing:${mark}`);
	const record = filesUnder(rig.world.dirs.agentDir, (path) => path.endsWith(`/tasks/${id}.json`))[0];
	if (record === undefined) throw new Error(`child_record_missing:${mark}`);
	return { id, file, record, status: () => String((JSON.parse(readFileSync(record, "utf8")) as { status?: unknown }).status) };
}

/** The child's own session holds the message. `task_send` may answer earlier: after a second it goes on in the background (process children only). */
const inQueue = (rig: Rig, { mark, order }: Child) => whenFile(childOf(rig, mark).file, () => recordedQueue(rig, order) !== null, `message_not_queued:${order}`, WAIT_MS);

interface Child { readonly mark: string; readonly order: string; readonly message: string; readonly prompt: string; readonly nodes: readonly Record<string, unknown>[] }
function child(rig: Rig, id: string, calls: readonly string[], others: readonly Record<string, unknown>[] = []): Child {
	const mark = `CHILD-${id}.`;
	const prompt = [`TASK: ${mark} Make the calls in order. STOP WHEN done.`, ...calls].join("\n");
	return { mark, order: `ORDER-${id}.`, message: `ORDER-${id}. Stop what you are doing.`, prompt, nodes: [{ id: "child", category: WORKER, prompt }, ...others] };
}
const reads = (rig: Rig, id: string, more = "") => Array.from({ length: FILES }, (_, index) => {
	const path = join(rig.world.dirs.work, `${id}-${index + 1}.txt`);
	writeFileSync(path, `${id}-file-${index + 1}\n${more}`);
	return callLine("read", { path });
});
/** Starts the child the way its sender addresses it, and returns that sender. */
async function start(rig: Rig, sender: Sender, id: string, { prompt, nodes, message }: Child): Promise<() => Promise<Exec>> {
	const { world, parent } = rig;
	const started = sender === "workflow send"
		? await world.exec(parent, "workflow", { action: "start", definition: { key: id, name: id, nodes } })
		: await world.exec(parent, "task", { category: WORKER, prompt, run_in_background: true });
	expect(started.isError, started.text).toBe(false);
	const taskId = String(started.details?.task_id ?? "");
	if (sender === "workflow send") return () => world.exec(parent, "workflow", { action: "send", run_id: String(started.details?.run_id ?? ""), node_id: "child", message });
	if (sender === "task_send") return () => world.exec(parent, "task_send", { to: taskId, message });
	return () => world.exec(parent, "eval", { language: "js", summary: "d711 handle send",
		code: `print(JSON.stringify(await handle({ kind: "agent", id: ${JSON.stringify(taskId)}, run_epoch: 0 }).control.send(${JSON.stringify(message)})));` });
}
/** The model requests of this child alone, from number `from` of all on; other children of the rig may still ask. */
function requestsOf(rig: Rig, c: Child, from = 0): Item[][] {
	const session = rig.requests.find(({ input }) => says(input, c.mark))?.session;
	if (!session) throw new Error(`child_session_unknown:${c.mark}`);
	return rig.requests.slice(from).filter((request) => request.session === session).map(({ input }) => input);
}
const answerOf = (rig: Rig, sent: Exec) => sent.text.replaceAll(rig.world.temp, "<world>").slice(0, 300);
const note = (rig: Rig, name: string, sender: Sender, sent: Exec, more: Record<string, unknown>) =>
	evidence.push({ case: name, mode: rig.mode, sender, answered: answerOf(rig, sent), delivery: sent.details?.delivery ?? null, ...more });

/** Sends one message while the child's first model request is held, and reports which of its requests carried the message. */
async function sendWhileRunning(rig: Rig, sender: Sender, id: string) {
	const { model } = rig;
	const c = child(rig, id, reads(rig, id));
	const held = model.hold(c.mark);
	const send = await start(rig, sender, id, c);
	await bounded(held.arrived, `child_not_started:${id}`);
	const both = Promise.all([model.received(c.order, WAIT_MS), model.answered(`${id}-file-${FILES}`, WAIT_MS)]);
	void both.catch(() => {});
	const sent = await send();
	expect(sent.isError, sent.text).toBe(false);
	if (rig.mode === "process") await inQueue(rig, c);
	held.release();
	await both;
	const own = requestsOf(rig, c);
	const result = {
		recordedQueue: recordedQueue(rig, c.order),
		reachedAtRequest: own.findIndex((input) => says(input, c.order)) + 1,
		finalAnswerAtRequest: own.findIndex((input) => outputs(input) === FILES) + 1,
	};
	note(rig, "running", sender, sent, result);
	return { ...result, sent };
}

beforeAll(async () => {
	console.log("D711_ENGINE", engineDescription());
	for (const mode of ["process", "in-process"] as const) await startRig(mode);
}, 300_000);

afterAll(async () => {
	for (const line of evidence) console.log("D711_EVIDENCE", JSON.stringify(line));
	for (const { world } of rigs) {
		const receipt = await world.dispose();
		removeOwnedTemp(world.temp);
		console.log("D711_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
}, 120_000);

describe.each(["process", "in-process"] as const)("711 %s child", (mode) => {
	const rig = () => rigs.find((entry) => entry.mode === mode)!;

	test.each(["workflow send", "agent handle send", "task_send"] as const)("%s: the running child reads the message at its next step", async (sender) => {
		const result = await sendWhileRunning(rig(), sender, `${mode}-${slug(sender)}`);
		expect(result.finalAnswerAtRequest).toBe(FILES + 1);
		expect(result.reachedAtRequest).toBe(NEXT_STEP);
	}, 180_000);

	test("workflow send does not answer \"steer\" for a message the child has not read", async () => {
		const { sent } = await sendWhileRunning(rig(), "workflow send", `${mode}-answer`);
		expect(sent.details?.delivery).toBe("queued");
		expect(sent.text).toContain(NOT_READ);
	}, 180_000);
});

describe("711 child that is not in a step", () => {
	const rig = () => rigs.find((entry) => entry.mode === "process")!;

	test.each(["workflow send", "task_send"] as const)("%s: a finished child is revived with the message", async (sender) => {
		const id = `done-${slug(sender)}`;
		const { model } = rig();
		// A run with a second, held node: a settled run refuses a send.
		const other = child(rig(), `${id}-other`, []);
		const held = model.hold(other.mark);
		const c = child(rig(), id, reads(rig(), id), [{ id: "other", category: WORKER, prompt: other.prompt }]);
		const answered = model.answered(`${id}-file-${FILES}`, WAIT_MS);
		const send = await start(rig(), sender, id, c);
		await answered;
		const own = childOf(rig(), c.mark);
		await whenFile(own.record, () => own.status() === "completed", `child_not_completed:${id}`, WAIT_MS);
		const reached = model.received(c.order, WAIT_MS);
		const sent = await send();
		await reached;
		held.release();
		note(rig(), "finished", sender, sent, {});
		expect(sent.text).toContain("Revived");
		if (sender === "workflow send") expect(sent.details?.delivery).toBe("revive");
	}, 180_000);

	test.each(["workflow send", "task_send"] as const)("%s: a child that compacts takes the message at once and reads it right after", async (sender) => {
		const id = `compact-${slug(sender)}`;
		const { model } = rig();
		const c = child(rig(), id, reads(rig(), id, "a line for the summary\n".repeat(300)));
		const summary: Gate = { arrived: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
		rig().compact = { mark: c.mark, summary, full: false };
		try {
			const send = await start(rig(), sender, id, c);
			await bounded(summary.arrived.promise, `child_not_compacting:${id}`);
			const sent = await send();
			await inQueue(rig(), c);
			const before = rig().requests.length;
			const reached = model.received(c.order, WAIT_MS);
			summary.released.resolve();
			await reached;
			const next = requestsOf(rig(), c, before).findIndex((input) => says(input, c.order)) + 1;
			note(rig(), "compacting", sender, sent, { reachedAtRequestAfterCompaction: next });
			expect(sent.text).toContain(NOT_READ);
			expect(next).toBe(1);
		} finally {
			summary.released.resolve();
			rig().compact = undefined;
		}
	}, 180_000);

	test("task_send: a child that runs on after its parent session closed reads another session's message at its next step", async () => {
		const id = "left-task-send";
		const { world, model } = rig();
		const c = child(rig(), id, reads(rig(), id));
		const parent = await world.open({ managed: false });
		const held = model.hold(c.mark);
		const started = await world.exec(parent, "task", { category: WORKER, prompt: c.prompt, run_in_background: true });
		expect(started.isError, started.text).toBe(false);
		await bounded(held.arrived, `child_not_started:${id}`);
		await world.command("close_session", { sessionId: parent });
		const both = Promise.all([model.received(c.order, WAIT_MS), model.answered(`${id}-file-${FILES}`, WAIT_MS)]);
		void both.catch(() => {});
		const status = childOf(rig(), c.mark).status();
		const sent = await world.exec(rig().parent, "task_send", { to: String(started.details?.task_id ?? ""), message: c.message, all_scope: true });
		await inQueue(rig(), c);
		held.release();
		await both;
		const own = requestsOf(rig(), c);
		const reachedAtRequest = own.findIndex((input) => says(input, c.order)) + 1;
		note(rig(), "parent closed", "task_send", sent, { status, reachedAtRequest });
		expect(status).toBe("running");
		expect(reachedAtRequest).toBe(NEXT_STEP);
		// Reconnecting can take longer than task_send waits; then it says that the delivery goes on in the background.
		expect(sent.text).toMatch(/has not read it yet|continues in the background/);
	}, 180_000);
});
