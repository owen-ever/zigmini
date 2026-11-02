import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { makeDex } from "../fixtures/private-dex.ts";
import { hashOnlySource, legacyListSource, resolveBaselineSource, writeBaselineAtomic } from "../../src/security/baseline.ts";
export { REPO_ALLOW_GUARDS } from "./security-scan-repo-allow.guards.ts";

// Mutation guard tests for src/security/repo-scan.ts (privacy audit, work 25c2b26a). They take the module as a parameter so the
// mutation run can execute them against a mutated copy. Every fixture value is synthetic; none is a real personal value.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "src/security/repo-scan.ts";
export interface Modules { readonly ps: typeof import("../../src/security/repo-scan.ts") }

export const TERM = "zorblax";
export const LISTED = "fixture-id-4417";
export const MAC = ["0a", "1b", "2c", "3d", "4e", "5f"].join(":");
/** A home folder path of a synthetic user, built at run time so this file holds no home folder path. */
export const HOME = ["", "Users", "plorbin"].join("/");

/** New pure-term guards are shared with the terms unit tests and the todo 5 mutation bundle. */
export const TERM_MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function normalizeTerm", "export function hashTerm", "export function candidates",
	"export function findPrivate", "export function machineTerms", "export function homePaths", "export function tildeHome",
].map((anchor) => ({ file: "src/security/terms.ts", anchor }));

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...TERM_MUTATION_REGIONS,
	...[
		"export function binaryStrings", "export function zipEntries", "function isBinary", "function isZip",
		"export function scanBytes", "export function parseList", "export function loadPrivateSet",
		"export function scanTracked", "export function scanGitObjects", "export function parseObjectExceptions",
		"export function applyRepoAllow",
	].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
];

export const TERM_GUARDS: readonly Guard<{ readonly ps: typeof import("../../src/security/terms.ts") }>[] = [
	{ name: "normalize-term-composes-unicode-and-lowercases-without-trimming", run: ({ ps }) => {
		const value = " A\u030A ZORBLAX ";
		const normalized = ps.normalizeTerm(value);
		strictEqual(normalized, " \u00e5 zorblax ");
		strictEqual(ps.normalizeTerm(""), "");
	} },
	{ name: "hash-normalization-matches-uppercase-and-decomposed-registrations", run: ({ ps }) => {
		const registered = ["ZORBLAX", "\u1100\u1161\u1102\u1161"];
		strictEqual(ps.hashTerm(TERM), "35b3895e822db693b1b4900e15314915170774716bcddd3473d265f00198512b");
		const hits = ps.findPrivate("zorblax \uac00\ub098", { hashes: new Set(registered.map(ps.hashTerm)), terms: [] });
		deepStrictEqual(hits.map(({ rule, value }) => [rule, value]), [["private-term", TERM], ["private-term", "\uac00\ub098"]]);
	} },
	{ name: "machine-terms-add-only-lowercase-account-names-of-at-least-three-characters", run: ({ ps }) => {
		const machine = { home: HOME, user: "AbC" };
		const result = ps.machineTerms(machine);
		deepStrictEqual(result, { terms: ["abc"], home: HOME });
		deepStrictEqual(ps.machineTerms({ home: HOME, user: "Ab" }), { terms: [], home: HOME });
		deepStrictEqual(ps.machineTerms({ home: HOME, user: "" }), { terms: [], home: HOME });
		deepStrictEqual(ps.machineTerms({ home: "", user: "PlorBin" }), { terms: ["plorbin"], home: "" });
		deepStrictEqual(machine, { home: HOME, user: "AbC" });
	} },
];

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

