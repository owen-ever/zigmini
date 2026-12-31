import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Frame, load as loadLine, type Modules as LineModules, type Rig, turns, withRig } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 0f5a41be guards: main's prompt cache is kept by one hidden turn just before it ends, only while a work runs.
export interface Modules {
	readonly warm: typeof import("../../src/cache-warm.ts");
	readonly replies: typeof import("../../src/reply-notifications.ts");
	readonly bridge: typeof import("../../host/omo-bridge/cache-warm.ts");
	readonly control: typeof import("../../host/omo-bridge/task-control.ts");
	readonly sdk: typeof import("../../src/engine/sdk.ts");
	readonly line: LineModules;
}

const HUB = "src/hub.ts";
const BRIDGE = "host/omo-bridge/cache-warm.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cache-warm.ts", anchor: "export function cacheMargin(" },
	{ file: "src/cache-warm.ts", anchor: "if (cache === null || cache.tried", lines: 6 },
	{ file: "src/cache-warm.ts", anchor: "export function workRuns(" },
	{ file: "src/cache-warm.ts", anchor: 'if (typeof value !== "object" || value === null) return null;', lines: 5 },
	{ file: "src/cache-warm.ts", anchor: "export function hiddenAfter(", lines: 3 },
	{ file: "src/reply-notifications.ts", anchor: "const hidden = hiddenAfter(", lines: 4 },
	{ file: "src/engine/sdk.ts", anchor: "export function loadEngineCacheTtl<T>(" },
	{ file: HUB, anchor: "const main = (runtime.running && !runtime.hidden) || moves;", lines: 1 },
	{ file: HUB, anchor: "refreshCacheWarm(): void {" },
	{ file: HUB, anchor: "private cachePlan(convId: string)", lines: 5 },
	{ file: HUB, anchor: "private cacheWarmBlocked(" },
	{ file: HUB, anchor: "private async warmCache(" },
	{ file: HUB, anchor: "private async releaseWarmHold(" },
	{ file: HUB, anchor: "private storeHidden(" },
	{ file: HUB, anchor: "private hideTurn(" },
	{ file: HUB, anchor: "if (event.name === PROMPT_CACHE_EVENT) {", lines: 5 },
	{ file: HUB, anchor: 'case "tool_execution_start":', lines: 2 },
	{ file: HUB, anchor: 'case "tool_execution_end": {', lines: 2 },
	{ file: HUB, anchor: "this.hideTurn(conv, rt.warming ||", lines: 3 },
	{ file: HUB, anchor: "if (hidden !== rt.hidden) {", lines: 5 },
	{ file: HUB, anchor: 'if (message?.role !== "assistant" || rt.hidden) return;', lines: 1 },
	{ file: HUB, anchor: "if (this.decisions && !hidden) {", lines: 1 },
	{ file: BRIDGE, anchor: "export function promisedLifetime(" },
	{ file: BRIDGE, anchor: "const setSource = (live: boolean)" },
	{ file: BRIDGE, anchor: "const setHold = (active: boolean)" },
	{ file: BRIDGE, anchor: "const quietGoal = () =>" },
	{ file: BRIDGE, anchor: 'pi.events.on("continuation_hold_state"' },
	{ file: BRIDGE, anchor: 'pi.on("session_start"' },
	{ file: BRIDGE, anchor: 'pi.on("agent_start"' },
	{ file: BRIDGE, anchor: 'pi.on("message_start"' },
	{ file: BRIDGE, anchor: 'pi.on("tool_call"', lines: 1 },
	{ file: BRIDGE, anchor: 'pi.on("agent_end"' },
	{ file: BRIDGE, anchor: "const report = (ok: boolean" },
	{ file: BRIDGE, anchor: 'pi.on("agent_settled"' },
	{ file: BRIDGE, anchor: 'pi.on("model_select"' },
	{ file: BRIDGE, anchor: "pi.rpc.handle(CACHE_WARM_RPC" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "if (isMain) cacheWarm(pi);", lines: 1 },
];

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const INPUT = "zigmini.cache-warm";

// ---- When main is due ----

