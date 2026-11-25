import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 369: a gateway conversation keeps its own thinking level. These guards cover the gateway half: a rotated main
// session starts at the old session's level, a new work session starts at the level its main had when the work was
// created (stored with the work, so restarts keep it), and an unreadable level fails visibly instead of falling back.
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly scope: typeof import("../../src/thinking-scope.ts");
}

/** The two level readers every path relies on: an engine state and a session file. */
export const HELPER_REGIONS: readonly MutationRegion[] = [
	{ file: "src/thinking-scope.ts", anchor: "export function requestedThinkingLevel(" },
	{ file: "src/thinking-scope.ts", anchor: "export function sessionFileThinkingLevel(" },
];

/** Bug 432: a fallback rung's level is not the session's; the session's level is then its file's record. */
export const FALLBACK_REGIONS: readonly MutationRegion[] = [
	{ file: "src/thinking-scope.ts", anchor: "export function sessionThinkingLevel(" },
	{ file: "src/work.ts", anchor: "const live = sessionThinkingLevel(", lines: 1 },
	{ file: "src/hub.ts", anchor: "const thinkingLevel = sessionThinkingLevel(", lines: 1 },
];

/** The work half: main's level captured at work creation and passed to the work session. */
export const WORK_REGIONS: readonly MutationRegion[] = [
	{ file: "src/thinking-scope.ts", anchor: "export function requestedThinkingLevel(" },
	{ file: "src/work.ts", anchor: "private async mainThinkingLevel(" },
	{ file: "src/work.ts", anchor: "// Bug 369: the level this work's session starts at", lines: 2 },
	{ file: "src/work.ts", anchor: "const thinkingLevel = await this.mainThinkingLevel(", lines: 1 },
];

/** The rotation half: the old session's level carried to the next session file of the conversation. */
export const ROTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/thinking-scope.ts", anchor: "export function sessionFileThinkingLevel(" },
	{ file: "src/hub.ts", anchor: "// Bug 369: the level the next session of this conversation starts at", lines: 4 },
	{ file: "src/hub.ts", anchor: "// Bug 369: a new session file starts at the conversation's carried level", lines: 2 },
	{ file: "src/hub.ts", anchor: "...(carried ? { thinkingLevel: carried } : {}),", lines: 1 },
	{ file: "src/hub.ts", anchor: "private retiredThinkingLevel(" },
];

export async function load(src: string): Promise<Modules> {
	return {
		store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")),
		work: await import(join(src, "work.ts")), scope: await import(join(src, "thinking-scope.ts")),
	};
}

type Session = { sessionId: string; sessionPath: string; role?: string; conv?: string; workId?: string };

class FakeOmo {
	currentStatus = "ready" as const;
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	readonly sessions = new Map<string, Session>();
	/** get_state thinking fields per session path; a function throws to model an unreadable state. */
	readonly thinking = new Map<string, Record<string, unknown> | (() => never)>();
	private serial = 0;
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		this.calls.push({ type, params });
		const session = typeof params.sessionId === "string" ? this.sessions.get(params.sessionId) : undefined;
		if (type === "list_sessions") return { sessions: [...this.sessions.values()].map((s) => ({ ...s, status: "open" })) };
		if (type === "open_session") {
			const path = String(params.sessionPath);
			const existing = [...this.sessions.values()].find((s) => s.sessionPath === path);
			const context = (params.context ?? {}) as Record<string, string>;
			const sessionId = existing?.sessionId ?? `rpc-${++this.serial}`;
			this.sessions.set(sessionId, { sessionId, sessionPath: path, role: context.zgw_role, conv: context.zgw_conv, workId: context.zgw_work });
			return { sessionId, attached: Boolean(existing), state: { sessionId: `durable-${sessionId}`, isStreaming: false, pendingQuestions: [] } };
		}
		if (type === "extension_request" && params.name === "zgw.work_identity") return session;
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) {
			return { version: 1, status: "ready", reason: null, sessionId: `durable-${params.sessionId}`, sessionPath: session?.sessionPath };
		}
		if (type === "get_state") {
			const thinking = session ? this.thinking.get(session.sessionPath) : undefined;
			if (typeof thinking === "function") thinking();
			return {
				sessionId: `durable-${params.sessionId}`, sessionFile: session?.sessionPath, isStreaming: false, isCompacting: false,
				isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, pendingQuestions: [], ...(thinking ?? {}),
			};
		}
		if (type === "close_session") {
			this.sessions.delete(String(params.sessionId));
			return {};
		}
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "get_commands") return { commands: [] };
		return {};
	}
	send(): void {}
	opens(path: string): Record<string, unknown>[] {
		return this.calls.filter((call) => call.type === "open_session" && call.params.sessionPath === path).map((call) => call.params);
	}
}

