import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { DEFAULT_WATCH, WorkWatcher } from "../../src/work-watch.ts";
import { GUARDS, load } from "./work-watch-compaction-log.guards.ts";

// Mutation sentinels: the same guards the mutation runner applies to code mutants of src/work-watch.ts.
for (const guard of GUARDS) test(`compaction log guard: ${guard.name}`, async () =>
	guard.run(await load(join(import.meta.dir, "../../src"))));

function watcherWith(hooks: Record<string, unknown>) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compact-log-plain-"));
	const store = new Store(dir);
	store.createConversation("main", "main");
	const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
		sessionPath: "/sessions/plain.jsonl", requestKey: "fixture-plain", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
	store.setWorkCommandDelivery(command.id, "accepted");
	const watcher = new WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {}, ...hooks }, DEFAULT_WATCH, () => Date.parse(command.createdAt));
	watcher.resume();
	return { watcher, store, workId: work.id, done: () => { watcher.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("a failed compaction without the log dependencies still records the observation and never throws", () => {
	const t = watcherWith({});
	try {
		t.watcher.observe(t.workId, { type: "compaction_end", sessionId: "s", requestId: "n1", accepted: false, failure: { kind: "quota" } } as OmoEvent);
		const details = t.store["listWorkUpdates"](t.workId).map((u) => u.details as Record<string, unknown>).filter((d) => d?.source === "compaction-watcher");
		expect(details.map((d) => d.failureKind)).toEqual(["quota"]);
	} finally { t.done(); }
});

test("a throwing log dependency does not stop the compaction observation", () => {
	const t = watcherWith({ compactionLog() { throw new Error("log down"); } , describeCompactionFailure: () => ({}) });
	try {
		t.watcher.observe(t.workId, { type: "compaction_end", sessionId: "s", requestId: "n2", accepted: false, failure: { kind: "quota" } } as OmoEvent);
		const details = t.store["listWorkUpdates"](t.workId).map((u) => u.details as Record<string, unknown>).filter((d) => d?.source === "compaction-watcher");
		expect(details.map((d) => d.failureKind)).toEqual(["quota"]);
	} finally { t.done(); }
});
