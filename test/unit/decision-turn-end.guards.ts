import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent, OmoStatus } from "../../src/omo/client.ts";
import type { DecisionInfo } from "../../src/protocol.ts";
import type { Decision } from "../../src/store.ts";
import type { WorkRouterOptions } from "../../src/work.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Guards for bug 794: the gateway reads the session after a turn ended and only then judges the answers that got no receipt. An answer
// the user sent during that read belongs to the next turn, so the ended turn must not put it into review.
// Bug 802: the same for GET /api/decisions/:id, whose read of the session can fail while the user answers.
// Real Store, Hub, WorkRouter and DecisionService, joined by the onSettled of src/main.ts itself; only the engine is fake, and the test
// holds its reads open. The modules are parameters, as in the neighbouring guards.

type OnSettled = NonNullable<WorkRouterOptions["onSettled"]>;

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly work: typeof import("../../src/work.ts");
	/** The onSettled of src/main.ts, which starts a gateway when it is imported. */
	readonly onSettled: (decisions: unknown, store: unknown) => OnSettled;
}

const MAIN = "rpc-main", WORK = "rpc-work";
const LIMIT_MS = 2_000;
const RECEIPT_MS = 30_000;
const questions = [{ id: "deploy", header: "Deploy", question: "Deploy now?", options: [{ label: "Ship" }, { label: "Hold" }] }];
const answers = { deploy: { selected: ["Ship"] } };

type Kind = "question" | "select" | "confirm" | "input" | "editor" | "permission";
const RESPONSES: Record<Kind, Record<string, unknown>> = {
	question: { answers }, select: { value: "A" }, confirm: { confirmed: true }, input: { value: "text" }, editor: { value: "text" }, permission: { value: "Allow once" },
};
const KINDS = Object.keys(RESPONSES) as Kind[];

/** Whose turn ends, and the first read of that session the gateway waits for before it judges the answers. */
type Place = "main" | "main-delegated" | "work";
const PLACES: Record<Place, { readonly sessionId: string; readonly read: string }> = {
	main: { sessionId: MAIN, read: "get_entries" },
	// A turn no user started: the gateway asks for the state first, while main's dialogs are still open.
	"main-delegated": { sessionId: MAIN, read: "get_state" },
	work: { sessionId: WORK, read: "get_state" },
};

