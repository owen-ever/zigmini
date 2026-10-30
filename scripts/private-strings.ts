// Private string check for everything the npm package ships (privacy audit, work 25c2b26a).
// Three sources, none of which holds a personal value in plain text inside this repository:
//   1. scripts/private-strings.hashes.json: salted SHA-256 of the owner's names, accounts, domains and device ids.
//      A text matches when one of its word candidates (see candidates()) hashes to a listed value.
//   2. A plain list kept only on the release Mac (default ~/.zigmini-release/private-strings, or ZIGMINI_PRIVATE_STRINGS):
//      one value per line, matched as a case-insensitive substring. It holds ids, tokens and addresses of that Mac.
//   3. Generic patterns that need no personal value: MAC addresses, NAS volume paths and phone model numbers.
//   4. Home folder paths (a macOS or Linux home followed by a user name). Write a home folder as ~ instead.
// Binary files are read as their printable strings; a zip (the APK) is read entry by entry.
// The same checks cover every file git tracks and every object reachable from HEAD, dev and the tags (bug 163), run by test:all.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { dexStrings } from "./dex-strings.ts";
import { compileRules, scanLine, validateAllow } from "./secret-rules.ts";
import ruleConfig from "./secret-scan.rules.json";
import allowConfig from "./secret-scan.allow.json";
import type { Rule } from "./secret-rules.ts";

const EXPOSURE_RULES = compileRules(ruleConfig.rules as readonly Rule[]).filter((rule) => rule.id !== "user-home-path");
const EXPOSURE_ALLOW = validateAllow(allowConfig.allow);

export const HASH_SALT = "zigmini-private-strings-v1:";
export const HASHES_FILE = join(import.meta.dir, "private-strings.hashes.json");
export const LIST_ENV = "ZIGMINI_PRIVATE_STRINGS";

export interface PrivateSet {
	readonly hashes: ReadonlySet<string>;
	/** Lower-case plain values from the release Mac's list. */
	readonly terms: readonly string[];
}
export interface PrivateHit { readonly rule: string; readonly value: string }
export interface PrivateFinding extends PrivateHit { readonly file: string; readonly line?: number }

export const PATTERNS: readonly { readonly id: string; readonly regex: RegExp }[] = [
	// A run of exactly six colon-separated byte pairs; longer runs (certificate fingerprints) do not match.
	{ id: "mac-address", regex: /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:])/g },
	{ id: "nas-volume-path", regex: /\/volume\d+\//g },
	{ id: "phone-model", regex: /\bSM-[A-Z]\d{3}[A-Z]{0,2}\b/g },
];
/** Output limit of the git commands below (the whole repository history fits). */
const GIT_OUTPUT_LIMIT = 2 ** 30;

/** A home folder path where a path starts (line start, space, quote, bracket, = , : | < > or file://), not a "home" folder
 * inside another path such as ${dir}/home/x; group 1 is the user name. */
