import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { join, resolve } from "node:path";
import { load } from "../../../../../test/unit/attachment-store.guards.ts";
import { world } from "../../../../../test/fixtures/attachments/store/world.ts";

test("P6 held SQLite writer terminates with busy error and exact retry commits once", async () => {
	const root = resolve(import.meta.dir, "../../../../..");
	const w = world(await load(join(root, "src")));
	const request = w.input([w.ready("independent contention fixture")]);
	const child = Bun.spawn([process.execPath, join(root, "test/fixtures/attachments/store/writer.ts"), w.root, "retry", JSON.stringify(request)],
		{ stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const stderr = new Response(child.stderr).text();
	const reader = child.stdout.getReader();
	let pending = "";
	let watchdogKilled = false;
	const watchdog = setTimeout(() => { watchdogKilled = true; child.kill("SIGKILL"); }, 12_000);
	async function line(prefix: string) {
		for (;;) {
			const newline = pending.indexOf("\n");
			if (newline >= 0) {
				const next = pending.slice(0, newline);
				pending = pending.slice(newline + 1);
				if (next.startsWith(prefix)) return;
				continue;
			}
			const part = await reader.read();
			assert.equal(part.done, false, `writer ended before ${prefix}`);
			pending += new TextDecoder().decode(part.value);
		}
	}
	try {
		// Given: the real worker has opened its isolated Store and waits on stdin.
		await line("READY");
		w.db.exec("BEGIN IMMEDIATE");
		// When: the worker attempts admission while this connection retains the lock.
		const attempted = line("ATTEMPT");
		child.stdin.write("go\n");
		child.stdin.flush();
		await attempted;
		const exit = await child.exited;
		const error = await stderr;
		// Then: SQLite's bounded busy path, not the watchdog, rejects without partial rows.
		assert.equal(watchdogKilled, false);
		assert.equal(exit, 1);
		assert.match(error, /database is locked/);
		assert.deepEqual(w.counts(), { attachments: 1, attachment_grants: 0, attachment_submissions: 0, events: 0 });
		w.db.exec("ROLLBACK");
		const accepted = w.admit(request);
		assert.deepEqual(w.admit(request), accepted);
		assert.deepEqual(w.counts(), { attachments: 1, attachment_grants: 1, attachment_submissions: 1, events: 2 });
		console.log("P6_CONTENTION", JSON.stringify({ childPid: child.pid, childExit: exit, childSignal: child.signalCode,
			readyObserved: true, attemptObserved: true, watchdogKilled, sqliteBusyObserved: true, retryCounts: w.counts() }));
		console.log("P6_CHILD_STDERR", JSON.stringify(error.replaceAll(process.env.HOME ?? "\0", "~")));
	} finally {
		clearTimeout(watchdog);
		child.stdin.end();
		child.kill();
		await child.exited;
		reader.releaseLock();
		if (w.db.inTransaction) w.db.exec("ROLLBACK");
		w.close();
	}
}, 15_000);
