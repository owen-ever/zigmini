import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { SessionEntry } from "../../src/housekeeping/reconcile/stall.ts";
import type { WorkRouterOptions } from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 573: a work session over the engine's 48 MiB answer bound. The fake engine below answers
// get_entries as the engine 5.1.79 does (get-entries-command.js, get-entries-page.js): since/before, forward pages (maxBytes,
// nextSince), pages from the end (tail, next_before), and the refusal of an unpaged answer over the bound.

export interface Modules {
	readonly entries: typeof import("../../src/omo/session-entries.ts");
	readonly stall: typeof import("../../src/housekeeping/reconcile/stall.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly collab: typeof import("../../src/agent/collaboration-session.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/session-entries.ts", anchor: "export function entryNotFound" },
	{ file: "src/omo/session-entries.ts", anchor: "export async function readHistory" },
	{ file: "src/omo/session-entries.ts", anchor: "export async function readForward" },
	{ file: "src/agent/collaboration-session.ts", anchor: "export async function collaborationBranch" },
	{ file: "src/omo/session-entries.ts", anchor: "export async function readBackward" },
	{ file: "src/housekeeping/reconcile/stall.ts", anchor: "export function sessionRecordReader" },
	{ file: "src/work.ts", anchor: "const read = await this.reportEntries(", lines: 5 },
	{ file: "src/work.ts", anchor: "private async entriesAfter(" },
	{ file: "src/work.ts", anchor: "private walk<T>(" },
	{ file: "src/work.ts", anchor: "private async reportEntries(" },
	{ file: "src/work.ts", anchor: "private async mainReport(" },
	{ file: "src/work.ts", anchor: "const reader = sessionRecordReader(workId);", lines: 4 },
];

const MIB = 1024 * 1024;
const BUDGET = 48 * MIB;
const FILL = "x".repeat(MIB - 256);
type Entry = Record<string, unknown> & { readonly id: string; readonly type: string };

const sizes = new WeakMap<object, number>();
function size(entry: object): number {
	let bytes = sizes.get(entry);
	if (bytes === undefined) { bytes = Buffer.byteLength(JSON.stringify(entry)) + 1; sizes.set(entry, bytes); }
	return bytes;
}
const at = (i: number) => new Date(Date.parse("2026-12-01T00:00:00.000Z") + i * 1000).toISOString();
/** `count` one-MiB public filler entries with ids `${prefix}-0` …, in append order. */
function filler(prefix: string, count: number, from = 0): Entry[] {
	return Array.from({ length: count }, (_, i) => ({ id: `${prefix}-${i}`, type: "custom", customType: "public-fixture", timestamp: at(from + i), data: FILL }));
}

type Read = { params: Record<string, unknown>; bytes: number };

function answer(m: Modules, all: readonly Entry[], p: Record<string, unknown>, reads: Read[]): Record<string, unknown> {
	// Bug 990: the longest history here takes about 20 pages. A walk that misses its last page starts over and keeps every entry again.
	ok(reads.length < 200, "the history was read without end");
	const missing = (id: unknown) => new m.client.OmoCommandError("get_entries", `Entry not found: ${String(id)}`);
	let entries = all;
	if (p.before !== undefined) {
		const index = entries.findIndex((e) => e.id === p.before);
		if (index < 0) throw missing(p.before);
		entries = entries.slice(0, index);
	}
	if (p.since !== undefined) {
		const index = all.findIndex((e) => e.id === p.since);
		if (index < 0) throw missing(p.since);
		entries = entries.slice(index + 1);
	}
	const paged = p.limit !== undefined || p.tail !== undefined || p.maxBytes !== undefined;
	const maxBytes = paged ? Math.min(Number(p.maxBytes ?? 8 * MIB), BUDGET) : BUDGET;
	const page: Entry[] = [];
	let bytes = 0;
	const leafId = all.at(-1)?.id ?? null;
	const { sessionId: _, ...params } = p;
	if (p.tail !== undefined) {
		let index = entries.length - 1;
		for (; index >= 0; index--) {
			if (page.length >= Number(p.tail)) break;
			const entry = entries[index]!;
			if (page.length > 0 && bytes + size(entry) > maxBytes) break;
			page.push(entry);
			bytes += size(entry);
		}
		page.reverse();
		reads.push({ params, bytes });
		const hasMore = index >= 0;
		return { entries: page, leafId, hasMore, ...(hasMore ? { next_before: entries[index + 1]!.id } : {}) };
	}
	for (const entry of entries) {
		if (p.limit !== undefined && page.length >= Number(p.limit)) break;
		if (page.length > 0 && bytes + size(entry) > maxBytes) break;
		page.push(entry);
		bytes += size(entry);
	}
	const hasMore = page.length < entries.length;
	if (!paged && hasMore) {
		throw new m.client.OmoCommandError("get_entries", `The session history is larger than one answer can carry (${BUDGET} bytes). Read it in pages: pass limit or maxBytes, then since: nextSince until hasMore is false.`);
	}
	reads.push({ params, bytes });
	return { entries: page, leafId, ...(paged ? { hasMore } : {}), ...(hasMore ? { nextSince: page.at(-1)!.id } : {}) };
}

function rpc(m: Modules, entries: () => readonly Entry[], reads: Read[]) {
	return { command: async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		if (type !== "get_entries") throw new Error(`unexpected ${type}`);
		return answer(m, entries(), params, reads) as T;
	} };
}

