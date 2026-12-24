import { AssertionError, deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { patchedSource, patchFile, upstreamSource, type PatchedSource } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// A child task that is cut off again while it continues after a first cut. The engine continues a cut child once, with a
// fixed prompt. When the last turn in the session file is that continuation, nobody continues the child again, and an
// in-process child was then delivered as completed with the text of an earlier turn. On a task host the same child ended as
// "interrupted" without a cause, which is never announced, so a caller that waits for the notice waited for ever.
// The child-cut-twice patch ends both as an error that says the child was cut off.
//
// The guards run the real respawn, in-process runner, reattach, outcome tracker, record store and notice rules on session
// files they write. Only the model session and the engine barrel are stand-ins. No model call and no network.
const NAME = "child-cut-twice";
const PATCH = patchFile("omo", NAME);
const SRC = "packages/senpi-task/src";
const ENTRIES = ["manager/runner.ts", "manager/manager-respawn.ts", "manager/manager-reattach.ts", "manager/manager-outcome.ts", "manager/child-facts.ts",
	"manager/model-refusals.ts", "runners/in-process.ts", "runners/rpc-host/reconcile-turn.ts", "runners/pending-async-work.ts", "state/record.ts",
	"store/record-store.ts", "completion/routing.ts", "completion/notification.ts", "dag/infrastructure-retry.ts"] as const;
type Entry = (typeof ENTRIES)[number];

type Loose = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
interface Outcome { readonly status: string; readonly finalResponse?: string; readonly failure?: { readonly kind: string; readonly message: string } }
interface TaskRow extends Loose { readonly task_id: string; readonly status: string; readonly model: string; readonly final_response?: string; readonly error_message?: string; readonly failure_kind?: string }
interface Store { save(record: Loose): void; load(id: string): TaskRow | null }
interface ChildHandle extends Loose { waitForOutcome(): Promise<Outcome>; dispose(): Promise<void> }
export interface Modules {
	readonly at: (entry: Entry, name: string) => unknown;
	readonly targets: readonly string[];
}
/** `without`: the series up to this patch. `stock`: the unmodified upstream source, which needs no patch file. */
export type EngineKind = "patched" | "without" | "stock";

/** The patch changes files of three folders, so the whole package source is written into a fresh sibling of src/ and loaded there. */
async function place(source: PatchedSource): Promise<Map<Entry, Loose>> {
	const mirror = join(source.tree, `${SRC}-guard-${crypto.randomUUID()}`);
	const modules = new Map<Entry, Loose>();
	try {
		for (const file of readdirSync(join(source.tree, SRC), { recursive: true, encoding: "utf8" })) {
			if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file.includes("__")) continue;
			mkdirSync(dirname(join(mirror, file)), { recursive: true });
			writeFileSync(join(mirror, file), source.read(`${SRC}/${file}`));
		}
		for (const entry of ENTRIES) modules.set(entry, await import(join(mirror, entry)) as Loose);
	} finally {
		rmSync(mirror, { recursive: true, force: true });
	}
	return modules;
}

export async function load(src: string, root: string, engine: EngineKind = "patched"): Promise<Modules> {
	const source = engine === "stock" ? upstreamSource("omo") : await patchedSource(src, root, "omo", NAME, { without: engine === "without" });
	const modules = await place(source);
	return {
		targets: source.targets,
		at(entry, name) {
			const value = modules.get(entry)?.[name];
			if (value === undefined) throw new Error(`engine_source_export_missing:${entry}:${name}`);
			return value;
		},
	};
}
const call = (m: Modules, entry: Entry, name: string, ...args: unknown[]): unknown => (m.at(entry, name) as Fn)(...args);

/** The value of promise, or an assertion failure once 20 s pass first: a signal that never comes fails the guard. */
async function within<T>(what: string, promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new AssertionError({ message: `${what} did not happen` })), 20_000); });
	return await Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function inTemp<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-child-cut-twice-"));
	try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

// --- Session files ------------------------------------------------------------------------------------------------------

/** A row of the session file. A string is written as it is and gets no line end: a record the stop damaged. */
type Row = Loose | string;
const FIRST_PROMPT = "first prompt";
const NOTE = "I read the code. Next I run the build.";
const STEP = "The build is through. Next I run the tests.";
const HALF = "The tests pa";
const DONE = "All tests pass.";
const CONTINUED = "continued answer";