export function collidingArchive(kind: "duplicate" | "nested-delimiter" | "nested-duplicate"): Uint8Array {
	const duplicate = () => makeZip([
		{ name: "entry.txt", data: utf8(TERM) }, { name: "entry.txt", data: utf8(`${TERM}-extra`) },
	]);
	if (kind === "duplicate") return duplicate();
	if (kind === "nested-duplicate") return makeZip([{ name: "inner.zip", data: duplicate() }]);
	return makeZip([
		{ name: "inner.zip!entry.txt", data: utf8(TERM) },
		{ name: "inner.zip", data: makeZip([{ name: "entry.txt", data: utf8(`${TERM}-extra`) }]) },
	]);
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
	...TERM_GUARDS,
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
		const nas = ["", "volume1", ""].join("/");
		const phone = ["SM", "F900N"].join("-");
		const line = `x ${HOME}/${TERM}/ ${LISTED.toUpperCase()} ${MAC} ${nas}share ${phone}`;
		deepStrictEqual(ps.findPrivate(line, set(ps)).map((hit) => [hit.rule, hit.value]), [
			["private-term", TERM], ["private-list", LISTED], ["mac-address", MAC], ["nas-volume-path", nas], ["phone-model", phone],
			["user-home-path", HOME],
		]);
		deepStrictEqual(ps.findPrivate(line, set(ps), true).map((hit) => hit.rule), ["private-term", "private-list", "user-home-path"]);
		deepStrictEqual(ps.findPrivate(`fingerprint ${MAC}:${MAC}`, set(ps)), []);
		deepStrictEqual(ps.findPrivate("/Users/Shared/x/ and a clean line", set(ps), true), []);
		deepStrictEqual(ps.findPrivate("홍길동님 안녕", set(ps, [])).map((hit) => hit.value), ["홍길동"]);
		const loopback = ["ws:/", "127.0.0.1:18990"].join("/");
		deepStrictEqual(ps.findPrivate(`url ${loopback} localhost 127.0.0.2 ${LISTED}`, set(ps, [loopback, "localhost", "127.0.0.2", LISTED])).map((hit) => hit.value), [LISTED]);
		deepStrictEqual(ps.findPrivate("at 127.0.0.19x", set(ps, ["127.0.0.19x"])).map((hit) => hit.value), ["127.0.0.19x"]);
		deepStrictEqual(ps.findPrivate("::1 http://[::1]:9123", set(ps, ["::1", "http://[::1]:9123"])), []);
	} },
	{ name: "find-private-passes-the-public-github-account-and-still-reports-private-values", run: ({ ps }) => {
		const account = { hashes: new Set([ps.hashTerm("owen-ever"), ps.hashTerm(TERM)]), terms: ["owen-ever", LISTED] };
		const pub = "by owen-ever <215776236+owen-ever@users.noreply.github.com> from https://github.com/owen-ever/zigmini-gateway OWEN-EVER";
		deepStrictEqual(ps.findPrivate(pub, account), []);
		deepStrictEqual(ps.findPrivate(`${pub} ${LISTED} ${HOME}/x`, account).map((hit) => hit.rule), ["private-list", "user-home-path"]);
		const domain = ["owen-ever", TERM, "kr"].join(".");
		ok(ps.findPrivate(domain, { hashes: new Set([ps.hashTerm(domain)]), terms: [] }).some((hit) => hit.rule === "private-term"));
		deepStrictEqual(ps.findPrivate(`mail ${"owen-ever"}@${TERM}.kr`, account).map((hit) => [hit.rule, hit.value]), [
			["private-term", "owen-ever"], ["private-term", TERM], ["private-list", "owen-ever"], ["email", `${"owen-ever"}@${TERM}.kr`],
		]);
	} },
	{ name: "shared-exposure-checks-cover-files-binaries-and-archive-entries", run: ({ ps }) => {
		const token = `github_${"pat_"}${"AbCd0123".repeat(10)}`;
		const empty = { hashes: new Set<string>(), terms: [] };
		deepStrictEqual(ps.findPrivate(token, empty).map((hit) => hit.rule), ["github-token"]);
		deepStrictEqual(ps.scanBytes("a.txt", utf8(`clean\n${token}`), empty).map((hit) => [hit.rule, hit.line]), [["github-token", 2]]);
		deepStrictEqual(ps.scanBytes("a.bin", join8(new Uint8Array([0]), utf8(token)), empty).map((hit) => hit.rule), ["github-token"]);
		deepStrictEqual(ps.scanBytes("split.bin", join8(new Uint8Array([0]), utf8("serial="), new Uint8Array([0]), utf8("unrelated-string")), empty), []);
		deepStrictEqual(ps.scanBytes("a.apk", makeZip([{ name: "entry.txt", data: utf8(token) }]), empty).map((hit) => [hit.rule, hit.file]), [["github-token", "a.apk!entry.txt"]]);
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
		throws(() => ps.zipEntries(makeZip([{ name: "b.bin", data: utf8("bzip2 body"), method: 12 }])), /^Error: private_scan_zip_method$/);
	} },
	{ name: "scan-bytes-reads-text-lines-binaries-and-zip-entries", run: ({ ps }) => {
		deepStrictEqual(ps.scanBytes("a.txt", utf8(`ok\nsee ${TERM} here`), set(ps)), [{ rule: "private-term", value: TERM, file: "a.txt", line: 2,
			occurrences: [{ start: 7, end: 14, token: TERM }] }]);
		deepStrictEqual(ps.scanBytes("b.bin", join8(new Uint8Array([0]), utf8(`blob ${TERM}`)), set(ps)), [{ rule: "private-term", value: TERM, file: "b.bin",
			occurrences: [{ start: 5, end: 12, token: TERM }] }]);
		const apk = makeZip([{ name: "classes.dex", data: join8(new Uint8Array([0]), utf8(`dex ${TERM}`)), deflate: true }, { name: "res/x.xml", data: utf8("clean") }]);
		deepStrictEqual(ps.scanBytes("assets/z.apk", apk, set(ps)).map(({ sourceId, ...hit }) => hit), [{ rule: "private-term", value: TERM, file: "assets/z.apk!classes.dex",
			occurrences: [{ start: 4, end: 11, token: TERM }] }]);
		deepStrictEqual(ps.scanBytes("fake.apk", utf8(`text ${TERM}`), set(ps)).map((hit) => hit.file), ["fake.apk"]);
		throws(() => ps.scanBytes("broken.apk", utf8(`PK broken ${TERM} archive bytes`), set(ps)), /private_scan_zip_invalid/);
		deepStrictEqual(ps.scanBytes("z.txt", apk, set(ps)).map((hit) => hit.file), []);
		const late = new Uint8Array(9000).fill(65);
		late[8500] = 0;
		strictEqual(ps.scanBytes("late.txt", late, set(ps)).length, 0);
		const boundary = utf8(`${"A".repeat(8100)} ${MAC} ${"B".repeat(100)}`);
		boundary[8000] = 0;
		deepStrictEqual(ps.scanBytes("boundary.txt", boundary, set(ps)).map((hit) => hit.rule), ["mac-address"]);
		const blob = join8(new Uint8Array([0]), utf8(` ${HOME}/x ${MAC} `));
		deepStrictEqual(ps.scanBytes("blob.bin", blob, set(ps)).map((hit) => hit.rule), ["user-home-path"]);
	} },
	{ name: "dex-strings-skip-the-text-only-patterns-like-other-binaries", run: ({ ps }) => {
		// Bug 244: DEX strings are read as binary text, so the text-only patterns (MAC address, NAS volume path) do not apply.
		const text = `${MAC} ${["", `volume${7}`, "x"].join("/")}`;
		deepStrictEqual(ps.scanBytes("classes.dex", makeDex({ strings: [text] }), set(ps)).map((hit) => hit.rule), []);
		deepStrictEqual(ps.scanBytes("notes.txt", utf8(text), set(ps)).map((hit) => hit.rule).sort(), ["mac-address", "nas-volume-path"]);
	} },
	{ name: "dex-source-metadata-keeps-private-registrations-and-ordinary-hosts", run: ({ ps }) => {
		// Given: declared source metadata and an ordinary occurrence of its package.
		const host = ["fixture", "code", "internal"].join(".");
		const metadata = { packageName: host, file: "Source.common.kt", getter: "getValue" };
		const trace = `${host}.<get-value> (${metadata.file}:42)`;
		const metadataDex = makeDex({ strings: [trace], metadata });
		const ordinaryDex = makeDex({ strings: [host] });
		const metadataBody = [trace, "I", `L${host.replaceAll(".", "/")}/SourceKt;`, metadata.file, metadata.getter].sort().join("\n");
		const traceOffset = metadataBody.indexOf(trace);
		// When: the same host is also explicitly registered as private.
		const privateSet = { hashes: new Set([ps.hashTerm(host)]), terms: [host] };
		// Then: metadata findings are omitted, but ordinary registered content remains.
		deepStrictEqual(ps.scanBytes("metadata.dex", metadataDex, privateSet), [
			{ rule: "private-term", value: host, file: "metadata.dex", occurrences: [{ start: traceOffset, end: traceOffset + host.length, token: `${host}.` }] },
			{ rule: "private-list", value: host, file: "metadata.dex", occurrences: [{ start: traceOffset, end: traceOffset + host.length, token: `${host}.` }] },
		]);
		deepStrictEqual(ps.scanBytes("ordinary.dex", ordinaryDex, privateSet), [
			{ rule: "private-term", value: host, file: "ordinary.dex", occurrences: [{ start: 0, end: host.length, token: host }] },
			{ rule: "private-list", value: host, file: "ordinary.dex", occurrences: [{ start: 0, end: host.length, token: host }] },
			{ rule: "internal-host", value: host, file: "ordinary.dex", occurrences: [{ start: 0, end: host.length, token: host }] },
		]);
		const findings = ps.scanBytes("fixture.dex", makeDex({ strings: [trace, host], metadata }), privateSet);
		strictEqual(findings.filter((hit) => hit.rule === "internal-host").length, 1);
		strictEqual(findings.filter((hit) => hit.rule === "private-list").length, 2);
		strictEqual(findings.filter((hit) => hit.rule === "private-term").length, 2);
	} },
	{ name: "list-and-hash-files-are-parsed-and-validated", run: ({ ps }) => {
		deepStrictEqual(ps.parseList("# comment\n  Foo \n\nbar\n #x"), ["foo", "bar"]);
		withDir((dir) => {
			const hashes = join(dir, "hashes.json");
			const list = join(dir, "list");
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [ps.hashTerm(TERM)] }));
			writeFileSync(list, `# c\n${LISTED.toUpperCase()}\n`);
			const machine = { home: HOME, user: "" };
			deepStrictEqual(ps.loadPrivateSet(hashOnlySource(), hashes, machine), {
				hashes: new Set([ps.hashTerm(TERM)]), terms: [], hashCount: 1, listTerms: 0, allow: [], machine,
			});
			deepStrictEqual(ps.loadPrivateSet(legacyListSource(list), hashes, machine).terms, [LISTED]);
			writeFileSync(hashes, JSON.stringify({ salt: "other", hashes: [] }));
			throws(() => ps.loadPrivateSet(hashOnlySource(), hashes), /private_scan_hashes_invalid/);
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [TERM] }));
			throws(() => ps.loadPrivateSet(hashOnlySource(), hashes), /private_scan_hashes_invalid/);
			writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT }));
			throws(() => ps.loadPrivateSet(hashOnlySource(), hashes), /private_scan_hashes_invalid/);
			const source = (env: Record<string, string>, home: string) => resolveBaselineSource({ env: { HOME: home, ...env }, paths: { secrets: join(dir, "secrets") } });
			deepStrictEqual(source({ ZIGMINI_PRIVATE_STRINGS: list }, "/nonexistent-home"), legacyListSource(list));
			deepStrictEqual(source({ ZIGMINI_PRIVATE_STRINGS: join(dir, "missing") }, dir), legacyListSource(join(dir, "missing")));
			deepStrictEqual(source({}, "/nonexistent-home"), { kind: "missing" });
			const home = join(dir, "home");
			mkdirSync(join(home, ".zigmini-release"), { recursive: true });
			writeFileSync(join(home, ".zigmini-release", "private-strings"), "x\n");
			deepStrictEqual(source({}, home), legacyListSource(join(home, ".zigmini-release", "private-strings")));
			deepStrictEqual(source({ ZIGMINI_PRIVATE_STRINGS: "" }, home), legacyListSource(""));
		});
	} },
];