function rig(m: Modules, wire: Partial<WorkRouterOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-session-entries-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const mainPath = join(dir, "main.jsonl");
	store.setThread("main", mainPath);
	const created = store.createWork({ ownerConv: "main", title: "long work", goal: "bug 573", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: "start", sourceSessionPath: mainPath, payload: { instructions: "run long" } });
	store.setWorkCommandDelivery(created.command.id, "accepted");
	const work = created.work;
	const sessions = new Map<string, { sessionPath: string; entries: Entry[]; identity: Record<string, unknown> }>([
		["main", { sessionPath: mainPath, entries: [], identity: { role: "main", conv: "main", sessionPath: mainPath } }],
		["work", { sessionPath: work.sessionPath, entries: [{ id: "seed", type: "message", timestamp: at(0), message: { role: "user", content: "start" } }],
			identity: { role: "work", workId: work.id, sessionPath: work.sessionPath } }],
	]);
	const reads: Read[] = [];
	/** A refusal every `since` read gets, as an engine whose session file cannot be read. */
	const fault = { since: null as Error | null };
	/** Bug 602: runs during a `since` read, before it answers (for example to stop the router while the read is in flight). */
	const during = { since: null as (() => void) | null };
	let prompts = 0;
	const errors: unknown[] = [];
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			const session = typeof params.sessionId === "string" ? sessions.get(params.sessionId) : undefined;
			let result: unknown = {};
			if (type === "list_sessions") result = { sessions: [...sessions].map(([sessionId, s]) => ({ sessionId, sessionPath: s.sessionPath, status: "open" })) };
			else if (type === "extension_request" && params.name === "zgw.work_identity") result = session?.identity;
			else if (type === "extension_request" && params.name === "omo.task.list") throw new m.client.OmoCommandError(type, "Unknown extension RPC request: omo.task.list");
			else if (type === "open_session") {
				const id = [...sessions].find(([, s]) => s.sessionPath === params.sessionPath)?.[0];
				result = { sessionId: id, attached: true, state: { pendingQuestions: [], isStreaming: false } };
			} else if (type === "get_entries") {
				if (fault.since && params.since !== undefined) throw fault.since;
				if (params.since !== undefined) during.since?.();
				result = answer(m, session?.entries ?? [], params, reads);
			}
			else if (type === "get_state") result = { isStreaming: false, pendingQuestions: [] };
			else if (type === "prompt") { prompts++; result = { disposition: "started" }; }
			return result as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
		onError: (error) => errors.push(error), children: () => 0, ...wire });
	const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
	const drain = async () => {
		for (let round = 0; round < 4; round++) {
			await own.reconciliations.get(work.id)?.catch(() => undefined);
			await new Promise((resolve) => setImmediate(resolve));
			await own.flights.get(work.id)?.catch(() => undefined);
		}
	};
	const ready = async () => { await router.onStatus("ready"); await drain(); await router.reconcile(work.id); await drain(); };
	const workEntries = sessions.get("work")!.entries;
	const report = (key: string) => {
		const requestKey = JSON.stringify([work.sessionPath, key]);
		const data = { report_id: requestKey, work_id: work.id, command_id: created.command.id, command_seq: created.command.seq, kind: "progress", summary: key, details: {} };
		const entry: Entry = { id: `report-${key}`, type: "custom", customType: "zgw.work_report", timestamp: at(10_000), data };
		const request = { operation: "report" as const, sourceSessionPath: work.sessionPath, requestKey, payload: { work_id: work.id, entry_id: entry.id, report: data } };
		return { entry, request };
	};
	const db = Reflect.get(store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	const clearCursor = () => db.query("UPDATE work_items SET entry_cursor = NULL WHERE id = ?").run(work.id);
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, router, work, command: created.command, sessions, workEntries, reads, errors, fault, during, prompts: () => prompts, ready, report, clearCursor, mainPath, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>, wire: Partial<WorkRouterOptions> = {}) {
	const t = rig(m, wire);
	try { await run(t); } finally { t.cleanup(); }
}

/** A main recheck decision answered by main's replacement report; `text` is the decision command main received. */
function mainReport(t: ReturnType<typeof rig>) {
	const old = t.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: t.mainPath, sourceRequestId: "q-old",
		method: "select", payload: { title: "Old", options: ["A"] }, bindingState: "unknown" });
	const submissionId = crypto.randomUUID();
	const claim = t.store.claimDecision(old.id, { expectedRevision: old.revision, submissionId, mode: "recheck" });
	const text = (t.store.getEvent(claim.operation!.data.mainInputSeq!)!.data as { text: string }).text;
	const requestKey = JSON.stringify([t.mainPath, "main-report"]);
	const data = { report_id: requestKey, owner_conv: "main", work_id: null, command_id: submissionId, command_seq: null, kind: "question", summary: "Current",
		details: { replaces_decision_id: old.id, submission_id: submissionId, replacement: { method: "select", required: true, payload: { title: "Current", options: ["B"] } } } };
	const request = { operation: "report" as const, sourceSessionPath: t.mainPath, requestKey, payload: { work_id: null, owner_conv: "main", entry_id: "main-report", report: data } };
	return { old, text, data, request };
}