function bounded<T>(promise: Promise<T>, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	return Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no ${what}`)), LIMIT_MS); })])
		.finally(() => clearTimeout(timer));
}

class Engine {
	readonly currentStatus: OmoStatus = "ready";
	readonly prompts: string[] = [];
	/** The answers to dialogs the engine got, by request id; calling one is the engine's reply. */
	readonly replies = new Map<string, () => void>();
	readonly paths = new Map<string, string>();
	/** The questions the engine waits on, as a reopened session lists them. */
	pending: OmoEvent[] = [];
	/** The request ids of the question answers the engine got. */
	readonly answered: string[] = [];
	/** Called one macrotask after each answer of the engine, when the gateway has taken it in. */
	changed = () => {};
	private readonly held = new Map<string, { reached: () => void; open: Promise<void> }>();

	/** Holds one kind of read of a session open until it is released, or refused with an error. */
	hold(type: string, sessionId: string) {
		const reached = Promise.withResolvers<void>(), open = Promise.withResolvers<void>();
		open.promise.catch(() => {});
		const key = `${type} ${sessionId}`;
		this.held.set(key, { reached: reached.resolve, open: open.promise });
		return {
			reached: () => bounded(reached.promise, `${key} read`),
			release: (error?: Error) => { this.held.delete(key); if (error) open.reject(error); else open.resolve(); },
		};
	}

	send(command: Record<string, unknown>): void { if (command.type === "extension_ui_response" && command.answers) this.answered.push(String(command.id)); }
	async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const held = this.held.get(`${type} ${params.sessionId}`);
		held?.reached();
		await held?.open;
		try { return await this.answer(type, params) as T; } finally { setImmediate(() => this.changed()); }
	}

	private state(sessionId: string) {
		return { sessionId: `native-${sessionId}`, sessionFile: this.paths.get(sessionId), isStreaming: false, isCompacting: false, isBashRunning: false,
			pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", steering: [], followUp: [], ordered: [], pendingQuestions: this.pending };
	}
	private async answer(type: string, params: Record<string, unknown>): Promise<unknown> {
		switch (type) {
			case "open_session": {
				const sessionId = params.kind === "worker" ? WORK : MAIN;
				this.paths.set(sessionId, String(params.sessionPath));
				return { sessionId, state: this.state(sessionId) };
			}
			case "get_state": return this.state(String(params.sessionId));
			case "get_entries": return { entries: [], leafId: null };
			case "list_sessions": return { sessions: [] };
			case "get_commands": return { commands: [] };
			// Work of the session still runs, so a delegated turn stays open; the cards are judged all the same.
			case "extension_request": return { ownedInFlight: 1 };
			case "extension_ui_response": return new Promise<void>((resolve) => this.replies.set(String(params.uiRequestId), resolve));
			case "prompt":
				this.prompts.push(String(params.message));
				return { disposition: "started" };
			default: return {};
		}
	}
}

export async function rig(m: Modules, place: Place) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-decision-turn-end-"));
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	const store = new m.store.Store(dir);
	const engine = new Engine();
	const errors: unknown[] = [];
	const published: DecisionInfo[] = [];
	const { sessionId, read } = PLACES[place];
	const waiting = new Set<{ met: () => boolean; done: () => void }>();
	const changed = () => { for (const one of [...waiting]) if (one.met()) { waiting.delete(one); one.done(); } };
	engine.changed = changed;
	const when = (met: () => boolean, what: string) => bounded(new Promise<void>((done) => { waiting.add({ met, done }); changed(); }), what);
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(600_000), { name: "fake", transcribe: async () => "" },
		{ cwd: dir, sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko", rotation: {} }, () => {});
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchWork: (workId) => router.dispatch(workId),
		dispatchMain: (input) => hub.dispatchDecisionMain(input),
		reconcile: (decision) => decision.workId !== null ? router.reconcile(decision.workId) : hub.reconcileDecisionMain(decision.ownerConv),
	}, (data) => { published.push(data.decision); changed(); }, { receiptTimeoutMs: RECEIPT_MS, onError: (error) => errors.push(error) });
	let judged = 0;
	const settled = decisions.settled.bind(decisions);
	decisions.settled = (...args: Parameters<typeof settled>) => { settled(...args); judged++; changed(); };
	const router = new m.work.WorkRouter(store, engine, {
		sessionDir: sessions, permissionPreset: "read-only", onPublished() {}, onError: (error) => errors.push(error), onUpdate: changed,
		onBound: (owner, pending) => { if (hub.bindScopedUiOwner(owner)) hub.syncScopedQuestions(owner, pending as never); },
		onUnbound: (owner, reason) => hub.releaseScopedUiOwner(owner, reason === "parked"),
		onUiEvent(owner, event) {
			if (hub.handleScopedNativeEvidence(owner, event)) return;
			if (event.type === "question_resolved") hub.handleScopedQuestionResolution(owner, event);
			else hub.handleScopedUiRequest(owner, event);
		},
		onDecisionsChanged: () => decisions.refresh(),
		onSettled: m.onSettled(decisions, store),
	});
	hub.attachDecisions(decisions);
	hub.attachOmo(engine as never);
	const mainPath = join(sessions, "zgw-main-old.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", mainPath);
	await hub.onOmoStatus("ready");
	await hub.commands("main");
	const emit = (event: Record<string, unknown>) => {
		const full = { sessionId, ...event } as OmoEvent;
		if (!router.onEvent(full)) void Promise.resolve(hub.onEvent(full)).catch((error) => errors.push(error));
	};
	let workId = "";
	if (place === "work") {
		await router.onStatus("ready");
		const { work, command } = store.createWork({ ownerConv: "main", title: "Deploy", goal: "Deploy", cwd: dir, sessionPath: join(sessions, "work.jsonl"),
			requestKey: "start", sourceSessionPath: mainPath, payload: { instructions: "Deploy" } });
		workId = work.id;
		await router.dispatch(work.id);
		strictEqual(store.getWorkCommand(command.id)?.delivery, "accepted", "rig: the work runs");
	}
	const begin = () => {
		emit({ type: "agent_start" });
		if (place === "main-delegated") store.appendEvent("main", "main.input", { origin: "agent_tool_permission", input_ref: { activation_id: "execution" } });
	};
	begin();

	let serial = 0;
	const native = (id: string) => ({ requestID: id, sessionID: `native-${sessionId}`, correlationId: `call-${id}` });
	/** The engine asks; returns the request id. */
	const raise = (kind: Kind, fields: Record<string, unknown> = {}): string => {
		const id = `ask-${++serial}`;
		if (kind === "permission") emit({ type: "extension_event", name: "zgw.native_permission_asked", data: { ...native(id), id } });
		emit({ type: "extension_ui_request", id, title: "Deploy", ...(kind === "question"
			? { method: "question", toolCallId: `tool-${id}`, questions, waitForAnswer: false, deadlineAtMs: Date.now() + 600_000 }
			: kind === "permission" ? { method: "select", options: ["Allow once", "Allow always", "Deny"], nativePermission: native(id) }
			: { method: kind, ...(kind === "select" ? { options: ["A", "B"] } : {}) }), ...fields });
		return id;
	};
	/** The engine asks in the running turn; returns the card. */
	const ask = (kind: Kind, fields: Record<string, unknown> = {}): Decision => {
		const id = raise(kind, fields);
		const card = store.openDecisions().find((decision) => decision.sourceRequestId === id);
		ok(card, `rig: the ${kind} card is open`);
		return card;
	};
	const post = (id: string, body: Record<string, unknown>) =>
		decisions.answer(id, { expectedRevision: store.getDecision(id)!.revision, submissionId: crypto.randomUUID(), ...body });
	/** The user's answer, on its way to the engine. */
	const reply = (card: Decision, kind: Kind) => {
		const sent = post(card.id, { mode: "answer", response: RESPONSES[kind] });
		deepStrictEqual([sent.status, sent.answerRoute], ["submitted", "live_response"], "rig: the answer went to the engine");
	};
	/** The engine's receipt of that answer. */
	const receipt = async (card: Decision, kind: Kind) => {
		if (kind === "question") emit({ type: "question_resolved", id: card.sourceRequestId, outcome: "answered", answers, comment: "", unanswered: [] });
		else if (kind === "permission") emit({ type: "extension_event", name: "zgw.native_permission_replied",
			data: { ...native(card.sourceRequestId), reply: "once", source: "user", choice: "Allow once" } });
		else engine.replies.get(card.sourceRequestId)!();
		await when(() => store.getDecision(card.id)!.status === "delivered", `receipt of the ${kind} answer`);
	};
	/** The turn ends. `during` runs after the turn-end signal, while the gateway still reads the session. */
	const endTurn = async (during: () => unknown = () => {}) => {
		const reading = engine.hold(read, sessionId), before = judged;
		emit({ type: "agent_settled" });
		await reading.reached();
		await during();
		strictEqual(judged, before, "rig: the turn end is not judged yet");
		reading.release();
		await when(() => judged > before, "judgement of the turn end");
	};
	/** The session leaves its engine, so the gateway has no one to send an answer to; `back` opens it again. */
	const mainOwner = { conv: "main", scope: "conv:main", sessionId: MAIN, sessionPath: mainPath };
	const away = () => { if (place === "work") emit({ type: "session_parked" }); else hub.releaseScopedUiOwner(mainOwner); };
	const back = async () => {
		if (place === "work") await router.reconcile(workId);
		else if (hub.bindScopedUiOwner(mainOwner)) hub.syncScopedQuestions(mainOwner, engine.pending as never);
	};
	/** GET /api/decisions/:id of these cards while one read of the session is open. The read is refused, or the route's time for it runs out. */
	const failedGet = async (cards: readonly Decision[], how: "refused" | "expired", during: () => void = () => {}) => {
		const type = place === "work" ? "get_state" : "get_entries", reading = engine.hold(type, sessionId);
		const timers: (() => void)[] = [];
		const schedule = globalThis.setTimeout;
		// The route sets its limit before its first wait; the test runs that limit out itself.
		globalThis.setTimeout = ((run: () => void) => { timers.push(run); return 0; }) as unknown as typeof setTimeout;
		let replies: Promise<Response>[];
		try { replies = cards.map((card) => decisions.handleHttp(new Request(`http://127.0.0.1/api/decisions/${card.id}`))); } finally { globalThis.setTimeout = schedule; }
		strictEqual(timers.length, cards.length, "rig: one time limit for each request");
		await reading.reached();
		during();
		if (how === "refused") reading.release(new Error("read_failed"));
		else for (const run of timers) run();
		const shown = await Promise.all(replies.map(async (reply) => { const { status, reason } = await (await reply).json() as DecisionInfo; return [status, reason]; }));
		if (how === "expired") reading.release();
		deepStrictEqual(errors.splice(0).map((error) => (error as Error).message), cards.map(() => how === "refused" ? "read_failed" : "decision_reconciliation_timeout"));
		return shown;
	};
	const recheck = async (id: string) => {
		const sent = engine.prompts.length;
		strictEqual(post(id, { mode: "recheck" }).status, "submitted");
		const operation = store.latestDecisionOperation(id)!;
		await when(() => engine.prompts.length > sent && store.decisionOperationReceived(operation), "receipt of the recheck");
	};
	const state = (card: Decision) => { const { status, reason } = store.getDecision(card.id)!; return [status, reason]; };
	/** Every status the web and the app were told for this card, repeats left out. */
	const told = (card: Decision) => published.filter(({ id }) => id === card.id).map(({ status }) => status).filter((status, at, all) => status !== all[at - 1]);
	const cleanup = () => { router.stop(); decisions.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, hub, engine, decisions, errors, when, begin, raise, ask, post, reply, receipt, endTurn, away, back, failedGet, recheck, state, told, cleanup };
}
type Rig = Awaited<ReturnType<typeof rig>>;

