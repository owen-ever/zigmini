// Independent verifier probe for plan item 3. Scratch evidence, not a product test.
import { afterAll, beforeAll, test } from "bun:test";
import { strict as assert } from "node:assert";
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HostPicker, NativeSelector } from "../../../../../src/attachments/host-selector.ts";
import type { PickerScope } from "../../../../../src/attachments/host-selector.ts";
import { barrier, build, cleanup, command, fixture, invoke, listed, listRequest } from "../../../../../test/fixtures/attachments/host-selector/harness.ts";

beforeAll(build, 120_000);
afterAll(cleanup);

type W = ReturnType<typeof fixture>;
const SENTINEL_B64 = Buffer.from("OUTSIDE_SENTINEL").toString("base64");
const snap = (segments: string[], identity: unknown) => ({
	version: 1, requestId: crypto.randomUUID(), operation: "selector.snapshot", root: "downloads", segments, expectedIdentity: identity,
});
const frames = (stdout: string) => stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
function refused(result: { exit: number; stdout: string }) {
	assert.notEqual(result.exit, 0);
	assert(!result.stdout.includes(SENTINEL_B64));
	assert(!result.stdout.includes('"type":"chunk"'));
	assert(!result.stdout.includes("snapshot.complete"));
}
function outsideFile(w: W, name: string) {
	const outside = join(w.computer, "outside"); mkdirSync(outside, { recursive: true });
	writeFileSync(join(outside, name), "OUTSIDE_SENTINEL");
	return outside;
}
const scope: PickerScope = { ownerPrincipal: "probe", principalRevision: 1, draftId: "20000000-0000-4000-8000-000000000002", convId: "c",
	convEpoch: 1, recipient: { kind: "main", id: "m", epoch: 1 }, generation: "g" };
const code = (value: string) => (e: unknown) => e instanceof Error && "code" in e && e.code === value;
async function picker(w: W) {
	return new HostPicker({ native: new NativeSelector(await build(), w.env), runtimeHome: w.runtime, generation: "g", current: () => true });
}

test("negative control: barrier close fails when the subscribed stage never fires", async () => {
	const w = fixture(); w.file("a.txt");
	const sync = await barrier(w, "leaf.before", () => undefined);
	const result = await invoke(w, listRequest(), sync.env);
	assert.equal(result.exit, 0);
	await assert.rejects(sync.close());
}, 20_000);

test("hardlink: listing disables, forged identity and open-boundary link both refuse", async () => {
	const w = fixture(); const path = w.file("h.txt", "inside");
	const row = (await listed(w)).entries[0];
	const sync = await barrier(w, "leaf.before", () => linkSync(path, join(w.home, "alias-h.txt")));
	try { refused(await invoke(w, snap(["h.txt"], row.identity), sync.env)); } finally { await sync.close(); }
	const now = statSync(path);
	assert.equal(now.nlink, 2);
	const forged = { ...row.identity, nlink: 2, ctimeNs: String(now.ctimeMs * 1e6 | 0) };
	refused(await invoke(w, snap(["h.txt"], forged)));
	const page = await listed(w);
	assert.equal(page.entries[0].selectable, false); assert.equal(page.entries[0].reason, "hardlink");
}, 20_000);

test("hardlink swap through picker fails file_changed and retains nothing", async () => {
	const w = fixture(); const path = w.file("h.txt", "inside"); const p = await picker(w);
	const created = await p.create(scope);
	const row = (await p.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken })).entries[0]; assert(row);
	const sync = await barrier(w, "leaf.before", () => linkSync(path, join(w.home, "alias.txt")));
	Object.assign(w.env, sync.env);
	try { await assert.rejects(p.select(scope, created.pickerId, { entryToken: row.entryToken, operationId: crypto.randomUUID() }), code("file_changed")); }
	finally { await sync.close(); }
	assert.deepEqual(readdirSync(join(w.runtime, "attachments")), []);
}, 20_000);

test("FIFO replacing a listed leaf refuses promptly with no writer attached", async () => {
	const w = fixture(); const path = w.file("f.txt", "inside");
	const row = (await listed(w)).entries[0];
	renameSync(path, `${path}-old`);
	assert.equal((await command(["mkfifo", path])).exit, 0);
	const result = await invoke(w, snap(["f.txt"], row.identity));
	refused(result);
	assert.equal(frames(result.stdout).at(-1)?.code, "file_changed");
}, 15_000);

test("symlink leaf is disabled and refused for outside and same-inode targets", async () => {
	const w = fixture(); const real = w.file("real.txt", "inside");
	const row = (await listed(w)).entries[0];
	const outside = outsideFile(w, "o.txt");
	symlinkSync(join(outside, "o.txt"), join(w.home, "Downloads", "out.txt"));
	symlinkSync(real, join(w.home, "Downloads", "same.txt"));
	const rows = (await listed(w)).entries as { name: string; selectable: boolean; reason?: string }[];
	for (const name of ["out.txt", "same.txt"]) {
		const r = rows.find(e => e.name === name); assert(r); assert.equal(r.selectable, false); assert.equal(r.reason, "nonregular");
	}
	refused(await invoke(w, snap(["out.txt"], row.identity)));
	refused(await invoke(w, snap(["same.txt"], row.identity)));
}, 20_000);