/** The forward record of bug 335 as it was before bug 573 (the last valid value of each kind), as an independent oracle. */
function forwardRecord(entries: readonly SessionEntry[], workId: string) {
	const valid = (time: unknown) => typeof time === "string" && Number.isFinite(Date.parse(time)) ? time : null;
	const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
	let lastActivityAt: string | null = null;
	let lifecycle: string | null = null;
	let todo: { open: number; done: number } | null = null;
	let lastReport: { kind: string; commandSeq: number; at: string | null } | null = null;
	for (const entry of entries) {
		const time = valid(entry.timestamp);
		const data = object(entry.data) ? entry.data : null;
		const report = entry.type === "custom" && entry.customType === "zgw.work_report";
		if ((entry.type === "message" || report) && time !== null && (lastActivityAt === null || Date.parse(time) > Date.parse(lastActivityAt))) lastActivityAt = time;
		if (entry.type !== "custom" || data === null) continue;
		if (entry.customType === "session-lifecycle" && typeof data.state === "string") lifecycle = data.state;
		if (entry.customType === "senpi.todo-state" && Array.isArray(data.phases)) {
			let open = 0;
			let done = 0;
			for (const phase of data.phases) {
				if (!object(phase) || !Array.isArray(phase.tasks)) continue;
				for (const task of phase.tasks) {
					if (object(task) && (task.status === "completed" || task.status === "abandoned")) done++;
					else open++;
				}
			}
			todo = { open, done };
		}
		if (report && data.work_id === workId && typeof data.kind === "string" && Number.isSafeInteger(data.command_seq)) lastReport = { kind: data.kind, commandSeq: data.command_seq as number, at: time };
	}
	return { lastActivityAt, lifecycle, todo, lastReport };
}

/** A work stalled for ten days: an instruct command received and answered by a progress report, then the engine connection cut. */
function stalled(t: ReturnType<typeof rig>): { iso: (offset: number) => string; seq: number } {
	const old = Date.now() - 10 * 24 * 3_600_000;
	const iso = (offset: number) => new Date(old + offset).toISOString();
	const command = t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: "cmd-2", sourceSessionPath: t.mainPath, payload: { instructions: "go on" } });
	t.store.setWorkCommandDelivery(command.id, "accepted");
	t.store.recordWorkUpdate(t.work.id, { sourceKey: "report-old", kind: "progress", commandSeq: command.seq, summary: "old", details: {} });
	const db = Reflect.get(t.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	db.query("UPDATE work_commands SET created_at = ?, accepted_at = ? WHERE work_id = ?").run(iso(0), iso(0), t.work.id);
	db.query("UPDATE work_updates SET received_at = ? WHERE work_id = ?").run(iso(0), t.work.id);
	t.store.observeWork(t.work.id, "unknown", "omo_disconnected");
	return { iso, seq: command.seq };
}

const asked = (reads: readonly Read[]) => reads.reduce((sum, read) => sum + read.bytes, 0);
const unpaged = (reads: readonly Read[]) => reads.filter((read) => read.params.maxBytes === undefined && read.params.tail === undefined && read.params.limit === undefined);

