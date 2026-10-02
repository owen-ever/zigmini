import { expect, test } from "bun:test";
import type { ConversationActivity } from "../../src/protocol.ts";
import {
	activityFor, applyActivityEvent, applyActivitySnapshot, beginGeneration, createActivity, endGeneration, isBusy, isUnknown, parseActivity,
} from "../../web/activity.js";

const busy = (rev: number, works = 1): ConversationActivity => ({ main: false, works, state: "busy", rev });
const idle = (rev: number): ConversationActivity => ({ main: false, works: 0, state: "idle", rev });

test("a snapshot drives the avatar and only a strictly newer same-conversation event changes it", () => {
	const activity = createActivity();
	const generation = beginGeneration(activity);
	expect(applyActivitySnapshot(activity, generation, { conversations: [], activity: { main: busy(7) } })).toBe(true);
	expect(activityFor(activity, "main")).toEqual(busy(7));
	expect(isBusy(activity, "main")).toBe(true);
	expect(applyActivityEvent(activity, generation, "main", idle(8))).toBe(true);
	expect(isBusy(activity, "main")).toBe(false);
	expect(activityFor(activity, "main")).toEqual(idle(8));
	expect(applyActivityEvent(activity, generation, "main", busy(8))).toBe(false);
	expect(applyActivityEvent(activity, generation, "main", busy(3))).toBe(false);
	expect(isBusy(activity, "main")).toBe(false);
	expect(applyActivityEvent(activity, generation, "c2", busy(9))).toBe(true);
	expect(isBusy(activity, "c2")).toBe(true);
	expect(isBusy(activity, "main")).toBe(false);
});

test("events before this generation's snapshot are ignored and an older server without activity stays unknown", () => {
	const activity = createActivity();
	const generation = beginGeneration(activity);
	expect(applyActivityEvent(activity, generation, "main", busy(5))).toBe(false);
	expect(activityFor(activity, "main")).toBeNull();
	expect(isUnknown(activity, "main")).toBe(true);
	expect(isBusy(activity, "main")).toBe(false);
	expect(applyActivitySnapshot(activity, generation, { conversations: [{ id: "main" }], approvals: [] })).toBe(false);
	expect(applyActivityEvent(activity, generation, "main", busy(6))).toBe(false);
	expect(isUnknown(activity, "main")).toBe(true);
	expect(applyActivitySnapshot(activity, generation, { activity: { main: { main: false, works: 0, state: "unknown", rev: 1 } } })).toBe(true);
	expect(isUnknown(activity, "main")).toBe(true);
	expect(isBusy(activity, "main")).toBe(false);
	expect(applyActivityEvent(activity, generation, "main", busy(2))).toBe(true);
	expect(isUnknown(activity, "main")).toBe(false);
	expect(isBusy(activity, "main")).toBe(true);
});

test("a new connection generation drops the previous activity and accepts a restarted revision baseline", () => {
	const activity = createActivity();
	const first = beginGeneration(activity);
	expect(applyActivitySnapshot(activity, first, { activity: { main: busy(100) } })).toBe(true);
	const second = beginGeneration(activity);
	expect(second).not.toBe(first);
	expect(activityFor(activity, "main")).toBeNull();
	expect(applyActivityEvent(activity, second, "main", busy(101))).toBe(false);
	expect(applyActivitySnapshot(activity, second, { activity: { main: idle(1) } })).toBe(true);
	expect(activityFor(activity, "main")).toEqual(idle(1));
	expect(applyActivityEvent(activity, second, "main", busy(2))).toBe(true);
	expect(isBusy(activity, "main")).toBe(true);
});

test("a replaced socket's late message or close cannot write or clear the current generation", () => {
	const activity = createActivity();
	const stale = beginGeneration(activity);
	const current = beginGeneration(activity);
	expect(applyActivitySnapshot(activity, current, { activity: { main: busy(3) } })).toBe(true);
	expect(applyActivitySnapshot(activity, stale, { activity: { main: idle(9) } })).toBe(false);
	expect(applyActivityEvent(activity, stale, "main", idle(4))).toBe(false);
	expect(endGeneration(activity, stale)).toBe(false);
	expect(isBusy(activity, "main")).toBe(true);
	expect(endGeneration(activity, current)).toBe(true);
	expect(activityFor(activity, "main")).toBeNull();
	expect(applyActivityEvent(activity, current, "main", busy(5))).toBe(false);
	expect(activityFor(activity, "main")).toBeNull();
});

test("a duplicate snapshot within one generation is ignored after the handshake", () => {
	const activity = createActivity();
	const generation = beginGeneration(activity);
	expect(applyActivitySnapshot(activity, generation, { activity: { main: busy(7) } })).toBe(true);
	expect(applyActivitySnapshot(activity, generation, { activity: { main: idle(1) } })).toBe(false);
	expect(activityFor(activity, "main")).toEqual(busy(7));
	expect(applyActivityEvent(activity, generation, "main", idle(8))).toBe(true);
	expect(isBusy(activity, "main")).toBe(false);
});

test("malformed activity is rejected at the protocol boundary while unknown keys stay compatible", () => {
	expect(parseActivity({ main: false, works: 1, state: "busy", rev: 7, later: "field" })).toEqual(busy(7));
	const malformed: unknown[] = [
		null, undefined, "busy", 7, [], { main: "yes", works: 0, state: "idle", rev: 1 },
		{ main: false, works: -1, state: "idle", rev: 1 }, { main: false, works: 1.5, state: "idle", rev: 1 },
		{ main: false, works: 0, state: "running", rev: 1 }, { main: false, works: 0, state: "idle", rev: -1 },
		{ main: false, works: 0, state: "idle", rev: "7" }, { main: false, works: 0, state: "idle" },
	];
	for (const value of malformed) expect(parseActivity(value)).toBeNull();
	const activity = createActivity();
	const generation = beginGeneration(activity);
	expect(applyActivitySnapshot(activity, generation, { activity: [busy(1)] })).toBe(false);
	expect(applyActivitySnapshot(activity, generation, { activity: { main: busy(7), broken: { state: "busy", rev: 8 } } })).toBe(true);
	expect(activityFor(activity, "main")).toEqual(busy(7));
	expect(activityFor(activity, "broken")).toBeNull();
	expect(applyActivityEvent(activity, generation, "main", { main: false, works: 2, state: "nope", rev: 8 })).toBe(false);
	expect(applyActivityEvent(activity, generation, 42, busy(8))).toBe(false);
	expect(activityFor(activity, "main")).toEqual(busy(7));
});
