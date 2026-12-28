import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as HubModule from "../../src/hub.ts";
import type { OmoClient } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import type * as SessionPath from "../../src/session-path.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: a Windows session file is C:\..., and the hub took only a path that starts with "/" for a session file.
// It then found no owner for the session and dropped every event of the engine: no answer and no question card reached the user.

export interface Modules {
	readonly Hub: typeof HubModule.Hub;
	readonly Store: typeof StoreModule.Store;
	readonly DialogGate: typeof ApprovalsModule.DialogGate;
	readonly path: typeof SessionPath;
}

const QUESTION = { id: "db", header: "DB", question: "Which databases?", options: [{ label: "SQLite" }, { label: "Postgres" }] };

async function opened(m: Modules, options: { readonly platform?: string; readonly sessionDir: string; readonly stored?: string },
	run: (t: { hub: InstanceType<Modules["Hub"]>; events: Envelope[]; openedWith: string[] }) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-win-hub-"));
	const store = new m.Store(dir);
	const events: Envelope[] = [];
	const openedWith: string[] = [];
	// The engine answers with the path as its own platform spells it.
	const file = () => options.platform === "win32" ? win32.normalize(openedWith.at(-1) ?? "") : openedWith.at(-1);
	const omo = {
		send() {},
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			if (type === "open_session") {
				openedWith.push(String(params.sessionPath));
				return { sessionId: "rpc-1", attached: false, state: { sessionId: "native-1", isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "list_sessions") return { sessions: [] };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_state") return { sessionId: "native-1", sessionFile: file(), isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "extension_request" && params.name === "zgw.continuity_readiness") return { version: 1, status: "ready", reason: null, sessionId: "native-1", sessionPath: file() };
			return {};
		},
	};
	const hub = new m.Hub(store, new m.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: options.sessionDir, permissionPreset: "read-only", sttLanguage: "ko", ...(options.platform === undefined ? {} : { platform: options.platform }) },
		(event) => { events.push(event); });
	try {
		if (options.stored !== undefined) {
			store.createConversation("main", "main");
			store.setThread("main", options.stored);
		}
		hub.attachOmo(omo as unknown as OmoClient);
		hub.onOmoStatus("ready");
		await hub.commands("main");
		await run({ hub, events, openedWith });
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a Windows session keeps its answer and its question card",
		run: (m) => opened(m, { platform: "win32", sessionDir: "C:\\z\\sessions" }, async ({ hub, events, openedWith }) => {
			deepStrictEqual([...new Set(openedWith)], ["C:\\z\\sessions\\zgw-main.jsonl"]);
			await hub.onEvent({ type: "extension_ui_request", sessionId: "rpc-1", id: "q-1", method: "question", questions: [QUESTION] });
			strictEqual((hub.snapshot().approvals as unknown[]).length, 1);
			await hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", timestamp: 1, stopReason: "stop", content: [{ type: "text", text: "the answer" }] } });
			ok(events.some((event) => event.type === "message.final" && (event.data as { text?: string }).text === "the answer"), "no answer reached the clients");
		}),
	},
	{
		name: "a Windows conversation opens the session file it was moved to and shows its rotation state",
		run: (m) => opened(m, { platform: "win32", sessionDir: "C:\\z\\sessions\\", stored: "C:\\z\\sessions\\zgw-main-r2.jsonl" }, async ({ hub, openedWith }) => {
			deepStrictEqual([...new Set(openedWith)], ["C:\\z\\sessions\\zgw-main-r2.jsonl"]);
			deepStrictEqual(Object.keys(hub.rotationStatus()), ["main"]);
		}),
	},
	{
		name: "a Windows conversation can move to a new session again and again",
		run: (m) => opened(m, { platform: "win32", sessionDir: "C:\\z\\sessions" }, async ({ hub, openedWith }) => {
			for (const round of [1, 2, 3]) {
				const { threadId } = await hub.rotateSession("main", "manual");
				ok(/^C:\\z\\sessions\\zgw-main-[0-9TZ]+-[0-9a-f]{8}\.jsonl$/.test(threadId ?? ""), `round ${round}: ${threadId}`);
				await hub.commands("main");
				strictEqual(openedWith.at(-1), threadId);
			}
		}),
	},
	{
		name: "a Mac keeps its rule: only a path from the root is a session file",
		run: async (m) => {
			await opened(m, { platform: "darwin", sessionDir: "/sessions/", stored: "C:\\z\\old.jsonl" }, async ({ openedWith }) => {
				deepStrictEqual([...new Set(openedWith)], ["/sessions/zgw-main.jsonl"]);
			});
			await opened(m, { platform: "darwin", sessionDir: "/sessions", stored: "/sessions/zgw-main-r2.jsonl" }, async ({ hub, openedWith }) => {
				deepStrictEqual([...new Set(openedWith)], ["/sessions/zgw-main-r2.jsonl"]);
				deepStrictEqual(Object.keys(hub.rotationStatus()), ["main"]);
			});
		},
	},
	{
		name: "session file names by platform",
		run: (m) => {
			strictEqual(m.path.storedSessionFile("C:\\z\\a.jsonl", "win32"), "C:\\z\\a.jsonl");
			for (const id of [null, undefined, "", "thread-1", "sessions/a.jsonl"]) for (const platform of ["win32", "darwin"]) strictEqual(m.path.storedSessionFile(id, platform), null);
			strictEqual(m.path.storedSessionFile("/s/a.jsonl", "darwin"), "/s/a.jsonl");
			strictEqual(m.path.defaultSessionFile("C:\\z\\sessions\\", "w1", "win32"), "C:\\z\\sessions\\zgw-w1.jsonl");
			strictEqual(m.path.defaultSessionFile("/s//t/", "w1", "darwin"), "/s//t/zgw-w1.jsonl");
			strictEqual(m.path.defaultSessionFile("/s", "w1", "darwin"), "/s/zgw-w1.jsonl");
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/session-path.ts", anchor: "export function storedSessionFile(" },
	{ file: "src/session-path.ts", anchor: "export function sessionFileIn(" },
	{ file: "src/session-path.ts", anchor: "export function defaultSessionFile(" },
	{ file: "src/hub.ts", anchor: "private ownerForConversation(" },
	{ file: "src/hub.ts", anchor: "const to = sessionFileIn(", lines: 1 },
	{ file: "src/hub.ts", anchor: "const sessionPath = storedPath ?? defaultSessionFile(this.options.sessionDir, conv.id, this.options.platform);", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	Hub: (await import(join(src, "hub.ts"))).Hub, Store: (await import(join(src, "store.ts"))).Store,
	DialogGate: (await import(join(src, "approvals.ts"))).DialogGate, path: await import(join(src, "session-path.ts")),
});
