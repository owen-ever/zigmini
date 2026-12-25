import { setSystemTime } from "bun:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClassifyModule from "../../src/merge/classify.ts";
import type * as QueueModule from "../../src/merge/queue.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { instruct, iso, judge, RECORD, short, T0 } from "./work-watch-stall.guards.ts";

// Bug 765 guards: a work that finished its part and waits for its merge is not a work that stopped. They replay the real order of work
// bdff6bd7 on a real git repository, the real merge queue and the real store, with the clock at the real times.
export interface Modules {
	readonly watch: typeof WatchModule;
	readonly store: typeof StoreModule;
	readonly queue: typeof QueueModule;
	readonly classify: typeof ClassifyModule;
}

/** Work bdff6bd7 on 2026-12-24 (UTC): what happened, in order. */
const ANNOUNCED = "2026-12-24T01:31:47.209Z";
const INSTRUCTED = "2026-12-24T03:38:09.730Z";
const COMMITTED = "2026-12-24T03:57:48.000Z";
const REPORTED = "2026-12-24T03:58:02.451Z";
const BUNDLED = "2026-12-24T04:00:21.000Z";
const NOTICED = "2026-12-24T04:06:24.391Z";
const LAST_ACTIVITY = "2026-12-24T04:06:37.000Z";
/** Ten minutes later the watcher called it stopped. */
const JUDGED = "2026-12-24T04:16:39.000Z";

const BUNDLE_TITLE = "Tour and manual bundle";
const MAIN = "/sessions/main.jsonl";
const MIN = 60_000;
const after = (time: string, minutes: number) => iso(Date.parse(time) + minutes * MIN);

interface Rig {
	/** Moves the clock and judges; the merge queue has not answered yet. */
	judge(time: string): WatchModule.Verdict;
	/** The same, then waits for every answer of the merge queue the judgement asked for. */
	at(time: string): Promise<WatchModule.Verdict>;
	/** The bundle takes the work's branch in. */
	bundle(): Promise<void>;
	/** The bundle's branch merges into dev. */
	land(): Promise<void>;
	/** The bundle's work ends without a merge. */
	endBundle(): void;
	/** What woke main, in order: the kind of its key and the reason. */
	woke(): string[];
	/** How often the merge queue was asked. */
	asked(): number;
}

interface Different {
	/** The work's last commit is older than its last instruction, so it stopped before it did what that asked. */
	readonly early?: boolean;
	/** No bundle has taken the work in when it stops. */
	readonly apart?: boolean;
	/** The merge queue can't be read. */
	readonly unreadable?: boolean;
}

