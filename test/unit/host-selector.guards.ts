import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { PickerScope } from "../../src/attachments/host-selector.ts";
import { barrier, build, fixture } from "../fixtures/attachments/host-selector/harness.ts";
const { HostPicker, NativeSelector, sealOriginal }: typeof import("../../src/attachments/host-selector.ts") =
	await import(process.env.HOST_SELECTOR_TS_SOURCE ?? "../../src/attachments/host-selector.ts");

export const scope: PickerScope = { ownerPrincipal: "fixture-web", principalRevision: 1,
	draftId: "10000000-0000-4000-8000-000000000001", convId: "fixture-conv", convEpoch: 1,
	recipient: { kind: "agent", id: "fixture-agent", epoch: 1 }, generation: "fixture-generation" };
const code = (value: string) => (e: unknown) => e instanceof Error && "code" in e && e.code === value;
async function world() {
	const w = fixture();
	const picker = new HostPicker({ native: new NativeSelector(await build(), w.env), runtimeHome: w.runtime,
		generation: scope.generation, current: s => s.generation === scope.generation });
	return { ...w, picker };
}
async function entry(w: Awaited<ReturnType<typeof world>>, name: string) {
	const created = await w.picker.create(scope);
	const page = await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken });
	const item = page.entries.find(e => e.name === name);
	assert(item);
	return { pickerId: created.pickerId, entryToken: item.entryToken, operationId: crypto.randomUUID() };
}

