import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import * as storeModule from "../../src/store.ts";
import { Store } from "../../src/store.ts";
import { GUARDS } from "./pending-main-users.guards.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(storeModule));

/** Shape of the production main conversation in bug 99: about 51k events, 1.3k user messages, all but 3 dispatched. */
function largeConversation(): { dir: string; pending: number[] } {
	const dir = mkdtempSync(join(tmpdir(), "zgw-pending-large-"));
	dirs.push(dir);
	new Store(dir).close();
	const db = new Database(join(dir, "gateway.sqlite"));
	const insert = db.query<{ seq: number }, [string, string, string]>("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, '2026-10-18T00:00:00.000Z') RETURNING seq");
	const filler = JSON.stringify({ text: "x".repeat(400), tool: "bash", args: { command: "y".repeat(200) } });
	const pending: number[] = [];
	db.transaction(() => {
		for (let user = 0; user < 1_300; user++) {
			const seq = insert.get("main", "message.user", JSON.stringify({ text: `message ${user}`, src: { channel: "web" } }))!.seq;
			insert.get("main", "main.user.pending", JSON.stringify({ message_seq: seq }));
			if (user < 1_297) insert.get("main", "main.user.dispatched", JSON.stringify({ message_seq: seq, input_seq: user }));
			else pending.push(seq);
			for (let i = 0; i < 36; i++) insert.get("main", i % 2 ? "tool.end" : "message.delta", filler);
		}
	})();
	db.close();
	return { dir, pending };
}

test("bug 99: pendingMainUsers on a 50k-event conversation stays far below the event-loop stall it used to cause", () => {
	const { dir, pending } = largeConversation();
	const store = new Store(dir);
	try {
		expect(store.pendingMainUsers("main").map((event) => event.seq)).toEqual(pending);
		const started = performance.now();
		for (let i = 0; i < 3; i++) store.pendingMainUsers("main");
		expect((performance.now() - started) / 3).toBeLessThan(500);
	} finally {
		store.close();
	}
}, 30_000);
