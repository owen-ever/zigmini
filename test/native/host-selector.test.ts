import { afterAll, beforeAll, test } from "bun:test";
import { strict as assert } from "node:assert";
import { linkSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { barrier, build, cleanup, command, fixture, invoke, listed, listRequest } from "../fixtures/attachments/host-selector/harness.ts";

beforeAll(build, 120_000);
afterAll(cleanup);
const request = (name: string, identity: unknown, segments: string[] = []) => ({
	version: 1, requestId: crypto.randomUUID(), operation: "selector.snapshot", root: "downloads", segments: [...segments, name], expectedIdentity: identity,
});

for (const attack of ["leaf", "ancestor", "replacement", "hardlink", "fifo"] as const) {
	test(`surveillance real subscribed open boundary refuses ${attack} with zero outside bytes`, async () => {
		// Given: real entries and an outside sentinel which must never enter stdout.
		const w = fixture(); const dir = join(w.home, "Downloads", "sub"); mkdirSync(dir);
		const leaf = join(dir, "a.txt"); writeFileSync(leaf, "original");
		const outside = join(w.computer, "outside"); mkdirSync(outside);
		writeFileSync(join(outside, "a.txt"), "OUTSIDE_SENTINEL");
		const row = (await listed(w, ["sub"])).entries[0]; assert(row);
		const stage = attack === "ancestor" ? "component.before:0" : "leaf.before";
		const sync = await barrier(w, stage, async () => {
			if (attack === "ancestor") { renameSync(dir, `${dir}-old`); symlinkSync(outside, dir); return; }
			renameSync(leaf, `${leaf}-old`);
			switch (attack) {
				case "leaf": symlinkSync(join(outside, "a.txt"), leaf); break;
				case "replacement": writeFileSync(leaf, "OUTSIDE_SENTINEL"); break;
				case "hardlink": linkSync(join(outside, "a.txt"), leaf); break;
				case "fifo": assert.equal((await command(["mkfifo", leaf])).exit, 0); break;
			}
		});
		// When: mutate exactly before the actual descriptor open.
		try {
			const result = await invoke(w, request("a.txt", row.identity, ["sub"]), sync.env);
			// Then
			assert.notEqual(result.exit, 0);
			assert(!result.stdout.includes("T1VUU0lERV9TRU5USU5FTA=="));
			const frames = result.stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
			assert(frames.every(f => f.type !== "chunk"));
			assert.equal(frames.at(-1)?.type, "error");
		} finally { await sync.close(); }
	}, 20_000);
}
test("surveillance same descriptor mutation after first chunk refuses successful completion", async () => {
	const w = fixture(); const path = w.file("a.txt", "a".repeat(150_000)); const row = (await listed(w)).entries[0];
	const sync = await barrier(w, "copy.chunk:0", () => writeFileSync(path, "b".repeat(150_000)));
	try {
		const result = await invoke(w, request("a.txt", row.identity), sync.env);
		assert.notEqual(result.exit, 0); assert(!result.stdout.includes("snapshot.complete"));
		assert.equal(JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}").code, "file_changed");
	} finally { await sync.close(); }
}, 20_000);
test("listing disables unsupported empty oversized links and FIFO without opening them", async () => {
	const w = fixture(); const original = w.file("good.txt"); w.file("bad.bin"); w.file("empty.txt", "");
	w.file("large.txt", Buffer.alloc(10 * 1024 * 1024 + 1)); symlinkSync(original, join(w.home, "Downloads", "link.txt"));
	linkSync(original, join(w.home, "Downloads", "hard.txt"));
	assert.equal((await command(["mkfifo", join(w.home, "Downloads", "fifo.txt")])).exit, 0);
	const page = await listed(w);
	assert.equal(page.entries.length, 7);
	assert(page.entries.every((e: { selectable: boolean; reason: string }) => !e.selectable && e.reason));
}, 20_000);
test("native accepts exact 10MiB and returns verified same descriptor digest", async () => {
	const w = fixture(); w.file("max.txt", Buffer.alloc(10 * 1024 * 1024, 97));
	const row = (await listed(w)).entries[0];
	const result = await invoke(w, request("max.txt", row.identity));
	assert.equal(result.exit, 0, result.stderr);
	const frames = result.stdout.trim().split("\n").map(line => JSON.parse(line));
	const bytes = Buffer.concat(frames.filter(f => f.type === "chunk").map(f => Buffer.from(f.base64, "base64")));
	assert.equal(bytes.length, 10 * 1024 * 1024);
	assert.equal(frames.at(-1).sha256, new Bun.CryptoHasher("sha256").update(bytes).digest("hex"));
	assert.deepEqual(frames.at(-1).before, frames.at(-1).after);
}, 20_000);
test("selector CLI refuses document operations and path injection before dispatch", async () => {
	const w = fixture();
	for (const bad of [{ ...listRequest(), segments: [".."] },
		{ version: 1, requestId: crypto.randomUUID(), operation: "document.inspect", originalBase64: "JVBERi0=", options: { format: "pdf" } }]) {
		const result = await invoke(w, bad);
		assert.notEqual(result.exit, 0); assert.equal(result.stdout, "");
	}
});
test("surveillance leaf nofollow refuses a symlink even with matching target identity", async () => {
	const w = fixture(); const path = w.file("target.txt"); const row = (await listed(w)).entries[0];
	symlinkSync(path, join(w.home, "Downloads", "link.txt"));
	const result = await invoke(w, request("link.txt", row.identity));
	assert.notEqual(result.exit, 0);
	assert(!result.stdout.includes('"type":"chunk"'));
});
test("surveillance ancestor nofollow refuses a swapped alias to the same listed inode", async () => {
	const w = fixture(); const dir = join(w.home, "Downloads", "sub"); mkdirSync(dir);
	writeFileSync(join(dir, "a.txt"), "original");
	const row = (await listed(w, ["sub"])).entries[0];
	const sync = await barrier(w, "component.before:0", () => {
		renameSync(dir, `${dir}-old`); symlinkSync(`${dir}-old`, dir);
	});
	try {
		const result = await invoke(w, request("a.txt", row.identity, ["sub"]), sync.env);
		assert.notEqual(result.exit, 0); assert(!result.stdout.includes('"type":"chunk"'));
	} finally { await sync.close(); }
});
test("ancestor swap after the directory descriptor is held reads only the held directory", async () => {
	const w = fixture(); const dir = join(w.home, "Downloads", "sub"); mkdirSync(dir);
	writeFileSync(join(dir, "a.txt"), "original");
	const outside = join(w.computer, "outside"); mkdirSync(outside);
	writeFileSync(join(outside, "a.txt"), "OUTSIDE_SENTINEL");
	const row = (await listed(w, ["sub"])).entries[0]; assert(row);
	const sync = await barrier(w, "leaf.before", () => { renameSync(dir, `${dir}-old`); symlinkSync(outside, dir); });
	try {
		const result = await invoke(w, request("a.txt", row.identity, ["sub"]), sync.env);
		assert.equal(result.exit, 0, result.stderr);
		const frames = result.stdout.trim().split("\n").map(line => JSON.parse(line));
		const bytes = Buffer.concat(frames.filter(f => f.type === "chunk").map(f => Buffer.from(f.base64, "base64")));
		assert.equal(bytes.toString(), "original");
	} finally { await sync.close(); }
}, 20_000);
test("surveillance source growth at copy boundary reports file_changed without a chunk", async () => {
	const w = fixture(); const path = w.file("a.txt", "short"); const row = (await listed(w)).entries[0];
	const sync = await barrier(w, "copy.before", () => writeFileSync(path, "expanded-source"));
	try {
		const result = await invoke(w, request("a.txt", row.identity), sync.env);
		assert.notEqual(result.exit, 0); assert(!result.stdout.includes('"type":"chunk"'));
		assert.equal(JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}").code, "file_changed");
	} finally { await sync.close(); }
});
