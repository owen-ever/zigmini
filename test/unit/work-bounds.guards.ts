import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MERGE_QUEUE_SETTING, type MergeEntry } from "../../src/merge/queue.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the usage-leak fix (work 90f218a9, items 1, 2, 4): zgw_work_list and zgw_work_get stay bounded.

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly goal: typeof import("../../src/main-goal-setting.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "function pageLimit(", lines: 3 },
	{ file: "src/work.ts", anchor: "private actionableDecisions(", lines: 11 },
	{ file: "src/work.ts", anchor: 'if (request.operation === "list") {', lines: 17 },
	{ file: "src/work.ts", anchor: "// Usage leak 4:", lines: 9 },
	{ file: "src/work-watch.ts", anchor: "// Usage leak 14:", lines: 4 },
	{ file: "src/main-goal-setting.ts", anchor: "export const MAIN_GOAL_TOOLS" },
	{ file: "src/main-goal-setting.ts", anchor: "export async function handleMainGoalSetting(" },
];

const MAIN = "/sessions/main.jsonl";

async function withRouter(m: Modules, run: (t: {
	store: InstanceType<Modules["store"]["Store"]>;
	call: (operation: "list" | "get", payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
	works: (count: number) => string[];
	decision: (id: string, minute: number, close: boolean) => string;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-bounds-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
			if (type === "extension_request" && params.name === "zgw.work_identity") return { role: "main", conv: "main", sessionPath: MAIN };
			if (type === "get_entries") return { entries: [], leafId: null };
			return {};
		},
		send() {},
	};
	const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onUpdate() {}, onError() {} });
	let key = 0;
	try {
		await router.onStatus("ready");
		await run({
			store,
			call: async (operation, payload) => await router.request({ operation, payload, sourceSessionPath: MAIN, requestKey: JSON.stringify([MAIN, `k${++key}`]) }) as Record<string, unknown>,
			works: (count) => Array.from({ length: count }, (_, i) => {
				const { work, command } = store.createWork({ ownerConv: "main", title: `w${i}`, goal: "g", cwd: "/work", sessionPath: `/sessions/b-${i}.jsonl`,
					requestKey: `b-${i}`, sourceSessionPath: MAIN, payload: { instructions: "i" } });
				if (i % 2 === 0) store.recordWorkUpdate(work.id, { sourceKey: `d-${i}`, kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
				return work.id;
			}),
			decision: (id, minute, close) => {
				const realNow = Date.now;
				Date.now = () => Date.UTC(2026, 10, 18, 1, minute);
				const RealDate = globalThis.Date;
				const fixed = new RealDate(Date.UTC(2026, 10, 18, 1, minute));
				globalThis.Date = class extends RealDate { constructor(...args: unknown[]) { super(...(args.length ? args as [] : [fixed.getTime()]) as []); } static override now() { return fixed.getTime(); } } as DateConstructor;
				try {
					const d = store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: MAIN, sourceRequestId: id,
						method: "select", payload: { title: id, options: ["A"] }, bindingState: "unknown" });
					if (close) store.transitionDecision(d.id, d.revision, { status: "closed", reason: "answered" });
					return d.id;
				} finally { globalThis.Date = RealDate; Date.now = realNow; }
			},
		});
	} finally {
		router.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const badRequest = (code: string) => (error: unknown) => (error as { code?: string; status?: number }).code === code && (error as { status?: number }).status === 400;
const ids = (value: unknown) => (value as { id: string }[]).map((item) => item.id);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-main-goal-switch-defaults-on-stores-off-and-names-the-tool-that-sets-a-goal", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-main-goal-guard-"));
		const file = join(dir, "main-goal");
		const req = (method: string, body?: unknown) => new Request("http://127.0.0.1/api/settings/main-goal", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
		const seen: boolean[] = [];
		try {
			deepStrictEqual(m.goal.MAIN_GOAL_TOOLS, ["create_goal"]);
			strictEqual(m.goal.mainGoalAllowed(file), true, "missing file: on");
			deepStrictEqual(await (await m.goal.handleMainGoalSetting(req("GET"), false, file, () => {}))!.json(), { enabled: true });
			const off = await m.goal.handleMainGoalSetting(req("PUT", { enabled: false }), true, file, (v) => seen.push(v));
			deepStrictEqual([off!.status, await off!.json(), m.goal.mainGoalAllowed(file), seen], [200, { enabled: false }, false, [false]]);
			const on = await m.goal.handleMainGoalSetting(req("PUT", { enabled: true }), true, file, (v) => seen.push(v));
			deepStrictEqual([await on!.json(), m.goal.mainGoalAllowed(file), seen], [{ enabled: true }, true, [false, true]]);
			const denied = await m.goal.handleMainGoalSetting(req("PUT", { enabled: false }), false, file, (v) => seen.push(v));
			deepStrictEqual([denied!.status, m.goal.mainGoalAllowed(file), seen.length], [403, true, 2]);
			const bad = await m.goal.handleMainGoalSetting(req("PUT", { enabled: 1 }), true, file, (v) => seen.push(v));
			deepStrictEqual([bad!.status, seen.length], [400, 2]);
			strictEqual(await m.goal.handleMainGoalSetting(req("POST", { enabled: true }), true, file, () => {}), null);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "a-request-permission-wait-keeps-the-newer-delivered-permission", run: (m) => withRouter(m, async (t) => {
		const MAINP = MAIN;
		const store = t.store;
		const old = store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: MAINP, sourceRequestId: "perm-old", method: "select",
			permission: true, required: true, payload: { title: "Permission", options: ["Allow once", "Deny"] }, bindingState: "unknown" });
		store.claimDecision(old.id, { expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "request_permission" });
		const fresh = store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: MAINP, sourceRequestId: "perm-new", method: "select",
			permission: true, required: true, payload: { title: "Permission", detail: "write permission-x.txt", options: ["Allow once", "Deny"] }, bindingState: "live" });
		const submitted = store.submitDecision(fresh.id, { expectedRevision: fresh.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { value: "Allow once" }, liveBinding: { sourceSessionPath: MAINP, sourceRequestId: "perm-new" } });
		store.transitionDecision(submitted.id, submitted.revision, { status: "delivered", reason: "native_permission_receipt" });
		const listing = await t.call("list", { filter: "unreported" });
		const decisions = listing.decisions as { id: string; permission: boolean; status: string }[];
		deepStrictEqual(decisions.filter((d) => d.permission && d.status === "delivered").map((d) => d.id), [fresh.id]);
		deepStrictEqual(decisions.map((d) => d.id), [old.id, fresh.id]);
	}) },
	{ name: "a-cancel-closes-only-with-a-known-zero-child-count", run: (m) => {
		const t0 = Date.UTC(2026, 10, 18, 3, 0);
		const work = { id: "w", status: "running", statusReason: null, updatedAt: new Date(t0).toISOString(), createdAt: new Date(t0).toISOString() };
		const cancel = { id: "c", seq: 2, kind: "cancel", delivery: "accepted", error: null, payload: { mode: "cooperative" },
			createdAt: new Date(t0 + 1000).toISOString(), acceptedAt: new Date(t0 + 1000).toISOString() };
		// Agent isolation todo 18: a quiet lifecycle read after the stop is the evidence; elapsed time is not.
		const quiet = { quiet: true, at: t0 + 2000 };
		const judge = (children: { active: number; at: number } | null, lifecycle: { quiet: boolean; at: number } | null = quiet) => {
			const live = { ...m.watch.newLive(t0), streaming: false, stoppedAt: t0 + 2000, children, lifecycle };
			return m.watch.judge({ work, commands: [cancel], updates: [], live, now: t0 + 86_400_000, ready: true, openDecisions: 0 } as never);
		};
		strictEqual(judge(null, null).reason, "children_unknown", "unknown children never close");
		strictEqual(judge(null, null).state, "unknown");
		deepStrictEqual([judge({ active: 0, at: t0 }).state, judge({ active: 0, at: t0 }).reason], ["cancelled", "cancel_stopped"]);
		deepStrictEqual([judge({ active: 0, at: t0 }, null).state, judge({ active: 0, at: t0 }, null).reason], ["unknown", "cancel_unconfirmed"]);
		// Work 567c0b80: running children keep the cancel open; a day later the stall rules wake main about the wait (outside-slot limit).
		deepStrictEqual([judge({ active: 1, at: t0 }).state, judge({ active: 1, at: t0 }).reason], ["unresponsive", "stall_outside_slot"]);
	} },
	{ name: "listing a finished holder delivers one turn-free command to the waiting work only", run: (m) => withRouter(m, async (t) => {
		const [holder, waiter, , other] = t.works(4);
		if (!holder || !waiter || !other) throw new Error("missing queue fixture");
		const entry = (workId: string, waiting: boolean): MergeEntry => ({
			workId, title: workId, branch: workId, repo: "/fixture/.git", target: "dev",
			phase: waiting ? "preparing" : "merging", before: "ready", testedSha: null, files: [], docsOnly: true,
			announcedAt: "2026-11-01T00:00:00Z", phaseAt: "2026-11-01T00:00:00Z", noticeSent: true, waiting,
		});
		t.store.setSetting(MERGE_QUEUE_SETTING, JSON.stringify([entry(holder, false), entry(waiter, true)]));
		await t.call("list", {});
		await t.call("list", { filter: "unreported" });
		const notices = (id: string) => t.store["listWorkCommands"](id).filter(c => c.kind === "instruct");
		deepStrictEqual([notices(holder).length, notices(waiter).length, notices(other).length], [0, 1, 0]);
		const payload = notices(waiter)[0]?.payload;
		ok(payload && typeof payload === "object" && "merge_notice" in payload);
		const notice = payload.merge_notice;
		ok(notice && typeof notice === "object" && "kind" in notice && "from_work_id" in notice);
		deepStrictEqual([notice.kind, notice.from_work_id], ["turn_free", holder]);
	}) },
	{ name: "list-default-is-active-short-rows-and-unreported-is-narrow", run: (m) => withRouter(m, async (t) => {
		const works = t.works(6);
		const listing = await t.call("list", {});
		deepStrictEqual(ids(listing.works).sort(), works.filter((_, i) => i % 2 === 1).sort(), "default lists unfinished works only");
		// Improvement 349: a row also names the work's current model (null without a record). Work 0f5a41be: and what the watcher sees.
		deepStrictEqual(Object.keys((listing.works as object[])[0]!).sort(), ["id", "latest_command_seq", "model", "status", "status_reason", "title", "updated_at", "watch"]);
		strictEqual((await t.call("list", { filter: "unreported" })).unreported_remaining, 0, "nothing remains under the page size");
		const seq = t.store["listWorkCommands"](works[1]!)[0]!.seq;
		for (let i = 0; i < 23; i++) t.store.recordWorkUpdate(works[1]!, { sourceKey: `p${i}`, kind: "progress", commandSeq: seq, summary: `p${i}`, details: {} });
		const pending = t.store.unreportedWorkUpdates("main");
		const narrow = await t.call("list", { filter: "unreported" });
		strictEqual(narrow.works, undefined, "unreported carries no work rows");
		deepStrictEqual(ids(narrow.unreported), pending.slice(0, 20).map((u) => u.id), "the oldest 20 unreported updates");
		strictEqual(narrow.unreported_remaining, pending.length - 20);
		await rejects(t.call("list", { filter: "everything" }), badRequest("invalid_filter"));
	}) },
	{ name: "list-decisions-are-open-or-newer-than-the-oldest-open", run: (m) => withRouter(m, async (t) => {
		t.decision("old-a", 0, true);
		t.decision("old-b", 0, true);
		deepStrictEqual(ids((await t.call("list", {})).decisions), [], "closed history alone is left out");
		const open = t.decision("open", 1, false);
		const sameTime = t.decision("same-time", 1, true);
		const newer = t.decision("newer", 2, true);
		const plain = await t.call("list", {});
		deepStrictEqual([ids(plain.decisions), plain.decisions_remaining], [[open], 0], "no replacement awaited: open decisions only");
		t.store.claimDecision(open, { expectedRevision: t.store.getDecision(open)!.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
		deepStrictEqual(ids((await t.call("list", { filter: "unreported" })).decisions).sort(), [open, sameTime, newer].sort(), "a decision as new as the awaited one stays");
		for (let i = 0; i < 12; i++) t.decision(`later-${i}`, 3, true);
		for (let i = 0; i < 11; i++) t.decision(`backlog-${i}`, 4, false);
		const all = t.store["allDecisions"]("conv:main");
		const openAll = all.filter((d) => ["pending", "submitted", "needs_review"].includes(d.status));
		const candidates = all.filter((d) => d.status === "closed" && d.createdAt >= t.store.getDecision(open)!.createdAt);
		const capped = await t.call("list", { filter: "unreported" });
		deepStrictEqual(ids(capped.decisions), [...openAll.slice(0, 10), ...candidates.slice(-10)].map((d) => d.id), "ten oldest open and ten newest candidates");
		strictEqual(capped.decisions_remaining, openAll.length - 10);
	}) },
	{ name: "list-all-pages-newest-first-with-cursor-and-limits", run: (m) => withRouter(m, async (t) => {
		t.works(45);
		const newest = [...t.store.listWorks("main")].reverse().map((w) => w.id);
		const first = await t.call("list", { filter: "all" });
		deepStrictEqual(ids(first.works), newest.slice(0, 20));
		strictEqual(first.total, 45);
		strictEqual(first.next_cursor, newest[19]);
		const second = await t.call("list", { filter: "all", cursor: first.next_cursor, limit: 20 });
		deepStrictEqual(ids(second.works), newest.slice(20, 40));
		const last = await t.call("list", { filter: "all", cursor: second.next_cursor });
		deepStrictEqual(ids(last.works), newest.slice(40));
		strictEqual(last.next_cursor, null);
		strictEqual((await t.call("list", { filter: "all", limit: 51 })).works instanceof Array && ((await t.call("list", { filter: "all", limit: 51 })).works as unknown[]).length, 45);
		strictEqual(((await t.call("list", { filter: "all", limit: 3 })).works as unknown[]).length, 3);
		strictEqual(((await t.call("list", { filter: "all", limit: 0 })).works as unknown[]).length, 20);
		strictEqual(((await t.call("list", { filter: "all", limit: 1 })).works as unknown[]).length, 1);
		await rejects(t.call("list", { filter: "all", cursor: "missing" }), badRequest("invalid_cursor"));
		ok(first.decisions === undefined && first.unreported === undefined, "all carries no history fields");
	}) },
	{ name: "get-pages-latest-reports-and-hides-observations", run: (m) => withRouter(m, async (t) => {
		const [id] = t.works(2).slice(1);
		for (let i = 0; i < 24; i++) t.store.setWorkCommandDelivery(t.store.addWorkCommand(id!, { kind: "instruct", requestKey: `c${i}`, sourceSessionPath: MAIN, payload: { instructions: `c${i}` } }).id, "accepted");
		const commands = t.store["listWorkCommands"](id!);
		const seq = commands.at(-1)!.seq;
		for (let i = 0; i < 60; i++) {
			t.store.recordWorkUpdate(id!, { sourceKey: `r${i}`, kind: "progress", commandSeq: seq, summary: `r${i}`, details: {} });
			t.store.recordWorkUpdate(id!, { sourceKey: `o${i}`, kind: "observation", commandSeq: null, summary: `o${i}`, details: {} });
		}
		const reports = t.store["listWorkUpdates"](id!).filter((u) => u.kind !== "observation");
		const got = await t.call("get", { work_id: id });
		deepStrictEqual(ids(got.updates), reports.slice(-20).map((u) => u.id));
		strictEqual(got.updates_total, reports.length);
		strictEqual(got.commands_total, 25);
		deepStrictEqual(ids(got.commands), commands.slice(-20).map((c) => c.id), "the latest 20 commands");
		strictEqual(got.next_before, reports.at(-20)!.id);
		const older = await t.call("get", { work_id: id, before: got.next_before, limit: 100 });
		deepStrictEqual(ids(older.updates), reports.slice(0, -20).map((u) => u.id));
		strictEqual(older.next_before, null);
		const oldest = await t.call("get", { work_id: id, before: reports[0]!.id });
		deepStrictEqual([oldest.updates, oldest.next_before], [[], null], "nothing is older than the oldest report");
		const all = await t.call("get", { work_id: id, include_observations: true, limit: 500 });
		strictEqual((all.updates as unknown[]).length, 100);
		await rejects(t.call("get", { work_id: id, before: "missing" }), badRequest("invalid_cursor"));
	}) },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	watch: await import(join(src, "work-watch.ts")),
	goal: await import(join(src, "main-goal-setting.ts")),
});