const PLAN_GUARDS: readonly Guard<Modules>[] = [
	{ name: "an hour is refreshed after 50 minutes, five minutes after 4:30, and other lifetimes by the same rule", run: ({ warm }) => {
		const due = (lifetimeMs: number) => lifetimeMs - warm.cacheMargin(lifetimeMs);
		deepStrictEqual([HOUR, 5 * MINUTE, MINUTE, 30 * MINUTE, 12 * HOUR].map(due), [50 * MINUTE, 270 * SECOND, 54 * SECOND, 25 * MINUTE, 12 * HOUR - 10 * MINUTE]);
	} },
	{ name: "a cache has a plan until its end; one already tried, unknown or gone has none", run: ({ warm }) => {
		const cache = { at: HOUR, lifetimeMs: HOUR, tried: false, hidden: false };
		deepStrictEqual(warm.cacheWarmPlan(cache, HOUR), { dueAt: HOUR + 50 * MINUTE, endsAt: 2 * HOUR });
		ok(warm.cacheWarmPlan(cache, 2 * HOUR - 1));
		strictEqual(warm.cacheWarmPlan(cache, 2 * HOUR), null);
		strictEqual(warm.cacheWarmPlan({ ...cache, tried: true }, HOUR), null);
		strictEqual(warm.cacheWarmPlan({ ...cache, lifetimeMs: null }, HOUR), null);
		strictEqual(warm.cacheWarmPlan(null, HOUR), null);
		strictEqual(warm.cacheWarmPlan(null, HOUR, HOUR), null);
	} },
	{ name: "a work counts while it goes on by itself, not while it waits for an instruction or a person", run: ({ warm }) => {
		const runs = (state: Parameters<typeof warm.workRuns>[0]["state"], waitingFor?: "children" | "instruction") => warm.workRuns({ state, waitingFor });
		deepStrictEqual([runs("running"), runs("waiting", "children"), runs("waiting")], [true, true, true]);
		deepStrictEqual([runs("waiting", "instruction"), runs("waiting_input"), runs("broken"), runs("unknown"), runs("completed")], [false, false, false, false, false]);
	} },
	{ name: "the bridge's message is read whole or not at all", run: ({ warm }) => {
		const good = { version: 1, at: 5, ok: true, lifetimeMs: HOUR };
		deepStrictEqual(warm.promptCacheReport(good), { cache: { at: 5, lifetimeMs: HOUR, tried: false, hidden: false } });
		deepStrictEqual(warm.promptCacheReport({ ...good, ok: false }), { cache: null });
		for (const lifetimeMs of [null, 0, -1, "1", Infinity]) strictEqual(warm.promptCacheReport({ ...good, lifetimeMs })?.cache?.lifetimeMs, null);
		for (const bad of [null, "x", { ...good, version: 2 }, { ...good, at: "5" }, { ...good, at: Infinity }, { ...good, ok: 1 }]) strictEqual(warm.promptCacheReport(bad), null);
	} },
	{ name: "one file of the engine's model library is read, not the library, which would stop every session while it loads", run: async ({ sdk }) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-cache-ttl-")), library = join(home, "node_modules/@earendil-works/pi-ai"), saved = process.env.ZGW_OMO_BIN;
		try {
			mkdirSync(join(library, "dist/utils"), { recursive: true });
			writeFileSync(join(library, "package.json"), JSON.stringify({ name: "@earendil-works/pi-ai", type: "module", exports: { ".": { import: "./dist/index.js" } } }));
			writeFileSync(join(library, "dist/index.js"), 'throw new Error("the whole library was loaded");\n');
			writeFileSync(join(library, "dist/utils/prompt-cache-ttl.js"), "export const resolvePromptCacheTtlSeconds = () => 3600;\n");
			process.env.ZGW_OMO_BIN = join(home, "omo");
			writeFileSync(process.env.ZGW_OMO_BIN, "");
			strictEqual((await sdk.loadEngineCacheTtl<{ resolvePromptCacheTtlSeconds(): number }>()).resolvePromptCacheTtlSeconds(), 3600);
		} finally {
			if (saved === undefined) delete process.env.ZGW_OMO_BIN; else process.env.ZGW_OMO_BIN = saved;
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "only a lifetime the provider promises is used", run: ({ bridge }) => {
		const life = (api: string, seconds: number | undefined, more: { compat?: object; warms?: boolean } = {}) => bridge.promisedLifetime({ api, provider: "p", id: "m", compat: more.compat },
			{ resolvePromptCacheTtlSeconds: () => seconds, supportsAnthropicCacheWarming: () => more.warms ?? true });
		deepStrictEqual([life("claude-sdk-oauth", 3600), life("claude-sdk-oauth", 300), life("bedrock-converse-stream", 300)], [HOUR, 5 * MINUTE, 5 * MINUTE]);
		deepStrictEqual([life("anthropic-messages", 300), life("anthropic-messages", 300, { warms: false })], [5 * MINUTE, null]);
		deepStrictEqual([life("openai-completions", 300), life("openai-completions", 300, { compat: { cacheControlFormat: "anthropic" } })], [null, 5 * MINUTE]);
		for (const api of ["openai-responses", "openai-codex-responses", "azure-openai-responses"]) deepStrictEqual([life(api, 300), life(api, 1800)], [null, 30 * MINUTE], api);
		strictEqual(life("claude-sdk-oauth", undefined), null);
		strictEqual(bridge.promisedLifetime(undefined, { resolvePromptCacheTtlSeconds: () => 300, supportsAnthropicCacheWarming: () => true }), null);
	} },
];

// ---- The Hub ----

interface World {
	readonly t: Rig;
	/** The requests to the bridge part: the end of the cache, or "release". */
	readonly sent: (number | "release")[];
	readonly state: { now: number; works: boolean; answer: () => Promise<unknown> };
	readonly timers: { readonly run: () => void; readonly ms: number }[];
	/** A turn of main; `messages` are what starts and answers it. */
	turn(start: Message, text: string, more?: { ok?: boolean; lifetimeMs?: number | null; during?: () => unknown }): Promise<void>;
	refresh(at: number): Promise<void>;
	frames(from: number): Frame[];
}
type Message = { readonly role: string; readonly customType?: string };
const OWNER: Message = { role: "custom", customType: "zgw.session_takeover" };
const WARM: Message = { role: "custom", customType: INPUT };

const withWarm = (m: Modules, run: (w: World) => Promise<void>, lifetimeMs?: number) => {
	const state: World["state"] = { now: 100 * HOUR, works: true, answer: async () => ({ outcome: "started" }) };
	const timers: { run: () => void; ms: number }[] = [];
	return withRig(m.line, async (t) => {
		const sent: World["sent"] = [];
		t.engine.extension = (name, data) => {
			if (name !== "zgw.cache_warm") return Promise.resolve({});
			const { endsAt, release } = data as { endsAt?: number; release?: true };
			sent.push(release ? "release" : endsAt!);
			return state.answer();
		};
		await t.ready();
		await t.hub["ensureSession"](t.store.getConversation("main")!);
		await turns();
		await run({ t, sent, state, timers,
			async turn(start, text, { ok = true, lifetimeMs = HOUR, during } = {}) {
				await t.event("agent_start");
				await t.event("message_start", { message: start });
				await t.event("message_start", { message: { role: "assistant" } });
				await t.event("message_update", { assistantMessageEvent: { type: "text_delta", delta: text } });
				await during?.();
				await t.event("message_end", { message: { role: "assistant", content: [{ type: "text", text }], ...(ok ? { stopReason: "stop" } : { stopReason: "error", errorMessage: "limit" }) } });
				await t.event("extension_event", { name: "zgw.prompt_cache", data: { version: 1, at: state.now, ok, lifetimeMs } });
				await t.event("agent_settled");
				await turns();
			},
			async refresh(at) {
				state.now = at;
				t.hub.refreshCacheWarm();
				await turns();
			},
			frames: (from) => t.frames.slice(from),
		});
	}, { now: () => state.now, cacheWarm: { running: () => state.works, ...(lifetimeMs === undefined ? {} : { lifetimeMs }),
		setTimeout: (run: () => void, ms: number) => { timers.push({ run, ms }); return setTimeout(() => {}, 0); } } });
};
const START = 100 * HOUR;
const DUE = START + 50 * MINUTE;
const shown = (frames: readonly Frame[]) => frames.map((frame) => frame.type);

/** A work of main with one report that main did not get yet. */
function report(t: Rig): string {
	const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
		requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
	t.store.recordWorkUpdate(work.id, { sourceKey: "half", kind: "progress", commandSeq: command.seq, summary: "half", details: {} });
	return t.store.unreportedWorkUpdates("main")[0]!.id;
}

/** Each state in which main must not be woken; the answer ends it. */
const BLOCKERS: Readonly<Record<string, (t: Rig) => () => void>> = {
	"an engine that is not ready": (t) => { t.hub["omoStatus"] = "disconnected"; return () => { t.hub["omoStatus"] = "ready"; }; },
	maintenance: (t) => { t.hub["maintenanceId"] = "m"; return () => { t.hub["maintenanceId"] = null; }; },
	"a session that is being replaced": (t) => { t.hub["rt"]("main").rotating = true; return () => { t.hub["rt"]("main").rotating = false; }; },
	"a forced new session": (t) => { t.hub["takeovers"].set("main", {} as never); return () => { t.hub["takeovers"].delete("main"); }; },
	"a session whose close is unconfirmed": (t) => { const real = t.hub["closeUncertain"]; t.hub["closeUncertain"] = () => true; return () => { t.hub["closeUncertain"] = real; }; },
	"an owner message in the line": (t) => { t.hub["lines"].set("main", Promise.resolve()); return () => { t.hub["lines"].delete("main"); }; },
	"a turn of main": (t) => { t.hub["rt"]("main").running = true; return () => { t.hub["rt"]("main").running = false; }; },
	"a message being admitted": (t) => { t.hub["rt"]("main").admitting = 1; return () => { t.hub["rt"]("main").admitting = 0; }; },
	"a notice that has not started its turn": (t) => { t.hub["rt"]("main").wakeStarting = {}; return () => { t.hub["rt"]("main").wakeStarting = null; }; },
	"a report on its way": (t) => { t.hub["rt"]("main").waking = Promise.resolve(); return () => { t.hub["rt"]("main").waking = null; }; },
	"a report main reads": (t) => { t.hub["rt"]("main").wake = {} as never; return () => { t.hub["rt"]("main").wake = null; }; },
	"a summary": (t) => { t.hub["rt"]("main").summary = {} as never; return () => { t.hub["rt"]("main").summary = null; }; },
	"a turn that settles": (t) => { t.hub["settling"].set("main", 1); return () => { t.hub["settling"].delete("main"); }; },
	"an unfinished turn": (t) => { const real = t.hub["hasUnfinishedTurn"]; t.hub["hasUnfinishedTurn"] = () => true; return () => { t.hub["hasUnfinishedTurn"] = real; }; },
	"an opening session": (t) => { t.hub["rt"]("main").opening = Promise.resolve({} as never); return () => { t.hub["rt"]("main").opening = null; }; },
	"another keep-alive": (t) => { t.hub["rt"]("main").warming = true; return () => { t.hub["rt"]("main").warming = false; }; },
	"an account that waits for its limit": (t) => {
		t.hub["providerRetries"].observe("main", { runId: "r", humanInputRevision: 0, retryAtMs: Date.now() + HOUR }, async () => {});
		return () => t.hub["providerRetries"].clear("main");
	},
	"an unread report": (t) => { const id = report(t); return () => { t.hub["rt"]("main").notified.add(id); }; },
};

const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "main is woken once, 50 minutes after its last answer, by one timer, and again only after another answer", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		strictEqual(w.timers.at(-1)?.ms, 50 * MINUTE);
		await w.refresh(DUE - 1);
		deepStrictEqual([w.sent, w.timers.at(-1)?.ms], [[], 1]);
		w.state.now = DUE;
		w.timers.at(-1)!.run();
		await turns();
		deepStrictEqual(w.sent, [START + HOUR]);
		const armed = w.timers.length;
		await w.refresh(DUE + 5 * MINUTE);
		deepStrictEqual([w.sent.length, w.timers.length], [1, armed], "once for this answer");
		await w.turn(WARM, "ok");
		await w.refresh(w.state.now + 50 * MINUTE);
		strictEqual(w.sent.length, 2);
	}) },
	{ name: "any turn of main starts the time again", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		w.state.now = START + 49 * MINUTE;
		await w.turn({ role: "custom", customType: "goal-continuation" }, "two");
		await w.refresh(DUE);
		deepStrictEqual(w.sent, []);
		await w.refresh(DUE + 49 * MINUTE);
		strictEqual(w.sent.length, 1);
	}) },
	{ name: "without a running work main sleeps; a work that goes on before the cache ends wakes it", run: (m) => withWarm(m, async (w) => {
		w.state.works = false;
		await w.turn(OWNER, "one");
		strictEqual(w.timers.length, 0);
		await w.refresh(DUE);
		deepStrictEqual(w.sent, []);
		w.state.works = true;
		await w.refresh(DUE + MINUTE);
		strictEqual(w.sent.length, 1);
	}) },
	{ name: "a gateway without the option, and a registered agent's conversation, keep no cache", run: async (m) => {
		await withWarm(m, async (w) => {
			w.t.store.createConversation("coach", "Coach", "coach-agent");
			w.t.store.setPromptCache("coach", { at: START, lifetimeMs: HOUR, tried: false, hidden: false });
			await w.refresh(DUE);
			deepStrictEqual([w.sent, w.timers.length], [[], 0]);
			w.t.store.setPromptCache("main", { at: START, lifetimeMs: HOUR, tried: false, hidden: false });
			await w.refresh(DUE);
			strictEqual(w.sent.length, 1);
		});
		await withRig(m.line, async (t) => {
			await t.ready();
			t.store.setPromptCache("main", { at: Date.now() - 55 * MINUTE, lifetimeMs: HOUR, tried: false, hidden: false });
			t.hub.refreshCacheWarm();
			await turns();
			strictEqual(t.asked.includes("extension_request"), false);
		});
	} },
	{ name: "a cache whose lifetime became unknown while the session opened is left alone, and that is no error", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		const open = w.t.hub["ensureSession"].bind(w.t.hub);
		w.t.hub["ensureSession"] = async (conv) => {
			const opened = await open(conv);
			w.t.store.setPromptCache("main", { at: START, lifetimeMs: null, tried: false, hidden: false });
			return opened;
		};
		const errors: unknown[] = [];
		const real = console.error;
		console.error = (...line: unknown[]) => { errors.push(line); };
		try { await w.refresh(DUE); } finally { console.error = real; }
		deepStrictEqual([w.sent, errors, w.t.hub["rt"]("main").warming], [[], [], false]);
	}) },
	{ name: "main that answered while its session was opened is not woken for the answer before", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		const open = w.t.hub["ensureSession"];
		w.t.hub["ensureSession"] = async (conv) => {
			w.t.hub["ensureSession"] = open;
			w.t.store.setPromptCache("main", { at: w.state.now, lifetimeMs: HOUR, tried: false, hidden: false });
			return w.t.hub["ensureSession"](conv);
		};
		await w.refresh(DUE);
		deepStrictEqual(w.sent, []);
		await w.refresh(DUE + 50 * MINUTE);
		strictEqual(w.sent.length, 1);
	}) },
	{ name: "the turn counts as hidden before the session is asked, so a gateway that starts again meanwhile hides its answer", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		let stored: unknown;
		w.state.answer = async () => {
			stored = w.t.store.getPromptCache("main");
			return { outcome: "started" };
		};
		await w.refresh(DUE);
		deepStrictEqual(stored, { at: START, lifetimeMs: HOUR, tried: true, hidden: true });
	}) },
	{ name: "an ordinary turn stays visible when the engine tries it again, and each of its answers is a message of its own", run: (m) => withWarm(m, async (w) => {
		const from = w.t.frames.length;
		await w.turn(OWNER, "one", { during: async () => {
			await w.t.event("agent_start");
			await w.t.event("message_start", { message: { role: "assistant" } });
			await w.t.event("message_update", { assistantMessageEvent: { type: "text_delta", delta: "again" } });
		} });
		const deltas = w.frames(from).filter((frame) => frame.type === "message.delta").map((frame) => frame.data as { itemId: string; delta: string });
		deepStrictEqual([deltas.map(({ delta }) => delta), new Set(deltas.map(({ itemId }) => itemId)).size], [["one", "again"], 2]);
	}) },
	{ name: "after a sleep of the computer a cache that is gone is left alone, and one that still lives gets one wake", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.refresh(START + HOUR);
		deepStrictEqual(w.sent, []);
		await w.turn(OWNER, "two");
		await w.refresh(START + 2 * HOUR - 1);
		await w.refresh(START + 2 * HOUR - 1);
		strictEqual(w.sent.length, 1);
	}) },
	{ name: "a cache that ends while the session is opened again is left alone", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.t.event("session_parked");
		const opened = Promise.withResolvers<void>();
		w.t.engine.opening = opened.promise;
		await w.refresh(DUE);
		w.state.now = START + HOUR;
		opened.resolve();
		await turns();
		deepStrictEqual([w.sent, w.t.hub["rt"]("main").warming], [[], false]);
		await w.turn(OWNER, "two");
		await w.t.event("session_parked");
		await w.refresh(w.state.now + 50 * MINUTE);
		strictEqual(w.sent.length, 1, "a parked session is opened for it");
	}) },
	{ name: "main that got something to do while the session is opened again is not woken", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.t.event("session_parked");
		const opened = Promise.withResolvers<void>();
		w.t.engine.opening = opened.promise;
		await w.refresh(DUE);
		w.t.hub["lines"].set("main", Promise.resolve());
		opened.resolve();
		await turns();
		w.t.hub["lines"].delete("main");
		deepStrictEqual(w.sent, []);
	}) },
	...Object.entries(BLOCKERS).map(([name, block]): Guard<Modules> => ({ name: `main is not woken during ${name}, and is after it`, run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		const end = block(w.t);
		strictEqual(w.t.hub["cacheWarmBlocked"]("main"), !["an opening session", "another keep-alive"].includes(name));
		await w.refresh(DUE);
		deepStrictEqual(w.sent, []);
		end();
		await w.refresh(DUE);
		strictEqual(w.sent.length, 1);
	}) })),
	{ name: "a failed answer and an unknown lifetime keep main asleep; the lifetime of a test replaces the engine's", run: async (m) => {
		await withWarm(m, async (w) => {
			await w.turn(OWNER, "one", { ok: false });
			strictEqual(w.t.store.getPromptCache("main"), null);
			await w.refresh(DUE);
			await w.turn(OWNER, "two", { lifetimeMs: null });
			await w.refresh(DUE + 50 * MINUTE);
			deepStrictEqual(w.sent, []);
		});
		await withWarm(m, async (w) => {
			await w.turn(OWNER, "one", { lifetimeMs: null });
			await w.refresh(START + 54 * SECOND);
			deepStrictEqual(w.sent, [START + MINUTE]);
		}, MINUTE);
	} },
	{ name: "a message that is no report changes nothing", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		const before = w.t.store.getPromptCache("main");
		await w.t.event("extension_event", { name: "zgw.prompt_cache", data: { version: 9 } });
		deepStrictEqual(w.t.store.getPromptCache("main"), before);
		ok(before);
	}) },
	{ name: "nothing of the hidden turn is shown, stored, counted as activity or handed over; the turn after it is", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		const from = w.t.frames.length, last = w.t.store.lastSeq("main", "message.final"), activity = w.t.store.lastActivity("main");
		await w.turn(WARM, "SECRET", { during: async () => {
			strictEqual(w.t.store.getPromptCache("main")?.hidden, true);
			await w.t.event("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "SECRET" } });
			await w.t.event("tool_execution_start", { toolCallId: "c", toolName: "bash", args: {} });
			await w.t.event("tool_execution_end", { toolCallId: "c", toolName: "bash", result: {} });
			await w.t.event("extension_event", { name: "zgw.gateway_turn_started", data: { version: 1, turnId: "hidden-turn" } });
			await w.t.event("extension_event", { name: "zgw.gateway_turn_stats", data: { version: 1, turnId: "hidden-turn", finalMessageTimestamp: 1, finalMessageIndex: 1, stats: { modelDurationMs: 1 } } });
			// The engine tries a failed request again inside the same turn.
			await w.t.event("agent_start");
		} });
		deepStrictEqual(shown(w.frames(from)), []);
		deepStrictEqual([w.t.store.lastSeq("main", "message.final"), w.t.store.lastActivity("main"), w.t.store.getPromptCache("main")?.hidden], [last, activity, false]);
		strictEqual(w.t.hub["buildHandoff"]("main", "manual", null).includes("SECRET"), false);
		await w.turn(OWNER, "two");
		const after = shown(w.frames(from));
		ok(after.includes("message.final") && after.includes("activity.updated"));
	}) },
	{ name: "an error in the hidden turn is not shown and not tried again; one in an ordinary turn is shown", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		await w.turn(WARM, "", { ok: false });
		deepStrictEqual(w.t.errors(), []);
		await w.refresh(DUE + 5 * MINUTE);
		strictEqual(w.sent.length, 1);
		await w.turn(OWNER, "", { ok: false });
		strictEqual(w.t.errors().length, 1);
	}) },
	{ name: "the provider's retry of a hidden turn is dropped, that of an ordinary turn is kept", run: (m) => withWarm(m, async (w) => {
		const failed = (runId: string) => w.t.event("session_lifecycle", { lifecycle: { persisted: true, state: "failed", runId, humanInputRevision: 0,
			failure: { reason: "provider_error", retryAtMs: Date.now() + HOUR }, waitingOn: { children: 0, background: [], human: [] } } });
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		await w.turn(WARM, "", { ok: false });
		await failed("hidden-run");
		strictEqual(w.t.hub["providerRetries"].at("main"), null);
		await w.turn(OWNER, "", { ok: false });
		await failed("ordinary-run");
		ok(w.t.hub["providerRetries"].at("main") !== null);
	}) },
	{ name: "an input that joins the hidden turn makes the rest of it visible", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		const from = w.t.frames.length;
		await w.turn(WARM, "for the operator", { during: async () => {
			deepStrictEqual(shown(w.frames(from)), []);
			await w.t.event("message_start", { message: { role: "custom", customType: "zgw.work_update" } });
			ok(shown(w.frames(from)).includes("activity.updated"));
			strictEqual(w.t.hub["mainProviderRetryStopped"], false);
			strictEqual(w.t.store.getPromptCache("main")?.hidden, false, "also for a gateway that starts again now");
		} });
		ok(shown(w.frames(from)).includes("message.final"));
	}) },
	{ name: "a keep-alive that the session refuses, or that fails, is not tried again and hides nothing", run: async (m) => {
		const real = console.error;
		const logged: string[] = [];
		for (const answer of [async () => ({ outcome: "goal" }), async () => { throw new Error("fixture refusal"); }]) {
			await withWarm(m, async (w) => {
				await w.turn(OWNER, "one");
				w.state.answer = answer;
				console.error = (...line: unknown[]) => { logged.push(line.join(" ")); };
				try { await w.refresh(DUE); await w.refresh(DUE + MINUTE); } finally { console.error = real; }
				deepStrictEqual([w.sent.length, w.t.store.getPromptCache("main")?.hidden, w.t.hub["rt"]("main").warmHold], [1, false, false]);
				const from = w.t.frames.length;
				await w.turn(OWNER, "two");
				ok(shown(w.frames(from)).includes("message.final"));
			});
		}
		deepStrictEqual(logged, ["cache keep-alive failed (main): fixture refusal"]);
	} },
	{ name: "a gateway that starts again during the hidden turn still hides its answer; a session that runs nothing hides nothing", run: (m) => withWarm(m, async (w) => {
		const restart = async () => {
			w.t.store.setPromptCache("main", { at: START, lifetimeMs: HOUR, tried: true, hidden: true });
			w.t.hub["runtime"].delete("main");
		};
		await restart();
		strictEqual(w.t.hub["rt"]("main").hidden, true);
		await w.t.hub["ensureSession"](w.t.store.getConversation("main")!);
		deepStrictEqual([w.t.hub["rt"]("main").hidden, w.t.store.getPromptCache("main")?.hidden], [false, false]);
		await restart();
		const command = w.t.engine.command;
		w.t.engine.command = async (type, params) => {
			const answer = await command(type, params);
			return type === "open_session" ? { ...answer as object, state: { ...(answer as { state: object }).state, isStreaming: true } } : answer;
		};
		await w.t.hub["ensureSession"](w.t.store.getConversation("main")!);
		const from = w.t.frames.length;
		await w.t.event("message_end", { message: { role: "assistant", content: "SECRET", stopReason: "stop" } });
		await w.t.event("agent_settled");
		await turns();
		strictEqual(shown(w.frames(from)).includes("message.final"), false);
		strictEqual(w.t.store.getPromptCache("main")?.hidden, false);
	}) },
	{ name: "the goal is let go when no work runs any more, once, and not after an ordinary turn", run: (m) => withWarm(m, async (w) => {
		const releases = () => w.sent.filter((one) => one === "release").length;
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		await w.turn(WARM, "ok");
		await w.refresh(DUE + MINUTE);
		deepStrictEqual([w.sent.length, releases()], [1, 0], "a work still runs");
		w.state.works = false;
		w.t.hub["rt"]("main").running = true;
		await w.refresh(DUE + MINUTE);
		strictEqual(w.sent.length, 1, "not in the middle of a turn");
		w.t.hub["rt"]("main").running = false;
		await w.refresh(DUE + MINUTE);
		await w.refresh(DUE + MINUTE);
		deepStrictEqual([w.sent.length, releases()], [2, 1]);
		w.state.works = true;
		await w.refresh(DUE + 50 * MINUTE);
		await w.turn(WARM, "ok");
		await w.turn(OWNER, "two");
		w.state.works = false;
		await w.refresh(DUE + 51 * MINUTE);
		strictEqual(releases(), 1);
	}) },
	{ name: "a release that fails is sent again", run: (m) => withWarm(m, async (w) => {
		const real = console.error;
		w.t.hub["rt"]("main").warmHold = true;
		w.state.works = false;
		w.state.answer = async () => { throw new Error("fixture refusal"); };
		console.error = () => {};
		try { await w.refresh(DUE); } finally { console.error = real; }
		w.state.answer = async () => ({});
		await w.refresh(DUE);
		await w.refresh(DUE);
		deepStrictEqual(w.sent, ["release", "release"]);
	}) },
	{ name: "the end of a hidden turn decides nothing about main's open questions; the end of an ordinary one does", run: (m) => withWarm(m, async (w) => {
		let settled = 0;
		await w.turn(OWNER, "one");
		await w.refresh(DUE);
		w.t.hub["reconcileDecisionMain"] = (async () => {}) as never;
		w.t.hub["decisions"] = { settled: () => { settled++; }, release: () => [] } as never;
		try {
			await w.turn(WARM, "ok");
			strictEqual(settled, 0);
			await w.turn(OWNER, "two");
			strictEqual(settled, 1);
		} finally { w.t.hub["decisions"] = null; }
	}) },
	{ name: "a new session starts without the old one's cache", run: (m) => withWarm(m, async (w) => {
		await w.turn(OWNER, "one");
		ok(w.t.store.getPromptCache("main"));
		w.t.store.rotateThread("main", "/sessions/new.jsonl", new Date(START).toISOString(), null, null);
		strictEqual(w.t.store.getPromptCache("main"), null);
	}) },
	{ name: "a hidden answer is no notification, whether it is read live or later from the session file", run: (m) => withRig(m.line, async (t) => {
		const sent: string[] = [];
		const replies = new m.replies.ReplyNotifications<object>(t.store, (_connection, { text }) => { sent.push(text); });
		replies.setMode("all-replies");
		replies.connectDevice({}, "phone");
		const native = (entry: object) => m.replies.nativeReplyEntry(entry)!;
		const answer = (id: string) => native({ type: "message", id, message: { role: "assistant", stopReason: "stop", content: id } });
		const entries = [answer("before"), native({ type: "custom_message", id: "w", customType: INPUT, content: "x" }), native({ type: "custom", id: "l", customType: "lifecycle" }), answer("hidden"),
			native({ type: "message", id: "u", message: { role: "user", content: "hi" } }), answer("after"),
			native({ type: "custom_message", id: "w2", customType: INPUT, content: "x" }), answer("hidden2"), native({ type: "custom_message", id: "r", customType: "zgw.work_update" }), answer("report")];
		const observe = (sessionPath: string, some: typeof entries) => replies.observe({ sessionPath, conv: "main", title: "Main" }, some, replies.revision());
		for (const entry of entries) observe("/live.jsonl", [entry]);
		observe("/later.jsonl", entries);
		observe("/live.jsonl", entries);
		deepStrictEqual(sent, ["before", "after", "report", "before", "after", "report"]);
	}) },
];