const row = (id: string, message: Loose): Loose => ({ type: "message", id, message });
const text = (value: string): Loose => ({ type: "text", text: value });
const user = (id: string, value: string): Loose => row(id, { role: "user", content: [text(value)] });
const answer = (id: string, value: string, stopReason = "stop"): Loose => row(id, { role: "assistant", stopReason, content: [text(value)] });
const toolCall = (id: string, value: string): Loose => row(id, { role: "assistant", stopReason: "toolUse", content: [text(value), { type: "toolCall", id: `call-${id}`, name: "bash", arguments: {} }] });
const toolResult = (id: string, of: string): Loose => row(id, { role: "toolResult", toolCallId: `call-${of}`, toolName: "bash", content: [text("ok")] });
const custom = (customType: string, data: Loose = {}): Loose => ({ type: "custom", customType, data });
const lifecycle = (background: readonly Loose[]): Loose => custom("session-lifecycle", { state: background.length > 0 ? "waiting_background" : "idle", seq: 1, epoch: 1, role: "child", waitingOn: { children: 0, human: [], background } });
const HOOK_MESSAGE: Loose = { type: "custom_message", customType: "hook-context", content: "context of a hook", display: false };
const DAMAGED = "{\"type\":\"message\",\"id\":\"a9\",\"message\":{\"role\":\"assis";

const HEAD: readonly Row[] = [{ type: "session", id: "child-session", timestamp: "2026-12-23T00:00:00.000Z" }, user("u1", FIRST_PROMPT)];
/** The first cut: the host went away while a tool ran. */
const CUT_ONCE: readonly Row[] = [...HEAD, toolCall("a1", NOTE)];
const continuation = (m: Modules): string => m.at("runners/rpc-host/reconcile-turn.ts", "HOST_RESPAWN_CONTINUATION") as string;
/** The new host sent the continuation. What `rows` adds is what the child got done before the second cut, or its end. */
const cutOnceThen = (m: Modules, ...rows: readonly Row[]): readonly Row[] => [...CUT_ONCE, user("u2", continuation(m)), ...rows];
/** The child had answered with a note while its background job still ran. */
const WAITED: readonly Row[] = [...HEAD, answer("a1", NOTE), lifecycle([{ source: "terminal", activeCount: 1, items: [{ label: "build" }] }])];

function sessionFile(dir: string, rows: readonly Row[]): string {
	const path = join(dir, "child.jsonl");
	writeFileSync(path, rows.map((entry) => typeof entry === "string" ? entry : `${JSON.stringify(entry)}\n`).join(""));
	return path;
}

// --- The child and its caller -------------------------------------------------------------------------------------------

interface Message { readonly role?: string; readonly stopReason?: string; readonly content?: readonly { readonly type?: string; readonly text?: string }[] }

/**
 * The model session of a reopened child. Its last assistant text follows AgentSession.getLastAssistantText and the engine's
 * loader: a line that does not parse is skipped, and so is an aborted message without content.
 */
function modelSession(path: string) {
	const messages = readFileSync(path, "utf8").split("\n").flatMap((line): Message[] => {
		try {
			const entry = JSON.parse(line) as { readonly type?: string; readonly message?: Message };
			return entry.type === "message" && entry.message !== undefined ? [entry.message] : [];
		} catch {
			return [];
		}
	});
	const prompts: string[] = [];
	const listeners = new Set<(event: Loose) => void>();
	return {
		prompts,
		session: {
			sessionId: "child-session",
			prompt: async (value: string) => {
				prompts.push(value);
				const message: Message = { role: "assistant", stopReason: "stop", content: [{ type: "text", text: CONTINUED }] };
				messages.push(message);
				for (const listener of [...listeners]) listener({ type: "message_end", message });
			},
			steer: async () => "handled", followUp: async () => "handled", abort: async () => {},
			subscribe: (listener: (event: Loose) => void) => { listeners.add(listener); return () => listeners.delete(listener); },
			getLastAssistantText: () => {
				const last = messages.filter((message) => message.role === "assistant" && !(message.stopReason === "aborted" && message.content?.length === 0)).at(-1);
				return last?.content?.map((part) => part.type === "text" ? part.text ?? "" : "").join("").trim() || undefined;
			},
			dispose() {},
		},
	};
}

