import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
}

type Line = { line: string; fields: Record<string, unknown> };

/** Real Store and WorkWatcher; only the two log dependencies are recording fakes. */
function withWatcher(m: Modules, run: (t: {
	lines: Line[];
	event(type: string, fields?: Record<string, unknown>): void;
	observations(): Record<string, unknown>[];
}) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compact-log-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
		sessionPath: "/sessions/log.jsonl", requestKey: "fixture-log", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
	store.setWorkCommandDelivery(command.id, "accepted");
	const lines: Line[] = [];
	const watcher = new m.watch.WorkWatcher(store, {
		requestStatus() {}, alerted() {}, changed() {},
		compactionLog: (line: string, fields: Record<string, unknown>) => { lines.push({ line, fields }); },
		// Stands in for hub.compactionFailureLog + sanitizeProviderError: only these fields leave, never raw text.
		describeCompactionFailure: (kind: string, failure: unknown) => {
			const f = typeof failure === "object" && failure !== null ? failure as Record<string, unknown> : {};
			return { failureKind: kind, provider: f.provider, model: f.model, error: "sanitized-error" };
		},
	}, m.watch.DEFAULT_WATCH, () => Date.parse(command.createdAt));
	try {
		watcher.resume();
		watcher.observe(work.id, { type: "agent_start" } as OmoEvent);
		run({
			lines,
			event: (type, fields = {}) => watcher.observe(work.id, { type, sessionId: "s", ...fields } as OmoEvent),
			observations: () => store.listWorkUpdates(work.id).map((u) => u.details as Record<string, unknown>)
				.filter((d) => d?.source === "compaction-watcher"),
		});
	} finally {
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const FAILED = { accepted: false, reason: "threshold", errorMessage: "PRIVATE_FIXTURE raw provider text",
	failure: { kind: "quota", provider: "prov", model: "mod", error: "PRIVATE_FIXTURE raw provider text" } };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "failed-blocking-compaction-logs-once-and-keeps-sanitized-error-and-model", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "r1", ...FAILED });
		t.event("compaction_end", { requestId: "r1", ...FAILED });
		strictEqual(t.lines.length, 1);
		const [first] = t.lines;
		strictEqual(first?.line, "compaction_failed");
		strictEqual(first?.fields.route, "threshold");
		strictEqual(first?.fields.failureKind, "quota");
		ok(typeof first?.fields.workId === "string" && first.fields.workId.length > 0);
		const failed = t.observations().filter((d) => d.failureKind === "quota");
		strictEqual(failed.length, 1);
		strictEqual(failed[0]?.error, "sanitized-error");
		strictEqual(failed[0]?.provider, "prov");
		strictEqual(failed[0]?.model, "mod");
		ok(!JSON.stringify([t.lines, t.observations()]).includes("PRIVATE_FIXTURE"));
	}) },
	{ name: "fallback-compaction-logs-one-fallback-line-and-is-not-a-failure", run: (m) => withWatcher(m, (t) => {
		const fallback = { kind: "timeout", provider: "prov", model: "mod", error: "PRIVATE_FIXTURE", requestSent: true, skippedRequest: false };
		t.event("compaction_end", { requestId: "f1", reason: "overflow", result: {}, fallback });
		t.event("compaction_end", { requestId: "f1", reason: "overflow", result: {}, fallback });
		strictEqual(t.lines.length, 1);
		strictEqual(t.lines[0]?.line, "compaction_fallback");
		strictEqual(t.lines[0]?.fields.route, "overflow");
		strictEqual(t.lines[0]?.fields.failureKind, "timeout");
		deepStrictEqual(t.observations(), []);
	}) },
	{ name: "success-speculative-idle-and-aborted-compactions-log-nothing", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "s1", accepted: true, reason: "threshold", result: { summary: "ok" } });
		t.event("compaction_end", { requestId: "s2", ...FAILED, reason: "speculative" });
		t.event("compaction_end", { requestId: "s3", ...FAILED, reason: "idle" });
		t.event("compaction_end", { requestId: "s4", ...FAILED, blocking: false });
		t.event("compaction_end", { requestId: "s5", aborted: true, reason: "threshold" });
		deepStrictEqual(t.lines, []);
		deepStrictEqual(t.observations(), []);
	}) },
	{ name: "route-is-sanitized-and-non-string-described-fields-are-not-stored", run: (m) => withWatcher(m, (t) => {
		t.event("compaction_end", { requestId: "p1", ...FAILED, reason: "Bad Reason ~/x" });
		t.event("compaction_end", { requestId: "p2", ...FAILED, reason: undefined, failure: { kind: "quota", provider: { raw: 1 }, model: 7 } });
		strictEqual(t.lines.length, 2);
		strictEqual(t.lines[0]?.fields.route, "unknown");
		strictEqual(t.lines[1]?.fields.route, "unknown");
		const second = t.observations().filter((d) => d.requestId === "p2")[0];
		ok(second && !("provider" in second) && !("model" in second));
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-watch.ts", anchor: "this.pendingCompaction = { line: \"compaction_failed\"", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "this.pendingCompaction = { line: \"compaction_fallback\"", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "private emitCompaction(", lines: 12 },
	{ file: "src/work-watch.ts", anchor: "const COMPACTION_ROUTE =", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")),
});