// ---- The bridge part, against the engine's goal ----

/**
 * The goal of the engine (senpi builtin/goal/monitor-continuation.ts), cut down to what decides when it wakes main: a live wake source
 * arms a timer after a turn, without one the goal goes on at once; a hold stops the armed timer; the last source that ends fires it.
 */
function engine(m: Modules, table: Promise<void> = Promise.resolve()) {
	const listeners = new Map<string, ((data: unknown) => void)[]>();
	const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
	const sources = new Map<string, number>();
	const holds = new Set<string>();
	const wakes: string[] = [];
	const told: { ok: boolean; lifetimeMs: number | null; at: number }[] = [];
	const messages: { customType: string; display: boolean; triggerTurn: boolean }[] = [];
	const state = { idle: true, pending: false, compacting: false, held: false, api: "claude-sdk-oauth", now: 7, loads: 0 };
	let rpc: (data: unknown) => unknown = () => undefined;
	let goal = true;
	let timer: string | undefined;
	let due = false;

	const emit = (name: string, data: unknown) => { for (const listener of listeners.get(name) ?? []) listener(data); };
	const on = (name: string, listener: (data: unknown) => void) => { listeners.set(name, [...listeners.get(name) ?? [], listener]); return () => {}; };
	const ctx = { get model() { return { api: state.api, provider: "p", id: "m" }; }, isIdle: () => state.idle, hasPendingMessages: () => state.pending, isCompacting: () => state.compacting, engineTurnsHeld: () => state.held };
	const fire = async (name: string, event: unknown = {}) => {
		const answers: unknown[] = [];
		for (const handler of handlers.get(name) ?? []) answers.push(await handler(event, ctx));
		return answers[0];
	};
	/** What each handler gives back at once: the engine waits for a promise. */
	const raw = (name: string, event: unknown) => (handlers.get(name) ?? []).map((handler) => handler(event, ctx));
	/** Lets a lifetime that is looked up beside the engine arrive. */
	const lookedUp = () => new Promise<void>((resolve) => { setImmediate(resolve); });
	const live = () => [...sources.values()].reduce((sum, count) => sum + count, 0);
	const goOn = () => {
		if (!due || !state.idle || holds.size > 0) return;
		due = false;
		timer = undefined;
		emit("goal_continuation_timer_state", { armed: false, kind: "monitor" });
		wakes.push("drained");
	};
	const arm = (kind: string, dueAtMs: number) => {
		if (timer) return;
		timer = kind;
		emit("goal_continuation_timer_state", { armed: true, kind, dueAtMs });
	};
	on("wake_source_state", (data) => {
		const { source, activeCount } = data as { source: string; activeCount: number };
		const before = live();
		sources.set(source, activeCount);
		if (before > 0 && live() === 0 && timer === "monitor") due = true;
		goOn();
	});
	on("continuation_hold_state", (data) => {
		const { source, active } = data as { source: string; active: boolean };
		if (active) holds.add(source); else holds.delete(source);
		goOn();
	});
	m.bridge.default({
		rpc: { handle: (_name: string, handler: typeof rpc) => { rpc = handler; }, emit: (_name: string, data: unknown) => { told.push(data as never); } }, events: { on, emit },
		on: (name: string, handler: never) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); },
		sendMessage: ({ customType, display }: { customType: string; display: boolean }, { triggerTurn }: { triggerTurn: boolean }) => { messages.push({ customType, display, triggerTurn }); },
	} as never, async () => {
		state.loads++;
		await table;
		return { resolvePromptCacheTtlSeconds: () => 3600, supportsAnthropicCacheWarming: () => true };
	}, () => state.now);

	const api = {
		state, sources, holds, told, messages, arm, emit, fire, raw, lookedUp,
		woke: () => wakes.splice(0),
		noGoal: () => { goal = false; },
		warm: (endsAt: unknown = HOUR) => rpc({ endsAt }) as { outcome: string },
		release: () => rpc({ release: true }),
		async run(start: Message, { during, stopReason = "stop", settle = true, end = {} }: { during?: () => unknown; stopReason?: string; settle?: boolean; end?: object } = {}) {
			state.idle = false;
			await fire("agent_start");
			await fire("message_start", { message: start });
			await fire("message_start", { message: { role: "assistant" } });
			await during?.();
			if (goal) { if (live() > 0) arm("monitor", 0); else { timer = undefined; wakes.push("at once"); } }
			await fire("agent_end", { messages: [{ role: "assistant", stopReason }, { role: "toolResult" }], ...end });
			await lookedUp();
			state.idle = true;
			goOn();
			if (settle) await fire("agent_settled");
		},
	};
	return api;
}
const OTHER = "another-part";
/** Main's goal waits: its timer is armed and somebody holds it. */
async function resting(m: Modules) {
	const e = engine(m);
	await e.fire("session_start");
	e.emit("continuation_hold_state", { source: OTHER, active: true });
	e.arm("monitor", 10 * HOUR);
	return e;
}
async function plain(m: Modules, table?: Promise<void>) {
	const e = engine(m, table);
	e.noGoal();
	await e.fire("session_start");
	return e;
}