/** Runs `use` with a stand-in engine barrel, which the runner's resume loads; the state of the process comes back. */
async function withBarrel<T>(use: () => Promise<T>): Promise<T> {
	const key = Symbol.for("omo.senpi-task.senpiBarrel");
	const holder = globalThis as { [key]?: unknown };
	const previous = holder[key];
	const settings = { getGlobalSettings: () => ({}), getProjectSettings: () => ({}) };
	const module = {
		SessionManager: { open: (path: string) => ({ path }) },
		SettingsManager: { create: () => settings, fromStorage: () => settings },
		DefaultResourceLoader: class {},
		getAgentDir: () => "/agent",
	};
	holder[key] = { module, promise: Promise.resolve(module), exports: undefined };
	try { return await use(); } finally { holder[key] = previous; }
}

/** What the caller has of the child once its record ended. */
interface Seen {
	readonly status: string;
	/** The answer on the record. */
	readonly text: string | undefined;
	/** Whether the caller gets a completion notice, and the text of that notice. */
	readonly announced: unknown;
	readonly notice: string;
	readonly record: TaskRow;
}

function runningTask(m: Modules, dir: string): { readonly store: Store; readonly record: TaskRow } {
	const store = call(m, "store/record-store.ts", "createTaskRecordStore", { project_dir: dir, task: { state_dir: join(dir, "tasks") } }) as Store;
	const created = call(m, "state/record.ts", "createTaskRecord", { parent_session_id: "parent-session", root_session_id: "parent-session", depth: 1, execution_mode: "in-process", model: "fixture/model", notify_on_terminal: true }) as TaskRow;
	const record: TaskRow = { ...created, status: "running", host_pid: process.pid, spawn_spec: { version: 1, cwd: dir, prompt: FIRST_PROMPT } };
	store.save(record);
	return { store, record };
}

/** Binds the reopened child to its record through the real reattach and outcome tracker, and waits for the end of the record. */
async function deliver(m: Modules, store: Store, record: TaskRow, handle: ChildHandle): Promise<Seen> {
	const id = record.task_id;
	const ended = Promise.withResolvers<void>();
	const now = () => Date.now();
	const tracker = call(m, "manager/manager-outcome.ts", "createOutcomeTracker", {
		store, now, liveHandle: () => handle, tryLoad: (task: string) => store.load(task), runStatsSnapshot: () => undefined,
		releaseSlot: () => undefined, forget: () => undefined, settleWaiters: () => ended.resolve(), tryRuntimeFallback: async () => false,
	}) as { trackOutcome(id: string, handle: unknown, model: string, epoch: number): void };
	const attached = await (call(m, "manager/manager-reattach.ts", "reattachManagedTask", {
		record, handle, store, hostPid: process.pid, now, isAttached: () => false,
		attachLive: () => call(m, "manager/child-facts.ts", "subscribeChildFacts", {
			handle, taskId: id, store, now, runStats: new Map(), fallbackExhaustions: new WeakSet(), reopen: async () => {},
			onExtensionEvent: () => undefined, onLiveness: () => undefined, onLivenessNotice: () => undefined,
		}),
		detachLive: () => undefined, destroyAttached: async () => {},
		armOutcome: (_record: unknown, _handle: unknown, epoch: number) => tracker.trackOutcome(id, handle, record.model, epoch),
	}) as Promise<{ readonly ok: boolean; readonly reason?: string }>);
	ok(attached.ok, String(attached.reason));
	if (store.load(id)!.status === "running") await within("the end of the task record", ended.promise);
	const last = store.load(id)!;
	const details = call(m, "completion/notification.ts", "buildCompletionDetails", last) as { readonly final_response: string };
	return { status: last.status, text: last.final_response, announced: call(m, "completion/routing.ts", "shouldNotifyRecord", last), notice: details.final_response, record: last };
}

interface Revived extends Seen { readonly prompts: readonly string[]; readonly outcome: Outcome }