export const REPO_GUARDS: readonly Guard<Modules>[] = [
	{ name: "hash-only-keeps-hashes-generic-rules-and-the-executing-account", run: ({ ps }) => withDir((dir) => {
		// Given: CI has registered hashes but no baseline terms.
		const hashes = join(dir, "hashes.json");
		writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [ps.hashTerm(TERM)] }));
		const loaded = ps.loadPrivateSet(hashOnlySource(), hashes, { home: HOME, user: "PlorBin" });
		// When: hashed, account-name and generic home-path findings share one input.
		const found = ps.findPrivate(`${TERM} PLORBIN ${HOME}/file`, loaded);
		// Then: the declaration drops only baseline terms, not the existing protections.
		strictEqual(loaded.listTerms, 0);
		strictEqual(loaded.hashCount, 1);
		deepStrictEqual(loaded.terms, ["plorbin"]);
		deepStrictEqual(found.map((hit) => hit.rule), ["private-term", "private-list", "user-home-path"]);
	}) },
	{ name: "home-paths-skip-non-personal-names-and-home-folders-inside-a-path", run: ({ ps }) => {
		const home = (user: string) => ["", "home", user].join("/");
		deepStrictEqual(ps.homePaths(`see ${HOME}/a and (${home("plorbin")}) end`), [HOME, home("plorbin")]);
		deepStrictEqual(ps.homePaths(`${HOME}`), [HOME]);
		deepStrictEqual(ps.homePaths(`"${HOME}/x"`), [HOME]);
		deepStrictEqual(ps.homePaths(`/tmp/qa${home(".omo")}/x /tmp/q${home("plorbin")}/y \${ID}${home("plorbin")}/z`), []);
		deepStrictEqual(ps.homePaths(`a=${HOME} b:${HOME} [${HOME}] file://${HOME}/x '${HOME}' <${HOME}> |${HOME} {${HOME}`).length, 8);
		deepStrictEqual(ps.homePaths(`${HOME}\n${HOME}`), [HOME, HOME]);
		deepStrictEqual(ps.homePaths(`${home("bun")}/x ${["", "Users", "Shared", "y"].join("/")} ~/z ${home("_")}`), [home("_")]);
		deepStrictEqual(ps.homePaths(`${home("")}x`), []);
		ok(ps.NON_PERSONAL_HOMES.has("Shared") && !ps.NON_PERSONAL_HOMES.has("plorbin"));
	} },
	{ name: "tilde-home-writes-the-home-folder-as-tilde", run: ({ ps }) => {
		strictEqual(ps.tildeHome(`a ${HOME}/x and ${HOME}/y`, HOME), "a ~/x and ~/y");
		strictEqual(ps.tildeHome("/a/b", "/"), "/a/b");
		strictEqual(ps.tildeHome("/ab", "/a"), "~b");
		strictEqual(ps.tildeHome("clean", HOME), "clean");
	} },
	{ name: "baseline-loading-adds-the-mac-user-name-once", run: ({ ps }) => withDir((dir) => {
		const list = join(dir, "private"), hashes = join(dir, "missing");
		writeFileSync(list, `${LISTED}\n`);
		const source = legacyListSource(list);
		deepStrictEqual(ps.loadPrivateSet(source, hashes, { home: HOME, user: "PlorBin" }).terms, [LISTED, "plorbin"]);
		deepStrictEqual(ps.loadPrivateSet(source, hashes, { home: HOME, user: "abc" }).terms, [LISTED, "abc"]);
		deepStrictEqual(ps.loadPrivateSet(source, hashes, { home: HOME, user: "ab" }).terms, [LISTED]);
		writeFileSync(list, "plorbin\n");
		strictEqual(ps.loadPrivateSet(source, hashes, { home: HOME, user: "plorbin" }).terms.length, 1);
		deepStrictEqual(ps.findPrivate("by PLORBIN", ps.loadPrivateSet(hashOnlySource(), hashes, { home: HOME, user: "plorbin" })).map((hit) => hit.value), ["plorbin"]);
	}) },
	{ name: "scan-tracked-and-git-objects-read-files-commits-and-tags", run: ({ ps }) => withDir((dir) => {
		const env = { ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: `${TERM} ${HOME}`, GIT_AUTHOR_EMAIL: `t@${TERM}.kr`,
			GIT_COMMITTER_NAME: `${TERM} ${HOME}`, GIT_COMMITTER_EMAIL: `t@${TERM}.kr`,
			GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" };
		const git = (...args: string[]) => {
			const run = Bun.spawnSync(["git", "-C", dir, ...args], { env });
			if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
		};
		git("init", "-q", "-b", "main");
		writeFileSync(join(dir, "a.txt"), `ok\nid ${LISTED}\n`);
		writeFileSync(join(dir, "clean.txt"), "ok ~/x\n");
		writeFileSync(join(dir, "untracked.txt"), `${TERM}\n`);
		writeFileSync(join(dir, "my app.apk"), makeZip([{ name: "classes.dex", data: join8(new Uint8Array([0]), utf8(`dex ${TERM} `.repeat(30))), deflate: true }]));
		git("add", "a.txt", "clean.txt", "my app.apk");
		git("commit", "-q", "-m", `author ${TERM}`);
		git("tag", "-a", "v1", "-m", `built in ${HOME}/x`);
		git("tag", `fix/${LISTED}`);
		const phone = ["SM", "F900N"].join("-");
		git("tag", phone);
		const found = (hits: readonly { rule: string; file: string; line?: number }[]) => hits.map((hit) => `${hit.rule} ${hit.file.split(" ").slice(0, 2).join(" ")}:${hit.line ?? "-"}`);
		deepStrictEqual(found(ps.scanTracked(dir, set(ps))), ["private-list a.txt:2", "private-term my app.apk!classes.dex:-"]);
		const objects = ps.scanGitObjects(join(dir, ".git"), set(ps)).map((hit) => `${hit.rule} ${hit.file.replace(/[0-9a-f]{40}/, "<id>")}:${hit.line ?? "-"}`).sort();
		deepStrictEqual(objects, [`phone-model ref refs/tags/${phone}:-`, "private-list blob a.txt <id>:2", "private-list ref refs/tags/fix/fixture-id-4417:-", "private-term blob my app.apk <id>!classes.dex:-",
			"private-term commit <id>:5", "user-home-path tag <id>:6"]);
		rmSync(join(dir, "a.txt"));
		deepStrictEqual(found(ps.scanTracked(dir, set(ps))), ["private-term my app.apk!classes.dex:-"]);
	}) },
];

