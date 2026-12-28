import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setSystemTime } from "bun:test";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 848: a dialog card has one deadline, in the inbox, in the chat and on the timer that ends the wait. Real Hub, Store,
// DecisionService and DialogGate; only the engine RPC, the clock and the gate's timer are replaced.
export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly guard: typeof import("../../src/security/git-guard.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/approvals.ts", anchor: "open(request: Omit<DialogRequest" },
	{ file: "src/hub.ts", anchor: "let deadlineAt: number | undefined;", lines: 5 },
	{ file: "src/hub.ts", anchor: "(resolution) => this.onDialogResolved(owner, requestId, resolution,", lines: 2 },
	{ file: "src/hub.ts", anchor: "deadlineAt: request.deadlineAt,", lines: 1 },
];

const LIMIT = 10 * 60_000;
const LONG = 30 * 60_000;
const START = Date.UTC(2026, 0, 1);
type Frame = Record<string, unknown> & { id: string };
type Timer = { fire: () => void; endsAt: number };

const frame = (timeout?: number): Frame => ({ type: "extension_ui_request", id: "ask", method: "select", title: "Which one?", options: ["A", "B"],
	...(timeout === undefined ? {} : { timeout }) });

/** The engine keeps the dialogs its extensions wait on, with their original timeout, and shows them again to a new link. */
interface Engine { waiting: Frame[]; cancelled: unknown[] }

async function gateway(m: Modules, dir: string, engine: Engine) {
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	const timers: Timer[] = [];
	const allowed: unknown[] = [];
	const dialogs = new m.approvals.DialogGate(LIMIT);
	const open = dialogs.open.bind(dialogs);
	dialogs.open = (...args) => {
		const real = globalThis.setTimeout;
		globalThis.setTimeout = ((fire: () => void, ms: number) => {
			timers.push({ fire, endsAt: Date.now() + ms });
			return real(() => {}, 0);
		}) as unknown as typeof setTimeout;
		try { return open(...args); } finally { globalThis.setTimeout = real; }
	};
	let sessionPath = "";
	const state = () => ({ sessionId: "native-1", sessionFile: sessionPath, isStreaming: false, isCompacting: false, isBashRunning: false,
		messageCount: 1, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [], pendingDialogs: engine.waiting });
	const settle = (id: unknown, cancelled: unknown) => {
		engine.waiting = engine.waiting.filter((waiting) => waiting.id !== id);
		if (cancelled === true) engine.cancelled.push(id);
	};
	const omo = {
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			if (type === "open_session") {
				sessionPath = String(params.sessionPath);
				return { sessionId: "rpc-1", state: state() };
			}
			if (type === "get_state") return state();
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "list_sessions") return { sessions: [] };
			if (type === "extension_ui_response") settle(params.uiRequestId, params.cancelled);
			return {};
		},
		send(record: Record<string, unknown>) {
			if (record.type === "extension_ui_response") settle(record.id, record.cancelled);
		},
	};
	const hub = new m.hub.Hub(store, dialogs, { name: "fake", transcribe: async () => "" },
		{ cwd: dir, sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "en",
			gitGuardAllow: (values) => { allowed.push(values); } }, (event) => { events.push(event); });
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchWork: async () => {}, dispatchMain: async () => {},
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => {}, { onHistory: (event) => hub.publishStored(event) });
	hub.attachOmo(omo as never);
	hub.attachDecisions(decisions);
	const connect = async () => {
		hub.finishActivityRecovery(await hub.onOmoStatus("ready"));
		await hub.commands("main");
	};
	const show = (shown: Frame) => hub.onEvent({ ...shown, sessionId: "rpc-1" } as never);
	const raise = (shown: Frame) => {
		engine.waiting.push(shown);
		show(shown);
	};
	/** What the engine does for a new link: it shows every dialog still waiting again, as it was. */
	const resend = () => engine.waiting.forEach(show);
	/** The one card of the request: the inbox's deadline, the chat card's and the moment the newest timer ends the wait. */
	const card = () => {
		const decision = store.getDecisionBySource({ scope: "conv:main", sourceSessionPath: store.getConversation("main")!.threadId!, sourceRequestId: "ask" });
		ok(decision, "the request has a card");
		const chat = events.filter((event) => event.type === "action.request").at(-1);
		ok(chat, "the chat shows the card");
		return { binding: decision.bindingState, reason: decision.reason, inbox: decision.deadlineAt,
			chat: (chat.data as { deadlineAt: number }).deadlineAt, waitEnds: timers.at(-1)?.endsAt };
	};
	const stop = async () => {
		hub.stopProviderRetries();
		await hub.reconcileDecisionMain("main").catch(() => undefined);
		await hub.onOmoStatus("disconnected");
		decisions.stop();
		for (const { actionId } of dialogs.list()) dialogs.cancel(actionId, "the test is over");
		store.close();
	};
	await connect();
	return { hub, dialogs, timers, allowed, connect, raise, resend, card, stop };
}

