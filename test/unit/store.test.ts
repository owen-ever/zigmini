import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { Store } from "../../src/store.ts";
import { STORE_GUARDS, load as loadPersonaGuards } from "./persona-store-columns.guards.ts";

for (const guard of STORE_GUARDS) test(`persona store guard: ${guard.name}`, async () =>
	guard.run(await loadPersonaGuards(join(import.meta.dir, "../../src"))));

const dirs: string[] = [];
function tempDir(): string {
	const d = mkdtempSync(join(tmpdir(), "zgw-store-"));
	dirs.push(d);
	return d;
}
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Store", () => {
	test("conversations persist their omo thread id", () => {
		const dir = tempDir();
		const store = new Store(dir);
		store.createConversation("main", "main");
		store.setThread("main", "thread-1");
		store.close();
		const reopened = new Store(dir);
		expect(reopened.getConversation("main")?.threadId).toBe("thread-1");
		reopened.close();
	});

	test("events are returned in order per conversation", () => {
		const store = new Store(tempDir());
		store.createConversation("main", "main");
		store.appendEvent("main", "message.user", { text: "a" });
		store.appendEvent("other", "message.user", { text: "x" });
		store.appendEvent("main", "message.final", { text: "b" });
		expect(store.recentEvents("main").map((e) => e.type)).toEqual(["message.user", "message.final"]);
		store.close();
	});

	test("snapshotTo produces a consistent copy while open", () => {
		const dir = tempDir();
		const store = new Store(dir);
		store.createConversation("main", "main");
		for (let i = 0; i < 50; i++) store.appendEvent("main", "message.user", { i });
		const snap = join(dir, "snapshot.sqlite");
		store.snapshotTo(snap);
		const copy = new Database(snap, { readonly: true });
		const row = copy.query<{ n: number }, []>("SELECT count(*) AS n FROM events").get();
		const check = copy.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get();
		copy.close();
		store.close();
		expect(row?.n).toBe(50);
		expect(check?.integrity_check).toBe("ok");
	});
});