const BRIDGE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "each answer is told once with its time and lifetime; a failed or stopped one as failed", run: async (m) => {
		const e = await plain(m);
		await e.run({ role: "user" });
		deepStrictEqual(e.told.splice(0), [{ version: 1, at: 7, ok: true, lifetimeMs: HOUR }] as never);
		for (const more of [{ stopReason: "error" }, { stopReason: "aborted" }, { end: { aborted: true } }, { end: { messages: [] } }]) {
			await e.run({ role: "user" }, more);
			deepStrictEqual(e.told.splice(0).map(({ ok, lifetimeMs }) => [ok, lifetimeMs]), [[false, null]]);
		}
		await e.run({ role: "user" }, { stopReason: "error", end: { willRetry: true } });
		deepStrictEqual(e.told, [], "the engine tries again");
	} },
	{ name: "the end of a turn waits for nothing, and a lifetime found later is told with the time of that end", run: async (m) => {
		const table = Promise.withResolvers<void>();
		const e = await plain(m, table.promise);
		deepStrictEqual(e.raw("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }), [undefined]);
		e.state.now = 9;
		await e.lookedUp();
		deepStrictEqual(e.told, []);
		table.resolve();
		await e.lookedUp();
		deepStrictEqual(e.told, [{ version: 1, at: 7, ok: true, lifetimeMs: HOUR }] as never);
	} },
	{ name: "the engine's table is read once, when the session opens, so no end of a turn loads anything", run: async (m) => {
		const e = engine(m);
		strictEqual(e.state.loads, 1);
		await e.fire("session_start");
		for (let turn = 0; turn < 2; turn++) await e.run({ role: "user" });
		strictEqual(e.state.loads, 1);
	} },
	{ name: "a lifetime found late is dropped when something newer was told or is looked up", run: async (m) => {
		const table = Promise.withResolvers<void>();
		const e = await plain(m, table.promise);
		const end = { messages: [{ role: "assistant", stopReason: "stop" }] };
		e.raw("agent_end", end);
		e.raw("session_compact", {});
		table.resolve();
		await e.lookedUp();
		deepStrictEqual(e.told.splice(0).map(({ lifetimeMs }) => lifetimeMs), [null]);
		e.raw("agent_end", end);
		e.state.now = 9;
		e.raw("agent_end", end);
		await e.lookedUp();
		deepStrictEqual(e.told.map(({ at }) => at), [9]);
	} },
	{ name: "a lifetime that cannot be read is unknown", run: async (m) => {
		const e = await plain(m, Promise.reject(new Error("fixture")));
		const real = console.error;
		console.error = () => {};
		try { await e.run({ role: "user" }); } finally { console.error = real; }
		deepStrictEqual(e.told.map(({ ok, lifetimeMs }) => [ok, lifetimeMs]), [[true, null]]);
	} },
	{ name: "another model or a summary makes the cache unknown; the same model again does not", run: async (m) => {
		const e = await plain(m);
		const model = { api: "a", provider: "p", id: "m" };
		await e.fire("model_select", { model });
		await e.fire("model_select", { model, previousModel: { ...model } });
		deepStrictEqual(e.told, []);
		await e.fire("model_select", { model, previousModel: { ...model, id: "n" } });
		await e.fire("model_select", { model, previousModel: { ...model, provider: "q" } });
		await e.fire("session_compact");
		deepStrictEqual(e.told.map(({ ok, lifetimeMs }) => [ok, lifetimeMs]), [[true, null], [true, null], [true, null]]);
	} },
	{ name: "the hidden input starts a turn and is not displayed; a second one waits for the end of the first", run: async (m) => {
		const e = await plain(m);
		deepStrictEqual(e.warm(), { outcome: "started" });
		deepStrictEqual(e.messages, [{ customType: INPUT, display: false, triggerTurn: true }]);
		deepStrictEqual(e.warm(), { outcome: "busy" });
		await e.run(WARM);
		deepStrictEqual(e.warm(), { outcome: "started" });
	} },
	{ name: "a session that is not free is left alone, and so is one that did not start", run: async (m) => {
		const e = engine(m);
		deepStrictEqual(e.warm(), { outcome: "busy" });
		e.noGoal();
		await e.fire("session_start");
		for (const [key, value] of [["idle", false], ["pending", true], ["compacting", true], ["held", true]] as const) {
			const before = e.state[key];
			e.state[key] = value;
			deepStrictEqual(e.warm(), { outcome: "busy" }, key);
			e.state[key] = before;
		}
		throws(() => e.warm("soon"), /invalid_cache_warm/);
		deepStrictEqual(e.warm(), { outcome: "started" });
	} },
	{ name: "a goal that wakes main before the cache ends is the wake; one that wakes later is not, and goes on as it was", run: async (m) => {
		for (const [kind, at, outcome] of [["monitor", HOUR, "goal"], ["providerRetry", 10 * HOUR, "goal"], ["monitor", HOUR + 1, "started"]] as const) {
			const e = engine(m);
			await e.fire("session_start");
			e.arm(kind, at);
			deepStrictEqual(e.warm(), { outcome }, `${kind} ${at}`);
			deepStrictEqual([e.messages.length, e.holds.size, e.sources.size], [outcome === "started" ? 1 : 0, 0, 0]);
		}
	} },
	{ name: "a goal that rests does not go on after the hidden turn, also when its holder lets go in the turn", run: async (m) => {
		const e = await resting(m);
		e.warm();
		await e.run(WARM, { during: () => e.emit("continuation_hold_state", { source: OTHER, active: false }) });
		deepStrictEqual([e.woke(), [...e.holds], e.sources.get("zigmini-cache-warm")], [[], ["zigmini-cache-warm"], 0]);
		e.warm();
		await e.run(WARM);
		deepStrictEqual(e.woke(), []);
	} },
	{ name: "a goal without a timer does not go on after the hidden turn; an ordinary turn frees it", run: async (m) => {
		const e = engine(m);
		await e.fire("session_start");
		e.warm();
		await e.run(WARM);
		e.release();
		deepStrictEqual([e.woke(), e.holds.size], [[], 1]);
		await e.run({ role: "custom", customType: "zgw.work_update" });
		deepStrictEqual([e.woke().length > 0, e.holds.size], [true, 0]);
	} },
	{ name: "when no work runs any more a goal that waited goes on, but not in the middle of the hidden turn", run: async (m) => {
		const e = await resting(m);
		e.warm();
		e.release();
		strictEqual(e.holds.has("zigmini-cache-warm"), true, "sent");
		await e.run(WARM, { during: () => { e.release(); strictEqual(e.holds.has("zigmini-cache-warm"), true, "running"); } });
		e.emit("continuation_hold_state", { source: OTHER, active: false });
		deepStrictEqual(e.woke(), []);
		deepStrictEqual(e.release(), { released: true });
		deepStrictEqual(e.woke(), ["drained"]);
	} },
	{ name: "an input that joins the hidden turn makes it an ordinary one", run: async (m) => {
		const e = await resting(m);
		e.emit("continuation_hold_state", { source: OTHER, active: false });
		e.arm("monitor", 10 * HOUR);
		e.emit("continuation_hold_state", { source: OTHER, active: true });
		e.warm();
		await e.run(WARM, { during: async () => {
			strictEqual((await e.fire("tool_call") as { block?: boolean } | undefined)?.block, true);
			await e.fire("message_start", { message: { role: "user" } });
			deepStrictEqual([await e.fire("tool_call"), e.holds.has("zigmini-cache-warm"), e.sources.get("zigmini-cache-warm")], [undefined, false, 0]);
		} });
	} },
	{ name: "tools are refused in the hidden turn only, and the refusal ends it; the engine's own retry keeps it hidden", run: async (m) => {
		const e = await plain(m);
		await e.run({ role: "user" }, { during: async () => strictEqual(await e.fire("tool_call"), undefined) });
		e.warm();
		await e.run(WARM, { during: async () => {
			await e.fire("agent_start");
			deepStrictEqual(await e.fire("tool_call"), { block: true, reason: "cache_keep_alive_turn", terminate: true });
		} });
		strictEqual(await e.fire("tool_call"), undefined);
	} },
	{ name: "a hidden input that waited behind another turn is hidden too", run: async (m) => {
		const e = await plain(m);
		e.warm();
		await e.run({ role: "user" }, { during: async () => {
			strictEqual(await e.fire("tool_call"), undefined);
			await e.fire("message_start", { message: WARM });
			ok(await e.fire("tool_call"));
			strictEqual(e.sources.get("zigmini-cache-warm"), 1);
		} });
	} },
	{ name: "an end of the run that comes late, after the next one started, changes nothing", run: async (m) => {
		const e = await plain(m);
		e.warm();
		await e.run(WARM, { settle: false });
		e.state.idle = false;
		await e.fire("agent_settled");
		strictEqual(e.sources.get("zigmini-cache-warm"), 1);
		e.state.idle = true;
		await e.fire("agent_settled");
		strictEqual(e.sources.get("zigmini-cache-warm"), 0);
	} },
	{ name: "a session start in the same process forgets the hidden turn and every hold", run: async (m) => {
		const e = await resting(m);
		e.warm();
		await e.fire("session_start");
		// The goal of the engine clears its own state in the same event.
		e.holds.clear();
		e.sources.clear();
		e.emit("goal_continuation_timer_state", { armed: false, kind: "monitor" });
		strictEqual(await e.fire("tool_call"), undefined);
		deepStrictEqual(e.warm(), { outcome: "started" });
		deepStrictEqual([[...e.holds], e.sources.get("zigmini-cache-warm")], [["zigmini-cache-warm"], 1]);
	} },
	{ name: "a hold that another part set while the session opened still counts: the goal rests, so main is woken and the goal stays at rest", run: async (m) => {
		const e = engine(m);
		e.arm("monitor", MINUTE);
		e.emit("continuation_hold_state", { source: OTHER, active: true });
		await e.fire("session_start");
		deepStrictEqual(e.warm(), { outcome: "started" });
		await e.run(WARM);
		deepStrictEqual([e.woke(), e.holds.has("zigmini-cache-warm")], [[], true]);
	} },
	{ name: "only main sessions have the part", run: (m) => {
		const has = (sessionKind: string, sessionContext: Record<string, string>) => {
			const names: string[] = [];
			m.control.default({ sessionKind, sessionContext, rpc: { handle: (name: string) => { names.push(name); }, emit() {} },
				events: { on: () => () => {}, emit() {} }, on() {}, registerTool() {}, appendEntry() {}, sendMessage() {} } as never);
			return names.includes("zgw.cache_warm");
		};
		deepStrictEqual([has("interactive", { zgw_role: "main", zgw_conv: "main" }), has("worker", { zgw_role: "work", zgw_work: "w", zgw_conv: "main" })], [true, false]);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...PLAN_GUARDS, ...HUB_GUARDS, ...BRIDGE_GUARDS];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	warm: await import(join(src, "cache-warm.ts")),
	replies: await import(join(src, "reply-notifications.ts")),
	bridge: await import(join(root, "host/omo-bridge/cache-warm.ts")),
	control: await import(join(root, "host/omo-bridge/task-control.ts")),
	sdk: await import(join(src, "engine/sdk.ts")),
	line: await loadLine(src),
});
