import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly store: typeof import("../../src/store.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/reply-notifications.ts", anchor: 'if (message?.role !== "assistant"', lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: "if (revision !== this.revision())", lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: 'if (typeof entry.id !== "string"', lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: 'const notification = this.settings().mode === "all-replies"', lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: "if (!device?.sent.has(id))", lines: 1 },
	{ file: "src/reply-notifications.ts", anchor: 'if (this.settings().mode !== "all-replies")', lines: 1 },
	{ file: "src/store.ts", anchor: 'if (mode === "inbox-only") this.db.query("UPDATE reply_notifications', lines: 1 },
	{ file: "src/store.ts", anchor: 'this.getSetting("notifications.mode") === "all-replies" && text.trim()', lines: 1 },
];

const source = { sessionPath: "/sessions/main.jsonl", conv: "main", title: "Main" };
const entry = (id: string, text = "same") => ({ id, type: "message", message: { role: "assistant", stopReason: "stop", content: text } });

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-notification-guards-"));
	const store = new m.store.Store(dir);
	const sent: { connection: object; notification: ReplyNotification }[] = [];
	const notifications = new m.notifications.ReplyNotifications<object>(store, (connection, notification) => sent.push({ connection, notification }));
	const phone = {};
	notifications.connectDevice(phone, "phone");
	const observe = (entries: Parameters<typeof notifications.observe>[1]) => notifications.observe(source, entries, notifications.revision());
	return { store, sent, notifications, phone, observe, close() { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => void) {
	const t = rig(m);
	try { run(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "published work reply is admitted once per committed message and not backfilled", run: (m) => withRig(m, (t) => {
		// Given: a work update published under the default mode.
		t.store.createConversation("main", "Main");
		const { work, command } = t.store.createWork({
			ownerConv: "main", title: "Work", goal: "Report", cwd: "/work",
			sessionPath: "/sessions/publication.jsonl", requestKey: "publication",
			sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "Report" },
		});
		const old = t.store.recordWorkUpdate(work.id, {
			sourceKey: "old-report", kind: "progress", commandSeq: command.seq, summary: "old", details: {},
		});
		t.store.publishWorkUpdates("main", [old.id], "old publication");
		t.notifications.setMode("all-replies");
		t.notifications.deliver();
		strictEqual(t.sent.length, 0);
		const update = t.store.recordWorkUpdate(work.id, {
			sourceKey: "new-report", kind: "completed", commandSeq: command.seq, summary: "new", details: {},
		});
		// When: main publishes a complete reply, then retries the same publication.
		const first = t.store.publishWorkUpdates("main", [update.id], "published answer");
		t.notifications.deliver();
		const replay = t.store.publishWorkUpdates("main", [update.id], "published answer");
		t.notifications.deliver();
		// Then: one saved occurrence is also available to reconnect delivery.
		deepStrictEqual(replay.map((event) => event.seq), first.map((event) => event.seq));
		deepStrictEqual(t.sent.map((item) => item.notification.text), ["published answer"]);
		strictEqual(t.store.pendingReplyNotifications("phone").length, 1);
	}) },
	{ name: "invalid persisted mode suppresses an otherwise pending occurrence", run: (m) => withRig(m, (t) => {
		// Given: an existing pending occurrence and an invalid persisted mode after restart.
		t.notifications.setMode("all-replies");
		t.observe([entry("pending-invalid")]);
		t.notifications.disconnectDevice(t.phone);
		t.store.setSetting("notifications.mode", "invalid");
		// When: a new device connects.
		t.notifications.connectDevice({}, "new-phone");
		// Then: the default inbox-only policy suppresses pending replies.
		strictEqual(t.sent.length, 1);
		strictEqual(t.notifications.settings().mode, "inbox-only");
	}) },
	{ name: "default disabled and historical entries never backfill", run: async (m) => {
		const t = rig(m);
		try {
			// Given: a new gateway in the default mode.
			strictEqual(t.notifications.settings().mode, "inbox-only");
			t.observe([entry("old")]);
			// When: notification mode is enabled, which reads the history, and history is read again.
			await t.notifications.activate(async () => t.observe([entry("old")]));
			t.observe([entry("old"), entry("new")]);
			// Then: the old occurrence stays ineligible.
			deepStrictEqual(t.sent.map((s) => s.notification.text), ["same"]);
		} finally { t.close(); }
	} },
	{ name: "equal text remains distinct while replay keeps opaque identity", run: (m) => withRig(m, (t) => {
		// Given: enabled delivery.
		t.notifications.setMode("all-replies");
		// When: two native occurrences arrive twice.
		t.observe([entry("a"), entry("b")]);
		t.observe([entry("a"), entry("b")]);
		// Then: source identity, not text, controls delivery.
		strictEqual(t.sent.length, 2);
		const ids = t.sent.map((s) => s.notification.id);
		strictEqual(new Set(ids).size, 2);
		t.notifications.disconnectDevice(t.phone);
		t.notifications.connectDevice({}, "phone");
		deepStrictEqual(t.sent.slice(2).map((s) => s.notification.id), ids);
	}) },
	{ name: "only successful native text messages including tool use qualify", run: (m) => withRig(m, (t) => {
		// Given: enabled delivery and a native history with every excluded kind.
		t.notifications.setMode("all-replies");
		const variants = [
			{ role: "user", stopReason: "stop", content: "user" },
			{ role: "toolResult", stopReason: "stop", content: "tool" },
			{ role: "assistant", stopReason: "aborted", content: "aborted" },
			{ role: "assistant", stopReason: "error", content: "error" },
			{ role: "assistant", stopReason: "stop", errorMessage: "failure", content: "failed" },
			{ role: "assistant", content: "unknown completion" },
			{ role: "assistant", stopReason: "stop", content: " \n " },
			{ role: "assistant", stopReason: "stop", content: [{ type: "thinking", thinking: "private" }] },
			{ role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", name: "read" }] },
		];
		// When: the native entries are reconciled.
		t.observe([...variants.map((message, index) => ({ id: String(index), type: "message", message })),
			{ id: "custom", type: "custom", message: entry("unused").message },
			{ id: "tool-use-text", type: "message", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "text", text: "before tool" }] } },
			entry("final", "final")]);
		// Then: intermediate and final assistant text both qualify.
		deepStrictEqual(t.sent.map((s) => s.notification.text), ["before tool", "final"]);
	}) },
	{ name: "stale in-flight revision cannot cross toggles", run: (m) => withRig(m, (t) => {
		// Given: a read issued during an older enabled period.
		t.notifications.setMode("all-replies");
		const revision = t.notifications.revision();
		t.notifications.setMode("inbox-only");
		t.notifications.setMode("all-replies");
		// When: the older read completes.
		t.notifications.observe(source, [entry("stale")], revision);
		// Then: it cannot admit a notification in the new period.
		strictEqual(t.sent.length, 0);
	}) },
	{ name: "disable durably cancels pending delivery across reenable", run: (m) => withRig(m, (t) => {
		// Given: one delivered but unacknowledged occurrence.
		t.notifications.setMode("all-replies");
		t.observe([entry("pending")]);
		t.notifications.disconnectDevice(t.phone);
		// When: the mode is disabled then enabled.
		t.notifications.setMode("inbox-only");
		// Cancellation must already be durable while disabled, not postponed until re-enabling.
		strictEqual(t.store.pendingReplyNotifications("phone").length, 0);
		t.notifications.connectDevice({}, "other-phone");
		t.notifications.setMode("all-replies");
		t.observe([entry("pending")]);
		// Then: no phone receives the cancelled occurrence.
		strictEqual(t.sent.length, 1);
	}) },
	{ name: "only a sent connection may acknowledge a device receipt", run: (m) => withRig(m, (t) => {
		// Given: one occurrence sent to an approved transport's connection.
		t.notifications.setMode("all-replies");
		t.observe([entry("ack")]);
		const id = t.sent[0]?.notification.id;
		if (!id) throw new Error("missing_notification");
		// When: wrong, unsent and valid acknowledgements arrive.
		strictEqual(t.notifications.ack({}, id), false);
		strictEqual(t.notifications.ack(t.phone, "unsent"), false);
		strictEqual(t.notifications.ack(t.phone, id), true);
		// Then: reconnect does not deliver the acknowledged occurrence.
		t.notifications.disconnectDevice(t.phone);
		t.notifications.connectDevice({}, "phone");
		strictEqual(t.sent.length, 1);
		t.notifications.connectDevice({}, "other-phone");
		strictEqual(t.sent.length, 2);
	}) },
	{ name: "simultaneous same-device sockets receive one logical delivery", run: (m) => withRig(m, (t) => {
		// Given: two simultaneous notify sockets for the same device.
		t.notifications.connectDevice({}, "phone");
		t.notifications.setMode("all-replies");
		// When: one native reply arrives.
		t.observe([entry("one")]);
		// Then: only one active socket receives it.
		strictEqual(t.sent.length, 1);
	}) },
	{ name: "missing native entry identity fails instead of guessing", run: (m) => withRig(m, (t) => {
		// Given: enabled delivery.
		t.notifications.setMode("all-replies");
		// When / Then: malformed native evidence is refused.
		throws(() => t.observe([{ type: "message", message: entry("unused").message }]));
		throws(() => t.observe([{ ...entry("unused"), id: "" }]));
		strictEqual(t.sent.length, 0);
	}) },
	{ name: "settings and acknowledgements survive collector and store restart", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-notification-restart-"));
		let store = new m.store.Store(dir);
		try {
			// Given: durable enabled state and one acknowledged native reply.
			let sent: ReplyNotification[] = [];
			const first = new m.notifications.ReplyNotifications<object>(store, (_connection, notification) => sent.push(notification));
			const phone = {};
			first.connectDevice(phone, "phone");
			first.setMode("all-replies");
			first.observe(source, [entry("ack"), entry("lost-ack")], first.revision());
			const id = sent[0]?.id;
			if (!id) throw new Error("missing_notification");
			first.ack(phone, id);
			const lostId = sent[1]?.id;
			store.close();
			// When: the gateway restarts and recovers both old and downtime occurrences.
			store = new m.store.Store(dir);
			sent = [];
			const second = new m.notifications.ReplyNotifications<object>(store, (_connection, notification) => sent.push(notification));
			second.connectDevice({}, "phone");
			second.observe(source, [entry("ack"), entry("lost-ack"), entry("downtime")], second.revision());
			// Then: receipts persist, retries keep their ID, and enabled downtime is included.
			strictEqual(second.settings().mode, "all-replies");
			strictEqual(sent.length, 2);
			strictEqual(sent[0]?.id, lostId);
			strictEqual(sent[1]?.text, "same");
		} finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	notifications: await import(join(src, "reply-notifications.ts")),
	store: await import(join(src, "store.ts")),
});