export async function withRig(m: Modules, place: Place, run: (t: Rig) => Promise<void>): Promise<void> {
	const t = await rig(m, place);
	try {
		await run(t);
		deepStrictEqual(t.errors, []);
	} finally { t.cleanup(); }
}

/** Runs `body` with the clock at `ms`. */
function at(ms: number, body: () => void): void {
	const Real = Date;
	globalThis.Date = class extends Real {
		constructor(...args: unknown[]) { super(...(args.length > 0 ? args : [ms]) as [number]); }
		static override now(): number { return ms; }
	} as DateConstructor;
	try { body(); } finally { globalThis.Date = Real; }
}

/** The cards a person can answer while the gateway reads the session of an ended turn. */
const LATE: readonly (readonly [Place, readonly Kind[]])[] = [["main", ["question"]], ["main-delegated", KINDS], ["work", KINDS]];
const REVIEW = ["needs_review", "receipt_unknown"];

export const GUARDS: readonly Guard<Modules>[] = [
	...LATE.map(([place, kinds]): Guard<Modules> => ({
		name: `${place}: an answer sent after the turn-end signal waits for its receipt and is delivered by it (${kinds.join(", ")})`,
		run: (m) => withRig(m, place, async (t) => {
			const cards = kinds.map((kind) => ({ kind, card: t.ask(kind) }));
			await t.endTurn(() => { for (const { kind, card } of cards) t.reply(card, kind); });
			deepStrictEqual(cards.map(({ kind, card }) => [kind, t.state(card)[0]]), kinds.map((kind) => [kind, "submitted"]));
			for (const { kind, card } of cards) await t.receipt(card, kind);
			deepStrictEqual(cards.map(({ kind, card }) => [kind, t.told(card)]), kinds.map((kind) => [kind, ["pending", "submitted", "delivered"]]));
		}),
	})),
	...LATE.map(([place, kinds]): Guard<Modules> => ({
		name: `${place}: an answer sent before the turn ended goes into review when no receipt came (${kinds.join(", ")})`,
		run: (m) => withRig(m, place, async (t) => {
			const cards = kinds.map((kind) => ({ kind, card: t.ask(kind) }));
			for (const { kind, card } of cards) t.reply(card, kind);
			await t.endTurn();
			deepStrictEqual(cards.map(({ kind, card }) => [kind, t.state(card)]), kinds.map((kind) => [kind, REVIEW]));
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: one turn end judges the answer sent just before it and not the one sent just after`,
		run: (m) => withRig(m, place, async (t) => {
			const before = t.ask("question"), after = t.ask("question");
			t.reply(before, "question");
			await t.endTurn(() => t.reply(after, "question"));
			deepStrictEqual([t.state(before), t.state(after)[0]], [REVIEW, "submitted"]);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: a late answer that gets no receipt goes into review at the end of the next turn`,
		run: (m) => withRig(m, place, async (t) => {
			const card = t.ask("question");
			await t.endTurn(() => t.reply(card, "question"));
			strictEqual(t.state(card)[0], "submitted");
			t.begin();
			await t.endTurn();
			deepStrictEqual(t.state(card), REVIEW);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: a late answer that gets no receipt goes into review when the receipt time is over`,
		run: (m) => withRig(m, place, async (t) => {
			const card = t.ask("question");
			await t.endTurn(() => t.reply(card, "question"));
			const over = Date.parse(t.store.latestDecisionOperation(card.id)!.ts) + RECEIPT_MS;
			at(over - 1, () => t.decisions.refresh());
			strictEqual(t.state(card)[0], "submitted");
			at(over, () => t.decisions.refresh());
			deepStrictEqual(t.state(card), REVIEW);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: a recheck sent after the turn-end signal is judged by the next turn end, not by this one`,
		run: (m) => withRig(m, place, async (t) => {
			const card = await reviewed(t, place);
			await t.endTurn(() => t.recheck(card.id));
			deepStrictEqual(t.state(card), ["submitted", "recheck_requested"]);
			t.begin();
			await t.endTurn();
			deepStrictEqual(t.state(card), ["needs_review", "recheck_incomplete"]);
		}),
	})),
	{ name: "work: a recheck of a live answer sent and received before the turn ended is incomplete", run: (m) => withRig(m, "work", async (t) => {
		const card = await reviewed(t, "work");
		await t.recheck(card.id);
		await t.endTurn();
		deepStrictEqual(t.state(card), ["needs_review", "recheck_incomplete"]);
	}) },
	{ name: "an answer stored without an operation record is judged by any turn end of its session", run: (m) => withRig(m, "work", async (t) => {
		const card = t.ask("select");
		t.store.submitDecision(card.id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer", response: RESPONSES.select,
			liveBinding: { sourceSessionPath: card.sourceSessionPath!, sourceRequestId: card.sourceRequestId } });
		await t.endTurn();
		deepStrictEqual(t.state(card), REVIEW);
	}) },
	...(["main", "work"] as const).flatMap((place) => (["refused", "expired"] as const).flatMap((how): Guard<Modules>[] => [
		{ name: `802 ${place}: an answer sent while a GET reads the session is not judged when that read is ${how}`, run: (m) => withRig(m, place, async (t) => {
			const cards = KINDS.map((kind) => ({ kind, card: t.ask(kind) }));
			const shown = await t.failedGet(cards.map(({ card }) => card), how, () => { for (const { kind, card } of cards) t.reply(card, kind); });
			deepStrictEqual(shown.map(([status], index) => [KINDS[index], status]), KINDS.map((kind) => [kind, "submitted"]));
			for (const { kind, card } of cards) await t.receipt(card, kind);
			deepStrictEqual(cards.map(({ kind, card }) => [kind, t.told(card)]), KINDS.map((kind) => [kind, ["pending", "submitted", "delivered"]]));
		}) },
		{ name: `802 ${place}: an answer sent before a GET goes into review when its read is ${how}; a card without an answer stays open`, run: (m) => withRig(m, place, async (t) => {
			const open = t.ask("question"), cards = KINDS.map((kind) => ({ kind, card: t.ask(kind) }));
			for (const { kind, card } of cards) t.reply(card, kind);
			const shown = await t.failedGet([open, ...cards.map(({ card }) => card)], how);
			deepStrictEqual(shown, [["pending", null], ...KINDS.map(() => REVIEW)]);
		}) },
	])),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `802 ${place}: an answer sent during a failed GET that gets no receipt goes into review when the receipt time is over`,
		run: (m) => withRig(m, place, async (t) => {
			const card = t.ask("question");
			deepStrictEqual((await t.failedGet([card], "refused", () => t.reply(card, "question")))[0]![0], "submitted");
			const over = Date.parse(t.store.latestDecisionOperation(card.id)!.ts) + RECEIPT_MS;
			at(over - 1, () => t.decisions.refresh());
			strictEqual(t.state(card)[0], "submitted");
			at(over, () => t.decisions.refresh());
			deepStrictEqual(t.state(card), REVIEW);
		}),
	})),
	// A stored answer goes out when the question comes back (bug 511). That is when it was sent, not when the user gave it.
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: a stored answer sent to the question asked again after the turn-end signal waits for its receipt, then the next turn end judges it`,
		run: (m) => withRig(m, place, async (t) => {
			const cards = [await stored(t, place, "one"), await stored(t, place, "two")] as const;
			await t.endTurn(() => { reissued(t, place, cards[0], "one"); reissued(t, place, cards[1], "two"); });
			deepStrictEqual(cards.map((card) => t.state(card)), [["submitted", "reissue_resend"], ["submitted", "reissue_resend"]]);
			await t.receipt(t.store.getDecision(cards[0].id)!, "question");
			deepStrictEqual(t.told(cards[0]), ["pending", "needs_review", "submitted", "delivered"]);
			t.begin();
			await t.endTurn();
			deepStrictEqual(t.state(cards[1]), REVIEW);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: the receipt time of a stored answer starts when it goes out, however old the answer is`,
		run: (m) => withRig(m, place, async (t) => {
			const card = await stored(t, place, "one"), sent = Date.parse(t.store.latestDecisionOperation(card.id)!.ts) + RECEIPT_MS * 3;
			at(sent, () => reissued(t, place, card, "one"));
			deepStrictEqual(t.state(card), ["submitted", "reissue_resend"]);
			strictEqual(t.decisions["alarms"].get(card.id)?.at, sent + RECEIPT_MS, "the gateway looks again when that time is over");
			at(sent + RECEIPT_MS - 1, () => t.decisions.refresh());
			strictEqual(t.state(card)[0], "submitted");
			at(sent + RECEIPT_MS, () => t.decisions.refresh());
			deepStrictEqual(t.state(card), REVIEW);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `802 ${place}: a stored answer sent to the question asked again while a GET reads the session is not judged by that read`,
		run: (m) => withRig(m, place, async (t) => {
			const card = await stored(t, place, "one");
			deepStrictEqual(await t.failedGet([card], "refused", () => reissued(t, place, card, "one")), [["submitted", "reissue_resend"]]);
		}),
	})),
	...(["main", "work"] as const).map((place): Guard<Modules> => ({
		name: `${place}: a recheck that sends the stored answer after the turn-end signal is dated by that recheck`,
		run: (m) => withRig(m, place, async (t) => {
			const card = await stored(t, place, "one", true), sent = Date.parse(t.store.latestDecisionOperation(card.id)!.ts) + RECEIPT_MS * 3;
			await t.endTurn(() => at(sent, () => {
				t.post(card.id, { mode: "recheck" });
				deepStrictEqual([t.state(card), t.engine.answered], [["submitted", "recheck_resend"], [card.sourceRequestId]]);
			}));
			deepStrictEqual(t.state(card), ["submitted", "recheck_resend"]);
			at(sent + RECEIPT_MS - 1, () => t.decisions.refresh());
			strictEqual(t.state(card)[0], "submitted");
			at(sent + RECEIPT_MS, () => t.decisions.refresh());
			deepStrictEqual(t.state(card), REVIEW);
		}),
	})),
	{ name: "work: a stored answer whose recheck command was still waiting when the question came back is judged as an answer, not as a recheck", run: (m) => withRig(m, "work", async (t) => {
		const card = t.ask("question", required("work", "one")), opening = t.engine.hold("open_session", "undefined");
		t.away();
		t.post(card.id, { mode: "answer", response: { answers } });
		t.post(card.id, { mode: "recheck" });
		await opening.reached();
		t.raise("question", required("work", "one"));
		opening.release();
		await t.when(() => t.state(card)[1] === "reissue_resend", "question asked again");
		t.begin();
		await t.endTurn();
		deepStrictEqual(t.state(card), REVIEW);
	}) },
	// Not a gap: the hub ends these dialogs in the same step as the signal, so nothing can be sent to them any more.
	{ name: "main: a dialog of a turn the user started takes no answer after the turn-end signal", run: (m) => withRig(m, "main", async (t) => {
		const kinds = KINDS.filter((kind) => kind !== "question");
		const cards = kinds.map((kind) => t.ask(kind));
		await t.endTurn(() => {
			deepStrictEqual(cards.map((card) => t.hub.decisionLiveBinding(t.store.getDecision(card.id)!)), kinds.map(() => undefined));
		});
		deepStrictEqual([...t.engine.replies.keys()], []);
	}) },
];

