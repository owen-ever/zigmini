import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for scripts/private-strings.ts (privacy audit, work 25c2b26a). They take the module as a parameter so the
// mutation run can execute them against a mutated copy. Every fixture value is synthetic; none is a real personal value.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/private-strings.ts";
export interface Modules { readonly ps: typeof import("../../scripts/private-strings.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function hashTerm", "export function candidates", "export function findPrivate", "export function binaryStrings",
	"export function zipEntries", "function isBinary", "function isZip", "export function scanBytes", "export function resolvePrivateList",
	"export function parseList", "export function loadPrivateSet",
].map((anchor) => ({ file: SCRIPT_FILE, anchor }));

export const TERM = "zorblax";
export const LISTED = "fixture-id-4417";
export const MAC = ["0a", "1b", "2c", "3d", "4e", "5f"].join(":");

/** A zip archive of stored (method 0) or deflated (method 8) entries; enough for zipEntries and the APK path. */
export interface ZipFixture { readonly name: string; readonly data: Uint8Array; readonly deflate?: boolean; readonly method?: number; readonly extra?: Uint8Array; readonly comment?: Uint8Array }

export function makeZip(entries: readonly ZipFixture[]): Uint8Array {
	const parts: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = new TextEncoder().encode(entry.name);
		const body = entry.deflate ? new Uint8Array(deflateRawSync(entry.data)) : entry.data;
		const method = entry.method ?? (entry.deflate ? 8 : 0);
		const extra = entry.extra ?? new Uint8Array(0);
		const comment = entry.comment ?? new Uint8Array(0);
		const local = new Uint8Array(30 + name.length + extra.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(8, method, true);
		lv.setUint32(18, body.length, true);
		lv.setUint32(22, entry.data.length, true);
		lv.setUint16(26, name.length, true);
		lv.setUint16(28, extra.length, true);
		local.set(name, 30);
		local.set(extra, 30 + name.length);
		const record = new Uint8Array(46 + name.length + extra.length + comment.length);
		const cv = new DataView(record.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(10, method, true);
		cv.setUint32(20, body.length, true);
		cv.setUint32(24, entry.data.length, true);
		cv.setUint16(28, name.length, true);
		cv.setUint16(30, extra.length, true);
		cv.setUint16(32, comment.length, true);
		cv.setUint32(42, offset, true);
		record.set(name, 46);
		record.set(extra, 46 + name.length);
		record.set(comment, 46 + name.length + extra.length);
		parts.push(local, body);
		central.push(record);
		offset += local.length + body.length;
	}
	const size = central.reduce((sum, record) => sum + record.length, 0);
	const end = new Uint8Array(22);
	const ev = new DataView(end.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, size, true);
	ev.setUint32(16, offset, true);
	const all = [...parts, ...central, end];
	const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of all) { out.set(part, at); at += part.length; }
	return out;
}

function utf8(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function utf16(text: string): Uint8Array {
	const out = new Uint8Array(text.length * 2);
	for (let i = 0; i < text.length; i++) new DataView(out.buffer).setUint16(i * 2, text.charCodeAt(i), true);
	return out;
}

function join8(...parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) { out.set(part, at); at += part.length; }
	return out;
}

function set(ps: Modules["ps"], terms: readonly string[] = [LISTED]) {
	return { hashes: new Set([ps.hashTerm(TERM), ps.hashTerm("홍길동")]), terms };
}

function withDir<T>(body: (dir: string) => T): T {
	const dir = mkdtempSync(join(tmpdir(), "zgw-private-strings-"));
	try {
		return body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "hash-is-salted-sha256-of-the-normalized-lower-case-term", run: ({ ps }) => {
		strictEqual(ps.hashTerm("ZorBlax"), createHash("sha256").update(`${ps.HASH_SALT}zorblax`).digest("hex"));
		strictEqual(ps.hashTerm("ZORBLAX"), ps.hashTerm(TERM));
		strictEqual(ps.hashTerm("홍길동".normalize("NFD")), ps.hashTerm("홍길동"));
		ok(ps.hashTerm("zorblay") !== ps.hashTerm(TERM));
	} },
	{ name: "candidates-cover-words-parts-dotted-suffixes-and-short-hangul-runs", run: ({ ps }) => {
		const found = ps.candidates(`see https://share.${TERM}.kr/x, mail me.you@${TERM}.kr and ask 홍길동님`);
		for (const piece of [`share.${TERM}.kr`, `${TERM}.kr`, TERM, "me.you", "me", "you", "홍길동님", "홍길동", "길동", "홍길", "동님"]) ok(found.has(piece), piece);
		deepStrictEqual([...ps.candidates("a b . -")], []);
		const long = ps.candidates("가나다라마바");
		ok(long.has("가나다라") && long.has("가나다라마바"));
		ok(!long.has("가나다라마"));
		ok(ps.candidates("x.y.z").has("y.z"));
		ok(!ps.candidates("ab.cd.e").has("e"));
		ok(ps.candidates("길동 ok").has("길동"));
		ok(ps.candidates("go ab").has("ab"));
		ok(ps.candidates("id ab29cd").has("ab29cd"));
		ok(!ps.candidates("-zorblax-").has("-zorblax-"));
		ok(ps.candidates("[ZorBlax]").has(TERM));
	} },
	{ name: "find-private-reports-hashed-listed-and-pattern-hits", run: ({ ps }) => {
		const line = `x /Users/me/${TERM}/ ${LISTED.toUpperCase()} ${MAC} /volume1/share SM-F900N`;
		deepStrictEqual(ps.findPrivate(line, set(ps)).map((hit) => [hit.rule, hit.value]), [
			["private-term", TERM], ["private-list", LISTED], ["mac-address", MAC], ["nas-volume-path", "/volume1/"], ["phone-model", "SM-F900N"],
		]);
		deepStrictEqual(ps.findPrivate(line, set(ps), true).map((hit) => hit.rule), ["private-term", "private-list", "user-home-path"]);
		deepStrictEqual(ps.findPrivate(`fingerprint ${MAC}:${MAC}`, set(ps)), []);
		deepStrictEqual(ps.findPrivate("/Users/Shared/x/ and a clean line", set(ps), true), []);
		deepStrictEqual(ps.findPrivate("홍길동님 안녕", set(ps, [])).map((hit) => hit.value), ["홍길동"]);
	} },
	{ name: "binary-strings-read-utf8-and-utf16-runs-of-four-or-more", run: ({ ps }) => {
		const bytes = join8(utf8(`hello ${TERM}`), new Uint8Array([0, 0]), utf16("홍길동 world"), new Uint8Array([0, 0]), utf8("abc"));
		const runs = ps.binaryStrings(bytes);
		ok(runs.includes(`hello ${TERM}`), JSON.stringify(runs));
		ok(runs.some((run) => run.includes("홍길동 world")), JSON.stringify(runs));
		ok(!runs.includes("abc"));
		ok(ps.binaryStrings(utf8("abcd")).includes("abcd"));
		deepStrictEqual(ps.binaryStrings(utf8("abc")), []);
		ok(ps.binaryStrings(utf16("wxyz1")).includes("wxyz1"));
		ok(ps.binaryStrings(join8(utf8("x"), utf16("abcde"))).includes("abcde"));
		ok(ps.binaryStrings(join8(utf8("x"), utf16("abcdef"))).includes("abcdef"));
	} },
	{ name: "zip-entries-read-stored-and-deflated-entries", run: ({ ps }) => {
		const zip = makeZip([{ name: "a.txt", data: utf8("plain") }, { name: "dir/b.dex", data: utf8(`deflated ${TERM}`.repeat(20)), deflate: true }]);
		deepStrictEqual(ps.zipEntries(zip).map((entry) => [entry.name, new TextDecoder().decode(entry.data)]),
			[["a.txt", "plain"], ["dir/b.dex", `deflated ${TERM}`.repeat(20)]]);
		throws(() => ps.zipEntries(utf8("not a zip at all, just text that is long enough")), /private_scan_zip_invalid/);
		const broken = zip.slice();
		broken[zip.length - 22 + 16] = (broken[zip.length - 22 + 16]! + 1) & 0xff;
		throws(() => ps.zipEntries(broken), /private_scan_zip_invalid/);
		deepStrictEqual(ps.zipEntries(makeZip([])), []);
		const padded = makeZip([
			{ name: "one.txt", data: utf8("first"), extra: new Uint8Array(300).fill(7), comment: utf8("c".repeat(260)) },
			{ name: "two.dex", data: utf8(`second ${TERM}`), deflate: true, extra: new Uint8Array(5).fill(1), comment: utf8("x") },
		]);
		deepStrictEqual(ps.zipEntries(padded).map((entry) => [entry.name, new TextDecoder().decode(entry.data)]), [["one.txt", "first"], ["two.dex", `second ${TERM}`]]);
		throws(() => ps.zipEntries(makeZip([{ name: "b.bin", data: utf8("bzip2 body"), method: 12 }])), /private_scan_zip_method:b\.bin/);
	} },
	{ name: "scan-bytes-reads-text-lines-binaries-and-zip-entries", run: ({ ps }) => {
		deepStrictEqual(ps.scanBytes("a.txt", utf8(`ok\nsee ${TERM} here`), set(ps)), [{ rule: "private-term", value: TERM, file: "a.txt", line: 2 }]);
		deepStrictEqual(ps.scanBytes("b.bin", join8(new Uint8Array([0]), utf8(`blob ${TERM}`)), set(ps)), [{ rule: "private-term", value: TERM, file: "b.bin" }]);
		const apk = makeZip([{ name: "classes.dex", data: join8(new Uint8Array([0]), utf8(`dex ${TERM}`)), deflate: true }, { name: "res/x.xml", data: utf8("clean") }]);
		deepStrictEqual(ps.scanBytes("assets/z.apk", apk, set(ps)), [{ rule: "private-term", value: TERM, file: "assets/z.apk!classes.dex" }]);
		deepStrictEqual(ps.scanBytes("fake.apk", utf8(`text ${TERM}`), set(ps)).map((hit) => hit.file), ["fake.apk"]);
		throws(() => ps.scanBytes("broken.apk", utf8(`PK broken ${TERM} archive bytes`), set(ps)), /private_scan_zip_invalid/);
		deepStrictEqual(ps.scanBytes("z.txt", apk, set(ps)).map((hit) => hit.file), []);
		const late = new Uint8Array(9000).fill(65);
		late[8500] = 0;
		strictEqual(ps.scanBytes("late.txt", late, set(ps)).length, 0);
		const boundary = utf8(`${"A".repeat(8100)} ${MAC} ${"B".repeat(100)}`);
		boundary[8000] = 0;
		deepStrictEqual(ps.scanBytes("boundary.txt", boundary, set(ps)).map((hit) => hit.rule), ["mac-address"]);
		const blob = join8(new Uint8Array([0]), utf8(` /Users/somebody/x ${MAC} `));
		deepStrictEqual(ps.scanBytes("blob.bin", blob, set(ps)).map((hit) => hit.rule), ["user-home-path"]);
	} },
	{ name: "list-and-hash-files-are-parsed-and-validated", run: ({ ps }) => {
		deepStrictEqual(ps.parseList("# comment\n  Foo \n\nbar\n #x"), ["foo", "bar"]);
		withDir((dir) => {
			const hashes = join(dir, "hashes.json");
			const list = join(dir, "list");
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [ps.hashTerm(TERM)] }));
			writeFileSync(list, `# c\n${LISTED.toUpperCase()}\n`);
			deepStrictEqual(ps.loadPrivateSet(null, hashes), { hashes: new Set([ps.hashTerm(TERM)]), terms: [] });
			deepStrictEqual(ps.loadPrivateSet(list, hashes).terms, [LISTED]);
			writeFileSync(hashes, JSON.stringify({ salt: "other", hashes: [] }));
			throws(() => ps.loadPrivateSet(null, hashes), /private_scan_hashes_invalid/);
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [TERM] }));
			throws(() => ps.loadPrivateSet(null, hashes), /private_scan_hashes_invalid/);
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT }));
			throws(() => ps.loadPrivateSet(null, hashes), /private_scan_hashes_invalid/);
			strictEqual(ps.resolvePrivateList({ [ps.LIST_ENV]: list }, "/nonexistent-home"), list);
			strictEqual(ps.resolvePrivateList({ [ps.LIST_ENV]: join(dir, "missing") }, dir), null);
			strictEqual(ps.resolvePrivateList({}, "/nonexistent-home"), null);
			const home = join(dir, "home");
			Bun.spawnSync(["mkdir", "-p", join(home, ".zigmini-release")]);
			writeFileSync(join(home, ".zigmini-release", "private-strings"), "x\n");
			strictEqual(ps.resolvePrivateList({ [ps.LIST_ENV]: "" }, home), join(home, ".zigmini-release", "private-strings"));
		});
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ ps: await import(join(root, "private-strings.ts")) as Modules["ps"] });