/** A new host brings an in-process child back from `rows`. `prompts` is what its model session was sent. */
async function revive(m: Modules, rows: readonly Row[]): Promise<Revived> {
	return await inTemp(async (dir) => {
		const { store, record } = runningTask(m, dir);
		const path = sessionFile(dir, rows);
		const { session, prompts } = modelSession(path);
		const Runner = m.at("runners/in-process.ts", "InProcessRunner") as new (options: Loose) => object;
		const runner = call(m, "manager/runner.ts", "createInProcessManagedRunner", new Runner({ createSession: async () => session }), () => ({ agentDir: dir }));
		const unused = async () => { throw new Error("no other child is started"); };
		const result = await withBarrel(() => call(m, "manager/manager-respawn.ts", "respawnManagedTask", {
			beforeLaunch: () => undefined, record, sessionPath: path, stateDir: dir,
			runners: { "in-process": runner, process: { start: unused } }, rpcRunner: { start: unused },
		}) as Promise<{ readonly ok: boolean; readonly reason?: string; readonly handle: ChildHandle }>);
		ok(result.ok, String(result.reason));
		try {
			const seen = await deliver(m, store, record, result.handle);
			return { ...seen, prompts, outcome: await within("the child's outcome", result.handle.waitForOutcome()) };
		} finally {
			await result.handle.dispose();
		}
	});
}

interface Reopened { readonly verdict: string; readonly outcomes: readonly Outcome[]; readonly notices: readonly Loose[] }

/** The verdict on a task-host session that the new host reopened from `path`. */
async function reconcile(m: Modules, path: string): Promise<Reopened> {
	const outcomes: Outcome[] = [];
	const notices: Loose[] = [];
	const verdict = await (call(m, "runners/rpc-host/reconcile-turn.ts", "reconcileHostTurn", {
		reopened: true,
		getState: async () => { throw new Error("a reopened session is not asked for its state"); },
		settle: (outcome: Outcome) => outcomes.push(outcome),
		adopt: (value: string, evidence: unknown) => outcomes.push(call(m, "runners/pending-async-work.ts", "finishedTurnOutcome", value, evidence) as Outcome),
		notify: (notice: Loose) => notices.push(notice),
	}, {}, path) as Promise<string>);
	return { verdict, outcomes, notices };
}

/** A new host brings a task-host child back from `rows`, up to the end of its record. */
async function reopenOnHost(m: Modules, rows: readonly Row[]): Promise<Seen & Reopened> {
	return await inTemp(async (dir) => {
		const { store, record } = runningTask(m, dir);
		const reopened = await reconcile(m, sessionFile(dir, rows));
		strictEqual(reopened.outcomes.length, 1, "the reopened child is settled once");
		const handle: ChildHandle = {
			task_id: record.task_id, kind: "host-session", sessionId: "child-session", pid: undefined,
			subscribe: () => () => undefined,
			onReconciled: (listener: (notice: Loose) => void) => { reopened.notices.forEach(listener); return () => undefined; },
			waitForOutcome: async () => reopened.outcomes[0]!, dispose: async () => {},
		};
		return { ...await deliver(m, store, record, handle), ...reopened };
	});
}

// --- Guards -------------------------------------------------------------------------------------------------------------

/** A guard the engine without the patch fails: `fault` is what its first assertion then finds instead. */
export interface FaultGuard extends Guard<Modules> { readonly fault: readonly unknown[] }

/** The child ended as an error that says so, nobody was sent a prompt, and `old` reaches the caller nowhere as an answer. */
function cutOff(seen: Revived, old: string): void {
	deepStrictEqual([seen.status, seen.text], ["error", undefined]);
	deepStrictEqual(seen.prompts, [], "the child is not continued a second time");
	strictEqual(seen.announced, true);
	match(seen.notice, /cut off/);
	match(seen.notice, /task_send/);
	ok(!seen.notice.includes(old), "the notice does not carry the old text");
}

const reproduction = (name: string, old: string, rows: (m: Modules) => readonly Row[]): FaultGuard => ({
	name, fault: ["completed", old], async run(m) { cutOff(await revive(m, rows(m)), old); },
});

/**
 * The fault as the caller sees it. These use nothing of the patch: on the unmodified engine each fails at its first
 * assertion, with a record that is "completed" and holds the text of a turn that never ended.
 */
export const REPRODUCTION: readonly FaultGuard[] = [
	reproduction("a child cut again before its continuation wrote anything is not completed with the text from before the first cut", NOTE, (m) => cutOnceThen(m)),
	reproduction("a child cut again in a tool call of its continuation is not completed with the text beside the call", STEP, (m) => cutOnceThen(m, toolCall("a2", STEP))),
	reproduction("a child cut again after a tool result of its continuation is not completed with the text before the result", STEP, (m) => cutOnceThen(m, toolCall("a2", STEP), toolResult("t2", "a2"))),
	reproduction("a child stopped while its continuation wrote is not completed with half a sentence", HALF, (m) => cutOnceThen(m, answer("a2", HALF, "aborted"), lifecycle([]))),
	reproduction("a child cut again behind a hook's line is not completed with the text from before the first cut", NOTE, (m) => cutOnceThen(m, HOOK_MESSAGE)),
	reproduction("a child whose second cut damaged the last line is not completed with the text from before the first cut", NOTE, (m) => cutOnceThen(m, DAMAGED)),
];

