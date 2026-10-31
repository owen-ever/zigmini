import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { makeDex } from "../fixtures/private-dex.ts";

// Mutation guard tests for scripts/private-strings.ts (privacy audit, work 25c2b26a). They take the module as a parameter so the
// mutation run can execute them against a mutated copy. Every fixture value is synthetic; none is a real personal value.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/private-strings.ts";
export interface Modules { readonly ps: typeof import("../../scripts/private-strings.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function hashTerm", "export function candidates", "export function findPrivate", "export function binaryStrings",
	"export function zipEntries", "function isBinary", "function isZip", "export function scanBytes", "export function resolvePrivateList",
	"export function parseList", "export function loadPrivateSet", "export function homePaths", "export function tildeHome",
	"export function withUser", "export function scanTracked", "export function scanGitObjects",
].map((anchor) => ({ file: SCRIPT_FILE, anchor }));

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
		const blob = join8(new Uint8Array([0]), utf8(` ${HOME}/x ${MAC} `));
		deepStrictEqual(ps.scanBytes("blob.bin", blob, set(ps)).map((hit) => hit.rule), ["user-home-path"]);
	} },
	{ name: "dex-source-metadata-keeps-private-registrations-and-ordinary-hosts", run: ({ ps }) => {
		// Given: declared source metadata and an ordinary occurrence of its package.
		const host = ["fixture", "code", "internal"].join(".");
		const metadata = { packageName: host, file: "Source.common.kt", getter: "getValue" };
		const trace = `${host}.<get-value> (${metadata.file}:42)`;
		const metadataDex = makeDex({ strings: [trace], metadata });
		const ordinaryDex = makeDex({ strings: [host] });
		// When: the same host is also explicitly registered as private.
		const privateSet = { hashes: new Set([ps.hashTerm(host)]), terms: [host] };
		// Then: metadata findings are omitted, but ordinary registered content remains.
		deepStrictEqual(ps.scanBytes("metadata.dex", metadataDex, privateSet), [
			{ rule: "private-term", value: host, file: "metadata.dex" },
			{ rule: "private-list", value: host, file: "metadata.dex" },
		]);
		deepStrictEqual(ps.scanBytes("ordinary.dex", ordinaryDex, privateSet), [
			{ rule: "private-term", value: host, file: "ordinary.dex" },
			{ rule: "private-list", value: host, file: "ordinary.dex" },
			{ rule: "internal-host", value: host, file: "ordinary.dex" },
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

export const REPO_GUARDS: readonly Guard<Modules>[] = [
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
	{ name: "with-user-adds-the-mac-user-name-once", run: ({ ps }) => {
		const base = { hashes: new Set<string>(), terms: [LISTED] };
		deepStrictEqual(ps.withUser(base, "PlorBin").terms, [LISTED, "plorbin"]);
		deepStrictEqual(ps.withUser(base, "abc").terms, [LISTED, "abc"]);
		strictEqual(ps.withUser(base, "ab"), base);
		strictEqual(ps.withUser({ ...base, terms: ["plorbin"] }, "plorbin").terms.length, 1);
		deepStrictEqual(ps.findPrivate("by PLORBIN", ps.withUser({ hashes: new Set(), terms: [] }, "plorbin")).map((hit) => hit.value), ["plorbin"]);
	} },
	{ name: "scan-tracked-and-git-objects-read-files-commits-and-tags", run: ({ ps }) => withDir((dir) => {
		const env = { ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: `${TERM} ${HOME}`, GIT_AUTHOR_EMAIL: `t@${TERM}.kr`,
			GIT_COMMITTER_NAME: `${TERM} ${HOME}`, GIT_COMMITTER_EMAIL: `t@${TERM}.kr` };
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
		const found = (hits: readonly { rule: string; file: string; line?: number }[]) => hits.map((hit) => `${hit.rule} ${hit.file.split(" ").slice(0, 2).join(" ")}:${hit.line ?? "-"}`);
		deepStrictEqual(found(ps.scanTracked(dir, set(ps))), ["private-list a.txt:2", "private-term my app.apk!classes.dex:-"]);
		const objects = ps.scanGitObjects(join(dir, ".git"), set(ps)).map((hit) => `${hit.rule} ${hit.file.replace(/[0-9a-f]{40}/, "<id>")}:${hit.line ?? "-"}`).sort();
		deepStrictEqual(objects, ["private-list blob a.txt <id>:2", "private-list ref refs/tags/fix/fixture-id-4417:-", "private-term blob my app.apk <id>:-",
			"private-term commit <id>:5", "user-home-path tag <id>:6"]);
		rmSync(join(dir, "a.txt"));
		deepStrictEqual(found(ps.scanTracked(dir, set(ps))), ["private-term my app.apk!classes.dex:-"]);
	}) },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ ps: await import(join(root, "private-strings.ts")) as Modules["ps"] });
