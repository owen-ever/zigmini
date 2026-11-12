import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./attachment-store.guards.ts";
import { strict as assert } from "node:assert";
import { Database } from "bun:sqlite";
import { scope, world } from "../fixtures/attachments/store/world.ts";

for (const guard of GUARDS) {
	test(guard.name, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
}

test("every SQLite admission statement rolls back message grants submission and pending", async () => {
	const w = world(await load(join(import.meta.dir, "../../src")));
	try {
		const request = w.input([w.ready()]);
		const attachment = request.admission.attachments[0];
		assert(attachment);
		for (const [table, condition] of [
			["events", "NEW.type='message.user'"], ["events", "NEW.type='main.user.pending'"],
			["attachment_grants", "1"], ["attachment_submissions", "1"],
		]) {
			w.db.exec(`CREATE TRIGGER fault BEFORE INSERT ON ${table} WHEN ${condition} BEGIN SELECT RAISE(ABORT,'injected_fault'); END`);
			assert.throws(() => w.admit(request), /injected_fault/);
			assert.equal(w.counts().events, 0);
			assert.equal(w.counts().attachment_grants, 0);
			assert.equal(w.counts().attachment_submissions, 0);
			assert.equal(w.store.attachments.status(scope, attachment.attachmentId, w.gate).state, "ready");
			w.db.exec("DROP TRIGGER fault");
		}
		console.log("ROLLBACK_ROWS", JSON.stringify(w.counts()));
		assert.equal(w.admit(request).attachments.length, 1);
	} finally { w.close(); }
});

function writer(root: string, mode: string, request: unknown) {
	const child = Bun.spawn([process.execPath, join(import.meta.dir, "../fixtures/attachments/store/writer.ts"), root, mode, JSON.stringify(request)],
		{ stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const lines: string[] = [];
	const waiters = new Set<() => void>();
	const reader = child.stdout.getReader();
	const errors = new Response(child.stderr).text();
	let ended = false;
	void child.exited.then(() => { ended = true; for (const notify of waiters) notify(); });
	const reading = (async () => {
		let buffer = "";
		try {
			for (;;) {
				const part = await reader.read();
				if (part.done) break;
				buffer += new TextDecoder().decode(part.value);
				const split = buffer.split("\n");
				buffer = split.pop() ?? "";
				for (const line of split) { lines.push(line); for (const notify of waiters) notify(); }
			}
		} finally { reader.releaseLock(); }
	})();
	async function line(prefix: string): Promise<string> {
		const found = lines.find(line => line.startsWith(prefix));
		if (found) return found;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => { waiters.delete(notify); reject(new Error(`writer_signal_timeout:${prefix}`)); }, 5000);
			function notify() {
				const found = lines.find(line => line.startsWith(prefix));
				if (found) { clearTimeout(timer); waiters.delete(notify); resolve(found); }
				else if (ended) {
					clearTimeout(timer); waiters.delete(notify);
					void errors.then(stderr => reject(new Error(`writer_exited_before:${prefix}:${stderr}`)));
				}
			}
			waiters.add(notify);
			notify();
		});
	}
	return { child, line, go() { child.stdin.write("go\n"); child.stdin.flush(); },
		async stop() { child.stdin.end(); child.kill(); await child.exited; await reading; },
		async result() {
			const exit = await child.exited;
			await reading;
			const error = await errors;
			assert.equal(exit, 0, error);
			const receipt = await line("RECEIPT ");
			return JSON.parse(receipt.slice("RECEIPT ".length));
		} };
}

test("independent Store writers serialize the same submission behind a subscribed barrier", async () => {
	const w = world(await load(join(import.meta.dir, "../../src")));
	const request = w.input([w.ready()]);
	const first = writer(w.root, "locked", request), second = writer(w.root, "retry", request);
	try {
		await Promise.all([first.line("READY"), second.line("READY")]);
		first.go();
		await first.line("LOCKED");
		second.go();
		await second.line("ATTEMPT");
		first.go();
		const [a, b] = await Promise.all([first.result(), second.result()]);
		assert.deepEqual(a, b);
		assert.equal(w.counts().attachment_grants, 1);
		assert.equal(w.counts().attachment_submissions, 1);
		assert.equal(w.store.pendingMainUsers("main").length, 1);
		console.log("WRITER_BARRIER_ROWS", JSON.stringify(w.counts()));
	} finally { await first.stop(); await second.stop(); w.close(); }
}, 15_000);