/** Deterministic pseudo-random numbers (mulberry32), so a failing split is reproducible. */
function random(seed: number): () => number {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "forward-read-pages-a-history-over-the-bound-from-a-cursor-or-the-start", run: async (m) => {
		const all = filler("h", 60);
		const reads: Read[] = [];
		const read = (since: string | null) => m.entries.readForward<Entry>(rpc(m, () => all, reads), "s", since, () => true);
		deepStrictEqual((await read(null))!.map((e) => e.id), all.map((e) => e.id), "from the first entry");
		ok(reads.length > 1 && reads.every((r) => r.params.maxBytes === m.entries.PAGE_BYTES && r.bytes <= m.entries.PAGE_BYTES), "pages of PAGE_BYTES");
		strictEqual(reads[0]!.params.since, undefined, "no since without a cursor");
		deepStrictEqual(reads.slice(1).map((r) => r.params.since), reads.slice(0, -1).map((_, i) => all[(i + 1) * 4 - 1]!.id), "each page starts after the last");
		reads.length = 0;
		deepStrictEqual((await read("h-57"))!.map((e) => e.id), ["h-58", "h-59"]);
		deepStrictEqual(reads.map((r) => r.params.since), ["h-57"], "a short tail is one page");
		deepStrictEqual(await read("h-59"), []);
		await rejects(read("lost"), (error: unknown) => m.entries.entryNotFound(error), "an unknown cursor is the engine's refusal");
		let calls = 0;
		strictEqual(await m.entries.readForward(rpc(m, () => all, reads), "s", null, () => ++calls < 3), null, "a read that is no longer live stops");
		strictEqual(calls, 3);
	} },
	{ name: "entry-not-found-is-only-the-engine-refusal-of-an-unknown-id", run: (m) => {
		strictEqual(m.entries.entryNotFound(new m.client.OmoCommandError("get_entries", "Entry not found: x")), true);
		strictEqual(m.entries.entryNotFound(new m.client.OmoCommandError("get_entries", "The session history is larger than one answer can carry")), false);
		strictEqual(m.entries.entryNotFound(new Error("Entry not found: x")), false);
	} },
	{ name: "backward-read-grows-pages-from-the-end-and-stops-at-enough-start-or-limit", run: async (m) => {
		const all = filler("h", 60);
		const reads: Read[] = [];
		const seen: string[][] = [];
		const back = (enough: (ids: string[]) => boolean, live = () => true) => m.entries.readBackward<Entry>(rpc(m, () => all, reads), "s", (page) => {
			const ids = page.map((e) => e.id);
			seen.push(ids);
			return enough(ids);
		}, live);
		strictEqual(await back((ids) => ids.includes("h-59")), "enough");
		deepStrictEqual([seen, reads.map((r) => r.params)], [[["h-59"]], [{ tail: Number.MAX_SAFE_INTEGER, maxBytes: m.entries.FIRST_TAIL_PAGE_BYTES }]],
			"the newest entry is always read; the first page asks FIRST_TAIL_PAGE_BYTES");
		seen.length = 0;
		reads.length = 0;
		strictEqual(await back((ids) => ids.includes("h-50")), "enough");
		deepStrictEqual(seen, [["h-59"], ["h-58"], ["h-57"], ["h-55", "h-56"], ["h-51", "h-52", "h-53", "h-54"], ["h-47", "h-48", "h-49", "h-50"]],
			"newest page first, each in append order, until the entry is read");
		const first = m.entries.FIRST_TAIL_PAGE_BYTES;
		deepStrictEqual(reads.map((r) => [r.params.maxBytes, r.params.before]), [[first, undefined], [2 * first, "h-59"], [4 * first, "h-58"],
			[8 * first, "h-57"], [m.entries.PAGE_BYTES, "h-55"], [m.entries.PAGE_BYTES, "h-51"]], "pages double up to PAGE_BYTES, each before the oldest read");
		seen.length = 0;
		reads.length = 0;
		strictEqual(await back(() => false), "limit");
		const total = reads.reduce((sum, r) => sum + Number(r.params.maxBytes), 0);
		strictEqual(total, m.entries.TAIL_READ_BYTES, "the pages asked for add up to TAIL_READ_BYTES, no more");
		ok(seen.flat().length < all.length, "a limit stops before the start");
		strictEqual(await m.entries.readBackward<Entry>(rpc(m, () => all.slice(0, 3), []), "s", () => false, () => true), "start");
		strictEqual(await m.entries.readBackward<Entry>(rpc(m, () => [], []), "s", () => false, () => true), "start", "an empty session");
		strictEqual(await m.entries.readBackward<Entry>(rpc(m, () => all.slice(0, 2), []), "s", () => false, () => true, 512 * 1024), "start",
			"reaching the start wins over the limit");
		let calls = 0;
		strictEqual(await back(() => false, () => ++calls < 2), null, "a read that is no longer live stops");
	} },
	{ name: "a-record-read-from-the-end-equals-the-whole-forward-record", run: (m) => {
		const workId = "w-1";
		const next = random(573);
		for (let round = 0; round < 200; round++) {
			const entries: SessionEntry[] = [];
			const length = Math.floor(next() * 40);
			for (let i = 0; i < length; i++) {
				const pick = next();
				const time = next() < 0.1 ? "not a time" : at(Math.floor(i / 2));
				if (pick < 0.25) entries.push({ type: "message", timestamp: time });
				else if (pick < 0.4) entries.push({ type: "custom", customType: "session-lifecycle", timestamp: time, data: { state: next() < 0.8 ? ["running", "held", "done"][i % 3] : 7 } });
				else if (pick < 0.55) entries.push({ type: "custom", customType: "senpi.todo-state", data: { phases: [{ tasks: Array.from({ length: i % 4 }, (_, k) => ({ status: k % 2 ? "completed" : "pending" })) }] } });
				else if (pick < 0.75) entries.push({ type: "custom", customType: "zgw.work_report", timestamp: time, data: { work_id: next() < 0.7 ? workId : "w-2", kind: "progress", command_seq: next() < 0.9 ? i : 1.5 } });
				else entries.push({ type: next() < 0.5 ? "custom_message" : "custom", customType: "other", timestamp: time, data: {} });
			}
			const whole = forwardRecord(entries, workId);
			deepStrictEqual(m.stall.sessionRecord(entries, workId), whole, `round ${round}: the whole record`);
			const reader = m.stall.sessionRecordReader(workId);
			let end = entries.length;
			let complete = false;
			while (end > 0 && !complete) {
				const start = Math.max(0, end - 1 - Math.floor(next() * 6));
				complete = reader.page(entries.slice(start, end));
				end = start;
			}
			deepStrictEqual(reader.record(), whole, `round ${round}: pages from the end give the forward record`);
			const known = whole.lastActivityAt !== null && whole.lifecycle !== null && whole.todo !== null && whole.lastReport !== null;
			if (end > 0) strictEqual(known, true, `round ${round}: reading stops early only when all four are known`);
		}
		const same = [{ type: "message", timestamp: "2026-11-13T03:00:00.000Z" }, { type: "message", timestamp: "2026-11-13T03:00:00Z" }];
		const split = m.stall.sessionRecordReader(workId);
		split.page(same.slice(1));
		split.page(same.slice(0, 1));
		deepStrictEqual([m.stall.sessionRecord(same, workId).lastActivityAt, split.record().lastActivityAt], [same[0]!.timestamp, same[0]!.timestamp],
			"of equal times the earlier entry wins, read whole or from the end");
		const reader = m.stall.sessionRecordReader(workId);
		strictEqual(reader.page([{ type: "message", timestamp: at(1) }]), false, "activity alone is not enough");
		strictEqual(reader.page([{ type: "custom", customType: "session-lifecycle", data: { state: "held" } }]), false);
		strictEqual(reader.page([{ type: "custom", customType: "senpi.todo-state", data: { phases: [] } }]), false);
		strictEqual(reader.page([{ type: "custom", customType: "zgw.work_report", data: { work_id: workId, kind: "waiting", command_seq: 2 } }]), true);
		deepStrictEqual(reader.record(), { lastActivityAt: at(1), lifecycle: "held", todo: { open: 0, done: 0 }, lastReport: { kind: "waiting", commandSeq: 2, at: null } });
		// Bug 602: only a custom entry with object data counts; a custom entry without data and another type with lifecycle data do not.
		const strict = m.stall.sessionRecordReader(workId);
		strictEqual(strict.page([{ type: "custom", customType: "session-lifecycle", data: null }, { type: "custom_message", customType: "session-lifecycle", data: { state: "held" } }]), false);
		strictEqual(strict.record().lifecycle, null, "neither entry is a lifecycle record");
	} },
	{ name: "router-a-report-after-a-history-over-the-bound-is-accepted-on-every-cursor-path", run: async (m) => {
		for (const path of ["no-cursor", "old-cursor", "lost-cursor", "report-before-cursor"] as const) {
			await withRig(m, async (t) => {
				await t.ready();
				strictEqual(t.store.workEntryCursor(t.work.id), "seed");
				t.workEntries.push(...filler("h", 50, 1));
				const { entry, request } = t.report(path);
				t.workEntries.push(entry);
				if (path === "no-cursor") t.clearCursor();
				if (path === "lost-cursor") t.store.setWorkEntryCursor(t.work.id, "lost");
				if (path === "report-before-cursor") {
					t.workEntries.push({ id: "after", type: "message", timestamp: at(10_001), message: { role: "assistant", content: "next" } });
					t.store.setWorkEntryCursor(t.work.id, "after");
				}
				t.reads.length = 0;
				const result = await t.router.request(request) as { update: { sourceKey: string; kind: string } };
				deepStrictEqual([result.update.sourceKey, result.update.kind], [request.requestKey, "progress"], path);
				deepStrictEqual(unpaged(t.reads), [], `${path}: no unpaged read`);
				ok(asked(t.reads) <= m.entries.PAGE_BYTES + MIB, `${path}: at most the page after the cursor and the newest entries (${asked(t.reads)} bytes)`);
				deepStrictEqual(t.errors, [], path);
			});
		}
	} },
	{ name: "router-a-short-session-report-reads-only-the-page-after-the-cursor", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { entry, request } = t.report("short");
		t.workEntries.push({ id: "reply", type: "message", timestamp: at(2), message: { role: "assistant", content: "done" } }, entry);
		t.reads.length = 0;
		const result = await t.router.request(request) as { update: { sourceKey: string } };
		strictEqual(result.update.sourceKey, request.requestKey);
		deepStrictEqual(t.reads.map((r) => r.params), [{ since: "seed", maxBytes: m.entries.PAGE_BYTES }], "one read after the cursor, as before");
	}) },
	{ name: "router-a-report-not-within-the-limit-is-unread-not-a-mismatch", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { entry, request } = t.report("far");
		t.workEntries.push(entry, ...filler("h", 40, 1));
		t.clearCursor();
		await rejects(t.router.request(request), (error: unknown) => (error as { code?: string }).code === "report_entry_unread");
		const later = t.report("late");
		t.workEntries.push(later.entry);
		await rejects(t.router.request({ ...later.request, payload: { ...later.request.payload, report: { ...later.request.payload.report, summary: "changed" } } }),
			(error: unknown) => (error as { code?: string }).code === "report_entry_mismatch", "a found entry that differs stays a mismatch");
	}) },
	// Bug 602: a router that stopped while the report read was in flight refuses the report it read; the session is no longer current.
	{ name: "router-a-report-read-that-ends-after-the-router-stopped-is-not-current", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { entry, request } = t.report("stopped");
		t.workEntries.push(entry);
		t.during.since = () => t.router.stop();
		await rejects(t.router.request(request), (error: unknown) => (error as { code?: string }).code === "source_session_not_current");
		deepStrictEqual(t.store["listWorkUpdates"](t.work.id).filter((u) => u.kind === "progress"), [], "nothing is recorded");
	}) },
	{ name: "router-evidence-recovery-reads-a-history-over-the-bound-in-pages", run: (m) => withRig(m, async (t) => {
		t.workEntries.push(...filler("h", 55, 1));
		const { entry } = t.report("recovered");
		t.workEntries.push(entry);
		await t.ready();
		deepStrictEqual(t.errors, [], "no refusal");
		deepStrictEqual(unpaged(t.reads), []);
		strictEqual(t.store.workEntryCursor(t.work.id), entry.id, "every entry applied");
		deepStrictEqual(t.store["listWorkUpdates"](t.work.id).filter((u) => u.kind === "progress").map((u) => u.summary), ["recovered"]);
		t.workEntries.push({ id: "next", type: "message", timestamp: at(10_002), message: { role: "assistant", content: "next" } });
		t.store.setWorkEntryCursor(t.work.id, "lost");
		t.reads.length = 0;
		await t.router.reconcile(t.work.id);
		strictEqual(t.store.workEntryCursor(t.work.id), "next", "an unknown cursor reads from the first entry");
		deepStrictEqual([t.reads[0]!.params.since, unpaged(t.reads)], [undefined, []]);
	}) },
	{ name: "router-the-stall-check-decides-from-the-end-of-a-history-over-the-bound", run: (m) => withRig(m, async (t) => {
		const { iso, seq } = stalled(t);
		const tail = [
			{ id: "todo", type: "custom", customType: "senpi.todo-state", timestamp: iso(1), data: { phases: [{ tasks: [{ status: "pending" }] }] } },
			{ id: "report-old", type: "custom", customType: "zgw.work_report", timestamp: iso(2), data: { work_id: t.work.id, kind: "progress", command_seq: seq } },
			{ id: "reply", type: "message", timestamp: iso(3), message: { role: "assistant", content: "waiting" } },
			{ id: "lc", type: "custom", customType: "session-lifecycle", timestamp: iso(4), data: { state: "held" } },
		];
		t.workEntries.length = 0;
		t.workEntries.push(...filler("h", 55).map((e) => ({ ...e, timestamp: iso(-1) })), ...tail);
		t.store.setWorkEntryCursor(t.work.id, "lc");
		t.reads.length = 0;
		await t.ready();
		deepStrictEqual([t.store.getWork(t.work.id)?.status, t.store.getWork(t.work.id)?.statusReason], ["failed", "reconcile_stalled"], "the S1 row from the end");
		deepStrictEqual(unpaged(t.reads), []);
		ok(asked(t.reads) < MIB, `the stall check read the newest entries only (${asked(t.reads)} bytes)`);
		strictEqual(t.prompts(), 0);
	}) },
	{ name: "router-a-stall-record-not-within-the-limit-keeps-the-work-and-sends-nothing", run: (m) => withRig(m, async (t) => {
		const { iso, seq } = stalled(t);
		t.workEntries.length = 0;
		t.workEntries.push({ id: "lc", type: "custom", customType: "session-lifecycle", timestamp: iso(1), data: { state: "held" } },
			...filler("h", 40).map((e) => ({ ...e, timestamp: iso(2) })),
			{ id: "todo", type: "custom", customType: "senpi.todo-state", timestamp: iso(3), data: { phases: [{ tasks: [{ status: "pending" }] }] } },
			{ id: "report-old", type: "custom", customType: "zgw.work_report", timestamp: iso(4), data: { work_id: t.work.id, kind: "progress", command_seq: seq } });
		t.store.setWorkEntryCursor(t.work.id, "report-old");
		await t.ready();
		deepStrictEqual([t.store.getWork(t.work.id)?.status, t.prompts(), t.store["listWorkCommands"](t.work.id).length], ["unknown", 0, 2],
			"an unread record closes nothing and sends no command");
		deepStrictEqual(unpaged(t.reads), []);
	}) },
	{ name: "router-a-main-report-without-a-ledger-reads-back-to-its-command-only", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { old, text, data, request } = mainReport(t);
		const main = t.sessions.get("main")!.entries;
		main.push(...filler("before", 50), { id: "command", type: "message", timestamp: at(100), message: { role: "user", content: `note\n${text}` } },
			...filler("between", 3, 101), { id: "main-report", type: "custom", customType: "zgw.work_report", timestamp: at(200), data });
		t.reads.length = 0;
		const result = await t.router.request(request) as { decision: { id: string } };
		strictEqual(t.store.getDecision(old.id)?.supersededBy, result.decision.id);
		deepStrictEqual(unpaged(t.reads), []);
		ok(asked(t.reads) <= 8 * MIB, `read back to the command only (${asked(t.reads)} bytes)`);
	}) },
	{ name: "router-a-main-ledger-of-another-session-is-stale", run: async (m) => {
		for (const ledger of [null, { sessionPath: "/sessions/other-main.jsonl" }]) {
			await withRig(m, async (t) => {
				await t.ready();
				const { request } = mainReport(t);
				t.reads.length = 0;
				await rejects(t.router.request(request), (error: unknown) => (error as { code?: string }).code === "source_session_not_current", JSON.stringify(ledger));
				deepStrictEqual(t.reads, [], "a ledger answer reads no session");
			}, { mainLedger: async () => ledger as Awaited<ReturnType<NonNullable<WorkRouterOptions["mainLedger"]>>> });
		}
	} },
	{ name: "router-a-refused-cursor-read-is-not-taken-for-a-lost-cursor", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { entry, request } = t.report("corrupt");
		t.workEntries.push(entry);
		t.fault.since = new m.client.OmoCommandError("get_entries", "session_file_corrupt");
		t.reads.length = 0;
		await rejects(t.router.request(request), (error: unknown) => error === t.fault.since, "the report check passes the refusal on");
		await rejects(t.router.reconcile(t.work.id), (error: unknown) => error === t.fault.since, "evidence recovery passes the refusal on");
		deepStrictEqual(t.reads, [], "no read from the start or the end stands in for it");
		strictEqual(t.store.workEntryCursor(t.work.id), "seed");
	}) },
	// Bug 602 (exhaustive run): a page that says no more, or gives no next position, ends a read in either direction after one page.
	{ name: "a-page-with-no-more-or-no-next-position-ends-the-read", run: async (m) => {
		for (const tail of [{ hasMore: true }, { hasMore: false, nextSince: "e1", next_before: "e1" }]) {
			let calls = 0;
			const omo = { command: async <T>(): Promise<T> => ({ entries: [{ id: `e${++calls}`, type: "message" }], ...tail }) as T };
			let turns = 0;
			deepStrictEqual((await m.entries.readForward<Entry>(omo, "s", null, () => ++turns < 5))?.map((e) => e.id), ["e1"], JSON.stringify(tail));
			strictEqual(calls, 1, `forward ${JSON.stringify(tail)}`);
			calls = 0;
			turns = 0;
			strictEqual(await m.entries.readBackward<Entry>(omo, "s", () => false, () => ++turns < 5), "start", JSON.stringify(tail));
			strictEqual(calls, 1, `backward ${JSON.stringify(tail)}`);
		}
	} },
	{ name: "router-a-report-whose-entry-is-not-in-a-short-session-is-a-mismatch", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { request } = t.report("absent");
		await rejects(t.router.request(request), (error: unknown) => (error as { code?: string }).code === "report_entry_mismatch",
			"read to the first entry without it: a mismatch, not unread");
	}) },
	{ name: "router-a-main-report-needs-the-command-in-a-user-message-not-an-assistant-one", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { old, text, data, request } = mainReport(t);
		t.sessions.get("main")!.entries.push({ id: "echo", type: "message", timestamp: at(100), message: { role: "assistant", content: text } },
			{ id: "main-report", type: "custom", customType: "zgw.work_report", timestamp: at(200), data });
		await t.router.request(request).catch(() => undefined);
		strictEqual(t.store.getDecision(old.id)?.supersededBy, null, "main's own echo of the command does not stand in for the command");
	}) },
	{ name: "router-a-main-report-naming-an-unknown-command-is-refused-with-a-code", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const { data, request } = mainReport(t);
		const unknown = { ...data, command_id: crypto.randomUUID() };
		t.sessions.get("main")!.entries.push({ id: "main-report", type: "custom", customType: "zgw.work_report", timestamp: at(200), data: unknown });
		await rejects(t.router.request({ ...request, payload: { ...request.payload, report: unknown } }),
			(error: unknown) => typeof (error as { code?: unknown }).code === "string", "a refusal with a code, not a crash");
	}) },
	{ name: "router-a-main-report-is-read-from-the-ledger-when-one-is-attached", run: async (m) => {
		let path = "";
		await withRig(m, async (t) => {
			path = t.mainPath;
			await t.ready();
			const { old, text, data, request } = mainReport(t);
			const row = (entryId: string, fields: Partial<LedgerRow>): LedgerRow => ({ entryId, parentId: null, type: "message", ts: at(1), role: null, stopReason: null,
				customType: null, clientInputId: null, notificationId: null, text: null, data: null, ...fields });
			t.store.rebuildLedger("main", t.mainPath, "durable-main", [row("command", { role: "user", text: `note\n${text}` }),
				row("main-report", { type: "custom", customType: "zgw.work_report", data: JSON.stringify(data) })], "main-report");
			t.reads.length = 0;
			const result = await t.router.request(request) as { decision: { id: string } };
			strictEqual(t.store.getDecision(old.id)?.supersededBy, result.decision.id);
			deepStrictEqual(t.reads, [], "a ledger answer reads no session");
		}, { mainLedger: async () => ({ sessionPath: path }) as Awaited<ReturnType<NonNullable<WorkRouterOptions["mainLedger"]>>> });
	} },
	{ name: "bug714-a-history-read-names-the-last-pages-leaf-and-reads-an-entry-appended-during-the-walk-once", run: async (m) => {
		const all = filler("h", 60);
		const reads: Read[] = [];
		let grown = false;
		const omo = { command: async <T>(_type: string, params: Record<string, unknown> = {}): Promise<T> => {
			const page = answer(m, all, params, reads) as T;
			// The session grows while the walk is between its first and second page.
			if (!grown) { grown = true; all.push(...filler("late", 2, 60)); }
			return page;
		} };
		const read = await m.entries.readHistory<Entry>(omo, "s", null, () => true);
		deepStrictEqual(read!.entries.map((e) => e.id), all.map((e) => e.id), "every entry once, in append order");
		strictEqual(read!.entries.length, 62);
		strictEqual(read!.leafId, "late-1", "the leaf of the last page, not of the first");
		ok(reads.length > 1 && reads.every((r) => r.params.maxBytes === m.entries.PAGE_BYTES), "no unpaged read");
		deepStrictEqual(await m.entries.readHistory<Entry>(rpc(m, () => [], reads), "s", null, () => true), { entries: [], leafId: null });
		strictEqual(await m.entries.readHistory<Entry>(rpc(m, () => all, reads), "s", null, () => false), null, "a read that is not live reads nothing");
	} },
	{ name: "bug714-a-collaboration-call-check-reads-from-the-leaf-back-to-the-last-user-message-only", run: async (m) => {
		const chained = (prefix: string, count: number, root: string | null) =>
			filler(prefix, count).map((e, i) => ({ ...e, parentId: i === 0 ? root : `${prefix}-${i - 1}` }) as Entry);
		const user = (id: string, parentId: string): Entry => ({ id, type: "message", parentId, message: { role: "user", content: "go" } });
		const reads: Read[] = [];
		const lease = (all: readonly Entry[], live = () => true) => ({ sessionId: "s", current: live,
			rpc: (type: string, params: Record<string, unknown> = {}): Promise<unknown> => rpc(m, () => all, reads).command(type, params) });
		// 60 MiB of history, then a short turn: the newest page holds the whole stretch.
		const short: Entry[] = [...chained("h", 60, null), user("u1", "h-59"),
			{ id: "a1", type: "message", parentId: "u1", message: { role: "assistant", content: [] } },
			{ id: "t1", type: "message", parentId: "a1", message: { role: "toolResult" } }];
		const one = await m.collab.collaborationBranch(lease(short));
		strictEqual(one!.leafId, "t1");
		deepStrictEqual(["t1", "a1", "u1"].map((id) => one!.entries.has(id)), [true, true, true]);
		strictEqual(reads.length, 1, "one page from the end");
		ok(reads[0]!.params.tail !== undefined && reads[0]!.params.maxBytes !== undefined, "never an unpaged read");
		// A turn longer than one page: older pages are asked for until the user message, never the whole history.
		reads.length = 0;
		const long: Entry[] = [...chained("h", 50, null), user("u2", "h-49"), ...chained("w", 9, "u2")];
		const many = await m.collab.collaborationBranch(lease(long));
		strictEqual(many!.leafId, "w-8");
		deepStrictEqual([many!.entries.has("u2"), many!.entries.has("w-0"), many!.entries.has("h-0")], [true, true, false]);
		ok(reads.length > 1 && reads.reduce((sum, r) => sum + r.bytes, 0) < 16 * MIB, "pages from the end only");
		deepStrictEqual(reads.slice(1).map((r) => typeof r.params.before), reads.slice(1).map(() => "string"), "each older page ends before the page read last");
		// No user message on the branch: the walk ends at the first entry. A dead lease or a session with no leaf reads nothing useful.
		const rootless = await m.collab.collaborationBranch(lease(chained("r", 3, null)));
		deepStrictEqual([rootless!.leafId, rootless!.entries.size], ["r-2", 3]);
		// An entry without an id belongs to no branch, and a turn of long assistant messages is read back to its user message.
		const odd = await m.collab.collaborationBranch(lease([{ id: "r-0", type: "custom", parentId: null }, { type: "custom" } as unknown as Entry, { id: "r-1", type: "custom", parentId: "r-0" }]));
		deepStrictEqual([odd!.leafId, odd!.entries.size], ["r-1", 2]);
		const spoken: Entry[] = [...chained("h", 20, null), user("u3", "h-19"),
			...Array.from({ length: 9 }, (_, i): Entry => ({ id: `s-${i}`, type: "message", parentId: i === 0 ? "u3" : `s-${i - 1}`, message: { role: "assistant", content: FILL } }))];
		const told = await m.collab.collaborationBranch(lease(spoken));
		deepStrictEqual([told!.leafId, told!.entries.has("u3"), told!.entries.has("h-0")], ["s-8", true, false]);
		// A branch that ends at its own first entry, after the long history of another branch: the read stops there.
		reads.length = 0;
		const rooted = await m.collab.collaborationBranch(lease([...chained("h", 60, null), ...chained("n", 3, null)]));
		deepStrictEqual([rooted!.leafId, rooted!.entries.has("n-0"), rooted!.entries.has("h-0")], ["n-2", true, false]);
		ok(reads.length < 6, "no page of the other branch is asked for");
		strictEqual(await m.collab.collaborationBranch(lease(short, () => false)), null);
		strictEqual(await m.collab.collaborationBranch(lease([])), null);
	} },
];

type LedgerRow = Parameters<InstanceType<Modules["store"]["Store"]>["rebuildLedger"]>[3][number];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	entries: await import(join(src, "omo/session-entries.ts")),
	stall: await import(join(src, "housekeeping/reconcile/stall.ts")),
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	client: await import(join(src, "omo/client.ts")),
	collab: await import(join(src, "agent/collaboration-session.ts")),
});