export const HOME_PATH = /(?<=^|[\s"'`(\[{<>=,:|]|file:\/\/)\/(?:Users|home)\/([A-Za-z0-9_][A-Za-z0-9._-]*)/g;
/** A loopback address names no person or machine, so a list value that is one is ignored (ws://127.0.0.1:18990 is the default bridge). */
const LOOPBACK = /^(?:(?:wss?|https?):\/\/)?(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|\[::1\]|::1)(?::\d+)?\/?$/;
/** User names that are not a person: the shared macOS folder, the Docker image user, the Emscripten virtual user of the
 * vendored ONNX runtime and placeholder names of tests. */
export const NON_PERSONAL_HOMES: ReadonlySet<string> = new Set(["Shared", "bun", "web_user", "x", "me", "example", "someone", "somebody", "qa"]);

/** Home folder paths of a text whose user name is not in NON_PERSONAL_HOMES. */
export function homePaths(text: string): string[] {
	return [...text.matchAll(HOME_PATH)].filter((match) => !NON_PERSONAL_HOMES.has(match[1]!)).map((match) => match[0]);
}

/** A path for a committed file: the home folder written as ~. */
export function tildeHome(text: string, home = homedir()): string {
	return home.length > 1 ? text.split(home).join("~") : text;
}

export function hashTerm(term: string): string {
	return createHash("sha256").update(HASH_SALT + term.normalize("NFC").toLowerCase()).digest("hex");
}

/** Every piece of a text that a hashed value can equal: words, their @ . _ - parts, dotted suffixes and 2-4 syllable Hangul runs. */
export function candidates(text: string): Set<string> {
	const out = new Set<string>();
	for (const token of text.normalize("NFC").toLowerCase().split(/[^a-z0-9\uac00-\ud7a3._@-]+/)) {
		const word = token.replace(/^[._@-]+|[._@-]+$/g, "");
		if (word.length < 2) continue;
		out.add(word);
		for (const part of word.split("@")) {
			out.add(part);
			const labels = part.split(".");
			for (let i = 1; i < labels.length - 1; i++) out.add(labels.slice(i).join("."));
			for (const piece of part.split(/[._-]/)) if (piece.length >= 2) out.add(piece);
		}
		for (const run of word.match(/[\uac00-\ud7a3]+/g) ?? []) {
			for (let size = 2; size <= Math.min(4, run.length); size++) {
				for (let i = 0; i + size <= run.length; i++) out.add(run.slice(i, i + size));
			}
		}
	}
	return out;
}

/** The public GitHub account of the repository: its name (also in github.com/owen-ever/...) and its noreply commit address.
 * They are public, so they are removed before the private value checks. The name directly before an @ of another domain
 * is kept, because that is a personal mail address. */
export const PUBLIC_ACCOUNT = new RegExp(String.raw`(?<![A-Za-z0-9._%+-])(?:215776236\+${"owen-ever"}@users\.noreply\.github\.com(?![A-Za-z0-9.-])|owen-ever(?![A-Za-z0-9_@-]|\.[A-Za-z0-9-]))`, "gi");

export function findPrivate(text: string, set: PrivateSet, binary = false, file?: string): PrivateHit[] {
	const hits: PrivateHit[] = [];
	const masked = text.replace(PUBLIC_ACCOUNT, " ");
	for (const candidate of candidates(masked)) if (set.hashes.has(hashTerm(candidate))) hits.push({ rule: "private-term", value: candidate });
	const lower = masked.toLowerCase();
	for (const term of set.terms) if (lower.includes(term) && !LOOPBACK.test(term)) hits.push({ rule: "private-list", value: term });
	if (!binary) for (const { id, regex } of PATTERNS) for (const match of text.matchAll(regex)) hits.push({ rule: id, value: match[0] });
	for (const path of homePaths(text)) hits.push({ rule: "user-home-path", value: path });
	for (const line of text.split("\n")) for (const { rule, value } of scanLine(line, EXPOSURE_RULES, EXPOSURE_ALLOW, file)) hits.push({ rule, value });
	return hits;
}

/** Printable runs (at least 4 characters) of a binary read as UTF-8 and as UTF-16LE at both byte alignments (Android resource tables use both encodings). */
export function binaryStrings(bytes: Uint8Array): string[] {
	const runs: string[] = [];
	const utf16 = (from: number) => {
		const size = bytes.length - from;
		return new TextDecoder("utf-16le").decode(bytes.subarray(from, from + size - (size % 2)));
	};
	for (const decoded of [new TextDecoder("utf-8").decode(bytes), utf16(0), utf16(1)]) {
		for (const run of decoded.split(/[^\x20-\x7e\uac00-\ud7a3]+/)) if (run.length >= 4) runs.push(run);
	}
	return runs;
}

export interface ZipEntry { readonly name: string; readonly data: Uint8Array }

/** Entries of a zip archive (stored or deflated), read from its central directory. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let end = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
		if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
	}
	if (end < 0) throw new Error("private_scan_zip_invalid");
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	const entries: ZipEntry[] = [];
	for (let n = 0; n < count; n++) {
		if (view.getUint32(at, true) !== 0x02014b50) throw new Error("private_scan_zip_invalid");
		const method = view.getUint16(at + 10, true);
		const size = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const local = view.getUint32(at + 42, true);
		const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const raw = bytes.subarray(start, start + size);
		if (method !== 0 && method !== 8) throw new Error(`private_scan_zip_method:${name}`);
		entries.push({ name, data: method === 0 ? raw : new Uint8Array(inflateRawSync(raw)) });
		at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
	}
	return entries;
}

function isBinary(bytes: Uint8Array): boolean {
	const n = Math.min(bytes.length, 8000);
	for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
	return false;
}

function isZip(file: string, bytes: Uint8Array): boolean {
	return /\.(?:apk|zip|jar|aar)$/i.test(file) && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/** Findings of one file: text line by line, a binary as its strings, a zip entry by entry (file "a.apk!classes.dex"). */
export function scanBytes(file: string, bytes: Uint8Array, set: PrivateSet): PrivateFinding[] {
	if (isZip(file, bytes)) return zipEntries(bytes).flatMap((entry) => scanBytes(`${file}!${entry.name}`, entry.data, set));
	const dex = dexStrings(bytes);
	if (dex !== null) return dex.flatMap(({ text, sourcePackage }) => findPrivate(text, set, true, file)
		// Only the proven source-package occurrence is metadata; private registrations and every other rule still apply.
		.filter((hit) => hit.rule !== "internal-host" || hit.value !== sourcePackage).map((hit) => ({ ...hit, file })));
	if (isBinary(bytes)) return findPrivate(binaryStrings(bytes).join("\n"), set, true, file).map((hit) => ({ ...hit, file }));
	const findings: PrivateFinding[] = [];
	new TextDecoder().decode(bytes).split("\n").forEach((text, index) => {
		for (const hit of findPrivate(text, set, false, file)) findings.push({ ...hit, file, line: index + 1 });
	});
	return findings;
}

export function scanPrivateFiles(root: string, files: readonly string[], set: PrivateSet): PrivateFinding[] {
	return files.flatMap((file) => scanBytes(file, readFileSync(join(root, file)), set));
}

/** The set plus the user name of this Mac (lower case), so a log line with the bare name also fails. */
export function withUser(set: PrivateSet, user = userInfo().username): PrivateSet {
	const name = user.toLowerCase();
	return name.length < 3 || set.terms.includes(name) ? set : { ...set, terms: [...set.terms, name] };
}

/** Findings in every file git tracks in a checkout (the working copy; deleted files and symbolic links are skipped). */
export function scanTracked(root: string, set: PrivateSet): PrivateFinding[] {
	const files = execFileSync("git", ["-C", root, "ls-files", "-z"], { maxBuffer: GIT_OUTPUT_LIMIT }).toString().split("\0").filter((file) => file !== "");
	return scanPrivateFiles(root, files.filter((file) => existsSync(join(root, file)) && !lstatSync(join(root, file)).isSymbolicLink()), set);
}

/** Refs whose objects the Git object check reads besides HEAD: the local dev, origin/dev and every tag. Other local and
 * remote-tracking branches, PR refs and any other ref belong to other work and are not read (user decision "작업 브랜치 + dev"). */
export const SCOPE_REF = /^refs\/(?:heads\/dev|remotes\/origin\/dev|tags\/.+)$/;

/** The exact positive traversal inputs, also available to the security evidence command without reading object contents. */
export function gitObjectScope(gitDir: string) {
	const git = (args: string[]) => execFileSync("git", ["--git-dir", gitDir, ...args], { maxBuffer: GIT_OUTPUT_LIMIT }).toString();
	const included: { readonly ref: string; readonly oid: string }[] = [];
	const excluded: { readonly ref: string; readonly oid: string }[] = [];
	for (const line of git(["for-each-ref", "--sort=refname", "--format=%(objectname) %(refname)"]).split("\n")) {
		if (line === "") continue;
		const [oid, ref] = line.split(" ");
		if (!oid || !ref) throw new Error("private_scan_git_ref_invalid");
		const inScope = SCOPE_REF.test(ref);
		(inScope ? included : excluded).push({ ref, oid });
	}
	const sourceSha = git(["rev-parse", "--revs-only", "HEAD"]).trim() || null;
	const roots = [...new Set([...included.map(({ oid }) => oid), ...(sourceSha ? [sourceSha] : [])])];
	return { included, excluded, sourceSha, roots };
}

/** Findings in the in-scope ref names and every blob, commit and annotated tag reachable from HEAD or an in-scope ref. A commit
 * or tag keeps its message but excludes identity header lines. A blob is named "blob <path>" by the first path that reaches it. */
export function scanGitObjects(gitDir: string, set: PrivateSet): PrivateFinding[] {
	const git = (args: string[], input?: string) => execFileSync("git", ["--git-dir", gitDir, ...args], { input, maxBuffer: GIT_OUTPUT_LIMIT });
	const scope = gitObjectScope(gitDir);
	const names = new Map<string, string>();
	for (const line of git(["rev-list", "--objects", "--stdin"], `${scope.roots.join("\n")}\n`).toString().split("\n")) {
		const [id, ...path] = line.split(" ");
		if (line !== "") names.set(id!, path.join(" "));
	}
	const refs = scope.included.map(({ ref }) => ref);
	const findings: PrivateFinding[] = refs.flatMap((ref) => findPrivate(ref, set).map((hit) => ({ ...hit, file: `ref ${ref}` })));
	const ids = [...names.keys()];
	const out = git(["cat-file", "--batch"], `${ids.join("\n")}\n`);
	let at = 0;
	for (const id of ids) {
		const end = out.indexOf(10, at);
		const [name, type, size] = out.subarray(at, end).toString().split(" ");
		if (name !== id) throw new Error(`private_scan_git_batch:${id}`);
		const body = out.subarray(end + 1, end + 1 + Number(size));
		at = end + 1 + Number(size) + 1;
		if (type === "tree") continue;
		const label = type === "blob" ? `blob ${names.get(id)} ${id}` : `${type} ${id}`;
		const content = type === "commit" || type === "tag" ? Buffer.from(body.toString().split("\n").map((line, index, lines) =>
			index < lines.indexOf("") && /^(?:author|committer|tagger) /.test(line) ? "" : line).join("\n")) : body;
		findings.push(...scanBytes(names.get(id) || label, content, set).map((hit) => ({ ...hit, file: label })));
	}
	return findings;
}

/** The release Mac's list path: ZIGMINI_PRIVATE_STRINGS, else ~/.zigmini-release/private-strings; null when the file is absent. */
export function resolvePrivateList(env: Readonly<Record<string, string | undefined>> = process.env, home = homedir()): string | null {
	const path = env[LIST_ENV] || join(home, ".zigmini-release", "private-strings");
	return existsSync(path) ? path : null;
}

/** Lines of a list file, trimmed and lower-cased; blank lines and # comments are skipped. */
export function parseList(text: string): string[] {
	return text.split("\n").map((line) => line.trim().toLowerCase()).filter((line) => line !== "" && !line.startsWith("#"));
}

export function loadPrivateSet(listPath: string | null, hashesFile = HASHES_FILE): PrivateSet {
	const parsed = JSON.parse(readFileSync(hashesFile, "utf8")) as { salt?: unknown; hashes?: unknown };
	if (parsed.salt !== HASH_SALT || !Array.isArray(parsed.hashes) || !parsed.hashes.every((hash) => typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash))) {
		throw new Error("private_scan_hashes_invalid");
	}
	return { hashes: new Set(parsed.hashes as string[]), terms: listPath === null ? [] : parseList(readFileSync(listPath, "utf8")) };
}
