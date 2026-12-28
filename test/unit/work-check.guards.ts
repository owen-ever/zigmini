import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as TextModule from "../../src/server-text.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as CheckModule from "../../src/work-check.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type * as WorkModule from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 0f5a41be: main books one look at a work for a set time (zgw_work_check). Real Store and real WorkRouter in a temp folder; the
// engine, the clock and the timer are fakes.

export interface Modules {
	readonly check: typeof CheckModule;
	readonly work: typeof WorkModule;
	readonly store: typeof StoreModule;
	readonly watch: typeof WatchModule;
	readonly text: typeof TextModule;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-check.ts", anchor: "function checkTime(" },
	{ file: "src/work-check.ts", anchor: "export function checkRequest(" },
	{ file: "src/work-check.ts", anchor: "function isEntry(" },
	{ file: "src/work-check.ts", anchor: "function parse(" },
	{ file: "src/work-check.ts", anchor: "export class WorkChecks {" },
	{ file: "src/work.ts", anchor: 'if (request.operation === "check") {' },
	{ file: "src/work.ts", anchor: "watch: this.options.checks?.watch(work) ?? null,", lines: 1 },
	{ file: "src/store.ts", anchor: 'const update: WorkUpdate = { kind: "failed", ...alert,', lines: 1 },
];

/** 18:00 in Seoul. */
export const NOW = Date.parse("2026-12-28T09:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const ZONE = "Asia/Seoul";
const MAIN = "/sessions/main.jsonl";
const OTHER = "/sessions/other.jsonl";
const TOKEN = "work-check-token";
const iso = (ms: number) => new Date(ms).toISOString();

type Verdict = WatchModule.Verdict;
export type Rig = ReturnType<typeof open>;

function open(m: Modules, home: string) {
	const store = new m.store.Store(home);
	for (const [conv, path] of [["main", MAIN], ["other", OTHER]] as const) {
		store.createConversation(conv, conv);
		store.setThread(conv, path);
	}
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [MAIN, OTHER].map((path) => ({ sessionId: `s:${path}`, sessionPath: path, status: "open" })) };
			if (type === "extension_request" && params.name === "zgw.work_identity") {
				const path = String(params.sessionId).slice(2);
				return { role: "main", conv: path === MAIN ? "main" : "other", sessionPath: path };
			}
			return {};
		},
		send() {},
	};
	const r = {
		clock: NOW, timer: null as { run: () => void; ms: number } | null, timers: new Set<object>(), woken: [] as string[], logs: [] as string[], changed: 0,
		verdict: { state: "running", reason: "active", since: NOW, next: NOW + HOUR } as Verdict,
		judge: null as ((workId: string) => Verdict) | null,
		children: 2 as number | null, last: NOW - 5 * MIN as number | null,
		heavy: { holding: [] as { kind: "test" }[], waiting: [] as { kind: "build" }[] },
	};
	/** A gateway that starts on the same store. */
	const start = () => new m.check.WorkChecks({
		store, timeZone: ZONE, now: () => r.clock, log: (line) => r.logs.push(line),
		verdict: (work) => r.judge?.(work.id) ?? r.verdict, children: () => r.children, heavy: () => r.heavy, lastRecordAt: () => r.last,
		wake: (work) => { r.woken.push(work.id); }, changed: () => { r.changed++; },
		after: (run, ms) => {
			const timer = { run, ms };
			r.timer = timer;
			r.timers.add(timer);
			return () => {
				r.timers.delete(timer);
				if (r.timer === timer) r.timer = null;
			};
		},
	});
	const checks = start();
	const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onError() {}, checks });
	let calls = 0;
	let works = 0;
	return Object.assign(r, {
		store, router, checks, start,
		/** POST /internal/work as the bridge sends it. */
		call: async (operation: string, payload: Record<string, unknown>, source = MAIN) => {
			const response = await router.handleHttp(new Request("http://127.0.0.1/internal/work", {
				method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
				body: JSON.stringify({ operation, payload, sourceSessionPath: source, requestKey: JSON.stringify([source, `call-${++calls}`]) }),
			}), true, TOKEN);
			return { status: response.status, body: await response.json() as Record<string, any> };
		},
		work: (conv = "main") => {
			const n = ++works;
			const { work, command } = store.createWork({ ownerConv: conv, title: `work ${n}`, goal: "goal", cwd: "/work", sessionPath: `/sessions/zgw-work-${n}.jsonl`,
				thinkingLevel: null, requestKey: `start-${n}`, sourceSessionPath: conv === "main" ? MAIN : OTHER, payload: { instructions: "i" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			return work.id;
		},
		end: (workId: string) => store.recordWorkUpdate(workId, { sourceKey: `end-${workId}`, kind: "completed", commandSeq: 1, summary: "done", details: {} }),
		/** The time passes and the armed timer, if one is due, runs. */
		pass: (ms: number) => {
			r.clock += ms;
			const timer = r.timer;
			if (timer && timer.ms <= ms) {
				r.timer = null;
				r.timers.delete(timer);
				timer.run();
			}
		},
		updates: (workId: string) => store["listWorkUpdates"](workId).filter((update) => m.watch.isWatchAlert(update)),
		stored: () => JSON.parse(store.getSetting(m.check.WORK_CHECK_SETTING) ?? "[]") as { work: string; at: string; reason: string }[],
	});
}

export async function inRig(m: Modules, body: (r: Rig) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-work-check-"));
	const r = open(m, home);
	m.text.setServerLanguage(() => "en");
	try {
		await r.router.onStatus("ready");
		await body(r);
	} finally {
		r.checks.stop();
		r.router.stop();
		r.store.close();
		m.text.setServerLanguage(() => "en");
		rmSync(home, { recursive: true, force: true });
	}
}

/** The time a request books, or the code and status of its refusal. */
function booked(m: Modules, payload: Record<string, unknown>, now = NOW): string | [string, number] {
	try {
		const request = m.check.checkRequest({ reason: "look", ...payload }, now, ZONE);
		return request === null ? "cancel" : iso(request.at);
	} catch (error) {
		if (!(error instanceof m.check.WorkCheckError)) throw error;
		ok(error.detail.length > 0, "a refusal says what to do");
		return [error.code, error.status];
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a booked check wakes main once at its time with one progress update", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		const answer = await r.call("check", { work_id: id, in_minutes: 30, reason: " is the build done " });
		deepStrictEqual(answer, { status: 200, body: { work_id: id, booked: true, at: iso(NOW + 30 * MIN), local_time: `2026-12-28 18:30 (${ZONE})`, reason: "is the build done", replaced: null } });
		deepStrictEqual(r.stored(), [{ work: id, at: iso(NOW + 30 * MIN), reason: "is the build done" }]);
		deepStrictEqual([r.timer?.ms, r.checks.pending(id), r.checks.pending("another")], [30 * MIN, true, false]);
		r.clock += 30 * MIN - 1;
		r.checks.run();
		deepStrictEqual([r.updates(id), r.woken, r.timer?.ms], [[], [], 1], "not before its time");
		r.heavy = { holding: [{ kind: "test" }], waiting: [] };
		r.verdict = { ...r.verdict, note: "a note" };
		r.pass(1);
		const [update, ...more] = r.updates(id);
		deepStrictEqual([more, r.woken, r.stored(), r.checks.pending(id), r.timer], [[], [id], [], false, null]);
		const at = iso(NOW + 30 * MIN);
		deepStrictEqual([update!.kind, update!.sourceKey, update!.commandSeq], ["progress", `watch:check:${id}:${at}`, 1]);
		deepStrictEqual(update!.details, { source: "watcher", verdict: "check", reason: "is the build done", checked_at: at, due_at: at, state: "running", state_reason: "active",
			note: "a note", next_judgement_at: iso(NOW + HOUR), last_record_at: iso(NOW - 5 * MIN), children: 2, heavy: { running: ["test"], waiting: [] } });
		strictEqual(update!.summary, "Booked check: is the build done\nState: running (a note). Last record: 2026-12-28 17:55. Child tasks running: 2. Heavy command: running (test).");
		r.pass(HOUR);
		r.checks.run();
		deepStrictEqual([r.updates(id).length, r.woken.length], [1, 1], "one wake per booking");
	}) },
	{ name: "the summary follows the server language and names what is unknown", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		m.text.setServerLanguage(() => "ko");
		Object.assign(r, { children: null, last: null, heavy: { holding: [], waiting: [{ kind: "build" }] } });
		await r.call("check", { work_id: id, in_minutes: 1, reason: "빌드" });
		r.pass(MIN);
		strictEqual(r.updates(id)[0]!.summary, "예약한 확인: 빌드\n상태: 실행 중. 마지막 기록: 모름. 실행 중인 하위 작업: 모름. 무거운 명령: 슬롯 대기 중(build).");
	}) },
	{ name: "a new booking replaces the old one of the same work", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		await r.call("check", { work_id: id, in_minutes: 10, reason: "first" });
		const second = await r.call("check", { work_id: id, in_minutes: 40, reason: "second" });
		deepStrictEqual(second.body.replaced, { at: iso(NOW + 10 * MIN), reason: "first" });
		deepStrictEqual([r.stored().length, r.timer?.ms, r.timers.size], [1, 40 * MIN, 1], "the timer of the old time is gone");
		r.pass(10 * MIN);
		r.checks.run();
		deepStrictEqual(r.woken, [], "the old time passes without a wake");
		r.pass(30 * MIN);
		deepStrictEqual(r.updates(id).map((update) => (update.details as { reason: string }).reason), ["second"]);
	}) },
	{ name: "cancel drops the booking of that work only", run: (m) => inRig(m, async (r) => {
		const [a, b] = [r.work(), r.work()];
		await r.call("check", { work_id: a, in_minutes: 10, reason: "a" });
		await r.call("check", { work_id: b, in_minutes: 20, reason: "b" });
		deepStrictEqual((await r.call("check", { work_id: a, cancel: true })).body, { work_id: a, booked: false, cancelled: { at: iso(NOW + 10 * MIN), reason: "a" } });
		deepStrictEqual([r.stored().map((entry) => entry.work), r.timer?.ms], [[b], 20 * MIN]);
		strictEqual(r.changed, 3, "whether main may rest for a work is judged again after each booking and each cancel");
		deepStrictEqual((await r.call("check", { work_id: a, cancel: true })).body, { work_id: a, booked: false, cancelled: null });
		r.pass(20 * MIN);
		deepStrictEqual(r.woken, [b]);
	}) },
	{ name: "a restart between the stored update and the dropped booking wakes main no second time", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		await r.call("check", { work_id: id, in_minutes: 5, reason: "look" });
		const before = r.store.getSetting(m.check.WORK_CHECK_SETTING)!;
		r.pass(5 * MIN);
		r.store.setSetting(m.check.WORK_CHECK_SETTING, before);
		const next = r.start();
		next.run();
		deepStrictEqual([r.updates(id).length, r.woken, r.stored()], [1, [id], []]);
	}) },
	{ name: "a booking outlives a restart and one that came due without the engine is delivered once it is ready", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		await r.call("check", { work_id: id, in_minutes: 5, reason: "look" });
		r.checks.stop();
		strictEqual(r.timer, null, "a stopped gateway keeps no timer");
		r.checks.run();
		strictEqual(r.timer, null, "and arms none");
		r.clock += HOUR;
		const ready = r.verdict;
		r.verdict = { ...ready, reason: "omo_not_ready" };
		const next = r.start();
		next.run();
		deepStrictEqual([r.updates(id), r.woken, r.timer, next.pending(id)], [[], [], null, true], "no wake and no spinning timer without the engine");
		r.verdict = ready;
		next.run();
		next.run();
		deepStrictEqual([r.updates(id).length, r.woken], [1, [id]]);
		match(r.updates(id)[0]!.summary, /due at 2026-12-28 18:05\./);
	}) },
	{ name: "a check says that it is late only when it is more than a minute behind its time", run: (m) => inRig(m, async (r) => {
		const lines: number[] = [];
		for (const behind of [MIN, MIN + 1]) {
			const id = r.work();
			await r.call("check", { work_id: id, in_minutes: 1, reason: "look" });
			r.pass(MIN + behind);
			lines.push(r.updates(id)[0]!.summary.split("\n").length);
		}
		strictEqual(lines[1]! - lines[0]!, 1);
	}) },
	{ name: "a gateway without bookings refuses the call as unavailable", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		(r.router as unknown as { options: { checks?: unknown } }).options.checks = undefined;
		const refused = await r.call("check", { work_id: id, in_minutes: 5, reason: "look" });
		deepStrictEqual([refused.status, refused.body.error], [503, "work_check_unavailable"]);
	}) },
	{ name: "a work that ended closes its booking without a wake and takes no new one", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		await r.call("check", { work_id: id, in_minutes: 5, reason: "look" });
		r.end(id);
		strictEqual(r.checks.pending(id), false);
		r.pass(5 * MIN);
		deepStrictEqual([r.updates(id), r.woken, r.stored(), r.timer], [[], [], [], null]);
		const refused = await r.call("check", { work_id: id, in_minutes: 5, reason: "look" });
		deepStrictEqual([refused.status, refused.body.error, r.stored()], [409, "work_already_finished", []]);
	}) },
	{ name: "a broken stored value reads as no bookings and the next booking replaces it", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		const good = { work: id, at: iso(NOW + MIN), reason: "r" };
		for (const broken of ["{oops", JSON.stringify(good), JSON.stringify([null]), JSON.stringify([{ ...good, work: 1 }]), JSON.stringify([{ ...good, at: "soon" }]),
			JSON.stringify([{ ...good, at: 5 }]), JSON.stringify([{ work: id, at: good.at }])]) {
			r.store.setSetting(m.check.WORK_CHECK_SETTING, broken);
			r.checks.run();
			deepStrictEqual([r.checks.pending(id), r.timer], [false, null], broken);
		}
		strictEqual((await r.call("check", { work_id: id, in_minutes: 1, reason: "r" })).status, 200);
		deepStrictEqual(r.stored(), [good]);
	}) },
	{ name: "two owners book only their own works and each check wakes for its own work", run: (m) => inRig(m, async (r) => {
		const [mine, theirs] = [r.work(), r.work("other")];
		deepStrictEqual(await r.call("check", { work_id: theirs, in_minutes: 5, reason: "x" }), { status: 403, body: { error: "work_owner_mismatch" } });
		deepStrictEqual(await r.call("check", { work_id: mine, cancel: true }, OTHER), { status: 403, body: { error: "work_owner_mismatch" } });
		await r.call("check", { work_id: mine, in_minutes: 5, reason: "x" });
		await r.call("check", { work_id: theirs, in_minutes: 9, reason: "y" }, OTHER);
		strictEqual(r.timer?.ms, 5 * MIN, "one timer, for the earliest booking");
		r.pass(5 * MIN);
		deepStrictEqual([r.woken, r.timer?.ms], [[mine], 4 * MIN]);
		r.pass(4 * MIN);
		deepStrictEqual(r.woken, [mine, theirs]);
	}) },
	{ name: "a check that cannot be made keeps its booking and does not hold up the others", run: (m) => inRig(m, async (r) => {
		const [bad, good] = [r.work(), r.work()];
		for (const id of [bad, good]) await r.call("check", { work_id: id, in_minutes: 5, reason: "x" });
		const { verdict } = r;
		r.judge = (id) => {
			if (id === bad) throw new Error("unreadable");
			return verdict;
		};
		r.pass(5 * MIN);
		deepStrictEqual([r.woken, r.stored().map((entry) => entry.work), r.logs], [[good], [bad], [`work check ${bad}: unreadable`]]);
	}) },
	{ name: "a time is given once, as minutes, a local clock time or an ISO time within a day", run: (m) => {
		deepStrictEqual([booked(m, { in_minutes: 1 }), booked(m, { in_minutes: 1440 })], [iso(NOW + MIN), iso(NOW + 24 * HOUR)]);
		// It is 18:00 in Seoul.
		deepStrictEqual([booked(m, { at: "18:01" }), booked(m, { at: " 00:30 " }), booked(m, { at: "17:59" }), booked(m, { at: "18:00" })],
			["2026-12-28T09:01:00.000Z", "2026-12-28T15:30:00.000Z", "2026-12-29T08:59:00.000Z", "2026-12-29T09:00:00.000Z"]);
		strictEqual(booked(m, { at: "18:01" }, NOW + MIN - 1), "2026-12-28T09:01:00.000Z", "a millisecond before it");
		deepStrictEqual([booked(m, { at: "2026-12-28T18:30:00+09:00" }), booked(m, { at: iso(NOW + 24 * HOUR) })], [iso(NOW + 30 * MIN), iso(NOW + 24 * HOUR)]);
		strictEqual(booked(m, { cancel: true, reason: undefined }), "cancel");
		strictEqual(booked(m, { cancel: false, in_minutes: 1 }), iso(NOW + MIN));
		for (const time of [{}, { in_minutes: 5, at: "19:00" }, { in_minutes: 0 }, { in_minutes: 1441 }, { in_minutes: 1.5 }, { in_minutes: "5" }, { at: "24:00" }, { at: "9:00" }, { at: 9 },
			{ at: "2026-12-28T19:00:00" }, { at: "2026-13-45T19:00:00Z" }, { at: "tomorrow" }]) {
			deepStrictEqual(booked(m, time), ["invalid_check_time", 400], JSON.stringify(time));
		}
		let detail = "";
		try { m.check.checkRequest({ at: "tomorrow", reason: "look" }, NOW, ZONE); } catch (error) { detail = (error as { detail: string }).detail; }
		strictEqual(booked(m, { at: detail.match(/\S+Z(?=\.$)/)?.[0] }), iso(NOW + MIN), "the example in a refusal can be used as it stands");
		for (const at of [iso(NOW), iso(NOW - MIN), iso(NOW + 24 * HOUR + 1)]) deepStrictEqual(booked(m, { at }), ["check_time_out_of_range", 400], at);
		for (const reason of [undefined, "  ", 4, "x".repeat(301)]) deepStrictEqual(booked(m, { in_minutes: 5, reason }), ["invalid_check_reason", 400]);
		strictEqual(booked(m, { in_minutes: 5, reason: "x".repeat(300) }), iso(NOW + 5 * MIN));
		for (const wrong of [{ cancel: "yes" }, { cancel: true, in_minutes: 5 }, { cancel: true, at: "19:00" }]) deepStrictEqual(booked(m, wrong), ["invalid_check_cancel", 400]);
	} },
	{ name: "a list row says what the watcher sees, with null where nothing is known", run: (m) => inRig(m, async (r) => {
		const [open, ended] = [r.work(), r.work()];
		r.end(ended);
		await r.call("check", { work_id: open, in_minutes: 30, reason: "r".repeat(200) });
		const row = async (id: string) => ((await r.call("list", { filter: "all" })).body.works as { id: string; watch: unknown }[]).find((work) => work.id === id)!.watch;
		r.verdict = { ...r.verdict, note: "n".repeat(500) };
		deepStrictEqual(await row(open), { last_record_at: iso(NOW - 5 * MIN), verdict: "running", reason: "active", note: `${"n".repeat(119)}…`, next_judgement_at: iso(NOW + HOUR),
			check: { at: iso(NOW + 30 * MIN), reason: `${"r".repeat(119)}…` } });
		await r.call("check", { work_id: open, cancel: true });
		r.last = null;
		r.verdict = { state: "waiting", reason: "reported_waiting", note: "n".repeat(120), since: NOW, next: Number.POSITIVE_INFINITY };
		deepStrictEqual(await row(open), { last_record_at: null, verdict: "waiting", reason: "reported_waiting", note: "n".repeat(120), next_judgement_at: null, check: null });
		r.verdict = { state: "running", reason: "active", since: NOW, next: NOW };
		strictEqual((await row(open) as { note: unknown }).note, null);
		strictEqual(await row(ended), null, "nothing watches an ended work");
	}) },
	{ name: "a delivered check changes neither the work nor what the watcher takes as its report", run: (m) => inRig(m, async (r) => {
		const id = r.work();
		const report = r.store.recordWorkUpdate(id, { sourceKey: "own", kind: "waiting", commandSeq: 1, summary: "waits for the build", details: {} });
		const watcher = new m.watch.WorkWatcher(r.store, { requestStatus() {}, alerted() {}, changed() {} }, m.watch.DEFAULT_WATCH, () => r.clock);
		try {
			watcher.beginObserving();
			watcher.resume();
			watcher.runtime(id, false);
			r.judge = (workId) => watcher.verdict(r.store.getWork(workId)!);
			await r.call("check", { work_id: id, in_minutes: 1, reason: "look" });
			r.clock += MIN;
			const before = [r.store.getWork(id), watcher.verdict(r.store.getWork(id)!), r.store.latestWorkReport(id)?.id];
			strictEqual((before[1] as Verdict).reason, "reported_waiting");
			r.checks.run();
			strictEqual(r.updates(id).length, 1);
			deepStrictEqual([r.store.getWork(id), watcher.verdict(r.store.getWork(id)!), r.store.latestWorkReport(id)?.id], before);
			strictEqual(before[2], report.id);
			strictEqual(r.store.recordWatchAlert(id, { sourceKey: "other", commandSeq: 1, summary: "s", details: { source: "watcher" } })!.kind, "failed", "an alert without a kind stays a failure");
		} finally {
			watcher.stop();
		}
	}) },
];

export const load = async (src: string): Promise<Modules> => ({
	check: await import(join(src, "work-check.ts")),
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	watch: await import(join(src, "work-watch.ts")),
	text: await import(join(src, "server-text.ts")),
});