test("Q11 process death before commit rolls back and after commit reopen retains receipt", async () => {
	const m = await load(join(import.meta.dir, "../../src")), w = world(m);
	const request = w.input([w.ready()]);
	const child = writer(w.root, "crash", request);
	try {
		await child.line("READY");
		child.go();
		await child.line("UNCOMMITTED");
		child.go();
		await child.child.exited;
		assert.equal(w.counts().events, 0);
		assert.equal(w.counts().attachment_grants, 0);
		assert.equal(w.counts().attachment_submissions, 0);
		const receipt = w.admit(request);
		w.store.close();
		const reopened = world(m, w.root);
		try {
			assert.deepEqual(reopened.admit(request), receipt);
			assert.equal(reopened.counts().attachment_grants, 1);
			console.log("Q11_REOPEN_ROWS", JSON.stringify(reopened.counts()));
		} finally { reopened.close(); }
	} finally { await child.stop(); w.close(); }
}, 15_000);

test("additive migration preserves existing events and rolls back failed attachment DDL", async () => {
	const m = await load(join(import.meta.dir, "../../src")), w = world(m);
	try {
		w.store.appendEvent("main", "fixture.before", { value: 7 });
		w.store.close();
		const db = new Database(join(w.root, "data/gateway.sqlite"));
		db.exec(`DROP TRIGGER attachment_immutable_scope; DROP TRIGGER attachment_immutable_original;
			DROP TABLE attachment_read_leases; DROP TABLE attachment_tombstones; DROP TABLE attachment_submissions;
			DROP TABLE attachment_grants; DROP TABLE attachment_operations; DROP TABLE attachments;
			CREATE TABLE attachments(id TEXT PRIMARY KEY);`);
		db.close();
		assert.throws(() => new m.Store(join(w.root, "data")), /no such column/);
		const check = new Database(join(w.root, "data/gateway.sqlite"));
		assert.equal(check.query("SELECT name FROM sqlite_master WHERE name='attachment_operations'").get(), null);
		assert.equal(check.query<{ n: number }, []>("SELECT count(*) n FROM events WHERE type='fixture.before'").get()?.n, 1);
		check.exec("DROP TABLE attachments");
		check.close();
		const reopened = world(m, w.root);
		try { assert.equal(reopened.store.recentEvents("main")[0]?.type, "fixture.before"); }
		finally { reopened.close(); }
	} finally { w.close(); }
});

test("explicit preparation encoding survives closed Store and recovered job generation", async () => {
	const m = await load(join(import.meta.dir, "../../src")), w = world(m);
	try {
		const a = w.ready();
		const preparing = w.store.attachments.prepare(scope, a.attachmentId, {
			expectedRevision: a.expectedRevision, operationId: crypto.randomUUID(), jobGeneration: crypto.randomUUID(), encoding: "cp949",
		}, w.gate);
		w.store.close();
		const reopened = world(m, w.root);
		try {
			const recovered = reopened.store.attachments.recover(a.attachmentId, preparing.revision, crypto.randomUUID(), reopened.gate);
			const work = reopened.store.attachments.preparationWork(a.attachmentId,
				{ expectedRevision: recovered.revision, jobGeneration: recovered.jobGeneration });
			assert.equal(work.encoding, "cp949");
			assert.equal(work.originalSha256, a.originalSha256);
			assert.equal(work.preparationRevision, preparing.preparationRevision);
			assert.equal(JSON.stringify(work).includes("private-fixture-location"), false);
		} finally { reopened.close(); }
	} finally { w.close(); }
});
