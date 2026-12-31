import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitingCards } from "../../src/card-notices.ts";
import { OmoCheckNotifications } from "../../src/omo-check-notifications.ts";
import type { Envelope } from "../../src/protocol.ts";
import { QuestionNotifications, type QuestionNotification } from "../../src/question-notifications.ts";
import { Store } from "../../src/store.ts";

const BEFORE = Date.parse("2026-10-05T06:59:00+09:00");
const MORNING = Date.parse("2026-10-05T07:00:00+09:00");
const stores = new Set<Store>();
const dirs: string[] = [];
afterEach(() => {
	for (const store of stores) store.close();
	stores.clear();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function open(dir: string): Store {
	const store = new Store(dir);
	stores.add(store);
	return store;
}

function setup() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-omo-notices-"));
	dirs.push(dir);
	const store = open(dir);
	let currentStore = store;
	store.createConversation("main", "Main");
	let now = BEFORE;
	const broadcast: Envelope[] = [];
	const phone: QuestionNotification[] = [];
	let gate: OmoCheckNotifications;
	const notifications = new QuestionNotifications<object>((_connection, notification) => phone.push(notification), {
		waiting: () => waitingCards({ store: currentStore, night: gate, held: () => [] }),
		open: (id) => currentStore.getDecision(id)?.status !== "closed",
	});
	const publish = (event: Envelope) => {
		if (!gate.allow(event)) return;
		broadcast.push(event);
		notifications.refresh();
	};
	gate = new OmoCheckNotifications(store, publish, () => now);
	notifications.connectDevice({}, "phone");
	return {
		dir, store, broadcast, phone, notifications, publish,
		get gate() { return gate; },
		atMorning() { now = MORNING; },
		restart() {
			currentStore.close();
			stores.delete(currentStore);
			const reopened = open(dir);
			currentStore = reopened;
			gate = new OmoCheckNotifications(reopened, publish, () => now);
			return reopened;
		},
	};
}

function request(store: Store, scheduled = true, permission = false) {
	const key = crypto.randomUUID();
	const start = {
		ownerConv: "main", title: "Verification", goal: "Check candidate", cwd: "/repo",
		sessionPath: `/sessions/${key}.jsonl`, requestKey: key, sourceSessionPath: "/scheduler", payload: {},
	};
	const workId = scheduled ? store.createOmoCheck("5.1.20", start).workId : store.createWork(start).work.id;
	if (!workId) throw new Error("fixture work missing");
	const actionId = `work:${workId}::question`;
	const data = {
		actionId, scope: `work:${workId}`, conv: "main",
		method: permission ? "confirm" as const : "question" as const,
		permission, title: "Confirmation", detail: "Review result",
	};
	const decision = store.createDecision({
		ownerConv: "main", workId, scope: data.scope, sourceSessionPath: start.sessionPath,
		sourceRequestId: "question", legacyActionId: actionId, method: data.method, permission,
		payload: { title: data.title, detail: data.detail }, bindingState: "live", deadlineAt: BEFORE + 1,
	});
	const event: Envelope = {
		v: 1, id: `h-${decision.id}`, seq: 12, ts: new Date(BEFORE).toISOString(),
		conv: "main", type: "action.request", data: { ...data, decisionId: decision.id },
	};
	return { decision, event, data, workId };
}

test("scheduled question waits until 07:00 and uses original event and phone identity once", () => {
	const h = setup();
	const { event, data } = request(h.store);
	h.publish(event);
	h.publish(event);
	h.gate.tick();
	h.notifications.refresh();
	expect(h.broadcast).toEqual([]);
	expect(h.phone).toEqual([]);
	expect(h.gate.visible(event)).toBe(false);
	expect(h.gate.filterApprovals([data])).toEqual([]);
	h.atMorning();
	h.gate.tick();
	h.gate.tick();
	h.notifications.refresh();
	expect(h.broadcast).toEqual([event]);
	expect(h.phone.map((notice) => notice.id)).toEqual([`question:${data.actionId}`]);
	expect(h.gate.visible(event)).toBe(true);
});

test("ordinary questions and unrelated notification envelopes remain immediate before 07:00", () => {
	const h = setup();
	const { event, data } = request(h.store, false);
	const unrelated: Envelope = { ...event, id: "notify", type: "notification", data: { text: "ordinary" } };
	h.publish(event);
	h.publish(unrelated);
	expect(h.broadcast).toEqual([event, unrelated]);
	expect(h.phone).toHaveLength(1);
	expect(h.gate.filterApprovals([data])).toEqual([data]);
	h.atMorning();
	h.gate.tick();
	expect(h.broadcast).toHaveLength(2);
});

test("durable queue survives Store reopen and expired native resolution still needs inbox resume", () => {
	const h = setup();
	const { event, decision } = request(h.store);
	h.publish(event);
	h.store.setDecisionBinding(decision.id, decision.revision, { state: "expired", reason: "timeout" });
	h.publish({ ...event, id: "resolved", type: "action.resolved", data: { actionId: decision.legacyActionId, by: "timeout" } });
	h.restart();
	h.atMorning();
	h.gate.tick();
	expect(h.broadcast.filter((e) => e.type === "action.request")).toEqual([event]);
	expect(h.phone).toHaveLength(1);
	h.restart();
	h.gate.tick();
	expect(h.phone).toHaveLength(1);
	expect(h.broadcast.filter((e) => e.type === "action.request")).toHaveLength(1);
});

test("closed held question never broadcasts or delivers a phone notice", () => {
	const h = setup();
	const { event, decision } = request(h.store);
	h.publish(event);
	h.store.dismissDecision(decision.id, decision.revision, {
		sourceSessionPath: decision.sourceSessionPath ?? "", sourceRequestId: decision.sourceRequestId,
	});
	h.atMorning();
	h.gate.tick();
	expect(h.broadcast).toEqual([]);
	expect(h.phone).toEqual([]);
	expect(h.store.getSetting("omo-check.pending-notices")).toBe("[]");
});

test("a failed publication keeps the due decision for the next gateway instance", () => {
	const h = setup();
	const { event } = request(h.store);
	h.publish(event);
	const failing = new OmoCheckNotifications(h.store, () => { throw new Error("send failed"); }, () => MORNING);
	expect(() => failing.tick()).toThrow("send failed");
	h.restart();
	h.atMorning();
	h.gate.tick();
	expect(h.broadcast).toEqual([event]);
	expect(h.phone).toHaveLength(1);
});

test("permission with only decisionId waits and scope-only question resolves by persisted alias", () => {
	const h = setup();
	const { event, decision, data } = request(h.store, true, true);
	const permission = { ...event, data: { decisionId: decision.id, actionId: data.actionId, method: "confirm", permission: true } };
	h.publish(permission);
	expect(h.broadcast).toEqual([]);
	h.atMorning();
	h.gate.tick();
	expect(h.broadcast).toEqual([permission]);
	expect(h.phone.map((notice) => notice.actionId)).toEqual([data.actionId]);

	const other = setup();
	const question = request(other.store);
	const scopeOnly = { ...question.event, data: question.data };
	other.publish(scopeOnly);
	other.atMorning();
	other.gate.tick();
	expect(other.broadcast).toEqual([scopeOnly]);
	expect(other.phone).toHaveLength(1);
});

test("periodic wake targets only eligible scheduled report owners after 07:00", () => {
	const h = setup();
	const { workId } = request(h.store);
	const normal = request(h.store, false);
	h.store.recordWorkUpdate(normal.workId, {
		sourceKey: "ordinary", kind: "failed", commandSeq: 1, summary: "Failure", details: {},
	});
	h.store.recordWorkUpdate(workId, {
		sourceKey: "progress", kind: "progress", commandSeq: 1, summary: "Running", details: {},
	});
	expect(h.gate.dueReportOwners()).toEqual([]);
	h.atMorning();
	expect(h.gate.dueReportOwners()).toEqual([]);
	h.store.recordWorkUpdate(workId, {
		sourceKey: "failure", kind: "failed", commandSeq: 1, summary: "Failure", details: {},
	});
	expect(h.gate.dueReportOwners()).toEqual(["main"]);
});