type Gateway = Awaited<ReturnType<typeof gateway>>;

/** Runs on a clock that stands still until the test moves it. `restart` is a new gateway process over the same records. */
async function withGateway(m: Modules, run: (t: Gateway, engine: Engine, restart: () => Promise<Gateway>) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-dialog-deadline-"));
	const engine: Engine = { waiting: [], cancelled: [] };
	setSystemTime(new Date(START));
	let current: Gateway | null = null;
	try {
		current = await gateway(m, dir, engine);
		await run(current, engine, async () => {
			await current!.stop();
			current = null;
			return current = await gateway(m, dir, engine);
		});
	} finally {
		await current?.stop();
		setSystemTime();
		rmSync(dir, { recursive: true, force: true });
	}
}

const one = (deadline: number) => ({ inbox: deadline, chat: deadline, waitEnds: deadline });
const deadlines = (t: Gateway) => {
	const { inbox, chat, waitEnds } = t.card();
	return { inbox, chat, waitEnds };
};

/** At the deadline the card is expired and the engine hears one cancel, also when the timer's callback runs again. */
function endsAt(t: Gateway, engine: Engine, deadline: number): void {
	strictEqual(t.card().binding, "live");
	deepStrictEqual(engine.cancelled, []);
	setSystemTime(new Date(deadline));
	const timer = t.timers.at(-1)!;
	timer.fire();
	timer.fire();
	deepStrictEqual([t.card().binding, t.card().reason], ["expired", "timeout"]);
	deepStrictEqual(engine.cancelled, ["ask"]);
}

const raised = (name: string, timeout: number | undefined, wait: number): Guard<Modules> => ({ name, run: (m) => withGateway(m, async (t, engine) => {
	t.raise(frame(timeout));
	deepStrictEqual(deadlines(t), one(START + wait));
	endsAt(t, engine, START + wait);
}) });

export const GUARDS: readonly Guard<Modules>[] = [
	raised("a timeout longer than the gate's limit is the one deadline", LONG, LONG),
	raised("a timeout shorter than the gate's limit is the one deadline", 60_000, 60_000),
	raised("a timeout of one millisecond is a timeout", 1, 1),
	raised("a request without a timeout keeps the gate's limit", undefined, LIMIT),
	raised("timeout 0 is no timeout", 0, LIMIT),
	{ name: "a request sent again after a lost link keeps its first deadline", run: (m) => withGateway(m, async (t, engine) => {
		t.raise(frame(LONG));
		setSystemTime(new Date(START + 5 * 60_000));
		await t.hub.onOmoStatus("disconnected");
		await t.connect();
		t.resend();
		strictEqual(t.timers.length, 2);
		deepStrictEqual(deadlines(t), one(START + LONG));
		endsAt(t, engine, START + LONG);
	}) },
	{ name: "a request sent again after a gateway restart keeps its first deadline", run: (m) => withGateway(m, async (t, engine, restart) => {
		t.raise(frame(LONG));
		setSystemTime(new Date(START + 20 * 60_000));
		const next = await restart();
		next.resend();
		strictEqual(next.timers.length, 1);
		deepStrictEqual(deadlines(next), one(START + LONG));
		endsAt(next, engine, START + LONG);
	}) },
	{ name: "a request without a timeout starts its limit again when it is sent again", run: (m) => withGateway(m, async (t) => {
		t.raise(frame());
		setSystemTime(new Date(START + 5 * 60_000));
		await t.hub.onOmoStatus("disconnected");
		await t.connect();
		t.resend();
		deepStrictEqual(deadlines(t), one(START + 5 * 60_000 + LIMIT));
	}) },
	{ name: "a git card with a timeout still keeps the values its allow option names", run: (m) => withGateway(m, async (t) => {
		const values = [{ value: "found", rule: "email" }];
		t.raise({ ...frame(LONG), title: m.guard.withGuardAllow("Which one?", { option: "B", values }) });
		ok(t.dialogs.answer("conv:main::ask", { kind: "value", value: "B" }));
		deepStrictEqual(t.allowed, [values]);
	}) },
	{ name: "the gate keeps the first card and timer of a request opened again", run: (m) => withGateway(m, async (t) => {
		const request = { actionId: "conv:main::twice", scope: "conv:main", conv: "main", targetSessionPath: "session", sourceRequestId: "twice",
			legacyActionIds: ["twice"], method: "select" as const, permission: false, title: "t", detail: "", options: ["A"] };
		const first = t.dialogs.open(request, () => {}, START + LONG);
		strictEqual(t.dialogs.open(request, () => {}), first);
		strictEqual(t.timers.length, 1);
		strictEqual(t.dialogs.getExact(request.actionId), first);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")),
	store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")),
	decisions: await import(join(src, "decisions.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
});