/** A question its owner waits for, asked by one tool call. Main's has a deadline, or the gateway would end main's wait for it at once. */
const required = (place: "main" | "work", call: string) => ({ toolCallId: `tool-${call}`, waitForAnswer: place === "work" ? true : undefined,
	deadlineAtMs: place === "work" ? undefined : 4_000_000_000_000 });

/** Such a question, answered while its session was in no engine: the gateway keeps the answer. `waits`: the reopened session still waits for it. */
async function stored(t: Rig, place: "main" | "work", call: string, waits = false): Promise<Decision> {
	const card = t.ask("question", required(place, call));
	if (waits) t.engine.pending = [{ type: "extension_ui_request", id: card.sourceRequestId, method: "question", questions, ...required(place, call) } as OmoEvent];
	t.away();
	const kept = t.post(card.id, { mode: "answer", response: { answers } });
	deepStrictEqual([kept.status, kept.answerRoute], ["needs_review", null], "rig: the answer is stored");
	await t.back();
	return card;
}
/** The tool call asks again under a new request id, and the stored answer goes to it. */
function reissued(t: Rig, place: "main" | "work", card: Decision, call: string): void {
	const id = t.raise("question", required(place, call));
	deepStrictEqual([t.store.getDecision(card.id)!.sourceRequestId, t.engine.answered.at(-1)], [id, id], "rig: the stored answer went to the new request");
}

