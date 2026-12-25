// Work 0d5f1d7d: engine 5.1.188 refuses every tool call while a settings file does not load; the person is told once per
// broken file and chat. A real Hub and Store; only the RPC transport is replaced. Shared by the unit test and the mutation
// sentinels (test/mutation/settings-refusal.test.ts).
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly text: typeof import("../../src/server-text.ts");
	readonly refusal: typeof import("../../src/settings-refusal.ts");
}

interface Failure { readonly scope: "global" | "project"; readonly path: string; readonly position?: string; readonly error: string }

/** The engine's refusal text (permission-system/settings-load-guard.ts:16-23 behind index.ts:360); pinned by test/engine-source/upstream-settings-refusal.test.ts. */
export function engineRefusal(failures: readonly Failure[]): string {
	return "Permission setup failed: " + failures.map(({ scope, path, position, error }) => `Failed to load ${scope} settings at ${path}${position ?? ""}: ${error}. ` +
		"Its permission rules (deny rules included) cannot be applied, so every tool call is refused. " +
		"Fix the file at that location (or move it aside), then run /reload or restart senpi.").join("\n");
}

// Built at run time: the home folder of the machine that runs the test, and a parser message that quotes the file.
const GLOBAL = join(homedir(), ".omo", "agent", "settings.json");
const GLOBAL_SHOWN = "~/.omo/agent/settings.json";
const PROJECT = "/work/.senpi/settings.json";
const CONTENT = "zgwSettingsSecret";
const PARSE_ERROR = `JSON Parse error: Unexpected identifier "${CONTENT}"`;
const BROKEN_GLOBAL = engineRefusal([{ scope: "global", path: GLOBAL, position: ":1:47", error: PARSE_ERROR }]);
const BROKEN_PROJECT = engineRefusal([{ scope: "project", path: PROJECT, error: "EACCES: permission denied, open" }]);
const BROKEN_BOTH = engineRefusal([{ scope: "global", path: GLOBAL, position: ":3:1", error: PARSE_ERROR }, { scope: "project", path: PROJECT, error: "EISDIR: illegal operation on a directory, read" }]);

type HubOf<M extends Modules> = InstanceType<M["hub"]["Hub"]>;

interface Rig {
	readonly hub: HubOf<Modules>;
	readonly events: Envelope[];
	/** [conv, message] of every settings notice so far. */
	told(): [string, unknown][];
	tool(text: string, isError?: boolean): Promise<void>;
}

let calls = 0;
function toolEnd(text: string, isError: boolean, sessionId?: string): Record<string, unknown> & { type: string } {
	calls += 1;
	return { type: "tool_execution_end", ...(sessionId ? { sessionId } : {}), toolCallId: `call-${calls}`, toolName: "read", args: { path: "notes.md" },
		isError, result: { content: [{ type: "text", text }] } };
}

function data(event: Envelope): Record<string, unknown> {
	if (typeof event.data !== "object" || event.data === null) throw new Error("fixture_event_data_missing");
	return event.data as Record<string, unknown>;
}