const unreadable = () => { throw new Error("engine_state_unavailable"); };
const levelEntry = (thinkingLevel: string, thinkingSelection?: Record<string, unknown>) =>
	JSON.stringify({ type: "thinking_level_change", id: "t1", parentId: null, timestamp: "2026-11-19T00:00:00.000Z", thinkingLevel,
		...(thinkingSelection ? { thinkingSelection } : {}) });

function temp(): string {
	return mkdtempSync(join(tmpdir(), "zgw-thinking-scope-"));
}

function workRig(m: Modules) {
	const dir = temp();
	const mainPath = join(dir, "zgw-main.jsonl");
	let store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", mainPath);
	const omo = new FakeOmo();
	omo.sessions.set("main-rpc", { sessionId: "main-rpc", sessionPath: mainPath, role: "main", conv: "main" });
	const make = () => new m.work.WorkRouter(store, omo as never, { sessionDir: dir, permissionPreset: "read-only", onPublished() {} });
	let router = make();
	let key = 0;
	const start = () => router.request({ operation: "start", sourceSessionPath: mainPath, requestKey: JSON.stringify([mainPath, `start-${++key}`]),
		payload: { title: "work", goal: "verify", cwd: dir, instructions: "do work" } }) as Promise<{ work: import("../../src/store.ts").WorkItem }>;
	const open = (work: import("../../src/store.ts").WorkItem) => (router as unknown as { ensure(work: unknown): Promise<unknown> }).ensure(work);
	const restart = () => {
		router.stop();
		store.close();
		store = new m.store.Store(dir);
		router = make();
	};
	const dispose = () => {
		router.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { dir, mainPath, omo, start, open, restart, dispose, get store() { return store; } };
}

function hubRig(m: Modules) {
	const dir = temp();
	const sessions = join(dir, "sessions");
	mkdirSync(sessions);
	let store = new m.store.Store(dir);
	const omo = new FakeOmo();
	const events: { type: string; data: unknown }[] = [];
	const make = () => {
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: "/work", sessionDir: sessions, permissionPreset: "read-only", sttLanguage: "ko" }, (event) => { events.push(event); });
		hub.attachOmo(omo as never);
		void hub.onOmoStatus("ready");
		return hub;
	};
	const oldPath = join(sessions, "zgw-main-old.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", oldPath);
	writeFileSync(oldPath, `${JSON.stringify({ type: "session", id: "durable-old" })}\n`);
	let hub = make();
	const thread = () => store.getConversation("main")?.threadId ?? null;
	const restart = () => {
		void hub.onOmoStatus("disconnected");
		store.close();
		store = new m.store.Store(dir);
		hub = make();
	};
	const dispose = () => {
		void hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { dir, sessions, oldPath, omo, events, thread, restart, dispose, get hub() { return hub; }, get store() { return store; } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a clamped selection reports the requested level, else the applied one",
		run(m) {
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "high", thinkingSelection: { level: "high", source: "explicit", requested: "xhigh" } }), "xhigh");
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "medium", thinkingSelection: { level: "medium", source: "explicit" } }), "medium");
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "low" }), "low");
			strictEqual(m.scope.requestedThinkingLevel({}), null);
			// The selection is the source; malformed fields fall through to the next one.
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "high", thinkingSelection: { level: "medium", source: "explicit" } }), "medium");
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "high", thinkingSelection: { level: "medium", requested: 5 } }), "medium");
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "low", thinkingSelection: { level: 7 } }), "low");
			strictEqual(m.scope.requestedThinkingLevel({ thinkingLevel: "low", thinkingSelection: { level: "", requested: "" } }), "low");
		},
	},
	{
		name: "the last level entry of a session file wins, and a missing file or entry gives null",
		run(m) {
			const dir = temp();
			try {
				const path = join(dir, "s.jsonl");
				writeFileSync(path, [JSON.stringify({ type: "session" }), levelEntry("low"), levelEntry("high", { level: "high", requested: "max" }),
					JSON.stringify({ type: "message", text: "\"thinking_level_change\"" }), "{\"type\":\"thinking_level_ch"].join("\n"));
				strictEqual(m.scope.sessionFileThinkingLevel(path), "max");
				writeFileSync(path, levelEntry("low"));
				strictEqual(m.scope.sessionFileThinkingLevel(path), "low");
				writeFileSync(path, JSON.stringify({ type: "session" }));
				strictEqual(m.scope.sessionFileThinkingLevel(path), null);
				strictEqual(m.scope.sessionFileThinkingLevel(join(dir, "missing.jsonl")), null);
				strictEqual(m.scope.sessionFileThinkingLevel(null), null);
			} finally { rmSync(dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "a work stores main's live level at creation and its session starts there, also after a gateway restart",
		async run(m) {
			const t = workRig(m);
			try {
				// Given: main runs at medium (a clamped xhigh would report xhigh).
				t.omo.thinking.set(t.mainPath, { thinkingLevel: "medium", thinkingSelection: { level: "medium", source: "explicit" } });
				const { work } = await t.start();
				strictEqual(work.thinkingLevel, "medium");
				strictEqual(t.store.getWork(work.id)?.thinkingLevel, "medium");
				// When: main changes later, the work keeps the level it was created with.
				t.omo.thinking.set(t.mainPath, { thinkingLevel: "low" });
				await t.open(work);
				deepStrictEqual(t.omo.opens(work.sessionPath).map((params) => params.thinkingLevel), ["medium"]);
				t.restart();
				const stored = t.store.getWork(work.id);
				ok(stored);
				strictEqual(stored.thinkingLevel, "medium");
				t.omo.sessions.delete([...t.omo.sessions.values()].find((s) => s.sessionPath === work.sessionPath)!.sessionId);
				await t.open(stored);
				deepStrictEqual(t.omo.opens(work.sessionPath).map((params) => params.thinkingLevel), ["medium", "medium"]);
			} finally { t.dispose(); }
		},
	},
	{
		name: "a work keeps the requested level of a clamped main selection",
		async run(m) {
			const t = workRig(m);
			try {
				t.omo.thinking.set(t.mainPath, { thinkingLevel: "high", thinkingSelection: { level: "high", source: "explicit", requested: "xhigh" } });
				strictEqual((await t.start()).work.thinkingLevel, "xhigh");
			} finally { t.dispose(); }
		},
	},
	{
		name: "an unreadable main state takes main's last recorded level from its session file",
		async run(m) {
			const t = workRig(m);
			try {
				t.omo.thinking.set(t.mainPath, unreadable);
				writeFileSync(t.mainPath, [JSON.stringify({ type: "session" }), levelEntry("low")].join("\n") + "\n");
				const { work } = await t.start();
				strictEqual(work.thinkingLevel, "low");
			} finally { t.dispose(); }
		},
	},
	{
		name: "no readable main level refuses the work instead of starting it at another level",
		async run(m) {
			const t = workRig(m);
			try {
				t.omo.thinking.set(t.mainPath, unreadable);
				await rejects(t.start(), (error: unknown) => (error as { code?: unknown }).code === "main_thinking_level_unavailable" &&
					(error as { status?: unknown }).status === 503);
				deepStrictEqual(t.store.listWorks("main"), []);
			} finally { t.dispose(); }
		},
	},
	{
		name: "a rotated main session starts at the old session's level, also after a gateway restart",
		async run(m) {
			const t = hubRig(m);
			try {
				await t.hub.models("main");
				t.omo.thinking.set(t.oldPath, { thinkingLevel: "high", thinkingSelection: { level: "high", source: "explicit", requested: "xhigh" } });
				await t.hub.rotateSession("main", "manual");
				const fresh = t.thread();
				ok(fresh && fresh !== t.oldPath);
				strictEqual(t.store.getSessionMeta("main").thinkingLevel, "xhigh");
				// The old file was opened with no creation level: it already existed.
				deepStrictEqual(t.omo.opens(t.oldPath).map((params) => params.thinkingLevel), [undefined]);
				t.restart();
				await t.hub.models("main");
				deepStrictEqual(t.omo.opens(fresh).map((params) => params.thinkingLevel), ["xhigh"]);
				// Once the engine has written the new file, a reopen is a resume: the file's own level stands.
				writeFileSync(fresh, `${JSON.stringify({ type: "session", id: "durable-fresh" })}\n`);
				t.omo.sessions.clear();
				t.restart();
				await t.hub.models("main");
				deepStrictEqual(t.omo.opens(fresh).map((params) => params.thinkingLevel), ["xhigh", undefined]);
			} finally { t.dispose(); }
		},
	},
	{
		name: "a rotation whose level cannot be read is refused and keeps the old session",
		async run(m) {
			const t = hubRig(m);
			try {
				await t.hub.models("main");
				t.omo.thinking.set(t.oldPath, { thinkingLevel: 7 });
				await rejects(t.hub.rotateSession("main", "manual"), /session_thinking_level_unknown/);
				strictEqual(t.thread(), t.oldPath);
				ok(t.omo.calls.every((call) => call.type !== "close_session"));
			} finally { t.dispose(); }
		},
	},
	{
		name: "a close record without a level takes the retired session file's level, and with neither the conversation is told",
		run(m) {
			const t = hubRig(m);
			try {
				const retired = (retirement: Record<string, unknown>) =>
					(t.hub as unknown as { retiredThinkingLevel(conv: string, retirement: unknown): string | null }).retiredThinkingLevel("main", retirement);
				strictEqual(retired({ sessionPath: t.oldPath, thinkingLevel: "medium" }), "medium");
				writeFileSync(t.oldPath, [JSON.stringify({ type: "session" }), levelEntry("low")].join("\n") + "\n");
				strictEqual(retired({ sessionPath: t.oldPath }), "low");
				deepStrictEqual(t.events.filter((event) => event.type === "notice"), []);
				strictEqual(retired({ sessionPath: join(t.sessions, "missing.jsonl") }), null);
				deepStrictEqual(t.events.filter((event) => event.type === "notice").map((event) => (event.data as { kind?: unknown }).kind), ["thinking-level-unknown"]);
			} finally { t.dispose(); }
		},
	},
	{
		name: "bug 432: a fallback rung's level gives way to the level the session file recorded",
		run(m) {
			const dir = temp();
			try {
				const path = join(dir, "s.jsonl");
				writeFileSync(path, [JSON.stringify({ type: "session" }), levelEntry("high")].join("\n") + "\n");
				strictEqual(m.scope.sessionThinkingLevel({ thinkingLevel: "medium", thinkingLevelSource: "fallback" }, path), "high");
				// The live state stands for every other source, including a clamped request.
				strictEqual(m.scope.sessionThinkingLevel({ thinkingLevel: "low", thinkingLevelSource: "explicit" }, path), "low");
				strictEqual(m.scope.sessionThinkingLevel({ thinkingLevel: "high", thinkingLevelSource: "clamped",
					thinkingSelection: { level: "high", source: "explicit", requested: "max" } }, path), "max");
				strictEqual(m.scope.sessionThinkingLevel({ thinkingLevel: "low" }, path), "low");
				// No record: the session's own level is unknown, never the rung's.
				strictEqual(m.scope.sessionThinkingLevel({ thinkingLevel: "medium", thinkingLevelSource: "fallback" }, join(dir, "missing.jsonl")), null);
			} finally { rmSync(dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "bug 432: a work created while main runs on a fallback rung starts at main's level, not the rung's",
		async run(m) {
			const t = workRig(m);
			try {
				writeFileSync(t.mainPath, [JSON.stringify({ type: "session" }), levelEntry("high")].join("\n") + "\n");
				t.omo.thinking.set(t.mainPath, { thinkingLevel: "medium", thinkingLevelSource: "fallback" });
				const { work } = await t.start();
				strictEqual(work.thinkingLevel, "high");
				await t.open(work);
				deepStrictEqual(t.omo.opens(work.sessionPath).map((params) => params.thinkingLevel), ["high"]);
			} finally { t.dispose(); }
		},
	},
	{
		name: "bug 432: a main rotation on a fallback rung carries the old session's level, not the rung's",
		async run(m) {
			const t = hubRig(m);
			try {
				await t.hub.models("main");
				writeFileSync(t.oldPath, [JSON.stringify({ type: "session", id: "durable-old" }), levelEntry("high")].join("\n") + "\n");
				t.omo.thinking.set(t.oldPath, { thinkingLevel: "medium", thinkingLevelSource: "fallback" });
				await t.hub.rotateSession("main", "manual");
				const fresh = t.thread();
				ok(fresh && fresh !== t.oldPath);
				strictEqual(t.store.getSessionMeta("main").thinkingLevel, "high");
				await t.hub.models("main");
				deepStrictEqual(t.omo.opens(fresh).map((params) => params.thinkingLevel), ["high"]);
			} finally { t.dispose(); }
		},
	},
	{
		name: "bug 432: a rotation on a fallback rung with no recorded level is refused and keeps the old session",
		async run(m) {
			const t = hubRig(m);
			try {
				await t.hub.models("main");
				t.omo.thinking.set(t.oldPath, { thinkingLevel: "medium", thinkingLevelSource: "fallback" });
				await rejects(t.hub.rotateSession("main", "manual"), /session_thinking_level_unknown/);
				strictEqual(t.thread(), t.oldPath);
				ok(t.omo.calls.every((call) => call.type !== "close_session"));
			} finally { t.dispose(); }
		},
	},
	{
		name: "a fresh conversation with no carried level leaves the start level to the engine's configured default",
		async run(m) {
			const t = hubRig(m);
			try {
				t.store.setThread("main", join(t.sessions, "zgw-main-fresh.jsonl"));
				await t.hub.models("main");
				deepStrictEqual(t.omo.opens(join(t.sessions, "zgw-main-fresh.jsonl")).map((params) => "thinkingLevel" in params), [false]);
			} finally { t.dispose(); }
		},
	},
];
