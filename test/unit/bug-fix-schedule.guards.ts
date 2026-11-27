import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { StoredEvent } from "../../src/store.ts";
import type { WeeklyReset } from "../../src/usage.ts";

// Mutation guard tests for improvement 443 (scheduled bug fixes). The clock is the `now` each tick gets; nothing sleeps.

export interface Modules {
	readonly schedule: typeof import("../../src/bug-fix-schedule.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly usage: typeof import("../../src/usage.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/bug-fix-schedule.ts", anchor: "const HOUR_MS = ", lines: 7 },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tenabled(): boolean {" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\ttick(now: number): Promise<TickResult> {" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tasync handle(req: Request" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tprivate async step(now: number)" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tprivate async checkDue(" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tprivate async lookup(" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tprivate send(" },
	{ file: "src/bug-fix-schedule.ts", anchor: "\tprivate skip(" },
	{ file: "src/usage.ts", anchor: "export async function weeklyReset(" },
	{ file: "src/store.ts", anchor: "\tunfinishedWorkCount(): number {" },
	{ file: "src/store.ts", anchor: "\twriteOnce(onceKey: string" },
];

const KST = "Asia/Seoul";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const kst = (local: string) => Date.parse(`${local}+09:00`);
/** The reset the fixture account reports first: 14:00 KST on 2 Dec, so the check day is 3 Dec. */
const RESET = kst("2026-12-02T14:00:00");
const NEXT = RESET + 7 * DAY;
const MAIN = "/sessions/main.jsonl";

type Rig = {
	store: InstanceType<Modules["store"]["Store"]>;
	schedule: InstanceType<Modules["schedule"]["BugFixSchedule"]>;
	lookups: number[];
	delivered: StoredEvent[];
	published: StoredEvent[];
	reply: (fn: (now: number) => WeeklyReset) => void;
	inputs: () => StoredEvent[];
	notices: () => StoredEvent[];
	work: () => (end?: "completed" | "failed" | "cancelled") => void;
	restart: () => Rig;
};

function rigOn(m: Modules, dir: string, first = true): Rig {
	const store = new m.store.Store(dir);
	if (first) {
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
	}
	let answer: (now: number) => WeeklyReset = () => ({ ok: true, resetsAt: RESET });
	const lookups: number[] = [];
	const delivered: StoredEvent[] = [];
	const published: StoredEvent[] = [];
	const schedule = new m.schedule.BugFixSchedule({
		store, timeZone: KST,
		weeklyReset: async (now) => { lookups.push(now); return answer(now); },
		deliver: async (input) => { delivered.push(input); },
		publish: (event) => { published.push(event); },
	});
	let works = 0;
	return {
		store, schedule, lookups, delivered, published,
		reply: (fn) => { answer = fn; },
		inputs: () => store.recentEvents("main").filter((event) => event.type === "message.user"),
		notices: () => store.recentEvents("main").filter((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "bug-fix-schedule"),
		work: () => {
			const n = ++works;
			const { work, command } = store.createWork({ ownerConv: "main", title: `w${n}`, goal: "g", cwd: "/work", sessionPath: `/sessions/w-${n}.jsonl`,
				requestKey: `w-${n}`, sourceSessionPath: MAIN, payload: { instructions: "i" } });
			return (end = "completed") => { store.recordWorkUpdate(work.id, { sourceKey: `done-${n}`, kind: end, commandSeq: command.seq, summary: "done", details: {} }); };
		},
		restart: () => { store.close(); return rigOn(m, dir, false); },
	};
}

async function withRig(m: Modules, run: (t: Rig) => Promise<void>, withMain = true): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug-fix-"));
	let rig = rigOn(m, dir, withMain);
	const restart = rig.restart;
	rig = { ...rig, restart: () => { rig = restart(); return rig; } };
	try {
		await run(rig);
	} finally {
		try { rig.store.close(); } catch {}
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Reads the reset before it comes, as the daily lookup does. */
async function primed(t: Rig): Promise<void> {
	deepStrictEqual(await t.schedule.tick(kst("2026-11-30T12:00:00")), { action: "refreshed", nextResetAt: RESET });
	t.reply(() => ({ ok: true, resetsAt: NEXT }));
}

function marker(event: StoredEvent): unknown {
	const text = (event.data as { text: string }).text;
	return JSON.parse(text.split("\n")[0]!.slice("ZGW_SCHEDULED_BUG_FIX ".length));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-day-after-the-reset-sends-one-main-input-at-10-and-never-again", run: (m) => withRig(m, async (t) => {
		await primed(t);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-02T15:00:00")), { action: "before_check", cycle: "2026-12-02" }, "reset day itself: wait");
		deepStrictEqual([t.schedule.state().due, t.schedule.state().nextResetAt], [{ cycle: "2026-12-02", resetAt: RESET }, null], "the passed reset is stored as due");
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T09:59:59")), { action: "before_check", cycle: "2026-12-02" });
		strictEqual(t.lookups.length, 1, "no lookup before the 10:00 check");
		const sent = await t.schedule.tick(kst("2026-12-03T10:00:00"));
		strictEqual(sent.action, "sent");
		const [input] = t.inputs();
		ok(input, "one message.user in main");
		deepStrictEqual(marker(input), { cycle: "2026-12-02", reset_at: new Date(RESET).toISOString() });
		deepStrictEqual((input.data as { src: unknown; trust: string }).src, { channel: "gateway", adapter: "bug-fix-schedule" });
		strictEqual((input.data as { trust: string }).trust, "owner");
		deepStrictEqual(t.delivered.map((e) => e.seq), [input.seq], "delivered once");
		deepStrictEqual(t.store.pendingMainUsers("main").map((e) => e.seq), [input.seq], "recovery resends it until it is dispatched");
		for (const hour of ["10:30", "11:00", "15:00", "23:00"]) await t.schedule.tick(kst(`2026-12-03T${hour}:00`));
		strictEqual(t.inputs().length, 1, "the same cycle never sends again");
		strictEqual(t.schedule.state().nextResetAt, NEXT, "the next cycle is known");
		strictEqual(t.notices().length, 0);
	}) },
	{ name: "unfinished-work-waits-and-checks-again-each-hour", run: (m) => withRig(m, async (t) => {
		await primed(t);
		const finish = t.work();
		strictEqual(t.store.unfinishedWorkCount(), 1);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T10:00:00")), { action: "waiting", cycle: "2026-12-02", reason: "works" });
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T10:59:00")), { action: "idle" }, "one check per hour");
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T11:00:00")), { action: "waiting", cycle: "2026-12-02", reason: "works" });
		strictEqual(t.inputs().length, 0);
		finish();
		strictEqual(t.store.unfinishedWorkCount(), 0);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T11:30:00")), { action: "idle" }, "the next check is 12:00");
		strictEqual((await t.schedule.tick(kst("2026-12-03T12:00:00"))).action, "sent");
		strictEqual(t.inputs().length, 1);
	}) },
	{ name: "failed-and-cancelled-works-have-ended-and-do-not-hold-the-check", run: (m) => withRig(m, async (t) => {
		await primed(t);
		t.work()("failed");
		t.work()("cancelled");
		strictEqual(t.store.unfinishedWorkCount(), 0, "failed and cancelled works have ended (bug 460)");
		strictEqual((await t.schedule.tick(kst("2026-12-03T10:00:00"))).action, "sent");
	}) },
	{ name: "work-left-at-23-skips-the-week-with-one-notice-and-the-next-cycle-still-runs", run: (m) => withRig(m, async (t) => {
		await primed(t);
		const finish = t.work();
		for (let hour = 10; hour < 23; hour++) {
			deepStrictEqual(await t.schedule.tick(kst(`2026-12-03T${hour}:00:00`)), { action: "waiting", cycle: "2026-12-02", reason: "works" });
		}
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T23:00:00")), { action: "skipped", cycle: "2026-12-02", reason: "works" });
		strictEqual(t.notices().length, 1);
		deepStrictEqual(t.published.map((e) => e.seq), [t.notices()[0]!.seq]);
		await t.schedule.tick(kst("2026-12-03T23:30:00"));
		await t.schedule.tick(kst("2026-12-04T10:00:00"));
		strictEqual(t.notices().length, 1, "one notice per cycle");
		strictEqual(t.inputs().length, 0, "a skipped week sends nothing");
		finish();
		t.reply(() => ({ ok: true, resetsAt: NEXT + 7 * DAY }));
		strictEqual((await t.schedule.tick(kst("2026-12-10T10:00:00"))).action, "sent", "the next reset (9 Dec) gets its own cycle");
		deepStrictEqual(marker(t.inputs()[0]!), { cycle: "2026-12-09", reset_at: new Date(NEXT).toISOString() });
	}) },
	{ name: "a-restart-in-the-same-cycle-never-sends-twice", run: (m) => withRig(m, async (t) => {
		await primed(t);
		strictEqual((await t.schedule.tick(kst("2026-12-03T10:00:00"))).action, "sent");
		const again = t.restart();
		again.reply(() => ({ ok: true, resetsAt: NEXT }));
		for (const hour of ["10:00", "11:00", "12:00"]) await again.schedule.tick(kst(`2026-12-03T${hour}:00`));
		strictEqual(again.inputs().length, 1);
		strictEqual(again.delivered.length, 0);
		// A cycle closed by another writer while this state still says due (a stale copy) is dropped, not sent again.
		again.store.setSetting("bug-fix-schedule.state", JSON.stringify({ ...again.schedule.state(), due: { cycle: "2026-12-02", resetAt: RESET }, checkedSlot: null }));
		deepStrictEqual(await again.schedule.tick(kst("2026-12-03T13:00:00")), { action: "idle" });
		strictEqual(again.inputs().length, 1);
		strictEqual(again.schedule.state().due, null);
	}) },
	{ name: "a-failed-lookup-sends-nothing-retries-next-hour-and-tells-main-once", run: (m) => withRig(m, async (t) => {
		await primed(t);
		t.reply(() => ({ ok: false, reason: "failed (HTTP 401)" }));
		for (const hour of ["10", "11"]) {
			deepStrictEqual(await t.schedule.tick(kst(`2026-12-03T${hour}:00:00`)), { action: "waiting", cycle: "2026-12-02", reason: "lookup" });
		}
		strictEqual(t.notices().length, 0, "two failures: no notice yet");
		await t.schedule.tick(kst("2026-12-03T12:00:00"));
		strictEqual(t.notices().length, 1, "the third failure in a row tells main");
		await t.schedule.tick(kst("2026-12-03T13:00:00"));
		strictEqual(t.notices().length, 1, "once per run of failures");
		strictEqual(t.schedule.state().failures, 4);
		strictEqual(t.schedule.state().lastError, "failed (HTTP 401)");
		strictEqual(t.inputs().length, 0);
		t.reply(() => ({ ok: true, resetsAt: NEXT }));
		strictEqual((await t.schedule.tick(kst("2026-12-03T14:00:00"))).action, "sent");
		strictEqual(t.schedule.state().failures, 0);
		strictEqual(t.lookups.length, 6);
	}) },
	{ name: "a-cycle-another-writer-closes-during-the-lookup-is-neither-sent-nor-noticed", run: (m) => withRig(m, async (t) => {
		await primed(t);
		const closeDuringLookup = () => { t.store.setSetting("bug-fix-schedule.cycle.2026-12-02", "other"); return { ok: true, resetsAt: NEXT } as const; };
		t.reply(closeDuringLookup);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T10:00:00")), { action: "idle" });
		deepStrictEqual([t.inputs().length, t.delivered.length, t.schedule.state().due, t.schedule.state().checkedSlot], [0, 0, null, null]);
		const finish = t.work();
		t.store.deleteSetting("bug-fix-schedule.cycle.2026-12-02");
		t.store.setSetting("bug-fix-schedule.state", JSON.stringify({ ...t.schedule.state(), due: { cycle: "2026-12-02", resetAt: RESET }, checkedSlot: kst("2026-12-03T22:00:00") }));
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T23:00:00")), { action: "skipped", cycle: "2026-12-02", reason: "works" });
		deepStrictEqual([t.notices().length, t.published.length, t.schedule.state().due, t.store.getSetting("bug-fix-schedule.cycle.2026-12-02")], [0, 0, null, "other"]);
		finish();
	}) },
	{ name: "a-reset-read-at-its-own-time-is-not-the-next-reset", run: (m) => withRig(m, async (t) => {
		deepStrictEqual(await t.schedule.tick(RESET), { action: "idle" });
		strictEqual(t.schedule.state().nextResetAt, null);
		strictEqual(t.schedule.state().lookupOkAt, RESET);
	}) },
	{ name: "a-lookup-that-throws-counts-as-a-failure", run: (m) => withRig(m, async (t) => {
		t.reply(() => { throw new TypeError("boom"); });
		deepStrictEqual(await t.schedule.tick(kst("2026-11-30T12:00:00")), { action: "lookup_failed", reason: "TypeError" });
		strictEqual(t.schedule.state().failures, 1);
	}) },
	{ name: "lookups-refresh-daily-and-retry-hourly", run: (m) => withRig(m, async (t) => {
		const start = kst("2026-11-28T08:00:00");
		await t.schedule.tick(start);
		await t.schedule.tick(start + DAY - 1);
		strictEqual(t.lookups.length, 1, "a known reset is read again only after a day");
		await t.schedule.tick(start + DAY);
		strictEqual(t.lookups.length, 2);
		t.reply(() => ({ ok: false, reason: "expired" }));
		await t.schedule.tick(start + 2 * DAY);
		await t.schedule.tick(start + 2 * DAY + HOUR - 1);
		strictEqual(t.lookups.length, 3, "a failure waits an hour");
		await t.schedule.tick(start + 2 * DAY + HOUR);
		strictEqual(t.lookups.length, 4);
		strictEqual(t.schedule.state().nextResetAt, RESET, "a failure keeps the known reset");
	}) },
	{ name: "the-reset-time-itself-makes-the-cycle-due", run: (m) => withRig(m, async (t) => {
		await primed(t);
		deepStrictEqual(await t.schedule.tick(RESET), { action: "before_check", cycle: "2026-12-02" }, "bug 460: due at the reset time, not after it");
		deepStrictEqual(t.schedule.state().due, { cycle: "2026-12-02", resetAt: RESET });
		strictEqual(t.lookups.length, 1, "a due cycle waits for 10:00 without a lookup");
	}) },
	{ name: "a-reset-six-days-on-is-a-new-cycle-not-a-moved-one", run: (m) => withRig(m, async (t) => {
		await primed(t);
		t.reply(() => ({ ok: true, resetsAt: RESET + 6 * DAY }));
		strictEqual((await t.schedule.tick(kst("2026-12-03T10:00:00"))).action, "sent", "bug 460: exactly 6 days on starts the next cycle");
		strictEqual(t.inputs().length, 1);
		strictEqual(t.schedule.state().nextResetAt, RESET + 6 * DAY);
	}) },
	{ name: "a-tick-while-one-is-running-shares-it-and-looks-up-once", run: (m) => withRig(m, async (t) => {
		const now = kst("2026-11-30T12:00:00");
		const first = t.schedule.tick(now);
		const second = t.schedule.tick(now);
		strictEqual(second, first, "bug 460: the second tick gets the running step");
		deepStrictEqual(await second, { action: "refreshed", nextResetAt: RESET });
		strictEqual(t.lookups.length, 1);
		deepStrictEqual(await t.schedule.tick(now + 1), { action: "idle" }, "a finished step does not hold the next tick");
	}) },
	{ name: "no-main-conversation-waits-then-skips-with-the-cycle-closed", run: (m) => withRig(m, async (t) => {
		await primed(t);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T10:00:00")), { action: "waiting", cycle: "2026-12-02", reason: "no_main" });
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T23:00:00")), { action: "skipped", cycle: "2026-12-02", reason: "no_main" });
		strictEqual(t.store.getSetting("bug-fix-schedule.cycle.2026-12-02"), "skipped:no_main", "bug 460: the skipped cycle is closed for every writer");
		deepStrictEqual(t.published, [], "no main, no notice");
	}, false) },
	{ name: "a-moved-reset-is-not-a-new-cycle", run: (m) => withRig(m, async (t) => {
		await primed(t);
		t.reply(() => ({ ok: true, resetsAt: RESET + 2 * DAY }));
		deepStrictEqual(await t.schedule.tick(kst("2026-12-03T10:00:00")), { action: "moved", nextResetAt: RESET + 2 * DAY });
		strictEqual(t.inputs().length, 0);
		strictEqual(t.schedule.state().due, null);
		strictEqual(t.schedule.state().nextResetAt, RESET + 2 * DAY);
	}) },
	{ name: "no-check-by-23-skips-as-missed", run: (m) => withRig(m, async (t) => {
		await primed(t);
		deepStrictEqual(await t.schedule.tick(kst("2026-12-04T00:00:00")), { action: "skipped", cycle: "2026-12-02", reason: "missed" });
		strictEqual(t.notices().length, 1);
		strictEqual(t.inputs().length, 0);
		strictEqual(t.lookups.length, 1);
	}) },
	{ name: "the-switch-defaults-on-turns-off-from-the-trusted-port-only", run: (m) => withRig(m, async (t) => {
		const req = (method: string, body?: unknown) => new Request("http://127.0.0.1/api/settings/bug-fix-schedule", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const seen: boolean[] = [];
		const handle = (r: Request, trusted = true) => t.schedule.handle(r, trusted, (on) => seen.push(on));
		strictEqual(((await (await handle(req("GET")))!.json()) as { enabled: boolean }).enabled, true);
		strictEqual((await handle(req("PUT", { enabled: false }), false))!.status, 403);
		strictEqual((await handle(req("PUT", {})))!.status, 400);
		strictEqual(await handle(req("POST", { enabled: false })), null);
		const off = await handle(req("PUT", { enabled: false }));
		deepStrictEqual([off!.status, ((await off!.json()) as { enabled: boolean }).enabled, seen], [200, false, [false]]);
		deepStrictEqual(await t.schedule.tick(kst("2026-11-30T12:00:00")), { action: "off" });
		strictEqual(t.lookups.length, 0);
		await handle(req("PUT", { enabled: true }));
		deepStrictEqual(seen, [false, true]);
		strictEqual((await t.schedule.tick(kst("2026-11-30T12:00:00"))).action, "refreshed");
		const status = (await (await handle(req("GET")))!.json()) as { nextResetAt: string; dueCycle: unknown };
		deepStrictEqual([status.nextResetAt, status.dueCycle], [new Date(RESET).toISOString(), null]);
	}) },
	{ name: "write-once-commits-the-event-with-its-key-or-not-at-all", run: (m) => withRig(m, async (t) => {
		const first = t.store.writeOnce("k", { other: "1" }, () => t.store.appendEvent("main", "notice", { kind: "x" }));
		ok(first);
		strictEqual(t.store.getSetting("k"), String(first.seq));
		strictEqual(t.store.getSetting("other"), "1");
		strictEqual(t.store.writeOnce("k", { other: "2" }, () => t.store.appendEvent("main", "notice", { kind: "y" })), null);
		strictEqual(t.store.getSetting("other"), "1", "a used key writes nothing");
		let threw = false;
		try {
			t.store.writeOnce("k2", {}, () => { t.store.appendEvent("main", "notice", { kind: "z" }); throw new Error("stop"); });
		} catch { threw = true; }
		ok(threw);
		strictEqual(t.store.getSetting("k2"), null);
		deepStrictEqual(t.store.recentEvents("main").filter((e) => e.type === "notice").map((e) => (e.data as { kind: string }).kind), ["x"], "the failed write rolled back");
		const accepted = t.store.writeOnce("k3", {}, () => t.store.acceptMainUser("main", { text: "t" }));
		deepStrictEqual(t.store.pendingMainUsers("main").map((e) => e.seq), [accepted!.seq], "acceptMainUser commits inside writeOnce");
	}) },
	{ name: "weekly-reset-asks-only-the-default-claude-slot-for-its-7d-reset", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-bug-fix-usage-"));
		try {
			const resets = "2026-12-02T05:00:00.000000+00:00";
			writeFileSync(join(dir, "auth.json"), JSON.stringify({
				"anthropic-subscription": { accounts: [{ name: "other", access: "tok-other" }, { name: "default", access: "tok-default" }] },
				"chatgpt-subscription": { access: "tok-c" },
			}));
			const asked: string[] = [];
			let body: unknown = { five_hour: { utilization: 10, resets_at: "2026-11-30T00:00:00Z" }, seven_day: { utilization: 40, resets_at: resets } };
			let status = 200;
			const fetch = (async (_url: string, init: RequestInit) => {
				asked.push(String((init.headers as Record<string, string>).Authorization));
				return Response.json(body, { status });
			}) as unknown as typeof globalThis.fetch;
			const now = Date.parse("2026-11-30T00:00:00Z");
			deepStrictEqual(await m.usage.weeklyReset({ dir, fetch }, "anthropic-subscription", "default", now), { ok: true, resetsAt: Date.parse(resets) });
			deepStrictEqual(asked, ["Bearer tok-default"], "one call, the default slot's token");
			body = { five_hour: { utilization: 10, resets_at: "2026-11-30T00:00:00Z" } };
			deepStrictEqual(await m.usage.weeklyReset({ dir, fetch }, "anthropic-subscription", "default", now), { ok: false, reason: "no 7d reset time" });
			status = 401;
			deepStrictEqual(await m.usage.weeklyReset({ dir, fetch }, "anthropic-subscription", "default", now), { ok: false, reason: "failed (HTTP 401)" }, "a refused lookup names its status (bug 460)");
			strictEqual((await m.usage.weeklyReset({ dir, fetch }, "anthropic-subscription", "missing", now)).ok, false);
			strictEqual(asked.length, 3, "a missing slot asks nothing");
			deepStrictEqual(await m.usage.weeklyReset({ dir: join(dir, "none"), fetch }, "anthropic-subscription", "default", now), { ok: false, reason: "auth.json missing" });
			writeFileSync(join(dir, "auth.json"), "{ not json");
			deepStrictEqual(await m.usage.weeklyReset({ dir, fetch }, "anthropic-subscription", "default", now), { ok: false, reason: "auth.json invalid" });
			strictEqual(asked.length, 3, "a broken auth.json asks nothing");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	schedule: await import(join(src, "bug-fix-schedule.ts")),
	store: await import(join(src, "store.ts")),
	usage: await import(join(src, "usage.ts")),
});