async function withHub(m: Modules, run: (t: Rig) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-settings-refusal-"));
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	let sessionPath = "";
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), {
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") {
				sessionPath = String(params.sessionPath);
				return { sessionId: "rpc-settings", state: { sessionId: "native-settings", isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "get_state") return { sessionId: "native-settings", sessionFile: sessionPath, isStreaming: false, isCompacting: false,
				isBashRunning: false, pendingMessageCount: 0, pendingQuestions: [], retryAttempt: 0, autoCompactionEnabled: true };
			if (type === "extension_request") return { version: 1, status: "ready", reason: null, sessionId: "native-settings", sessionPath };
			return {};
		},
	});
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "en",
			rotation: { freshSessionCompactionFailures: Number.POSITIVE_INFINITY } },
		(event) => events.push(event));
	hub.attachOmo(rpc);
	const rig: Rig = {
		hub, events,
		told: () => events.filter((event) => event.type === "notice" && data(event).kind === "settings-refused").map((event) => {
			const notice = data(event);
			strictEqual(notice.level, "error");
			return [event.conv, notice.message];
		}),
		tool: (text, isError = true) => hub.onEvent(toolEnd(text, isError, "rpc-settings")),
	};
	try {
		await hub.onOmoStatus("ready");
		await hub.models();
		await run(rig);
	} finally {
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const WORK = { id: "w-settings", ownerConv: "main", title: "Tidy the notes" } as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only a result that starts with the engine's refusal names a file; one that quotes a refusal names none", run: (m) => {
		const files = (text: string) => m.refusal.settingsRefusalFiles({ content: [{ type: "text", text }] });
		deepStrictEqual(files(BROKEN_PROJECT), [PROJECT]);
		deepStrictEqual(files(`note: ${BROKEN_PROJECT}`), []);
		// A log the model reads can hold the engine's line without its start.
		deepStrictEqual(files(`The log of yesterday says this:\n${BROKEN_PROJECT.slice("Permission setup failed: ".length)}`), []);
	} },
	{ name: "two refused calls in main publish one error notice that names the file with ~", run: (m) => withHub(m, async (t) => {
		await t.tool(BROKEN_GLOBAL);
		await t.tool(BROKEN_GLOBAL);
		deepStrictEqual(t.told(), [["main", m.text.say(m.hub.HUB_TEXT.settingsRefused, { file: GLOBAL_SHOWN })]]);
		strictEqual(t.events.filter((event) => event.type === "progress.update" && data(event).status === "failed").length, 2, "each refused call still shows as failed");
	}) },
	{ name: "other tool errors, a refusal without a file and a call that ran tell nothing", run: (m) => withHub(m, async (t) => {
		await t.tool("Tool zap not found");
		await t.tool("Permission setup failed: Invalid --permission-preset \"wide\". Expected one of: read-only, full-access.");
		await t.tool(engineRefusal([{ scope: "global", path: "the global settings", error: PARSE_ERROR }]));
		await t.tool(`Error: ${BROKEN_GLOBAL}`);
		await t.tool(BROKEN_GLOBAL, false);
		await t.hub.onEvent({ type: "message_end", sessionId: "rpc-settings", message: { role: "assistant", content: [], stopReason: "error", errorMessage: BROKEN_GLOBAL } });
		deepStrictEqual(t.told(), []);
	}) },
	{ name: "after a call that ran, the same file breaking again is told again", run: (m) => withHub(m, async (t) => {
		await t.tool(BROKEN_GLOBAL);
		await t.tool("Tool zap not found");
		await t.tool(BROKEN_GLOBAL);
		strictEqual(t.told().length, 1, "an error that is not a run call keeps the file told");
		await t.tool("notes", false);
		await t.tool(BROKEN_GLOBAL);
		await t.tool(BROKEN_GLOBAL);
		const notice = m.text.say(m.hub.HUB_TEXT.settingsRefused, { file: GLOBAL_SHOWN });
		deepStrictEqual(t.told(), [["main", notice], ["main", notice]]);
	}) },
	{ name: "each broken file of one refusal is told once, and neither is told again by a later refusal", run: (m) => withHub(m, async (t) => {
		await t.tool(BROKEN_BOTH);
		await t.tool(BROKEN_PROJECT);
		await t.tool(BROKEN_GLOBAL);
		const say = (file: string) => m.text.say(m.hub.HUB_TEXT.settingsRefused, { file });
		deepStrictEqual(t.told(), [["main", say(GLOBAL_SHOWN)], ["main", say(PROJECT)]]);
	}) },
	{ name: "a work's refusal is told once in its owner's chat with its title, apart from the owner's own refusals", run: (m) => withHub(m, async (t) => {
		t.hub.workToolResult(WORK, toolEnd(BROKEN_GLOBAL, true));
		t.hub.workToolResult(WORK, toolEnd(BROKEN_GLOBAL, true));
		t.hub.workToolResult(WORK, { type: "message_end", isError: true, result: { content: [{ type: "text", text: BROKEN_PROJECT }] } });
		const told = m.text.say(m.hub.HUB_TEXT.workSettingsRefused, { file: GLOBAL_SHOWN, work: WORK.title });
		deepStrictEqual(t.told(), [["main", told]]);
		await t.tool(BROKEN_GLOBAL);
		t.hub.workToolResult({ ...WORK, id: "w-other", title: "Other work" }, toolEnd(BROKEN_GLOBAL, true));
		deepStrictEqual(t.told().slice(1), [["main", m.text.say(m.hub.HUB_TEXT.settingsRefused, { file: GLOBAL_SHOWN })],
			["main", m.text.say(m.hub.HUB_TEXT.workSettingsRefused, { file: GLOBAL_SHOWN, work: "Other work" })]]);
		t.hub.workToolResult(WORK, toolEnd("notes", false));
		t.hub.workToolResult(WORK, toolEnd(BROKEN_GLOBAL, true));
		await t.tool(BROKEN_GLOBAL);
		deepStrictEqual(t.told().slice(3), [["main", told]], "a work's call that ran clears only that work");
	}) },
	{ name: "both languages say the file with ~ and never the home folder or the file content", run: async (m) => {
		const before = m.text.serverLanguage();
		try {
			for (const lang of ["en", "ko"] as const) {
				m.text.setServerLanguage(() => lang);
				await withHub(m, async (t) => {
					await t.tool(BROKEN_BOTH);
					t.hub.workToolResult(WORK, toolEnd(BROKEN_GLOBAL, true));
					const told = t.told().map(([, message]) => String(message));
					deepStrictEqual(told, [m.text.textIn(lang, m.hub.HUB_TEXT.settingsRefused, { file: GLOBAL_SHOWN }),
						m.text.textIn(lang, m.hub.HUB_TEXT.settingsRefused, { file: PROJECT }),
						m.text.textIn(lang, m.hub.HUB_TEXT.workSettingsRefused, { file: GLOBAL_SHOWN, work: WORK.title })]);
					for (const message of told) {
						ok(!message.includes(homedir()), "no home folder path");
						ok(!message.includes(CONTENT) && !message.includes("Parse error") && !message.includes(":1:47"), "no file content, parser message or position");
						ok(!/\{\w+\}/.test(message), "every placeholder is filled");
					}
				});
			}
			const texts: readonly { readonly en: string; readonly ko: string }[] = [m.hub.HUB_TEXT.settingsRefused, m.hub.HUB_TEXT.workSettingsRefused];
			ok(texts.every(({ en, ko }) => en !== ko));
		} finally {
			m.text.setServerLanguage(() => before);
		}
	} },
	{ name: "the home folder becomes ~ only at a folder boundary; an empty home changes nothing", run: async (m) => {
		const result = (text: string) => ({ content: [{ type: "text", text }] });
		const home = join(tmpdir(), "zgw-home");
		const files = (text: string, at: string) => m.refusal.settingsRefusalFiles(result(text), at);
		deepStrictEqual(files(engineRefusal([{ scope: "global", path: join(home, "agent", "settings.json"), position: ":2:5", error: PARSE_ERROR }]), home), ["~/agent/settings.json"]);
		deepStrictEqual(files(engineRefusal([{ scope: "global", path: `${home}2/settings.json`, error: PARSE_ERROR }]), home), [`${home}2/settings.json`]);
		deepStrictEqual(files(engineRefusal([{ scope: "project", path: PROJECT, error: PARSE_ERROR }]), ""), [PROJECT]);
		deepStrictEqual(m.refusal.settingsRefusalFiles({ content: [{ type: "image", text: BROKEN_GLOBAL }] }, home), []);
		deepStrictEqual(m.refusal.settingsRefusalFiles({ content: [{ type: "text", text: "note" }, { type: "text", text: BROKEN_PROJECT }] }, home), [], "only a result that starts with the refusal");
		deepStrictEqual(m.refusal.settingsRefusalFiles({ content: [{ type: "image" }, { type: "text", text: BROKEN_PROJECT }] }, home), [PROJECT]);
		deepStrictEqual(m.refusal.settingsRefusalFiles(undefined, home), []);
	} },
];

/** The changed code: each region is one mutation sentinel (test/mutation/settings-refusal.test.ts). */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/settings-refusal.ts", anchor: "const REFUSED = ", lines: 2 },
	{ file: "src/settings-refusal.ts", anchor: "export function settingsRefusalFiles(" },
	{ file: "src/hub.ts", anchor: "private settingsRefusal(key: string, conv: string, event: OmoEvent, work?: string): void {" },
	{ file: "src/hub.ts", anchor: "workToolResult(work: { readonly id: string;" },
	{ file: "src/hub.ts", anchor: "this.settingsRefusal(conv, conv, event);", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
	text: await import(join(src, "server-text.ts")), refusal: await import(join(src, "settings-refusal.ts")),
});