export const GUARDS: readonly { readonly name: string; readonly run: () => Promise<void> }[] = [
	{ name: "explicit roots default Downloads and bounded bytewise current directory pages", async run() {
		// Given
		const w = await world();
		for (let i = 0; i < 53; i++) w.file(`${String(i).padStart(3, "0")}.TXT`);
		w.file(".hidden.txt"); mkdirSync(join(w.home, "Downloads", "folder")); writeFileSync(join(w.home, "Downloads", "folder", "needle.txt"), "nested");
		const created = await w.picker.create(scope);
		// When
		const first = await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken });
		assert(first.nextCursor);
		const second = await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken, cursor: first.nextCursor });
		// Then
		assert.deepEqual(created.rootEntries.map(e => e.name), ["Home", "Computer", "Downloads"]);
		assert.equal(first.entries.length, 50); assert.equal(second.entries.length, 4);
		assert.deepEqual(first.entries.map(e => e.name), Array.from({ length: 50 }, (_, i) => `${String(i).padStart(3, "0")}.TXT`));
		assert.equal((await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken, query: "NEEDLE" })).entries.length, 0);
		assert.equal((await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken, query: ".hidden", showHidden: true })).entries.length, 1);
	} },
	{ name: "surveillance scope principal draft conversation recipient and generation are exact", async run() {
		const w = await world(); w.file("a.txt"); const input = await entry(w, "a.txt");
		for (const s of [
			{ ...scope, ownerPrincipal: "other" }, { ...scope, principalRevision: 2 }, { ...scope, draftId: crypto.randomUUID() },
			{ ...scope, convId: "other" }, { ...scope, convEpoch: 2 }, { ...scope, generation: "other" },
			{ ...scope, recipient: { ...scope.recipient, kind: "main" as const } },
			{ ...scope, recipient: { ...scope.recipient, id: "other" } }, { ...scope, recipient: { ...scope.recipient, epoch: 2 } },
		]) await assert.rejects(w.picker.select(s, input.pickerId, input), code("picker_scope_mismatch"));
		assert.deepEqual(readdirSync(w.runtime), []);
	} },
	{ name: "foreign tokens cursors changed filters and excess Unicode query refuse", async run() {
		const w = await world(); for (let i = 0; i < 51; i++) w.file(`${i}.txt`);
		const a = await w.picker.create(scope), b = await w.picker.create(scope);
		const page = await w.picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken });
		await assert.rejects(w.picker.list(scope, b.pickerId, { directoryToken: a.currentDirectoryToken }), code("invalid_token"));
		await assert.rejects(w.picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken, cursor: page.nextCursor, query: "new" }), code("invalid_cursor"));
		await assert.rejects(w.picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken, query: "😀".repeat(201) }), code("invalid_picker_input"));
		await assert.rejects(w.picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken, path: "/forged" }), code("invalid_picker_input"));
		assert.equal((await w.picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken, query: "😀".repeat(200) })).entries.length, 0);
	} },
	{ name: "Home fallback and explicit one-level navigation preserve parent handles", async run() {
		const w = await world(); renameSync(join(w.home, "Downloads"), join(w.home, "unavailable"));
		mkdirSync(join(w.home, "child")); writeFileSync(join(w.home, "child", "a.md"), "text");
		const created = await w.picker.create(scope);
		const home = created.rootEntries.find(e => e.name === "Home"); assert(home);
		assert.equal(created.currentDirectoryToken, home.entryToken);
		const page = await w.picker.list(scope, created.pickerId, { directoryToken: home.entryToken });
		const child = page.entries.find(e => e.name === "child"); assert(child);
		const nested = await w.picker.list(scope, created.pickerId, { directoryToken: child.entryToken });
		assert.equal(nested.parentToken, home.entryToken); assert.equal(nested.entries[0]?.name, "a.md");
	} },
	{ name: "surveillance retry returns original receipt without rereading changed source", async run() {
		const w = await world(); const path = w.file("a.txt", "original"); const input = await entry(w, "a.txt");
		const first = await w.picker.select(scope, input.pickerId, input);
		writeFileSync(path, "changed source");
		const second = await w.picker.select(scope, input.pickerId, input);
		assert.deepEqual(second, first);
		assert.equal(readFileSync(join(w.runtime, "attachments", first.attachmentId, "original"), "utf8"), "original");
		assert.equal(readdirSync(join(w.runtime, "attachments")).length, 1);
	} },
	{ name: "changed entry under same operation conflicts and concurrent retries share seal", async run() {
		const w = await world(); w.file("a.txt"); w.file("b.txt");
		const a = await entry(w, "a.txt"), b = await entry(w, "b.txt");
		const [one, two] = await Promise.all([w.picker.select(scope, a.pickerId, a), w.picker.select(scope, a.pickerId, a)]);
		assert.deepEqual(one, two);
		await assert.rejects(w.picker.select(scope, b.pickerId, { ...b, operationId: a.operationId }), code("operation_conflict"));
	} },
	{ name: "same name files seal to separate UUID originals with private modes", async run() {
		const w = await world(); w.file("same.txt", "one");
		const a = await entry(w, "same.txt"); const first = await w.picker.select(scope, a.pickerId, a);
		writeFileSync(join(w.home, "Downloads", "same.txt"), "two");
		const b = await entry(w, "same.txt"); const second = await w.picker.select(scope, b.pickerId, b);
		assert.notEqual(first.attachmentId, second.attachmentId);
		for (const [receipt, text] of [[first, "one"], [second, "two"]] as const) {
			const dir = join(w.runtime, "attachments", receipt.attachmentId);
			assert.match(receipt.attachmentId, /^[0-9a-f-]{36}$/);
			assert.equal(statSync(dir).mode & 0o777, 0o700);
			assert.equal(statSync(join(dir, "original")).mode & 0o777, 0o600);
			assert.equal(readFileSync(join(dir, "original"), "utf8"), text);
			assert(!readdirSync(dir).includes(".partial"));
		}
	} },
	{ name: "Q01 Q02 web and Android principals navigate one level and seal exact HTML Markdown text", async run() {
		const w = await world(); const dir = join(w.home, "Downloads", "docs"); mkdirSync(dir);
		const files = { "a.html": "<p>html-fixture</p>", "b.md": "# markdown-fixture", "c.txt": "text-fixture" };
		for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
		for (const ownerPrincipal of ["fixture-web", "fixture-android-device"]) {
			const s = { ...scope, ownerPrincipal };
			const created = await w.picker.create(s);
			const top = await w.picker.list(s, created.pickerId, { directoryToken: created.currentDirectoryToken });
			const docs = top.entries.find(e => e.name === "docs"); assert(docs);
			const nested = await w.picker.list(s, created.pickerId, { directoryToken: docs.entryToken });
			assert.equal(nested.parentToken, created.currentDirectoryToken);
			assert.deepEqual(nested.entries.map(e => e.relativeDisplay), Object.keys(files).map(name => `docs/${name}`));
			for (const row of nested.entries) {
				const receipt = await w.picker.select(s, created.pickerId, { entryToken: row.entryToken, operationId: crypto.randomUUID() });
				const sealed = readFileSync(join(w.runtime, "attachments", receipt.attachmentId, "original"));
				assert.equal(sealed.toString(), files[row.name as keyof typeof files]);
				assert.equal(new Bun.CryptoHasher("sha256").update(sealed).digest("hex"),
					new Bun.CryptoHasher("sha256").update(readFileSync(join(dir, row.name))).digest("hex"));
			}
		}
	} },
	{ name: "Q08 same-name Unicode files stay separate and a refused sibling leaves the first snapshot unchanged", async run() {
		const w = await world(); const name = "\uD55C\uAE00 \uBB38\uC11C.txt";
		for (const folder of ["one", "two"]) { mkdirSync(join(w.home, "Downloads", folder)); writeFileSync(join(w.home, "Downloads", folder, name), `from-${folder}`); }
		const created = await w.picker.create(scope);
		const top = await w.picker.list(scope, created.pickerId, { directoryToken: created.currentDirectoryToken });
		const rows = await Promise.all(["one", "two"].map(async folder => {
			const row = top.entries.find(e => e.name === folder); assert(row);
			const entries = (await w.picker.list(scope, created.pickerId, { directoryToken: row.entryToken })).entries; assert(entries[0]);
			return entries[0];
		}));
		const [oneRow, twoRow] = rows; assert(oneRow && twoRow);
		const first = await w.picker.select(scope, created.pickerId, { entryToken: oneRow.entryToken, operationId: crypto.randomUUID() });
		const original = join(w.runtime, "attachments", first.attachmentId, "original");
		renameSync(join(w.home, "Downloads", "two", name), join(w.home, "Downloads", "two", "moved.txt"));
		writeFileSync(join(w.home, "Downloads", "two", name), "replacement");
		await assert.rejects(w.picker.select(scope, created.pickerId, { entryToken: twoRow.entryToken, operationId: crypto.randomUUID() }), code("file_changed"));
		assert.equal(readFileSync(original, "utf8"), "from-one");
		assert.deepEqual(readdirSync(join(w.runtime, "attachments")), [first.attachmentId]);
	} },
	{ name: "surveillance source modified during copy fails and leaves no partial bytes", async run() {
		const w = await world(); const path = w.file("a.txt", "a".repeat(150_000)); const input = await entry(w, "a.txt");
		const sync = await barrier(w, "copy.chunk:0", () => writeFileSync(path, "b".repeat(150_000)));
		Object.assign(w.env, sync.env);
		try { await assert.rejects(w.picker.select(scope, input.pickerId, input), code("file_changed")); }
		finally { await sync.close(); }
		assert.deepEqual(readdirSync(join(w.runtime, "attachments")), []);
	} },
	{ name: "surveillance legacy text bytes survive sealing without encoding rejection", async run() {
		const w = await world();
		for (const [name, bytes] of [["utf16.txt", Buffer.from([255, 254, 65, 0])], ["cp949.txt", Buffer.from([0xbe, 0xc8, 0xb3, 0xe7])]] as const) {
			w.file(name, bytes); const input = await entry(w, name);
			const receipt = await w.picker.select(scope, input.pickerId, input);
			assert.deepEqual(readFileSync(join(w.runtime, "attachments", receipt.attachmentId, "original")), bytes);
		}
	} },
	{ name: "surveillance PDF magic rejects invalid source without publishing original", async run() {
		const w = await world(); w.file("bad.pdf", "not a pdf"); const input = await entry(w, "bad.pdf");
		await assert.rejects(w.picker.select(scope, input.pickerId, input), code("invalid_pdf"));
		for (const id of readdirSync(join(w.runtime, "attachments"))) assert(!readdirSync(join(w.runtime, "attachments", id)).includes("original"));
	} },
	{ name: "picker close cancels actual native copy and cannot publish late completion", async run() {
		const w = await world(); w.file("a.txt", "a".repeat(200_000)); const input = await entry(w, "a.txt");
		const sync = await barrier(w, "copy.before", () => w.picker.close(scope, input.pickerId));
		// The test environment is captured by reference only in this fixture transport.
		Object.assign(w.env, sync.env);
		try { await assert.rejects(w.picker.select(scope, input.pickerId, input), code("picker_closed")); }
		finally { await sync.close(); }
		for (const id of readdirSync(join(w.runtime, "attachments"))) assert(!readdirSync(join(w.runtime, "attachments", id)).includes("original"));
	} },
	{ name: "surveillance exclusive atomic publication cannot overwrite an existing original", async run() {
		const w = await world(); w.file("a.txt"); const input = await entry(w, "a.txt");
		const source = w.picker.resolveSelection(scope, input.pickerId, input.entryToken);
		const id = crypto.randomUUID(), path = join(w.runtime, "attachments", id, "original");
		await assert.rejects(sealOriginal(w.runtime, id, source, new NativeSelector(await build(), w.env), undefined,
			() => writeFileSync(path, "existing-sealed-original", { mode: 0o600, flag: "wx" })), code("seal_conflict"));
		assert.equal(readFileSync(path, "utf8"), "existing-sealed-original");
	} },
	{ name: "expired unselected handle refuses without silently reopening a replacement", async run() {
		const w = fixture(); w.file("a.txt"); let now = 0;
		const picker = new HostPicker({ native: new NativeSelector(await build(), w.env), runtimeHome: w.runtime,
			generation: scope.generation, current: () => true, now: () => now });
		const a = await picker.create(scope);
		const row = (await picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken })).entries[0]; assert(row);
		now = 15 * 60_000;
		await assert.rejects(picker.select(scope, a.pickerId, { entryToken: row.entryToken, operationId: crypto.randomUUID() }), code("picker_expired"));
		assert.deepEqual(readdirSync(w.runtime), []);
	} },
	{ name: "live principal invalidation at copy boundary prevents sealed publication", async run() {
		const w = fixture(); w.file("a.txt"); let active = true;
		const picker = new HostPicker({ native: new NativeSelector(await build(), w.env), runtimeHome: w.runtime,
			generation: scope.generation, current: () => active });
		const a = await picker.create(scope);
		const row = (await picker.list(scope, a.pickerId, { directoryToken: a.currentDirectoryToken })).entries[0]; assert(row);
		const sync = await barrier(w, "copy.before", () => { active = false; });
		Object.assign(w.env, sync.env);
		try { await assert.rejects(picker.select(scope, a.pickerId, { entryToken: row.entryToken, operationId: crypto.randomUUID() }), code("picker_scope_mismatch")); }
		finally { await sync.close(); }
		for (const id of readdirSync(join(w.runtime, "attachments"))) assert(!readdirSync(join(w.runtime, "attachments", id)).includes("original"));
	} },
];