/** The other ends the patch changes. The engine without it fails each. */
export const PATCH_GUARDS: readonly FaultGuard[] = [
	...REPRODUCTION,
	reproduction("a child whose first cut damaged the last line, so that nobody continues it, is not completed with its old text", NOTE, () => [...CUT_ONCE, DAMAGED]),
	reproduction("a child whose last turn failed is not completed with the part it had written", HALF, () => [...HEAD, answer("a1", HALF, "error")]),
	{
		name: "a child cut in the turn that its background work woke ends as abandoned work, not with its note as the answer",
		fault: ["completed", NOTE],
		async run(m) {
			const seen = await revive(m, [...WAITED, HOOK_MESSAGE]);
			deepStrictEqual([seen.status, seen.text], ["error", undefined]);
			strictEqual(seen.record.failure_kind, "async_work_pending");
		},
	},
	{
		name: "a task-host child cut again before its continuation wrote anything is announced to its caller as an error",
		fault: ["interrupted", false],
		async run(m) {
			const seen = await reopenOnHost(m, cutOnceThen(m));
			deepStrictEqual([seen.status, seen.announced], ["error", true]);
			strictEqual(seen.text, undefined);
			match(seen.notice, /cut off/);
			match(seen.notice, /task_send/);
		},
	},
	{
		name: "the end of a cut child starts nothing by itself: no next model and no retry of a workflow node",
		fault: ["completed", undefined],
		async run(m) {
			const seen = await revive(m, cutOnceThen(m));
			deepStrictEqual([seen.outcome.status, seen.outcome.failure?.kind], ["error", "session_unavailable"]);
			strictEqual(call(m, "manager/model-refusals.ts", "isModelTurnFailure", seen.outcome), false);
			strictEqual(call(m, "dag/infrastructure-retry.ts", "isInfrastructureFailure", seen.record), false);
		},
	},
];

/** A child whose last turn really ended, or that was cut once, is what it was before: with and without the patch. */
function finished(name: string, rows: (m: Modules) => readonly Row[]): Guard<Modules> {
	return {
		name,
		async run(m) {
			const seen = await revive(m, rows(m));
			deepStrictEqual([seen.status, seen.text, seen.announced, seen.prompts], ["completed", DONE, true, []]);
		},
	};
}