async function bdff6bd7(m: Modules, run: (h: Rig) => Promise<void>, { early, apart, unreadable }: Different = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-merge-wait-"));
	const repo = join(dir, "repo");
	mkdirSync(repo);
	const clock = (time: string) => { setSystemTime(new Date(time)); };
	const git = async (...args: string[]) => {
		const date = new Date().toISOString();
		const child = Bun.spawn(["git", "-C", repo, "-c", "user.name=Merge Wait", "-c", "user.email=merge-wait@example.invalid", "-c", "commit.gpgsign=false", ...args],
			{ stdin: "ignore", stdout: "ignore", stderr: "pipe", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
		const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
		if (code !== 0) throw new Error(`fixture git ${args.join(" ")}: ${stderr}`);
	};
	const commit = async (branch: string, subject: string) => {
		await git("checkout", "-q", branch);
		await git("commit", "-q", "--allow-empty", "-m", subject);
	};
	const merge = async (into: string, from: string) => {
		await git("checkout", "-q", into);
		await git("merge", "-q", "--no-ff", "-m", `Merge ${from} into ${into}`, from);
	};

	clock(ANNOUNCED);
	const store = new m.store.Store(dir);
	const ended = new Set<string>();
	let saved: string | null = null;
	const queue = new m.queue.MergeQueue({
		load: () => saved, save: (value) => { saved = value; }, now: () => new Date().toISOString(),
		repoOf: m.queue.repoIdentity, branchChanges: m.classify.branchChanges, carries: m.classify.carries,
		active: (id) => !ended.has(id), title: (id) => store.getWork(id)!.title,
	});
	const reads: Promise<unknown>[] = [];
	let asked = 0;
	const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {},
		heavySlots: () => ({ holders: [], waiting: [], ended: [] }),
		sessionActivityAt: (path) => path === join(dir, "links.jsonl") ? Date.parse(LAST_ACTIVITY) : null,
		mergeWait: (workId, since) => {
			asked++;
			const read = unreadable ? Promise.reject(new Error("fixture: git can't be read")) : queue.waitOf(workId, since);
			reads.push(read);
			return read;
		} }, m.watch.DEFAULT_WATCH, () => Date.now());
	try {
		await git("init", "-q", "-b", "dev");
		await git("commit", "-q", "--allow-empty", "-m", "base");
		await git("branch", "links");
		await git("branch", "bundle");
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		const start = (title: string, file: string) => {
			const { work, command } = store.createWork({ ownerConv: "main", title, goal: "g", cwd: repo, sessionPath: join(dir, file),
				requestKey: `start-${file}`, sourceSessionPath: MAIN, payload: { instructions: "go" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			return work;
		};
		const links = start("Links in the app", "links.jsonl");
		const bundle = start(BUNDLE_TITLE, "bundle.jsonl");
		await queue.announce(links.id, { repo, target: "dev", branch: "links", phase: "preparing" });
		if (early) await commit("links", "an earlier part");

		clock(INSTRUCTED);
		const command = store.addWorkCommand(links.id, { kind: "instruct", requestKey: "instruct", sourceSessionPath: MAIN, payload: { instructions: "one more fix" } });
		store.setWorkCommandDelivery(command.id, "accepted");
		clock(COMMITTED);
		if (!early) await commit("links", "the fix");
		clock(REPORTED);
		store.recordWorkUpdate(links.id, { sourceKey: "report", kind: "progress", commandSeq: command.seq, summary: "Ready to bundle", details: {} });
		clock(BUNDLED);
		if (!apart) await merge("bundle", "links");
		clock(NOTICED);
		const { notices } = await queue.announce(bundle.id, { repo, target: "dev", branch: "bundle", phase: "final_test" });
		deepStrictEqual(notices.map((notice) => [notice.kind, notice.to]), [["upcoming", links.id]]);
		const notice = store.addWorkCommand(links.id, { kind: "instruct", requestKey: "notice", sourceSessionPath: MAIN, payload: m.queue.noticePayload(notices[0]!) });
		store.setWorkCommandDelivery(notice.id, "accepted");
		clock(LAST_ACTIVITY);
		watcher.beginObserving();
		watcher.resume();
		watcher.runtime(links.id, false);
		watcher.childTasks(links.id, []);
		watcher.lifecycle(links.id, { state: "done", waitingOn: { children: 0, background: [] } });

		const judgeAt = (time: string) => {
			clock(time);
			watcher.evaluate();
			return watcher.verdict(store.getWork(links.id)!);
		};
		await run({
			judge: judgeAt,
			at: async (time) => {
				judgeAt(time);
				// Each answer schedules a judgement in a microtask; an immediate runs after all of them.
				do {
					await Promise.allSettled(reads.splice(0));
					await new Promise<void>((resolve) => setImmediate(resolve));
				} while (reads.length > 0);
				return watcher.verdict(store.getWork(links.id)!);
			},
			bundle: () => merge("bundle", "links"),
			land: () => merge("dev", "bundle"),
			endBundle: () => { ended.add(bundle.id); },
			woke: () => store["listWorkUpdates"](links.id).filter((update) => m.watch.isWatchAlert(update))
				.map((update) => `${update.sourceKey.split(":")[1]} ${(update.details as { reason: string }).reason}`),
			asked: () => asked,
		});
	} finally {
		setSystemTime();
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const label = (v: WatchModule.Verdict) => [v.state, v.stopped ?? false, v.reason];
const WAITS = ["waiting", false, "merge_wait"];
const STOPPED = ["unresponsive", true, "stall_stopped"];
const STOP_ALERT = "stall stall_stopped";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bdff6bd7: a finished work whose commit is in a bundle that has not merged yet waits, and main is not woken", run: (m) => bdff6bd7(m, async (h) => {
		// Until the merge queue answers, the report stands, nothing is said to main and nothing is asked again.
		for (const _ of [1, 2]) deepStrictEqual(label(h.judge(JUDGED)), ["waiting", false, "reported_progress"]);
		strictEqual(h.asked(), 1);
		const v = await h.at(JUDGED);
		deepStrictEqual(label(v), WAITS);
		ok(v.note?.includes(BUNDLE_TITLE) && v.note.includes("dev"), v.note ?? "");
		deepStrictEqual(label(await h.at(after(JUDGED, 60))), WAITS);
		deepStrictEqual(h.woke(), []);
	}) },
	{ name: "a work that stopped with nothing that took it in is stopped: the card says since when and its last report, and main is woken once", run: (m) => bdff6bd7(m, async (h) => {
		const v = await h.at(JUDGED);
		deepStrictEqual(label(v), STOPPED);
		ok(v.note?.includes("10 min") && v.note.includes("Ready to bundle"), v.note ?? "");
		await h.at(after(JUDGED, 5));
		deepStrictEqual(h.woke(), [STOP_ALERT]);
		// A bundle that takes the work in later turns the card without a new alert.
		await h.bundle();
		deepStrictEqual(label(await h.at(after(JUDGED, 10))), WAITS);
		deepStrictEqual(h.woke(), [STOP_ALERT]);
	}, { apart: true }) },
	{ name: "a commit older than the last instruction proves nothing: the work stopped before it did what that asked", run: (m) => bdff6bd7(m, async (h) => {
		deepStrictEqual(label(await h.at(JUDGED)), STOPPED);
		deepStrictEqual(h.woke(), [STOP_ALERT]);
	}, { early: true }) },
	{ name: "a merge queue that can't be read proves nothing, so main is woken", run: (m) => bdff6bd7(m, async (h) => {
		deepStrictEqual(label(await h.at(JUDGED)), STOPPED);
		deepStrictEqual(h.woke(), [STOP_ALERT]);
	}, { unreadable: true }) },
	{ name: "a bundle that ends without a merge ends the wait: the work is stopped and main is woken once", run: (m) => bdff6bd7(m, async (h) => {
		deepStrictEqual(label(await h.at(JUDGED)), WAITS);
		h.endBundle();
		deepStrictEqual(label(await h.at(after(JUDGED, 10))), STOPPED);
		await h.at(after(JUDGED, 20));
		deepStrictEqual(h.woke(), [STOP_ALERT]);
	}) },
	{ name: "a bundle that has merged is no longer waited for, though its branch still holds the commit", run: (m) => bdff6bd7(m, async (h) => {
		deepStrictEqual(label(await h.at(JUDGED)), WAITS);
		await h.land();
		deepStrictEqual(label(await h.at(after(JUDGED, 10))), STOPPED);
		deepStrictEqual(h.woke(), [STOP_ALERT]);
	}) },
	{ name: "a merge wait past the outside-slot limit keeps its card and tells main once; a stop after it still wakes main", run: (m) => bdff6bd7(m, async (h) => {
		await h.at(after(LAST_ACTIVITY, 149));
		deepStrictEqual(h.woke(), []);
		for (const minutes of [150, 160]) deepStrictEqual(label(await h.at(after(LAST_ACTIVITY, minutes))), WAITS);
		deepStrictEqual(h.woke(), ["wait merge_wait"]);
		h.endBundle();
		deepStrictEqual(label(await h.at(after(LAST_ACTIVITY, 170))), STOPPED);
		deepStrictEqual(h.woke(), ["wait merge_wait", STOP_ALERT]);
	}) },
	{ name: "the judge asks the merge queue once a work looks stopped, once per quiet period, and again after the stall time", run: (m) => {
		const { stallMs, outsideSlotMs } = m.watch.DEFAULT_WATCH;
		const wait = { kind: "bundle", title: BUNDLE_TITLE, target: "dev" };
		const stop = RECORD + stallMs;
		const at = (now: number, merge: unknown) => judge(m, { now, lifecycle: "done", report: "progress", merge });
		const ask = { record: RECORD, since: iso(T0 + 1) };
		// Without a merge queue there is nobody to ask.
		deepStrictEqual(label(at(stop, undefined)), STOPPED);
		const early = at(stop - 1, null);
		deepStrictEqual([...short(early), early.mergeRead], ["waiting", "reported_progress", null, stop, undefined]);
		// No answer yet, or only one of an earlier quiet period.
		for (const merge of [null, { record: RECORD - 1, at: stop, wait }]) {
			const v = at(stop, merge);
			deepStrictEqual([...short(v), v.mergeRead], ["waiting", "reported_progress", null, Infinity, ask]);
		}
		const answered = { record: RECORD, at: stop, wait };
		const fresh = at(stop + stallMs - 1, answered);
		deepStrictEqual([...short(fresh), fresh.mergeRead], ["waiting", "merge_wait", null, stop + stallMs, undefined]);
		const stale = at(stop + stallMs, answered);
		deepStrictEqual([...short(stale), stale.mergeRead], ["waiting", "merge_wait", null, RECORD + outsideSlotMs, ask]);
		const none = { ...answered, wait: null };
		strictEqual(at(stop + stallMs - 1, none).mergeRead, undefined);
		const asked = at(stop + stallMs, none);
		deepStrictEqual([...label(asked), asked.action, asked.mergeRead], [...STOPPED, "wake_main", ask]);
		// Past the limit main is told with the facts of the stop, and the card keeps the wait.
		const limit = RECORD + outsideSlotMs;
		strictEqual(short(at(limit - 1, { ...answered, at: limit - 1 }))[2], null);
		const long = at(limit, { ...answered, at: limit });
		deepStrictEqual(short(long), ["waiting", "merge_wait", "wake_main", limit + MIN]);
		ok(long.alert?.includes(BUNDLE_TITLE) && long.alert.includes(iso(RECORD)), long.alert ?? "");
		strictEqual(long.evidence?.last_record_at, iso(RECORD));
	} },
	{ name: "a work that runs without a record says for how many minutes, minute by minute, until it is broken", run: (m) => {
		const at = (minutes: number) => judge(m, { now: T0 + minutes * MIN, streaming: true });
		for (const minutes of [10, 14]) {
			const v = at(minutes);
			deepStrictEqual([...label(v), v.next], ["unresponsive", false, "no_activity", T0 + (minutes + 1) * MIN]);
			ok(v.note?.includes(`${minutes} min`), v.note ?? "");
		}
		strictEqual(judge(m, { now: T0 + 29.5 * MIN, streaming: true }).next, T0 + 30 * MIN);
		strictEqual(at(30).state, "broken");
	} },
	{ name: "a report on the watcher's status request is judged by the instruction before it", run: (m) => {
		const commands = [instruct(1), instruct(2, { instructions: "status", watcher: "status_request" })];
		const v = judge(m, { now: RECORD + 60 * MIN, lifecycle: "done", report: "progress", reportSeq: 2, commands, merge: null });
		deepStrictEqual(v.mergeRead, { record: RECORD, since: iso(T0 + 1) });
	} },
];

// The reads of the merge queue and of git have their own guards and mutants: merge-turn (waitOf) and merge-check (carries).
const WATCH = "src/work-watch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "function longWait(waiting: Verdict" },
	{ file: WATCH, anchor: "function mergeJudge(input: JudgeInput" },
	{ file: WATCH, anchor: "private askMerge(workId: string" },
	{ file: WATCH, anchor: "...(STOPPED.has(reason) ? { stopped: true } : {})", lines: 1 },
	{ file: WATCH, anchor: "...(this.hooks.mergeWait ? { merge:", lines: 1 },
	{ file: WATCH, anchor: "if (verdict.mergeRead) this.askMerge(", lines: 1 },
	{ file: WATCH, anchor: "sourceKey: `watch:${verdict.state === \"waiting\"", lines: 1 },
	{ file: WATCH, anchor: "// Bug 765: the card says how long it has been quiet", lines: 2 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	watch: await import(join(src, "work-watch.ts")),
	store: await import(join(src, "store.ts")),
	queue: await import(join(src, "merge/queue.ts")),
	classify: await import(join(src, "merge/classify.ts")),
});