/** Source-contract and location guards also run against real scanner mutants. */
export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	...(["duplicate", "nested-delimiter", "nested-duplicate"] as const).map((kind): Guard<Modules> => ({
		name: `f2-fix2-git-archive-domain-${kind}`, run: ({ ps }) => withDir((dir) => {
			const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8",
				env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
					GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture",
					GIT_AUTHOR_EMAIL: ["fixture", "example.invalid"].join("@"), GIT_COMMITTER_EMAIL: ["fixture", "example.invalid"].join("@") } });
			git("init", "-q", "-b", "dev");
			writeFileSync(join(dir, "fixture.zip"), collidingArchive(kind));
			git("add", "fixture.zip"); git("commit", "-q", "-m", "fixture");
			const hits = ps.scanGitObjects(join(dir, ".git"), { terms: [TERM], hashes: new Set() });
			strictEqual(hits.length, 2);
			strictEqual(hits[0]?.file, hits[1]?.file); // Printed locations deliberately still collide.
			const result = ps.applyRepoAllow(hits, [{ value: TERM, scopes: ["transport", "repo"] }], { home: HOME, user: "fixture" });
			deepStrictEqual(result.kept, [hits[1]]);
			strictEqual(result.allowedRepo, 1);
		}),
	})),
	{ name: "f2-fix2-archive-domain-is-shared-by-overlapping-findings", run: ({ ps }) => {
		const value = `${TERM}/suffix`;
		const approved = `${["pass", "word"].join("")}="${value}"`;
		const bytes = makeZip([
			{ name: "entry.txt", data: utf8(approved) },
			{ name: "entry.txt", data: utf8(`${" ".repeat(approved.indexOf(TERM))}${TERM}-extra`) },
		]);
		const hits = ps.scanBytes("fixture.zip", bytes, { terms: [TERM], hashes: new Set() });
		strictEqual(hits.length, 3);
		deepStrictEqual(ps.applyRepoAllow(hits, [{ value, scopes: ["transport", "repo"] }], { home: HOME, user: "fixture" }),
			{ kept: [hits[2]], allowedRepo: 2 });
	} },
	{ name: "f2-fix2-archive-domain-accumulates-every-approved-span", run: ({ ps }) => {
		const bytes = makeZip([
			{ name: "entry.txt", data: utf8(`${TERM} ${TERM}`) },
			{ name: "entry.txt", data: utf8(`${TERM}-extra`) },
		]);
		const hits = ps.scanBytes("fixture.zip", bytes, { terms: [TERM], hashes: new Set() });
		strictEqual(hits.length, 2);
		deepStrictEqual(ps.applyRepoAllow(hits, [{ value: TERM, scopes: ["transport", "repo"] }], { home: HOME, user: "fixture" }),
			{ kept: [hits[1]], allowedRepo: 1 });
	} },
	{ name: "f2-git-archive-permissions-stay-entry-local", run: ({ ps }) => withDir((dir) => {
		// Given: equal capture offsets in two entries, but only one exact approved token.
		const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8",
			env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
				GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture",
				GIT_AUTHOR_EMAIL: ["fixture", "example.invalid"].join("@"), GIT_COMMITTER_EMAIL: ["fixture", "example.invalid"].join("@") } });
		git("init", "-q", "-b", "dev");
		writeFileSync(join(dir, "fixture.zip"), makeZip([
			{ name: "approved.txt", data: utf8(TERM) }, { name: "unapproved.txt", data: utf8(`${TERM}-extra`) },
		]));
		git("add", "fixture.zip"); git("commit", "-q", "-m", "fixture");
		const hits = ps.scanGitObjects(join(dir, ".git"), { terms: [TERM], hashes: new Set() });
		strictEqual(hits.length, 2);
		deepStrictEqual(hits[0]?.occurrences?.map(({ start, end }) => [start, end]), hits[1]?.occurrences?.map(({ start, end }) => [start, end]));
		// When / Then: one entry cannot grant a span to the other entry of the same blob.
		const result = ps.applyRepoAllow(hits, [{ value: TERM, scopes: ["transport", "repo"] }], { home: HOME, user: "fixture" });
		deepStrictEqual(result.kept, [hits[1]]);
		strictEqual(result.allowedRepo, 1);
	}) },
	{ name: "f2-loader-retains-validated-repo-allow-snapshot", run: ({ ps }) => withDir((dir) => {
		const path = join(dir, "secrets", "baseline.json"), hashes = join(dir, "absent");
		const machine = { home: HOME, user: "PlorBin" };
		const file = { schemaVersion: 1, baselineId: "fixture", revision: 1, terms: [TERM], home: HOME, user: "other-machine",
			allow: [{ value: TERM, scopes: ["transport", "repo"] }, { value: "plorbin", scopes: ["transport", "repo"] }],
			exportedAt: "2000-01-01T00:00:00Z", gatewayVersion: "0.0.0" } as const;
		deepStrictEqual(writeBaselineAtomic(path, file), { ok: true });
		const loaded = ps.loadPrivateSet({ kind: "baseline", path, explicit: true }, hashes, machine);
		deepStrictEqual(writeBaselineAtomic(path, { ...file, allow: [] }), { ok: true });
		// When / Then: the retained snapshot removes only explicit repo grants, never the local account.
		const hits = ps.scanBytes("fixture.txt", utf8(`${TERM} plorbin`), loaded);
		deepStrictEqual(ps.applyRepoAllow(hits, loaded.allow, loaded.machine).kept.map(({ value }) => value), ["plorbin"]);
		for (const source of [hashOnlySource(), legacyListSource(join(dir, "legacy"))]) {
			writeFileSync(join(dir, "legacy"), TERM);
			const other = ps.loadPrivateSet(source, hashes, machine);
			deepStrictEqual(other.allow, []);
		}
	}) },
	{ name: "f2-empty-selected-lists-fail-before-machine-terms", run: ({ ps }) => withDir((dir) => {
		const path = join(dir, "legacy"), hashes = join(dir, "absent");
		const empty = (error: unknown) => error instanceof ps.RepoScanError && error.code === "private_scan_baseline_empty" && error.exitCode === 3;
		for (const text of ["", " \n# fixture comment\n"]) {
			writeFileSync(path, text);
			throws(() => ps.loadPrivateSet(legacyListSource(path), hashes, { home: HOME, user: "PlorBin" }), empty);
		}
		// JSON's empty result (no added term and no automatic account term) must use the same typed exit code.
		const json = { schemaVersion: 1 as const, baselineId: "fixture", revision: 0, terms: [], home: HOME, user: "",
			allow: [], exportedAt: "2000-01-01T00:00:00Z", gatewayVersion: "0.0.0" };
		writeBaselineAtomic(path, json);
		throws(() => ps.loadPrivateSet({ kind: "baseline", path, explicit: true }, hashes), empty);
		// Bug 268: the automatic account item alone is a usable baseline, and the machine term is scanned.
		writeBaselineAtomic(path, { ...json, user: "fixture" });
		deepStrictEqual(ps.loadPrivateSet({ kind: "baseline", path, explicit: true }, hashes, { home: HOME, user: "PlorBin" }).terms, ["plorbin"]);
		deepStrictEqual(ps.loadPrivateSet(hashOnlySource(), hashes, { home: HOME, user: "PlorBin" }).terms, ["plorbin"]);
	}) },
	{ name: "f2-unsupported-zip-method-errors-never-contain-entry-values", run: ({ ps }) => {
		const registered = ["zorb", "lax"].join("");
		const bytes = makeZip([{ name: `${registered}.txt`, data: utf8("fixture"), method: 12 }]);
		throws(() => ps.scanBytes("fixture.zip", bytes, { terms: [registered], hashes: new Set() }),
			(error: unknown) => error instanceof Error && !error.message.includes(registered) && error.message === "private_scan_zip_method");
	} },
	{ name: "object-exceptions-skip-only-listed-oids-and-never-tracked-files", run: ({ ps }) => withDir((dir) => {
		// Given: one synthetic sensitive blob, with fixed, non-personal commit metadata.
		const env = { ...process.env, HOME: dir, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
			GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.com", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
			GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" };
		const git = (...args: string[]) => {
			const run = Bun.spawnSync(["git", "-C", dir, ...args], { env });
			strictEqual(run.exitCode, 0, run.stderr.toString());
			return run.stdout.toString().trim();
		};
		git("init", "-q", "-b", "main");
		writeFileSync(join(dir, "fixture.txt"), `${HOME}/one\n`);
		git("add", "fixture.txt"); git("commit", "-q", "-m", "fixture");
		const scannerSet = { terms: [], hashes: new Set<string>() };
		const oldOid = git("rev-parse", "HEAD:fixture.txt");
		const exceptions = ps.parseObjectExceptions(JSON.stringify({ description: "synthetic retained object", objects: [oldOid] }));
		// When / Then: the old object is omitted; the live tracked file is not.
		strictEqual(ps.scanGitObjects(join(dir, ".git"), scannerSet).length, 1);
		deepStrictEqual(ps.scanGitObjects(join(dir, ".git"), scannerSet, exceptions), []);
		strictEqual(ps.scanTracked(dir, scannerSet).length, 1);
		writeFileSync(join(dir, "fixture.txt"), `${HOME}/two\n`);
		git("add", "fixture.txt"); git("commit", "-q", "-m", "changed fixture");
		const hits = ps.scanGitObjects(join(dir, ".git"), scannerSet, exceptions);
		strictEqual(hits.length, 1);
		ok(hits[0]?.file.includes(git("rev-parse", "HEAD:fixture.txt")));
		symlinkSync("fixture.txt", join(dir, "link.txt")); git("add", "link.txt");
		strictEqual(ps.scanTracked(dir, scannerSet).length, 1);
		throws(() => ps.scanGitObjects(join(dir, ".git"), scannerSet, new Set(["invalid"])), /private_scan_exceptions_invalid/);
	}) },
	{ name: "object-exceptions-reject-malformed-shapes-and-nonlowercase-oids", run: ({ ps }) => {
		// Given / When / Then: only the repository exception-file contract is accepted.
		for (const input of ["{", "null", "[]", "{}", '{"description":7,"objects":[]}',
			JSON.stringify({ description: "fixture", objects: ["a".repeat(39), "b".repeat(41)] }),
			JSON.stringify({ description: "fixture", objects: ["A".repeat(40)] }),
			JSON.stringify({ description: "fixture", objects: [17] })]) {
			throws(() => ps.parseObjectExceptions(input), /private_scan_exceptions_invalid/);
		}
		deepStrictEqual(ps.parseObjectExceptions('{"description":"fixture","objects":[]}'), new Set());
	} },
	{ name: "absent-hashes-skip-only-hash-comparison-not-generic-rules", run: ({ ps }) => withDir((dir) => {
		// Given: a synthetic repository without a hash file.
		const loaded = ps.loadPrivateSet(hashOnlySource(), join(dir, "missing"), { home: HOME, user: "" });
		// When: both an unregistered candidate and a home path are scanned.
		const found = ps.scanBytes("fixture.txt", utf8(`${TERM} ${HOME}/x`), loaded);
		// Then: absence is explicit, while generic findings remain active.
		strictEqual(loaded.hashCount, "absent");
		deepStrictEqual(found.map((hit) => hit.rule), ["user-home-path"]);
	}) },
	{ name: "hash-errors-fail-closed-while-valid-empty-hashes-report-zero", run: ({ ps }) => withDir((dir) => {
		// Given / When / Then: syntax, structure and read errors are not ENOENT.
		const hashes = join(dir, "hashes");
		for (const text of ["{", "null", "[]", "{}", JSON.stringify({ salt: "different", hashes: [] }),
			JSON.stringify({ salt: ps.HASH_SALT, hashes: [TERM] })]) {
			writeFileSync(hashes, text);
			throws(() => ps.loadPrivateSet(hashOnlySource(), hashes), /private_scan_hashes_invalid/);
		}
		throws(() => ps.loadPrivateSet(hashOnlySource(), dir), /private_scan_hashes_invalid/);
		writeFileSync(hashes, JSON.stringify({ salt: ps.HASH_SALT, hashes: [] }));
		strictEqual(ps.loadPrivateSet(hashOnlySource(), hashes).hashCount, 0);
	}) },
	{ name: "baseline-and-legacy-sources-retain-terms-and-machine-account", run: ({ ps }) => withDir((dir) => {
		// Given: an isolated valid baseline and its legacy equivalent.
		const path = join(dir, "secrets", "baseline.json"), hashes = join(dir, "absent");
		const file = { schemaVersion: 1, baselineId: "synthetic-baseline", revision: 2, terms: [LISTED], home: HOME, user: "fixture",
			allow: [], exportedAt: "2000-01-01T00:00:00Z", gatewayVersion: "0.0.0" } as const;
		deepStrictEqual(writeBaselineAtomic(path, file), { ok: true });
		const list = join(dir, "list"); writeFileSync(list, `${LISTED.toUpperCase()}\n`);
		// When / Then: every selected source adds only the local account, never home.
		for (const source of [{ kind: "baseline", path, explicit: true } as const, legacyListSource(list)]) {
			const result = ps.loadPrivateSet(source, hashes, { home: HOME, user: "PlorBin" });
			deepStrictEqual(result.terms, [LISTED, "plorbin"]);
			strictEqual(result.listTerms, 1);
			ok(!result.terms.includes(HOME));
		}
		deepStrictEqual(ps.loadPrivateSet(hashOnlySource(), hashes, { home: HOME, user: "PlorBin" }).terms, ["plorbin"]);
		writeFileSync(list, `${LISTED}\n${LISTED}\n`);
		const repeated = ps.loadPrivateSet(legacyListSource(list), hashes, { home: HOME, user: "PlorBin" });
		deepStrictEqual(repeated.terms, [LISTED, LISTED, "plorbin"]);
		strictEqual(ps.findPrivate(LISTED, repeated).filter((hit) => hit.rule === "private-list").length, 2);
	}) },
	{ name: "missing-and-invalid-selected-sources-never-fall-back", run: ({ ps }) => withDir((dir) => {
		// Given: missing and malformed explicit sources.
		const path = join(dir, "baseline"), hashes = join(dir, "absent");
		const missing = (error: unknown) => error instanceof ps.RepoScanError && error.exitCode === 3 && error.code === "private_scan_baseline_missing";
		// When / Then: missing is distinguished from invalid input, with no values in errors.
		throws(() => ps.loadPrivateSet({ kind: "missing" }, hashes), missing);
		throws(() => ps.loadPrivateSet({ kind: "baseline", path, explicit: true }, hashes), missing);
		throws(() => ps.loadPrivateSet(legacyListSource(path), hashes), missing);
		writeFileSync(path, "{", { mode: 0o600 });
		throws(() => ps.loadPrivateSet({ kind: "baseline", path, explicit: true }, hashes),
			(error: unknown) => error instanceof ps.RepoScanError && error.exitCode === 2 && error.code === "private_scan_baseline_invalid");
		throws(() => ps.loadPrivateSet(legacyListSource(dir), hashes),
			(error: unknown) => error instanceof ps.RepoScanError && error.exitCode === 2 && error.code === "private_scan_baseline_unreadable");
	}) },
	{ name: "term-occurrences-preserve-all-raw-tokens-and-original-coordinates", run: ({ ps }) => {
		// Given: public masking, case variants, percent/plus characters and repeated candidates.
		const text = `first\n${"owen-ever"}+${TERM}-extra ${TERM.toUpperCase()}%tail ${TERM}.${TERM}`;
		const found = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set([ps.hashTerm(TERM)]), terms: [TERM] });
		// When / Then: each finding keeps its count, but carries every original occurrence.
		deepStrictEqual(found.map((hit) => hit.rule), ["private-term", "private-list"]);
		const starts = [text.indexOf(TERM), text.indexOf(TERM.toUpperCase()), text.lastIndexOf(`${TERM}.`), text.lastIndexOf(TERM)];
		const expected = starts.map((start, index) => ({ start, end: start + TERM.length,
			token: index === 0 ? `+${TERM}-extra` : index === 1 ? `${TERM.toUpperCase()}%tail` : `${TERM}.${TERM}` }));
		for (const hit of found) deepStrictEqual(hit.occurrences, expected);
	} },
	{ name: "hashed-occurrences-map-composed-hangul-to-decomposed-original", run: ({ ps }) => {
		// Given: the matcher normalizes the raw Hangul candidate to NFC.
		const term = "\uac00\ub098", raw = term.normalize("NFD"), text = `owen-ever ${raw} ${raw}`;
		// When: the normalized candidate is hash registered.
		const found = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set([ps.hashTerm(term)]), terms: [] });
		// Then: offsets still select the original decomposed code units.
		strictEqual(found.length, 1);
		deepStrictEqual(found[0]?.occurrences, [text.indexOf(raw), text.lastIndexOf(raw)].map((start) => ({ start, end: start + raw.length, token: raw })));
	} },
	{ name: "hashed-occurrences-do-not-claim-unrelated-substrings", run: ({ ps }) => {
		// Given: only the standalone word produces the registered candidate.
		const text = `${TERM}${TERM} ${TERM}-extra`;
		// When / Then: a substring in the unrelated longer word has no occurrence.
		const found = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set([ps.hashTerm(TERM)]), terms: [] });
		deepStrictEqual(found[0]?.occurrences, [{ start: text.lastIndexOf(TERM), end: text.lastIndexOf(TERM) + TERM.length, token: `${TERM}-extra` }]);
	} },
	{ name: "rule-occurrences-use-capture-indices-and-canonical-quoted-values", run: ({ ps }) => {
		// Given: two identical captured values in separately quoted assignments.
		const value = `${TERM}-extra`, text = `clean\n${"owen-ever"} password="${value}" password="${value}"`;
		// When: the scanner keeps the rule engine's existing per-match findings.
		const found = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set<string>(), terms: [] }).filter((hit) => hit.rule === "credential-assignment");
		// Then: each capture has its own full-body range and remembered-value boundary.
		strictEqual(found.length, 2);
		deepStrictEqual(found.flatMap((hit) => hit.occurrences ?? []), [text.indexOf(value), text.lastIndexOf(value)].map((start) => ({ start, end: start + value.length, token: value })));
	} },
	{ name: "canonical-occurrences-can-own-a-multiline-record", run: ({ ps }) => {
		// Given: a PEM owns nested rule captures across the full file body.
		const email = ["fixture", "mail.invalidmail.org"].join("@");
		const record = `${"-----BEGIN "}PRIVATE KEY-----\n${email}\n${"-----END "}PRIVATE KEY-----`;
		const text = `prefix\n${record}\nsuffix`;
		// When / Then: the remembered record owns the full enclosing range, including the nested address.
		const hit = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set<string>(), terms: [] }).find((finding) => finding.rule === "email");
		deepStrictEqual(hit?.occurrences, [{ start: text.indexOf(record), end: text.indexOf(record) + record.length, token: record }]);
	} },
	{ name: "rule-capture-indices-distinguish-values-repeated-in-the-key", run: ({ ps }) => {
		// Given: indexOf(value) would incorrectly choose the assignment's key.
		const value = "password", text = `owen-ever password="${value}"`;
		// When / Then: the d-flag capture indices select only the quoted value.
		const hit = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set<string>(), terms: [] }).find((finding) => finding.rule === "credential-assignment");
		const start = text.indexOf('"') + 1;
		deepStrictEqual(hit?.occurrences, [{ start, end: start + value.length, token: value }]);
	} },
	{ name: "generic-occurrences-retain-each-matched-home-and-pattern", run: ({ ps }) => {
		// Given / When: generic detections appear on the second line.
		const text = `clean\n${HOME} ${MAC}`;
		const found = ps.scanBytes("fixture.txt", utf8(text), { hashes: new Set<string>(), terms: [] });
		// Then: every token is the raw match, not a widened private-term candidate.
		for (const value of [HOME, MAC]) deepStrictEqual(found.find((hit) => hit.value === value)?.occurrences,
			[{ start: text.indexOf(value), end: text.indexOf(value) + value.length, token: value }]);
	} },
	{ name: "dex-occurrences-use-disjoint-ranges-for-separate-decoded-strings", run: ({ ps }) => {
		// Given: two separate DEX strings contain the same registered value.
		const strings = [LISTED, `x ${LISTED}`], body = strings.join("\n");
		// When: both strings produce independent detections in one DEX file.
		const hits = ps.scanBytes("fixture.dex", makeDex({ strings }), { hashes: new Set<string>(), terms: [LISTED] });
		// Then: the decoded file view cannot falsely overlap independent occurrences.
		deepStrictEqual(hits.flatMap((hit) => hit.occurrences ?? []), [body.indexOf(LISTED), body.lastIndexOf(LISTED)]
			.map((start) => ({ start, end: start + LISTED.length, token: LISTED })));
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ ps: await import(join(root, "src/security/repo-scan.ts")) as Modules["ps"] });
