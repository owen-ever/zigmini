import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function hubWith(count: number) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-history-"));
	dirs.push(dir);
	const store = new Store(dir);
	const broadcast: Envelope[] = [];
	const hub = new Hub(
		store,
		new DialogGate(60_000),
		{ name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" },
		(e) => broadcast.push(e),
	);
	for (let i = 1; i <= count; i++) store.appendEvent("main", "notice", { message: `n${i}` });
	return { hub, store, broadcast };
}

const texts = (events: Envelope[]) => events.map((e) => (e.data as { message: string }).message);

test("the latest page holds the newest events oldest first, with their seq, and says whether older ones exist", () => {
	const { hub } = hubWith(250);
	const page = hub.history("main");
	expect(page.mode).toBe("latest");
	expect(page.events).toHaveLength(100);
	expect(texts(page.events).slice(0, 2)).toEqual(["n151", "n152"]);
	expect(page.events.at(-1)?.seq).toBe(250);
	expect(page.hasMore).toBe(true);
	expect(hub.history("main", { limit: 300 }).hasMore).toBe(false);
});

test("paging back with before walks to the first event and then reports no more", () => {
	const { hub } = hubWith(250);
	const older = hub.history("main", { before: 151 });
	expect(older.mode).toBe("before");
	expect(texts(older.events).slice(0, 1)).toEqual(["n51"]);
	expect(older.events.at(-1)?.seq).toBe(150);
	expect(older.hasMore).toBe(true);
	const first = hub.history("main", { before: 51 });
	expect(first.events).toHaveLength(50);
	expect(first.hasMore).toBe(false);
});

test("resuming with after returns only the missed events, or the latest page with reset when too much was missed", () => {
	const { hub } = hubWith(250);
	const resumed = hub.history("main", { after: 247 });
	expect(resumed.mode).toBe("after");
	expect(texts(resumed.events)).toEqual(["n248", "n249", "n250"]);
	expect(hub.history("main", { after: 250 }).events).toEqual([]);
	const { hub: big } = hubWith(1200);
	const gap = big.history("main", { after: 10 });
	expect(gap.mode).toBe("latest");
	expect(gap.reset).toBe(true);
	expect(gap.events).toHaveLength(100);
});

test("stored live events carry their seq so a client can resume after them; deltas carry none", async () => {
	const { hub, broadcast } = hubWith(3);
	hub.createConversation("x");
	await hub.sendText("main", "안녕", { channel: "web", adapter: "test" }, "owner");
	const user = broadcast.find((e) => e.type === "message.user");
	expect(user?.seq).toBe(4);
	expect(broadcast.find((e) => e.type === "conversation.created")?.seq).toBeUndefined();
});

test("decision identity enriches legacy action cards in latest, before, and after history without changing storage", () => {
	const { hub, store } = hubWith(0);
	const actionId = "legacy-action";
	const decision = store.createDecision({
		ownerConv: "main",
		scope: "conv:main",
		sourceSessionPath: "/sessions/main.jsonl",
		sourceRequestId: "request-1",
		legacyActionId: actionId,
		method: "confirm",
		payload: { title: "Continue?" },
		bindingState: "live",
		deadlineAt: null,
	});
	const stored = store.appendEvent("main", "action.request", {
		actionId,
		method: "confirm",
		title: "Continue?",
	});
	store.appendEvent("main", "notice", { message: "after" });
	const before = JSON.stringify(store.eventsAfter("main", 0, -1));

	const modes = [
		hub.history("main"),
		hub.history("main", { before: stored.seq + 1 }),
		hub.history("main", { after: stored.seq - 1 }),
	];

	for (const page of modes) {
		const card = page.events.find((event) => event.seq === stored.seq);
		expect(card).toMatchObject({
			id: `h${stored.seq}`,
			seq: stored.seq,
			ts: stored.ts,
			conv: stored.conv,
			type: stored.type,
			data: { actionId, method: "confirm", title: "Continue?", decisionId: decision.id },
		});
	}
	expect(JSON.stringify(store.eventsAfter("main", 0, -1))).toBe(before);
});

test("decision history keeps explicit identities and safely preserves missing, foreign-owner, and malformed action data", () => {
	const { hub, store } = hubWith(0);
	const explicit = store.appendEvent("main", "action.request", {
		actionId: "report-card",
		decisionId: "already-present",
		scope: "conv:main",
	});
	const missing = store.appendEvent("main", "action.request", { actionId: "missing", scope: "conv:main" });
	store.createDecision({
		ownerConv: "other",
		scope: "conv:other",
		sourceSessionPath: "/sessions/other.jsonl",
		sourceRequestId: "request-other",
		legacyActionId: "shared-label",
		method: "confirm",
		payload: { title: "Other" },
		bindingState: "live",
		deadlineAt: null,
	});
	const foreign = store.appendEvent("main", "action.request", { actionId: "shared-label", scope: "conv:other" });
	const malformed = store.appendEvent("main", "action.request", "not-an-object");
	const before = JSON.stringify(store.eventsAfter("main", 0, -1));

	const events = hub.history("main").events;

	expect(events.find((event) => event.seq === explicit.seq)?.data).toEqual(explicit.data);
	expect(events.find((event) => event.seq === missing.seq)?.data).toEqual(missing.data);
	expect(events.find((event) => event.seq === foreign.seq)?.data).toEqual(foreign.data);
	expect(events.find((event) => event.seq === malformed.seq)?.data).toEqual(malformed.data);
	expect(JSON.stringify(store.eventsAfter("main", 0, -1))).toBe(before);
});