for (const target of ["outside", "alias"] as const) {
	test(`deeper ancestor symlink swap at component 1 refuses (${target})`, async () => {
		const w = fixture(); const a = join(w.home, "Downloads", "a"), b = join(a, "b"); mkdirSync(b, { recursive: true });
		writeFileSync(join(b, "f.txt"), "inside");
		const outside = outsideFile(w, "f.txt");
		const row = (await listed(w, ["a", "b"])).entries[0];
		const sync = await barrier(w, "component.before:1", () => {
			renameSync(b, `${b}-old`); symlinkSync(target === "outside" ? outside : `${b}-old`, b);
		});
		try { refused(await invoke(w, snap(["a", "b", "f.txt"], row.identity), sync.env)); } finally { await sync.close(); }
		assert(lstatSync(b).isSymbolicLink());
	}, 20_000);
}

test("swap of a held grandparent reads only the held chain, never the outside file", async () => {
	const w = fixture(); const a = join(w.home, "Downloads", "a"), b = join(a, "b"); mkdirSync(b, { recursive: true });
	writeFileSync(join(b, "f.txt"), "inside");
	const outside = outsideFile(w, "f.txt"); mkdirSync(join(outside, "b")); writeFileSync(join(outside, "b", "f.txt"), "OUTSIDE_SENTINEL");
	const row = (await listed(w, ["a", "b"])).entries[0];
	const sync = await barrier(w, "leaf.before", () => { renameSync(a, `${a}-old`); symlinkSync(outside, a); });
	try {
		const result = await invoke(w, snap(["a", "b", "f.txt"], row.identity), sync.env);
		assert.equal(result.exit, 0, result.stderr);
		assert(!result.stdout.includes(SENTINEL_B64));
		const bytes = Buffer.concat(frames(result.stdout).filter(f => f.type === "chunk").map(f => Buffer.from(f.base64, "base64")));
		assert.equal(bytes.toString(), "inside");
	} finally { await sync.close(); }
}, 20_000);

test("same-size in-place edit with restored mtime is caught by ctime", async () => {
	const w = fixture(); const path = w.file("a.txt", "a".repeat(1000));
	const row = (await listed(w)).entries[0];
	const before = statSync(path);
	const sync = await barrier(w, "copy.before", () => { writeFileSync(path, "b".repeat(1000)); utimesSync(path, before.atime, before.mtime); });
	try {
		const result = await invoke(w, snap(["a.txt"], row.identity), sync.env);
		assert.notEqual(result.exit, 0);
		assert(!result.stdout.includes("snapshot.complete"));
		assert.equal(frames(result.stdout).at(-1)?.code, "file_changed");
	} finally { await sync.close(); }
}, 20_000);

test("same-name files in sibling folders seal separately under generated names", async () => {
	const w = fixture(); const p = await picker(w);
	for (const f of ["x", "y"]) { mkdirSync(join(w.home, "Downloads", f)); writeFileSync(join(w.home, "Downloads", f, "report.md"), `body-${f}`); }
	const created = await p.create(scope);
	const top = await p.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken });
	const receipts: [string, string][] = [];
	for (const f of ["x", "y"]) {
		const dir = top.entries.find(e => e.name === f); assert(dir);
		const row = (await p.list(scope, created.pickerId, { directoryToken: dir.entryToken })).entries[0]; assert(row);
		const r = await p.select(scope, created.pickerId, { entryToken: row.entryToken, operationId: crypto.randomUUID() });
		receipts.push([r.attachmentId, f]);
	}
	assert.notEqual(receipts[0]?.[0], receipts[1]?.[0]);
	for (const [id, f] of receipts) {
		assert(!id.includes("report"));
		assert.deepEqual(readdirSync(join(w.runtime, "attachments", id)), ["original"]);
		assert.equal(readFileSync(join(w.runtime, "attachments", id, "original"), "utf8"), `body-${f}`);
	}
}, 30_000);

test("smuggled segments never reach openat as paths", async () => {
	const w = fixture(); const dir = join(w.home, "Downloads", "sub"); mkdirSync(dir);
	const path = join(dir, "a.txt"); writeFileSync(path, "inside"); writeFileSync(join(w.home, "Downloads", "a.txt"), "inside");
	const row = (await listed(w)).entries.find((e: { name: string }) => e.name === "a.txt");
	for (const segments of [["sub/a.txt"], ["a.txt\u0000.txt"], ["..", "a.txt"], [".", "a.txt"], ["", "a.txt"], []]) {
		refused(await invoke(w, snap(segments, row.identity)));
	}
}, 20_000);

test("symlinked Downloads is not treated as a real start directory", async () => {
	const w = fixture(); const elsewhere = join(w.computer, "dl"); mkdirSync(elsewhere);
	renameSync(join(w.home, "Downloads"), join(w.home, "gone")); symlinkSync(elsewhere, join(w.home, "Downloads"));
	const p = await picker(w); const created = await p.create(scope);
	assert.equal(created.currentDirectoryToken, created.rootEntries.find(e => e.name === "Home")?.entryToken);
}, 20_000);
