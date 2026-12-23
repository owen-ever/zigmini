import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoRpc } from "../../src/omo/generations.ts";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import type { NativeReplyEntry } from "../../src/reply-notifications.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly history: typeof import("../../src/notification-history.ts");
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/notification-history.ts", anchor: 'error.code === "ENOENT"', lines: 1 },
	{ file: "src/notification-history.ts", anchor: "if (bytesRead === 0)", lines: 1 },
	{ file: "src/notification-history.ts", anchor: 'if (entry.type !== "session")', lines: 1 },
	{ file: "src/notification-history.ts", anchor: "visit(baseline ?", lines: 1 },
	{ file: "src/notification-history.ts", anchor: "if (!header || tail.length !== 0)", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.options.replies?.observe({ sessionPath, conv: conv.id, title: current.title }", lines: 1 },
	{ file: "src/work.ts", anchor: 'if (revision !== undefined) this.options.replies?.observe({ sessionPath: work.sessionPath', lines: 1 },
	{ file: "src/work.ts", anchor: 'if (this.options.replies?.settings().mode !== "all-replies") return;', lines: 1 },
	{ file: "src/work.ts", anchor: "\t\t\t\t\tthis.options.replies?.observe({ sessionPath: work.sessionPath", lines: 1 },
];

const assistant = (id: string, content = "same") => ({
	id, type: "message", message: { role: "assistant", stopReason: "stop", content },
});
const header = { type: "session", id: "durable-fixture" };

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>) {
	const t = rig(m);
	try { await run(t); } finally {
		t.router.stop();
		await t.hub.onOmoStatus("disconnected");
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-notification-history-"));
	const path = join(dir, "main.jsonl");
	const store = new m.store.Store(join(dir, "data"));
	store.createConversation("main", "Main");
	store.setThread("main", path);
	const sent: ReplyNotification[] = [];
	const events: Envelope[] = [];
	const errors: unknown[] = [];
	const replies = new m.notifications.ReplyNotifications<object>(store, (_connection, reply) => sent.push(reply));
	replies.connectDevice({}, "phone");
	const calls: string[] = [];
	const rpc: OmoRpc = {
		currentStatus: "ready", protocolInfo: {},
		async command<T>(type: string): Promise<T> {
			calls.push(type);
			if (type === "list_sessions") return { sessions: [] } as T;
			throw new Error(`unexpected_native_command:${type}`);
		},
		send() { throw new Error("unexpected_native_send"); }, resumeUi: async () => ({}),
		start() {}, stop() {},
	};
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000),
		{ name: "unused", transcribe: async () => "" },
		{ sessionDir: dir, cwd: dir, permissionPreset: "read-only", sttLanguage: "ko", replies },
		(event) => events.push(event));
	hub.attachOmo(rpc);
	const router = new m.work.WorkRouter(store, rpc, {
		sessionDir: dir, permissionPreset: "read-only", replies, onPublished() {}, onError: (error) => errors.push(error),
	});
	const save = (entries: readonly unknown[], selected = path) =>
		writeFileSync(selected, [header, ...entries].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
	const work = () => {
		const created = store.createWork({ ownerConv: "main", title: "Work", goal: "Report", cwd: dir,
			sessionPath: join(dir, "work.jsonl"), requestKey: crypto.randomUUID(),
			sourceSessionPath: path, payload: { instructions: "Report" } });
		store.recordWorkUpdate(created.work.id, { sourceKey: "done", kind: "completed",
			commandSeq: created.command.seq, summary: "done", details: {} });
		return created;
	};
	return { dir, path, store, replies, sent, calls, hub, router, save, work, events, errors };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "persisted baseline strips bodies but retains occurrence identity", run: (m) => withRig(m, async (t) => {
		// Given: an old native message and a disabled collector.
		t.save([assistant("old")]);
		const source = { sessionPath: t.path, conv: "main", title: "Main" };
		const entries: NativeReplyEntry[] = [];
		// When: activation scans IDs, then enabled history overlaps that scan.
		await m.history.notificationHistory(t.path, (entry) => {
			entries.push(entry);
			t.replies.observe(source, [entry], t.replies.revision());
		}, true);
		t.replies.setMode("all-replies");
		await m.history.notificationHistory(t.path, (entry) => t.replies.observe(source, [entry], t.replies.revision()));
		t.replies.observe(source, [assistant("new")], t.replies.revision());
		// Then: no body crossed the baseline; a distinct same-text occurrence still alerts.
		deepStrictEqual(entries, [{ id: "old", type: "message" }]);
		deepStrictEqual(t.sent.map((reply) => reply.text), ["same"]);
	}) },
	{ name: "snapshot ends at captured bytes across chunks and concurrent append", run: (m) => withRig(m, async (t) => {
		// Given: a multibyte message larger than the reader chunk.
		const content = "한".repeat(70_000);
		t.save([assistant("large", content)]);
		const entries: NativeReplyEntry[] = [];
		// When: another complete message is appended during the scan.
		await m.history.notificationHistory(t.path, (entry) => {
			entries.push(entry);
			appendFileSync(t.path, JSON.stringify(assistant("later")) + "\n");
		});
		// Then: the scan decodes the original record intact and leaves the append to the next scan.
		strictEqual(entries.length, 1);
		strictEqual(entries[0]?.id, "large");
		strictEqual(entries[0]?.type, "message");
		deepStrictEqual(entries[0]?.message, { role: "assistant", stopReason: "stop", errorMessage: undefined, content });
		const next: string[] = [];
		await m.history.notificationHistory(t.path, (entry) => { if (entry.id) next.push(entry.id); });
		deepStrictEqual(next, ["large", "later"]);
	}) },
	{ name: "malformed persisted reads fail rather than becoming empty history", run: (m) => withRig(m, async (t) => {
		// Given: corrupt headers, records and incomplete tails at the persisted boundary.
		const invalid = ["", "{}\n", JSON.stringify(assistant("no-header")) + "\n",
			JSON.stringify(header) + "\n{bad}\n", JSON.stringify(header) + "\n" + JSON.stringify(assistant("partial")),
			JSON.stringify(header) + "\n" + JSON.stringify(header) + "\n",
			JSON.stringify(header) + '\n{"type":"message"}\n'];
		// When / Then: every corrupt snapshot rejects.
		for (const contents of invalid) {
			writeFileSync(t.path, contents);
			await rejects(m.history.notificationHistory(t.path, () => {}));
		}
	}) },
	{ name: "truncation during a bounded scan rejects rather than advancing past missing bytes", run: (m) => withRig(m, async (t) => {
		// Given: a snapshot extending past the first chunk.
		t.save([assistant("first"), assistant("large", "x".repeat(100_000))]);
		// When: native history is truncated after the first complete record is read.
		// Then: an early EOF fails; it cannot turn the partial read into a complete baseline.
		await rejects(m.history.notificationHistory(t.path, () => truncateSync(t.path, 0)), /reply_history_truncated/);
	}) },
	{ name: "unflushed native session absence is empty but other IO errors propagate", run: (m) => withRig(m, async (t) => {
		// Given: native setup has not created its file.
		const entries: NativeReplyEntry[] = [];
		// When: that missing source is scanned, then a non-file source is scanned.
		await m.history.notificationHistory(t.path, (entry) => entries.push(entry));
		await rejects(m.history.notificationHistory(t.dir, () => {}));
		t.save([]);
		await rejects(m.history.notificationHistory(join(t.path, "child"), () => {}), { code: "ENOTDIR" });
		// Then: only ENOENT is an empty native history.
		deepStrictEqual(entries, []);
	}) },
	{ name: "failed persisted activation leaves setting revision and publication unchanged", run: (m) => withRig(m, async (t) => {
		// Given: a malformed source and the real serialized setting API.
		writeFileSync(t.path, "malformed\n");
		const revision = t.replies.revision();
		const published: unknown[] = [];
		const api = new m.notifications.NotificationSettingsApi(t.replies,
			() => t.hub.notificationBaseline(), (settings) => published.push(settings));
		// When: activation tries to snapshot it.
		await rejects(api.handle(new Request("http://fixture/", { method: "PUT", body: '{"mode":"all-replies"}' })));
		// Then: failed save cannot publish or enable delivery.
		strictEqual(t.replies.settings().mode, "inbox-only");
		strictEqual(t.replies.revision(), revision);
		deepStrictEqual(published, []);
		deepStrictEqual(t.calls, []);
	}) },
	{ name: "main activation snapshots persisted entries without native commands", run: (m) => withRig(m, async (t) => {
		// Given: a dormant main with historical text.
		t.save([assistant("old")]);
		// When: the shared mode is activated and a later enabled recovery reads the source.
		await t.hub.notificationBaseline();
		t.replies.setMode("all-replies");
		await t.hub.onOmoStatus("ready");
		// Then: no native session is opened and old text never backfills.
		deepStrictEqual(t.calls, []);
		deepStrictEqual(t.sent, []);
		deepStrictEqual(t.events.filter((event) => event.type === "error"), []);
	}) },
	{ name: "dormant main reconnect recovers downtime once without moving control ledger", run: (m) => withRig(m, async (t) => {
		// Given: enabled persisted text and no unfinished turn.
		t.save([assistant("downtime")]);
		t.replies.setMode("all-replies");
		// When: the owning transport reconnects twice.
		await t.hub.onOmoStatus("ready");
		await t.hub.onOmoStatus("disconnected");
		await t.hub.onOmoStatus("ready");
		// Then: native is untouched; only the notification occurrence is committed.
		deepStrictEqual(t.sent.map((reply) => reply.text), ["same"]);
		deepStrictEqual(t.calls, []);
		strictEqual(t.store.getLedger("main"), null);
		deepStrictEqual(t.events.filter((event) => event.type === "error"), []);
	}) },
	{ name: "finished work activation snapshots all IDs without native commands", run: (m) => withRig(m, async (t) => {
		// Given: a completed historical work.
		const { work } = t.work();
		t.save([assistant("old")], work.sessionPath);
		// When: activation snapshots the completed source and enabled recovery overlaps it.
		await t.router.notificationBaseline();
		t.replies.setMode("all-replies");
		await t.router.onStatus("ready");
		// Then: completed history is not skipped or opened and cannot backfill.
		deepStrictEqual(t.calls, ["list_sessions"]);
		deepStrictEqual(t.sent, []);
		deepStrictEqual(t.errors, []);
	}) },
	{ name: "finished work reconnect keeps status cursor and final downtime occurrence", run: (m) => withRig(m, async (t) => {
		// Given: a completed work whose accepted command is not a pending delivery.
		const { work } = t.work();
		t.save([assistant("tail")], work.sessionPath);
		t.replies.setMode("all-replies");
		const cursor = t.store.workEntryCursor(work.id);
		// When: disconnect/reconnect repeats with enabled notifications.
		await t.router.onStatus("disconnected");
		await t.router.onStatus("ready");
		await t.router.onStatus("disconnected");
		await t.router.onStatus("ready");
		// Then: no control history or model wake is needed for this completed source.
		strictEqual(t.store.getWork(work.id)?.status, "completed");
		strictEqual(t.store.workEntryCursor(work.id), cursor);
		deepStrictEqual(t.sent.map((reply) => ({ workId: reply.workId, text: reply.text })), [{ workId: work.id, text: "same" }]);
		deepStrictEqual(t.calls, ["list_sessions", "list_sessions"]);
		deepStrictEqual(t.errors, []);
	}) },
];

export const load = async (src: string): Promise<Modules> => ({
	history: await import(join(src, "notification-history.ts")),
	notifications: await import(join(src, "reply-notifications.ts")),
	store: await import(join(src, "store.ts")),
	hub: await import(join(src, "hub.ts")),
	work: await import(join(src, "work.ts")),
	approvals: await import(join(src, "approvals.ts")),
});
