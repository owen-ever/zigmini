import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as StoreModule from "../../src/store.ts";
import type * as DetailModule from "../../src/work-detail.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// GET /api/works/<id>: the parts of one work that the work board does not show.
export interface Modules {
	readonly store: typeof StoreModule;
	readonly detail: typeof DetailModule;
}

const CREATED = "2026-12-29T08:00:00.000Z";
const WORK = { id: "work-1", createdAt: CREATED, statusReason: "Unit tests\n  pass", sessionPath: "/sessions/work-1.jsonl" } as StoreModule.WorkItem;

function fakeStore(work: StoreModule.WorkItem, summaries: readonly string[]): DetailModule.WorkDetailDeps["store"] {
	return {
		getWork: (id) => id === work.id ? work : null,
		newestWorkReports: () => summaries.map((summary, index) => ({ kind: "progress", summary, receivedAt: `2026-12-29T09:0${index}:00.000Z` }) as StoreModule.WorkUpdate),
	};
}

async function ask(m: Modules, path: string, deps: DetailModule.WorkDetailDeps, method = "GET") {
	const url = new URL(path, "http://localhost");
	const response = m.detail.handleWorkDetail(new Request(url, { method }), url, deps);
	return response === null ? null : { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() as any };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the answer has the start, the last activity, the reason and the reports", run: async (m) => {
		const paths: string[] = [];
		const deps = { store: fakeStore(WORK, ["Unit tests\n  pass"]), lastActivityAt: (path: string) => { paths.push(path); return Date.parse("2026-12-29T09:30:00Z"); } };
		deepStrictEqual(await ask(m, "/api/works/work-1", deps), { status: 200, cache: "no-store", body: {
			id: "work-1", createdAt: CREATED, lastActivityAt: "2026-12-29T09:30:00.000Z", reason: "Unit tests\n  pass",
			activity: [{ at: "2026-12-29T09:00:00.000Z", kind: "progress", summary: "Unit tests pass" }],
		} });
		deepStrictEqual(paths, ["/sessions/work-1.jsonl"]);
		const silent = await ask(m, "/api/works/work-1", { store: fakeStore({ ...WORK, statusReason: null }, []), lastActivityAt: () => null });
		deepStrictEqual(silent?.body, { id: "work-1", createdAt: CREATED, lastActivityAt: null, reason: null, activity: [] });
	} },
	{ name: "the reason is what the work reported, whole, and never a mark the gateway keeps for itself", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-reason-"));
		const store = new m.store.Store(dir);
		try {
			const { work, command } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: "/sessions/w.jsonl", requestKey: "w", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
			const reason = async () => (await ask(m, `/api/works/${work.id}`, { store, lastActivityAt: () => null }))!.body.reason;
			strictEqual(await reason(), null, "nothing was reported yet");
			const words = `Waits for the build\n${"and its tests ".repeat(40)}`;
			store.recordWorkUpdate(work.id, { sourceKey: "a", kind: "progress", commandSeq: command.seq, summary: "The first step is done", details: {} });
			store.recordWorkUpdate(work.id, { sourceKey: "b", kind: "waiting", commandSeq: command.seq, summary: words, details: {} });
			strictEqual(await reason(), words);
			// The store writes a mark only where the status changes, so each mark has another status than the one before it.
			for (const [status, mark] of [["running", "streaming_state"], ["unknown", "runtime_not_running"], ["running", "session_waiting"], ["unknown", "ack_timeout"], ["running", "agent_start"], ["unknown", "interrupt_unconfirmed"]] as const) {
				store.observeWork(work.id, status, mark);
				strictEqual(store.getWork(work.id)?.statusReason, mark, "the store keeps the mark");
				strictEqual(await reason(), null, mark);
			}
			store.recordWorkUpdate(work.id, { sourceKey: "c", kind: "progress", commandSeq: command.seq, summary: "The build is done", details: {} });
			strictEqual(await reason(), "The build is done");
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a summary is one line of at most 300 characters, cut between characters", run: async (m) => {
		const { body } = (await ask(m, "/api/works/work-1", { store: fakeStore(WORK, ["a".repeat(300), "b".repeat(301), "\u{1F600}".repeat(301), "  c\r\n\td  "]), lastActivityAt: () => null }))!;
		deepStrictEqual(body.activity.map((entry: { summary: string }) => entry.summary), ["a".repeat(300), `${"b".repeat(299)}…`, `${"\u{1F600}".repeat(299)}…`, "c d"]);
	} },
	{ name: "only the path of the work itself is answered, only for GET, and an unknown work is not found", run: async (m) => {
		const deps = { store: fakeStore(WORK, []), lastActivityAt: () => null };
		for (const path of ["/api/works", "/api/works/", "/api/works/work-1/", "/api/works/work-1/chat", "/api/works/work-1/messages", "/api/works/work-1/stop", "/x/api/works/work-1"])
			strictEqual(await ask(m, path, deps), null, path);
		strictEqual(await ask(m, "/api/works/work-1/messages", deps, "POST"), null, "a write below the work is another route's");
		deepStrictEqual(await ask(m, "/api/works/other", deps), { status: 404, cache: "no-store", body: { error: "work_not_found" } });
		deepStrictEqual(await ask(m, "/api/works/work-1", deps, "DELETE"), { status: 405, cache: "no-store", body: { error: "method_not_allowed" } });
	} },
	{ name: "the activity is the ten newest reports the work wrote, newest first", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-detail-"));
		const store = new m.store.Store(dir);
		try {
			const { work, command } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: "/sessions/w.jsonl", requestKey: "w", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
			const report = (kind: StoreModule.WorkUpdateKind, summary: string) => store.recordWorkUpdate(work.id, { sourceKey: summary, kind, commandSeq: command.seq, summary, details: {} });
			for (let number = 1; number <= 11; number++) report("progress", `step ${number}`);
			report("observation", "runtime_not_running");
			store.recordWatchAlert(work.id, { sourceKey: "alert", commandSeq: command.seq, summary: "The work is quiet", details: { source: "watcher" } });
			report("waiting", "waits for the build");
			const { body } = (await ask(m, `/api/works/${work.id}`, { store, lastActivityAt: () => null }))!;
			deepStrictEqual(body.activity.map((entry: { kind: string; summary: string }) => [entry.kind, entry.summary]),
				[["waiting", "waits for the build"], ...Array.from({ length: 9 }, (_, index) => ["progress", `step ${11 - index}`])]);
			strictEqual(body.activity[0].at, store.latestWorkReport(work.id)?.receivedAt);
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-detail.ts", anchor: "const REPORTS_SHOWN", lines: 2 },
	{ file: "src/work-detail.ts", anchor: "function oneLine(" },
	{ file: "src/work-detail.ts", anchor: "export function handleWorkDetail(" },
	{ file: "src/store.ts", anchor: "newestWorkReports(workId: string, limit: number)" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), detail: await import(join(src, "work-detail.ts")),
});