/** A card in review with the session's turn running: a work's dialog whose answer got no receipt, or a question main did not wait for. */
async function reviewed(t: Rig, place: "main" | "work"): Promise<Decision> {
	if (place === "main") {
		const card = t.ask("question", { waitForAnswer: true, deadlineAtMs: undefined });
		deepStrictEqual([t.store.getDecision(card.id)!.bindingState, t.store.getDecision(card.id)!.reason], ["closed", "main_released"]);
		return card;
	}
	const card = t.ask("select");
	t.reply(card, "select");
	await t.endTurn();
	deepStrictEqual(t.state(card), REVIEW);
	t.begin();
	return card;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/decisions.ts", anchor: "settled(scope: string, seq: number): void {" },
	{ file: "src/decisions.ts", anchor: "private sentBy(decision: Decision, seq: number)" },
	{ file: "src/decisions.ts", anchor: "const started = Date.parse(", lines: 1 },
	{ file: "src/decisions.ts", anchor: "&& !resent && decision.reason !== \"reissue_resend\";", lines: 1 },
	{ file: "src/decisions.ts", anchor: "const settledScope = settled &&", lines: 1 },
	{ file: "src/decisions.ts", anchor: "times.push(Date.parse(this.store.lastDecisionSend(decision.id)", lines: 1 },
	// Bug 802: the GET route.
	{ file: "src/decisions.ts", anchor: "const readSeq = this.store.newestSeq();", lines: 1 },
	{ file: "src/decisions.ts", anchor: "if (current.status === \"submitted\" && this.sentBy(current, readSeq))", lines: 1 },
	{ file: "src/decisions.ts", anchor: "} else if (control && settledScope === operation.data.targetScope", lines: 5 },
	{ file: "src/work.ts", anchor: "this.options.onSettled?.(binding.owner, turnEndSeq);", lines: 1 },
	{ file: "src/work.ts", anchor: "const turnEndSeq = this.store.newestSeq();", lines: 1 },
	{ file: "src/hub.ts", anchor: "const turnEndSeq = this.store.newestSeq();", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.decisions?.settled(owner.scope, turnEndSeq);", lines: 1 },
	{ file: "src/main.ts", anchor: "onSettled(owner, seq) {" },
	{ file: "src/store.ts", anchor: "newestSeq(): number {" },
	{ file: "src/store.ts", anchor: "lastDecisionSend(id: string)" },
];

/** The ways this fix can be lost: the turn end or the read is dated when it is judged, or not at all, or a resent answer by its old operation. */
export const OPERATORS: readonly MutationOperator[] = [
	{ name: "seq-when-judged", pattern: /(?<=, )(?:turnEndSeq|readSeq)(?=\))/g, replace: () => "this.store.newestSeq()" },
	{ name: "seq-when-judged-main", pattern: /(?<=decisions\.settled\(owner\.scope, )seq(?=\);)/g, replace: () => "store.newestSeq()" },
	{ name: "no-seq", pattern: /(?<=const (?:turnEndSeq|readSeq) = )this\.store\.newestSeq\(\)/g, replace: () => "0" },
	{ name: "operation-only", pattern: /this\.store\.lastDecisionSend\(decision\.id\)/g, replace: () => "this.store.latestDecisionOperation(decision.id)" },
	{ name: "operation-only-lookup", pattern: /,'decision\.rebound'/g, replace: () => "" },
	{ name: "first-send", pattern: / DESC LIMIT 1/g, replace: () => " LIMIT 1" },
	{ name: "oldest-seq", pattern: /MAX\(seq\)/g, replace: () => "MIN(seq)" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const method = /\n\t(onSettled\([^)]*\) \{\n[\s\S]*?\n\t\}),\n/.exec(readFileSync(join(src, "main.ts"), "utf8"));
	if (!method) throw new Error("main.ts onSettled not found");
	return {
		store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
		decisions: await import(join(src, "decisions.ts")), work: await import(join(src, "work.ts")),
		onSettled: new Function("decisions", "store", `return ({ ${method[1]} }).onSettled;`) as Modules["onSettled"],
	};
};