export const KEEP_GUARDS: readonly Guard<Modules>[] = [
	finished("a child that ended normally stays completed with its answer", () => [...CUT_ONCE, toolResult("t1", "a1"), answer("a2", DONE)]),
	finished("a child that ended normally in its continuation stays completed with its answer", (m) => cutOnceThen(m, toolCall("a2", STEP), toolResult("t2", "a2"), answer("a3", DONE))),
	finished("a child that ended after its background work stays completed with the answer of the turn the work woke", () => [...WAITED, HOOK_MESSAGE, answer("a2", DONE), lifecycle([])]),
	finished("a finished child whose file ends with lifecycle rows stays completed", (m) => cutOnceThen(m, answer("a2", DONE), lifecycle([]), custom("work-custody"), custom("child-lifecycle"))),
	finished("a finished child whose file ends with rows of unknown types stays completed", (m) => cutOnceThen(m, answer("a2", DONE), custom("some-extension"), { type: "usage", id: "x1" })),
	finished("a finished child whose file ends with a damaged line stays completed", (m) => cutOnceThen(m, answer("a2", DONE), DAMAGED)),
	{
		name: "a child whose last turn ended with an empty text is not called cut off",
		run: (m) => inTemp(async (dir) => {
			const path = sessionFile(dir, cutOnceThen(m, toolCall("a2", STEP), toolResult("t2", "a2"), answer("a3", "")));
			const Runner = m.at("runners/in-process.ts", "InProcessRunner") as new (options: Loose) => { resume(spec: Loose, path: string): Promise<{ waitForIdle(): Promise<Outcome>; dispose(): Promise<void> }> };
			const end = async (policy: Loose): Promise<Outcome> => {
				const runner = new Runner({ createSession: async () => modelSession(path).session });
				const handle = await withBarrel(() => runner.resume({
					taskId: "st_00000001", cwd: dir, sessionDir: join(dir, "sessions"), agentDir: dir, depth: 1, parentSessionId: "parent-session", rootSessionId: "parent-session", prompt: FIRST_PROMPT, ...policy,
				}, path));
				try { return await within("the child's outcome", handle.waitForIdle()); } finally { await handle.dispose(); }
			};
			deepStrictEqual(await end({ completion: "turn" }), { status: "completed", finalResponse: "" });
			const plain = await end({});
			deepStrictEqual([plain.status, plain.failure?.kind], ["error", "child-turn-failed"]);
			match(plain.failure?.message ?? "", /no assistant output/);
		}),
	},
	{
		name: "a child cut once is still continued once and completes with the answer of the continuation",
		async run(m) {
			const cuts = [CUT_ONCE, [...CUT_ONCE, toolResult("t1", "a1")], HEAD, [...HEAD, answer("a1", HALF, "aborted"), lifecycle([])]];
			for (const rows of cuts) {
				const seen = await revive(m, rows);
				deepStrictEqual([seen.status, seen.text, seen.prompts], ["completed", CONTINUED, [continuation(m)]]);
			}
		},
	},
	{
		name: "a task-host child cut once is still continued and not settled, and a finished one stays completed",
		async run(m) {
			const cut = await inTemp((dir) => reconcile(m, sessionFile(dir, CUT_ONCE)));
			deepStrictEqual(cut, { verdict: "continued", outcomes: [], notices: [] });
			const seen = await reopenOnHost(m, cutOnceThen(m, answer("a2", DONE), lifecycle([])));
			deepStrictEqual([seen.verdict, seen.status, seen.text], ["adopted", "completed", DONE]);
		},
	},
	{
		name: "a task-host child cut again in a tool call of its continuation is an announced error, never an empty success",
		async run(m) {
			const seen = await reopenOnHost(m, cutOnceThen(m, toolCall("a2", STEP)));
			deepStrictEqual([seen.status, seen.text, seen.announced], ["error", undefined, true]);
			ok(!seen.notice.includes(STEP));
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...PATCH_GUARDS, ...KEEP_GUARDS,
	{ name: "the patch changes the reopened child's evidence and the host's verdict only", run({ targets }) {
		deepStrictEqual([...targets].sort(), ["manager/interrupted-turn.ts", "runners/in-process.ts", "runners/pending-async-work.ts", "runners/rpc-host/reconcile-turn.test.ts", "runners/rpc-host/reconcile-turn.ts"].map((file) => `${SRC}/${file}`));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+  const tail = await readConversationTail(sessionPath, classifyRestoredRecord)", lines: 4 },
	{ file: PATCH, anchor: "+    return verdict.kind === \"stop\"", lines: 3 },
	{ file: PATCH, anchor: "+  if (evidence === \"cut-off\")", lines: 1 },
	{ file: PATCH, anchor: "+    kind: \"session_unavailable\"", lines: 1 },
	{ file: PATCH, anchor: "+    port.settle(CUT_OFF_OUTCOME)", lines: 1 },
];
const swap = (name: string, pattern: RegExp, to: string): MutationOperator => ({ name, pattern, replace: () => to });
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place. The built-in operators flip the
// comparisons and the || of the added conditions.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("strict-reader", /, classifyRestoredRecord\)/g, ")"),
	swap("open-turn-ignored", /messageNeedsContinuation\(tail\.lastMessage\) \|\| /g, ""),
	swap("failed-turn-ignored", / \|\| tail\.lastMessage\.stopReason === "error"/g, ""),
	swap("work-evidence-lost", /return tail\.workEvidence/g, "return \"none-pending\""),
	swap("unknown-row-stops", /\{ kind: "skip" \} : verdict/g, "verdict : verdict"),
	swap("damaged-line-throws", /error instanceof SyntaxError/g, "error instanceof RangeError"),
	swap("still-completed", /return CUT_OFF_OUTCOME/g, "return { status: \"completed\", finalResponse }"),
	swap("model-failure", /"session_unavailable"/g, "\"child-turn-failed\""),
	swap("silent-end", /port\.settle\(CUT_OFF_OUTCOME\)/g, "port.settle({ status: \"cancelled\" })"),
];
