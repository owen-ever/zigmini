import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { CLEANUP_ITEMS } from "../../src/update/cleanup-items.ts";
import { type UpdateResult, writeState } from "../../src/update/state.ts";
import { cleanupInbox, type InboxServer, type InboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";

// Work 3733c3bb, end to end: a test gateway, its bridge and the contract engine with its real memory, and a scripted model
// (update-cleanup-model.ts). An installation of an older version is one whose database has no record of an item.

const MODEL = new URL("../fixtures/update-cleanup-model.ts", import.meta.url).pathname;
const REPLACED = "Set a monitor that wakes you when the record of a work is quiet for 30 minutes.";
const KEPT = "Keep one monitor running while a goal is open.";
const RULES = `1. Answer briefly.\n2. ${REPLACED}\n`;
const GLOBAL_RULES = "- Start a monitor to look at each work at the promised time.\n- Start a monitor that tells when a pull request is merged.\n";

interface Notice {
	readonly notification_id: string;
	readonly items: readonly { readonly id: string }[];
	readonly found: { readonly memory: { readonly folder: string; readonly sentences: readonly { readonly at: string; readonly text: string }[] } | null;
		readonly rules: readonly { readonly file: string; readonly sentences: readonly { readonly text: string }[] }[] };
}

const finalText = (event: Envelope) => event.type === "message.final" ? String((event.data as { text?: unknown }).text ?? "") : "";

async function world(files: { readonly rules?: string; readonly globalRules?: string } = {}) {
	let output = "";
	const waiting = new Set<() => void>();
	let globalRules = "";
	const server: InboxServer = await startInboxServer({
		modelFixture: MODEL, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" },
		gatewayLog: { write(text) { output += text; for (const look of [...waiting]) look(); }, end() {} },
		prepare: (harness, dataDir) => {
			globalRules = join(dirname(dataDir), ".omo", "agent", "AGENTS.md");
			mkdirSync(dirname(globalRules), { recursive: true });
			if (files.rules !== undefined) writeFileSync(join(harness.home, "rules.md"), files.rules);
			if (files.globalRules !== undefined) writeFileSync(globalRules, files.globalRules);
		},
	});
	const h = server.harness;
	const device = await server.pair();
	let socket: InboxSocket = await device.connect();
	const said = async (text: string, reply: string): Promise<Envelope> => {
		const after = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		const final = await socket.wait((event) => finalText(event).includes(reply), after, 120_000);
		await socket.wait((event) => event.type === "turn.completed" && event.conv === "main", after, 120_000);
		return final;
	};
	let words = 0;
	return {
		server, home: h.home, globalRules,
		get socket() { return socket; },
		remember: () => said(`UC_REMEMBER ${REPLACED}`, "UC_SAVED"),
		/** One message of the owner and its answer. */
		say: () => { const word = `w${++words}`; return said(`UC_SAY ${word}`, `UC_SAID ${word}`); },
		control: async (path: string) => { expect((await fetch(`${h.fakeModelUrl}/__control/${path}`, { signal: AbortSignal.timeout(120_000) })).ok).toBe(true); },
		/** The gateway's log line `text`, printed after `from`. */
		logged: async (text: string, from = 0): Promise<void> => {
			const seen = Promise.withResolvers<void>();
			const look = () => { if (output.includes(text, from)) seen.resolve(); };
			const timer = setTimeout(() => seen.reject(new Error(`the gateway did not log: ${text}`)), 120_000);
			waiting.add(look);
			look();
			try { await seen.promise; } finally { clearTimeout(timer); waiting.delete(look); }
		},
		mark: () => output.length,
		/** Every notice the model got, once each. */
		notices: (): Notice[] => {
			const lines = existsSync(h.fakeModelLog) ? readFileSync(h.fakeModelLog, "utf8").split("\n").filter(Boolean) : [];
			const texts = lines.map((line) => (JSON.parse(line) as { notice: string | null }).notice).filter((notice): notice is string => notice !== null);
			const all = texts.map((text) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Notice);
			return all.filter((notice, index) => all.findIndex((other) => other.notification_id === notice.notification_id) === index);
		},
		restart: async (whileStopped?: () => void) => {
			await socket.close();
			await server.restart(async () => whileStopped?.());
			socket = await device.connect();
		},
		/** The database an older version leaves: it never knew these items. */
		olderVersion: (ids: readonly string[] = CLEANUP_ITEMS.map((item) => item.id)) => {
			const store = new Store(server.dataDir);
			for (const id of ids) store.deleteSetting(`cleanup.${id}`);
			store.close();
		},
		stop: () => cleanupInbox(server, [socket]),
	};
}

const DONE: UpdateResult = { ok: true, from: "1.0.0-beta", to: "1.0.1-beta", rolledBack: false, logPath: "", message: "", omo: "ready", finishedAt: new Date().toISOString() };

test("after an update main gets one notice once it answered the owner, tidies its memory, and the rule files stay as they are", async () => {
	const t = await world({ rules: RULES, globalRules: GLOBAL_RULES });
	try {
		await t.logged("update cleanup: work-watch new_install");
		await t.remember();
		await t.say();
		expect(t.notices()).toEqual([]);

		const update = { id: "u1", from: DONE.from, to: DONE.to, phase: "health", at: new Date().toISOString() } as const;
		await t.restart(() => { t.olderVersion(); writeState(t.home, { ...update, result: null }); });
		await t.say();
		await t.say();
		expect(t.notices()).toEqual([]);

		writeState(t.home, { ...update, phase: "done", result: DONE });
		const from = t.socket.events.length;
		const answer = await t.say();
		const tidied = await t.socket.wait((event) => finalText(event).includes("UC_TIDIED"), from, 120_000);
		expect(tidied.seq! > answer.seq!).toBe(true);
		await t.logged("update cleanup: work-watch finished");
		const [notice, ...more] = t.notices();
		expect(more).toEqual([]);
		expect(notice!.items.map((item) => item.id)).toEqual(["work-watch"]);
		expect(notice!.found.memory!.sentences.map(({ at, text }) => [at.replace(/:\d+$/, ""), text])).toEqual([[join("system", "watch.md"), REPLACED]]);
		expect(existsSync(join(notice!.found.memory!.folder, "system", "watch.md"))).toBe(false);
		expect(notice!.found.rules.map((rule) => [rule.file, rule.sentences.map((sentence) => sentence.text)])).toEqual([
			[join(t.home, "rules.md"), [REPLACED]], ["~/.omo/agent/AGENTS.md", ["- Start a monitor to look at each work at the promised time."]]]);
		expect([readFileSync(join(t.home, "rules.md"), "utf8"), readFileSync(t.globalRules, "utf8")]).toEqual([RULES, GLOBAL_RULES]);

		await t.say();
		await t.restart();
		await t.say();
		await t.say();
		expect(t.notices()).toHaveLength(1);
	} finally {
		await t.stop();
	}
}, 300_000);

test("main stays asleep when nothing is outdated, and an interrupted notice comes once more, also over a gateway restart", async () => {
	const t = await world({ rules: "1. Answer briefly.\n" });
	try {
		await t.say();
		await t.restart(t.olderVersion);
		await t.say();
		await t.logged("update cleanup: work-watch nothing_found");
		await t.say();
		expect(t.notices()).toEqual([]);

		await t.remember();
		await t.restart(t.olderVersion);
		await t.control("notice/fail");
		const from = t.socket.events.length;
		await t.say();
		await t.socket.wait((event) => event.type === "error" && event.conv === "main", from, 120_000);
		expect(t.notices()).toHaveLength(1);

		await t.control("notice/hold");
		await t.say();
		await t.control("entered");
		expect(t.notices()).toHaveLength(2);
		const restarted = t.mark();
		await t.restart();
		await t.control("release");
		await t.logged("update cleanup: work-watch finished", restarted);
		await t.say();
		await t.say();
		expect(t.notices()).toHaveLength(2);
	} finally {
		await t.stop();
	}
}, 300_000);

test("an update over two versions brings one notice with both items, and a later version only its own item", async () => {
	const t = await world({ rules: `1. ${REPLACED}\n2. ${KEPT}\n` });
	const sent = () => t.notices().map((notice) => notice.items.map((item) => item.id));
	try {
		await t.say();
		await t.restart(t.olderVersion);
		await t.say();
		await t.logged("update cleanup: goal-monitor finished");
		expect(sent()).toEqual([["work-watch", "goal-monitor"]]);

		const later = t.mark();
		await t.restart(() => t.olderVersion(["goal-monitor"]));
		await t.say();
		await t.logged("update cleanup: goal-monitor finished", later);
		await t.say();
		expect(sent()).toEqual([["work-watch", "goal-monitor"], ["goal-monitor"]]);
	} finally {
		await t.stop();
	}
}, 300_000);
