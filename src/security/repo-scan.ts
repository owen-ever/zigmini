// Private string check for everything the npm package ships (privacy audit, work 25c2b26a).
// Three sources, none of which holds a personal value in plain text inside this repository:
//   1. scripts/private-strings.hashes.json: salted SHA-256 of the owner's names, accounts, domains and device ids.
//      A text matches when one of its word candidates (see candidates()) hashes to a listed value.
//   2. A plain list kept only on the release Mac (default ~/.zigmini-release/private-strings, or ZIGMINI_PRIVATE_STRINGS):
//      one value per line, matched as a case-insensitive substring. It holds ids, tokens and addresses of that Mac.
//   3. Generic patterns that need no personal value: MAC addresses, NAS volume paths and phone model numbers.
//   4. Home folder paths (a macOS or Linux home followed by a user name). Write a home folder as ~ instead.
// Binary files are read as their printable strings; a zip (the APK) is read entry by entry, and a PNG or JPEG without its
// compressed pixel data (bug 642, image-text.ts).
// The same checks cover every file git tracks and every object reachable from HEAD, dev and the tags (bug 163), run by test:all.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { codeReader } from "./code-pieces.ts";
import { dexStrings } from "./dex-strings.ts";
import { imageText } from "./image-text.ts";
import { findPrivate, HASH_SALT, machineTerms, normalizeTerm, PUBLIC_ACCOUNT, candidates, PATTERNS, homePathMatches } from "./terms.ts";
import type { PrivateHit as TermHit, PrivateSet } from "./terms.ts";
import { readBaseline, type BaselineAllow, type BaselineSource } from "./baseline.ts";
import { canonicalSecurityValue } from "../security-allow.ts";
import { compileRules, entropy, isAllowed, validateAllow, type Rule } from "./secret-rules.ts";
import ruleConfig from "./secret-scan.rules.json";
import allowConfig from "./secret-scan.allow.json";
import { cleanKey, loadCleanRecord, saveCleanRecord, scanFingerprint, type ScanCacheStats } from "./scan-cache.ts";
export {
	HASH_SALT, PATTERNS, HOME_PATH, NON_PERSONAL_HOMES, homePathMatches, homePaths, tildeHome, normalizeTerm, hashTerm,
	candidates, PUBLIC_ACCOUNT, findPrivate, machineTerms,
} from "./terms.ts";
export type { PrivateSet } from "./terms.ts";

export const HASHES_FILE = join(process.cwd(), "scripts", "private-strings.hashes.json");
const RULES = compileRules(ruleConfig.rules as readonly Rule[]).filter((rule) => rule.id !== "user-home-path")
	.map((rule) => ({ ...rule, regex: new RegExp(rule.regex.source, `${rule.regex.flags}d`) }));
const ALLOW = validateAllow(allowConfig.allow);
const GRAPHEMES = new Intl.Segmenter("en", { granularity: "grapheme" });

export interface PrivateOccurrence { readonly start: number; readonly end: number; readonly token: string }
export interface PrivateHit extends TermHit { readonly occurrences?: readonly PrivateOccurrence[] }
export interface PrivateFinding extends PrivateHit {
	readonly file: string;
	readonly line?: number;
	/** Opaque archive-entry domain, independent of duplicate names and printable separators. */
	readonly sourceId?: symbol;
	/** The lines around a text finding, for the git guard's card only (scanBlobs with excerpts). */
	readonly excerpt?: FindingExcerpt;
}

/** Lines `first`.. of a file around a finding, each cut at EXCERPT_LINE_CHARS; marks are the located values, by line and column. */
export interface FindingExcerpt {
	readonly first: number;
	readonly lines: readonly string[];
	readonly marks: readonly { readonly line: number; readonly start: number; readonly end: number }[];
}
export const EXCERPT_LINE_CHARS = 2000;
export interface LoadedPrivateSet extends PrivateSet {
	/** Report absent hashes separately from an empty, valid hash file. */
	readonly hashCount: number | "absent";
	readonly listTerms: number;
	readonly allow: readonly BaselineAllow[];
	readonly machine: { readonly home: string; readonly user: string };
}

/** This machine's account terms (normalized), which no repository allow entry passes. */
export function accountTerms(machine: { readonly home: string; readonly user: string }): ReadonlySet<string> {
	return new Set(machineTerms(machine).terms.map(normalizeTerm));
}

/** A finding the repository allow list can pass: not a home path, not an account term, and with located values to allow. */
export function repoAllowable(hit: PrivateFinding, accounts: ReadonlySet<string>): boolean {
	return hit.rule !== "user-home-path" && !accounts.has(normalizeTerm(hit.value)) && (hit.occurrences?.length ?? 0) > 0;
}

/** Exact approved tokens own spans in one file; every occurrence of a finding must be covered. */
export function applyRepoAllow(findings: readonly PrivateFinding[], allow: readonly BaselineAllow[], machine: { readonly home: string; readonly user: string }) {
	const accounts = accountTerms(machine);
	const values = new Set(allow.filter((entry) => entry.scopes.includes("repo") && !accounts.has(normalizeTerm(entry.value)))
		.map((entry) => normalizeTerm(entry.value)));
	const spans = new Map<string | symbol, PrivateOccurrence[]>();
	for (const hit of findings) for (const occurrence of hit.occurrences ?? []) {
		if (values.has(normalizeTerm(occurrence.token))) {
			const allowed = spans.get(hit.sourceId ?? hit.file) ?? [];
			allowed.push(occurrence);
			spans.set(hit.sourceId ?? hit.file, allowed);
		}
	}
	const kept = findings.filter((hit) => {
		if (!repoAllowable(hit, accounts)) return true;
		const allowedSpans = spans.get(hit.sourceId ?? hit.file) ?? [];
		return !hit.occurrences!.every((occurrence) => allowedSpans.some((span) => span.start <= occurrence.start && occurrence.end <= span.end));
	});
	return { kept, allowedRepo: findings.length - kept.length };
}

export class RepoScanError extends Error {
	constructor(readonly code: string, readonly exitCode: 2 | 3 = 2) { super(code); }
}

/** Parse the repository-local exception boundary once; only exact object IDs are accepted. */
export function parseObjectExceptions(text: string): ReadonlySet<string> {
	let input: unknown;
	try { input = JSON.parse(text); }
	catch (error) {
		if (error instanceof SyntaxError) throw new RepoScanError("private_scan_exceptions_invalid");
		throw error;
	}
	if (typeof input !== "object" || input === null || !("description" in input) || typeof input.description !== "string"
		|| !("objects" in input) || !Array.isArray(input.objects)
		|| !input.objects.every((oid): oid is string => typeof oid === "string" && /^[0-9a-f]{40}$/.test(oid))) {
		throw new RepoScanError("private_scan_exceptions_invalid");
	}
	return new Set(input.objects);
}

/** Keep offsets through the public-account replacement and Unicode normalization. */
function mappedText(text: string, normalized: boolean) {
	const starts: number[] = [], ends: number[] = [];
	let masked = "", at = 0;
	for (const match of text.matchAll(PUBLIC_ACCOUNT)) {
		for (; at < match.index; at++) { masked += text[at]; starts.push(at); ends.push(at + 1); }
		masked += " "; starts.push(match.index); ends.push(match.index + match[0].length);
		at = match.index + match[0].length;
	}
	for (; at < text.length; at++) { masked += text[at]; starts.push(at); ends.push(at + 1); }
	const mappedStarts: number[] = [], mappedEnds: number[] = [];
	for (const { segment, index } of GRAPHEMES.segment(masked)) {
		const transformed = (normalized ? segment.normalize("NFC") : segment).toLowerCase();
		for (let i = 0; i < transformed.length; i++) {
			mappedStarts.push(starts[index] ?? 0);
			mappedEnds.push(ends[index + segment.length - 1] ?? text.length);
		}
	}
	return { text: (normalized ? masked.normalize("NFC") : masked).toLowerCase(), starts: mappedStarts, ends: mappedEnds };
}

function termOccurrences(text: string, hit: TermHit): PrivateOccurrence[] {
	const mapped = mappedText(text, hit.rule === "private-term");
	const occurrences: PrivateOccurrence[] = [];
	const ranges = hit.rule === "private-term"
		? [...mapped.text.matchAll(/[a-z0-9\uac00-\ud7a3._@-]+/g)].filter((match) => candidates(match[0]).has(hit.value))
			.map((match) => ({ start: match.index, end: match.index + match[0].length }))
		: [{ start: 0, end: mapped.text.length }];
	const publicRanges = [...text.matchAll(PUBLIC_ACCOUNT)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
	const tokenCharacter = (at: number) => /[A-Za-z0-9\uac00-\ud7a3._%+@-]/.test(text[at] ?? "")
		&& !publicRanges.some((range) => at >= range.start && at < range.end);
	for (const range of ranges) {
		let at = mapped.text.indexOf(hit.value, range.start);
		while (hit.value.length > 0 && at >= range.start && at + hit.value.length <= range.end) {
			const start = mapped.starts[at], end = mapped.ends[at + hit.value.length - 1];
			if (start !== undefined && end !== undefined) {
				let from = start, to = end;
				while (from > 0 && tokenCharacter(from - 1)) from--;
				while (to < text.length && tokenCharacter(to)) to++;
				occurrences.push({ start, end, token: text.slice(from, to) });
			}
			at = mapped.text.indexOf(hit.value, at + 1);
		}
	}
	return occurrences;
}

/**
 * Enrich existing detections without changing their order or values. `inCode` tells whether a range of `body` is code: a server
 * name there is a property or a module, so its detection goes (bug 832).
 */
function locatedPrivate(text: string, set: PrivateSet, binary: boolean, file?: string, body = text, offset = 0,
	inCode: (start: number, end: number) => boolean = () => false): PrivateHit[] {
	const hits = findPrivate(text, set, binary, file);
	if (hits.length === 0) return [];
	const positions = new Map<string, (PrivateOccurrence[] | null)[]>();
	const remember = (rule: string, value: string, occurrence: PrivateOccurrence | null) => {
		const key = JSON.stringify([rule, value]);
		const list = positions.get(key) ?? [];
		list.push(occurrence && [occurrence]); positions.set(key, list);
	};
	for (const { id, regex } of PATTERNS) for (const match of text.matchAll(regex)) {
		remember(id, match[0], { start: match.index, end: match.index + match[0].length, token: match[0] });
	}
	for (const match of homePathMatches(text)) {
		remember("user-home-path", match[0], { start: match.index, end: match.index + match[0].length, token: match[0] });
	}
	let lineOffset = 0;
	for (const line of text.split("\n")) {
		for (const rule of RULES) for (const match of line.matchAll(rule.regex)) {
			const value = match[rule.group ?? 0], range = match.indices?.[rule.group ?? 0];
			if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, file)) continue;
			const start = lineOffset + range[0], end = lineOffset + range[1];
			if (rule.id === "internal-host" && inCode(offset + start, offset + end)) { remember(rule.id, value, null); continue; }
			const token = canonicalSecurityValue(body, rule.id, offset + start, offset + end);
			// The canonical value is a body substring enclosing this capture, not necessarily the first equal string.
			const tokenStart = body.lastIndexOf(token, offset + start);
			remember(rule.id, value, { start: tokenStart - offset, end: tokenStart + token.length - offset, token });
		}
		lineOffset += line.length + 1;
	}
	return hits.flatMap((hit) => {
		const occurrences = hit.rule === "private-list" || hit.rule === "private-term" ? termOccurrences(text, hit)
			: positions.get(JSON.stringify([hit.rule, hit.value]))?.shift();
		if (occurrences === null) return [];
		return [{ ...hit, occurrences: (occurrences ?? []).map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end + offset })) }];
	});
}

/** Output limit of one git command below; object contents are read in batches of GIT_BATCH_BYTES, so history size never reaches it. */
const GIT_OUTPUT_LIMIT = 2 ** 30;

/**
 * Bug 468: one `cat-file --batch` read holds at most this many object bytes. A single read of every object reached 1 GiB once
 * the history grew past it and the scan failed with ENOBUFS; an object larger than this is read alone.
 * Bug 455: the whole output of one read is in memory several times while it is collected, so a read of 256 MiB took the Git
 * object phase of a 629 MB history to 3.0 GB RSS (1.7 GB with 32 MiB, about the same as one object per read).
 */
export const GIT_BATCH_BYTES = 32 * 2 ** 20;

/** [ids] in their order, cut into runs whose object [sizes] add up to at most [budget] bytes; an oversized object is a run alone. */
export function objectBatches(ids: readonly string[], sizes: ReadonlyMap<string, number>, budget: number): string[][] {
	const batches: string[][] = [];
	let batch: string[] = [];
	let bytes = 0;
	for (const id of ids) {
		const size = sizes.get(id) ?? 0;
		if (batch.length > 0 && bytes + size > budget) {
			batches.push(batch);
			batch = [];
			bytes = 0;
		}
		batch.push(id);
		bytes += size;
	}
	if (batch.length > 0) batches.push(batch);
	return batches;
}

/**
 * Bug 455: a binary is decoded this many bytes at a time. Decoding a whole binary at once, splitting it on every
 * non-printable character and joining the runs took about 30 bytes of memory per input byte (a 32 MiB binary: 923 MiB).
 */
export const BINARY_WINDOW_BYTES = 2 ** 20;
/**
 * Bug 455: the printable runs of a binary are checked in texts of about this many characters (see scanBinary). One check of
 * a text takes about 400 bytes of memory per character (word candidates, rule matches, lines), so the strings of a 32 MiB
 * random binary (about 2 million characters) took 800 MiB as one text.
 */
export const BINARY_TEXT_CHARS = 256 * 2 ** 10;
const PRINTABLE = /[\x20-\x7e\uac00-\ud7a3]/;
/** Only runs that are kept: matching every printable run made one match object per stray printable byte of random data. */
const PRINTABLE_RUN = /[\x20-\x7e\uac00-\ud7a3]{4,}/g;

/**
 * Printable runs (at least 4 characters) of a binary read as UTF-8 and as UTF-16LE at both byte alignments (Android resource
 * tables use both encodings). The bytes are decoded [window] bytes at a time with a streaming decoder, and a run that reaches
 * the end of a window is carried into the next one, so the runs are the same as those of one decode of the whole binary.
 * A last odd byte of UTF-16LE decodes to U+FFFD, which is not printable, so it ends a run like any other separator.
 */
export function* binaryStrings(bytes: Uint8Array, window = BINARY_WINDOW_BYTES): Generator<string> {
	const end = bytes.length;
	for (const [encoding, from] of [["utf-8", 0], ["utf-16le", 0], ["utf-16le", 1]] as const) {
		const decoder = new TextDecoder(encoding);
		let carry = "";
		for (let at = from; at < end; at += window) {
			const last = at + window >= end;
			const decoded = decoder.decode(bytes.subarray(at, Math.min(at + window, end)), { stream: !last });
			// The printable run at the end of a window may go on in the next one: it is carried whole, whatever its length.
			let tail = decoded.length;
			if (!last) while (tail > 0 && PRINTABLE.test(decoded[tail - 1]!)) tail--;
			if (tail === 0 && !last) {
				carry += decoded;
				continue;
			}
			const text = carry + decoded;
			carry = decoded.slice(tail);
			const complete = text.length - carry.length;
			for (const match of text.matchAll(PRINTABLE_RUN)) {
				if (match.index >= complete) break;
				yield match[0];
			}
		}
	}
}

/**
 * Findings of a binary: its printable runs joined by "\n" are one text, checked in pieces of whole runs of about
 * BINARY_TEXT_CHARS characters (bug 455). A run never contains "\n", and no rule matches across one, so every piece holds the
 * same matches as the whole text. Only the approval token of a match inside a quote or key block that is still open at the end
 * of a piece ends there instead of at the end of the whole text; a binary under BINARY_TEXT_CHARS is one piece. The pieces are merged into the result of one check of the whole text: a private term or
 * listed value once per binary with the occurrences of every piece, then home paths, then the other rules, all at their
 * offsets in the whole text.
 */
export function scanBinary(file: string, bytes: Uint8Array, set: PrivateSet, textChars = BINARY_TEXT_CHARS, window = BINARY_WINDOW_BYTES): PrivateFinding[] {
	const terms = new Map<string, PrivateOccurrence[]>(), listed = new Map<string, PrivateOccurrence[]>();
	const homes: PrivateHit[] = [], others: PrivateHit[] = [];
	let runs: string[] = [], chars = 0, offset = 0;
	const check = () => {
		const text = runs.join("\n");
		const seen = new Set<string>();
		for (const hit of locatedPrivate(text, set, true, file)) {
			const occurrences = (hit.occurrences ?? []).map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end + offset }));
			if (hit.rule === "private-term" || hit.rule === "private-list") {
				// A value listed twice is reported twice with the same occurrences; take them from its first report only.
				const key = `${hit.rule}\0${hit.value}`;
				if (seen.has(key)) continue;
				seen.add(key);
				const values = hit.rule === "private-term" ? terms : listed;
				values.set(hit.value, [...values.get(hit.value) ?? [], ...occurrences]);
			} else (hit.rule === "user-home-path" ? homes : others).push({ ...hit, occurrences });
		}
		offset += text.length + 1;
		runs = [];
		chars = 0;
	};
	for (const run of binaryStrings(bytes, window)) {
		if (chars > 0 && chars + run.length > textChars) check();
		runs.push(run);
		chars += run.length + 1;
	}
	check();
	return [
		...[...terms].map(([value, occurrences]) => ({ rule: "private-term", value, occurrences })),
		...set.terms.filter((term) => listed.has(term)).map((value) => ({ rule: "private-list", value, occurrences: listed.get(value) ?? [] })),
		...homes, ...others,
	].map((hit) => ({ ...hit, file }));
}

export interface ZipEntry { readonly name: string; readonly data: Uint8Array }

/** Entries of a zip archive (stored or deflated), read from its central directory. Each entry is inflated only when it is
 * reached, so a caller holds one inflated entry at a time (bug 455). */
export function* zipEntries(bytes: Uint8Array): Generator<ZipEntry> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let end = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
		if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
	}
	if (end < 0) throw new Error("private_scan_zip_invalid");
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	for (let n = 0; n < count; n++) {
		if (view.getUint32(at, true) !== 0x02014b50) throw new Error("private_scan_zip_invalid");
		const method = view.getUint16(at + 10, true);
		const size = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const local = view.getUint32(at + 42, true);
		const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const raw = bytes.subarray(start, start + size);
		if (method !== 0 && method !== 8) throw new RepoScanError("private_scan_zip_method");
		const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		yield { name, data: method === 0 ? raw : new Uint8Array(inflateRawSync(raw)) };
		at = next;
	}
}

function isBinary(bytes: Uint8Array): boolean {
	const n = Math.min(bytes.length, 8000);
	for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
	return false;
}

function isZip(file: string, bytes: Uint8Array): boolean {
	return /\.(?:apk|zip|jar|aar)$/i.test(file) && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/** Findings of one file: text line by line, a binary as its strings, a zip entry by entry (file "a.apk!classes.dex"), a
 * picture as the strings of its text-bearing parts.
 * Bug 770: `clean` holds the text lines a check of this same name and set already found clean. What a line gives depends only
 * on the line, the name and the set, so those lines are not checked again, and the lines found clean here are added. A line with
 * a server name that may be code depends on the file around it as well (bug 832), so it is checked in every version. */
export function scanBytes(file: string, bytes: Uint8Array, set: PrivateSet, clean?: Set<string>): PrivateFinding[] {
	if (isZip(file, bytes)) {
		const findings: PrivateFinding[] = [];
		for (const entry of zipEntries(bytes)) {
			const sourceId = Symbol();
			findings.push(...scanBytes(`${file}!${entry.name}`, entry.data, set).map((hit) => ({ ...hit, sourceId: hit.sourceId ?? sourceId })));
		}
		return findings;
	}
	const dex = dexStrings(bytes);
	if (dex !== null) {
		const body = dex.map(({ text }) => text).join("\n");
		let offset = 0;
		return dex.flatMap(({ text, sourcePackage }) => {
			// Only the proven source-package occurrence is metadata; private registrations and every other rule still apply.
			const found = locatedPrivate(text, set, true, file, body, offset)
				.filter((hit) => hit.rule !== "internal-host" || hit.value !== sourcePackage).map((hit) => ({ ...hit, file }));
			offset += text.length + 1;
			return found;
		});
	}
	// Bug 642: compressed pixels hold email-shaped runs by chance; a malformed picture is read whole like any binary.
	const image = imageText(bytes);
	if (image !== null) return scanBinary(file, image, set);
	if (isBinary(bytes)) return scanBinary(file, bytes, set);
	const findings: PrivateFinding[] = [];
	const body = new TextDecoder().decode(bytes);
	const inCode = codeReader(file, body);
	let offset = 0;
	body.split("\n").forEach((text, index) => {
		if (!clean?.has(text)) {
			let judged = false;
			const hits = locatedPrivate(text, set, false, file, body, offset, (start, end) => { judged = true; return inCode(start, end); });
			for (const hit of hits) findings.push({ ...hit, file, line: index + 1 });
			// An exact copy: a line cut out of `body` would keep the whole version of the file in memory.
			if (hits.length === 0 && !judged) clean?.add(Buffer.from(text, "utf16le").toString("utf16le"));
		}
		offset += text.length + 1;
	});
	return findings;
}

/**
 * Bug 455: what the working-copy phase and the Git object phase of one run share. The `all` scope checked every file of HEAD
 * twice, once as a working-copy file and once as a Git blob. The findings of one check depend only on the bytes and the name,
 * so a blob with the ID and name of a checked working-copy file takes that file's findings instead of being read again.
 */
export interface ScanPass {
	/** Findings of each checked working-copy file, by trackedKey(its Git blob ID, its path). */
	readonly tracked: Map<string, readonly PrivateFinding[]>;
	/** Hears (phase, done, total) before the first and after each file or object of a phase. */
	readonly progress?: (phase: "tracked" | "git", done: number, total: number) => void;
}

const trackedKey = (oid: string, path: string) => `${oid}\0${path}`;
/** The ID Git gives these bytes as a blob (SHA-1 object format; a SHA-256 repository never matches, so nothing is reused). */
const blobId = (bytes: Uint8Array) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

export function scanPrivateFiles(root: string, files: readonly string[], set: PrivateSet, pass?: ScanPass): PrivateFinding[] {
	const findings: PrivateFinding[] = [];
	pass?.progress?.("tracked", 0, files.length);
	files.forEach((file, index) => {
		const bytes = readFileSync(join(root, file));
		const found = scanBytes(file, bytes, set);
		pass?.tracked.set(trackedKey(blobId(bytes), file), found);
		findings.push(...found);
		pass?.progress?.("tracked", index + 1, files.length);
	});
	return findings;
}

/** Findings in every file git tracks in a checkout (the working copy; deleted files and symbolic links are skipped). */
export function scanTracked(root: string, set: PrivateSet, pass?: ScanPass): PrivateFinding[] {
	const files = execFileSync("git", ["-C", root, "ls-files", "-z"], { maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true }).toString().split("\0").filter((file) => file !== "");
	return scanPrivateFiles(root, files.filter((file) => existsSync(join(root, file)) && !lstatSync(join(root, file)).isSymbolicLink()), set, pass);
}

/** One file version the git guard checks: its path and the blob that holds its content. */
export interface BlobEntry { readonly path: string; readonly oid: string }
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function gitText(root: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
	return execFileSync("git", ["-C", root, ...args], { env, maxBuffer: GIT_OUTPUT_LIMIT, stdio: ["pipe", "pipe", "pipe"], windowsHide: true }).toString();
}

/** `git diff --raw -z` records of added, changed, renamed or retyped files (rename detection off): the new blob per path. */
function rawEntries(text: string): BlobEntry[] {
	const parts = text.split("\0");
	const entries: BlobEntry[] = [];
	for (let i = 0; i + 1 < parts.length; i += 2) {
		const meta = parts[i]!, path = parts[i + 1]!;
		const fields = meta.replace(/^:/, "").split(" ");
		const mode = fields[1], oid = fields[3];
		// A gitlink (160000) names a commit of another repository, not file content.
		if (oid && mode !== "160000" && !/^0+$/.test(oid)) entries.push({ path, oid });
	}
	return entries;
}

/**
 * The files a commit of the current index adds or changes: the index (GIT_INDEX_FILE when set, as in a pre-commit hook or
 * `git commit -a`) against HEAD, or against the empty tree before the first commit. Deleted files are not content.
 */
export function stagedEntries(root: string, env: NodeJS.ProcessEnv = process.env): BlobEntry[] {
	const head = (() => {
		try { return gitText(root, ["rev-parse", "--verify", "-q", "HEAD"], env).trim(); }
		catch { return EMPTY_TREE; }
	})() || EMPTY_TREE;
	return rawEntries(gitText(root, ["diff-index", "--cached", "--raw", "-z", "--no-renames", "--diff-filter=ACMRT", "--abbrev=40", head], env));
}

/**
 * The files each pushed commit adds or changes, at that commit (operator decision, work 4e1eada5 command 3): a value added
 * in one commit and removed in the next is still pushed in history, so every commit of the range counts, compared with
 * its first parent. The range is `base..tip`, or tip minus everything the remote already has. A blob seen once is kept once.
 */
export function rangeEntries(root: string, tip: string, from: { readonly base?: string; readonly remote?: string }, env: NodeJS.ProcessEnv = process.env): BlobEntry[] {
	const range = from.base !== undefined ? [`${from.base}..${tip}`] : [tip, "--not", `--remotes=${from.remote ?? ""}`];
	if (from.base === undefined && !from.remote) throw new RepoScanError("private_scan_range_invalid");
	const commits = gitText(root, ["rev-list", "--reverse", ...range, "--"], env).split("\n").filter((line) => line !== "");
	const seen = new Set<string>();
	const entries: BlobEntry[] = [];
	for (const commit of commits) {
		const parent = gitText(root, ["rev-list", "--parents", "-n", "1", commit], env).trim().split(" ")[1] ?? EMPTY_TREE;
		for (const entry of rawEntries(gitText(root, ["diff-tree", "-r", "--raw", "-z", "--no-renames", "--diff-filter=ACMRT", "--abbrev=40", parent, commit], env))) {
			if (seen.has(entry.oid)) continue;
			seen.add(entry.oid);
			entries.push(entry);
		}
	}
	return entries;
}

/**
 * The finding's line with one line before and after it, and where its located values sit in them (a text file only).
 * Occurrence offsets are offsets in the decoded file text (see scanBytes).
 */
export function findingExcerpt(text: string, hit: PrivateFinding): FindingExcerpt | null {
	if (hit.line === undefined) return null;
	const all = text.split("\n");
	const starts: number[] = [];
	let offset = 0;
	for (const line of all) { starts.push(offset); offset += line.length + 1; }
	const first = Math.max(1, hit.line - 1), last = Math.min(all.length, hit.line + 1);
	const lines = all.slice(first - 1, last).map((line) => line.replace(/\r$/, "").slice(0, EXCERPT_LINE_CHARS));
	const marks: { line: number; start: number; end: number }[] = [];
	for (const occurrence of hit.occurrences ?? []) {
		for (let line = first; line <= last; line++) {
			const from = starts[line - 1]!, width = lines[line - first]!.length;
			const start = Math.max(0, occurrence.start - from), end = Math.min(width, occurrence.end - from);
			if (start < end) marks.push({ line, start, end });
		}
	}
	return { first, lines, marks };
}

/**
 * Findings in the given blobs, named by their path; `progress` hears (done, total) before the first and after each blob.
 * With `excerpts`, each text finding carries the lines around it (findingExcerpt) for the git guard's card.
 */
export function scanBlobs(root: string, entries: readonly BlobEntry[], set: PrivateSet, progress?: (done: number, total: number) => void,
	env: NodeJS.ProcessEnv = process.env, excerpts = false): PrivateFinding[] {
	progress?.(0, entries.length);
	const findings: PrivateFinding[] = [];
	entries.forEach((entry, index) => {
		const body = execFileSync("git", ["-C", root, "cat-file", "blob", entry.oid], { env, maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true });
		const found = scanBytes(entry.path, body, set);
		const text = excerpts && found.some((hit) => hit.line !== undefined) ? new TextDecoder().decode(body) : null;
		findings.push(...(text === null ? found : found.map((hit) => {
			const excerpt = findingExcerpt(text, hit);
			return excerpt === null ? hit : { ...hit, excerpt };
		})));
		progress?.(index + 1, entries.length);
	});
	return findings;
}

/** Refs whose objects the Git object check reads besides HEAD: the local dev, origin/dev and every tag. Other local and
 * remote-tracking branches, PR refs and any other ref belong to other work and are not read (user decision "작업 브랜치 + dev"). */
export const SCOPE_REF = /^refs\/(?:heads\/dev|remotes\/origin\/dev|tags\/.+)$/;

/** The exact positive traversal inputs, also available to the security evidence command without reading object contents. */
export function gitObjectScope(gitDir: string) {
	const git = (args: string[]) => execFileSync("git", ["--git-dir", gitDir, ...args], { maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true }).toString();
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

/** Improvement 472: the clean-object record a Git object check reads and extends (src/security/scan-cache.ts). */
export interface GitObjectCache {
	readonly file: string;
	/** Every check input that is neither an object, the private set nor the scanner code: the baseline revision and allow list. */
	readonly context: unknown;
	readonly onStats?: (stats: ScanCacheStats) => void;
}

function openObjectCache(cache: GitObjectCache, set: PrivateSet) {
	const fingerprint = scanFingerprint(set, cache.context);
	return { cache, fingerprint, ...loadCleanRecord(cache.file, fingerprint) };
}

/** Findings in the in-scope ref names and every blob, commit and annotated tag reachable from HEAD or an in-scope ref. A commit
 * or tag keeps its message but excludes identity header lines. A blob is named "blob <path>" by the first path that reaches it.
 * With a cache, an object the record holds as clean under the same inputs is not read again (improvement 472). With a pass, a
 * blob the working-copy phase checked under the same name takes those findings (bug 455). */
export function scanGitObjects(gitDir: string, set: PrivateSet, exceptions: ReadonlySet<string> = new Set(), batchBytes = GIT_BATCH_BYTES,
	cache?: GitObjectCache, pass?: ScanPass): PrivateFinding[] {
	if ([...exceptions].some((oid) => !/^[0-9a-f]{40}$/.test(oid))) throw new RepoScanError("private_scan_exceptions_invalid");
	const git = (args: string[], input?: string) => execFileSync("git", ["--git-dir", gitDir, ...args], { input, maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true });
	const scope = gitObjectScope(gitDir);
	const names = new Map<string, string>();
	for (const line of git(["rev-list", "--objects", "--stdin"], `${scope.roots.join("\n")}\n`).toString().split("\n")) {
		const [id, ...path] = line.split(" ");
		if (line !== "") names.set(id!, path.join(" "));
	}
	const refs = scope.included.map(({ ref }) => ref);
	const findings: PrivateFinding[] = refs.flatMap((ref) => locatedPrivate(ref, set, false).map((hit) => ({ ...hit, file: `ref ${ref}` })));
	const ids = [...names.keys()].filter((id) => !exceptions.has(id));
	if (ids.length === 0) return findings;
	const sizes = new Map<string, number>();
	const types = new Map<string, string>();
	for (const line of git(["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], `${ids.join("\n")}\n`).toString().split("\n")) {
		if (line === "") continue;
		const [id, type, size] = line.split(" ");
		if (!/^\d+$/.test(size ?? "")) throw new Error(`private_scan_git_batch:${id}`);
		sizes.set(id!, Number(size));
		types.set(id!, type!);
	}
	const labelOf = (id: string, type: string) => type === "blob" ? `blob ${names.get(id)} ${id}` : `${type} ${id}`;
	const fileOf = (id: string, type: string) => names.get(id) || labelOf(id, type);
	const record = cache === undefined ? null : openObjectCache(cache, set);
	const entries = record?.keys.size ?? 0;
	// A tree holds names and IDs only; the objects it names are checked themselves.
	const checked = ids.filter((id) => types.get(id) !== "tree");
	const pending = record === null ? checked : checked.filter((id) => !record.keys.has(cleanKey(id, fileOf(id, types.get(id)!))));
	let added = 0, done = 0;
	// Findings by object, reported in the order of `pending` whether an object was read or reused.
	const results = new Map<string, PrivateFinding[]>();
	const checkedAs = (id: string, file: string, found: readonly PrivateFinding[]) => {
		if (found.length === 0) {
			if (record !== null) {
				record.keys.add(cleanKey(id, file));
				added++;
			}
		} else {
			const label = labelOf(id, types.get(id)!);
			// A reused archive entry gets its own approval domain, as a second check of the bytes would give it.
			const domains = new Map<symbol, symbol>();
			const domain = (source: symbol) => domains.get(source) ?? domains.set(source, Symbol()).get(source)!;
			results.set(id, found.map((hit) => ({ ...hit, file: `${label}${hit.file.slice(file.length)}`,
				...(hit.sourceId === undefined ? {} : { sourceId: domain(hit.sourceId) }) })));
		}
		pass?.progress?.("git", ++done, pending.length);
	};
	pass?.progress?.("git", 0, pending.length);
	const toRead: string[] = [];
	for (const id of pending) {
		const file = fileOf(id, types.get(id)!);
		const found = types.get(id) === "blob" ? pass?.tracked.get(trackedKey(id, file)) : undefined;
		if (found === undefined) toRead.push(id);
		else checkedAs(id, file, found);
	}
	// Bug 770: Git keeps every version of a file, and one version differs from another in a few lines. 1,605 of the 1,966 MB this
	// check read were such versions, and each of their lines was checked again. The versions of one name are now read one after
	// another and share the lines found clean, so every line of every version is still compared but a repeated one is checked once.
	const versions = new Map<string, string[]>();
	for (const id of toRead) {
		const file = fileOf(id, types.get(id)!);
		const ids = versions.get(file);
		if (ids === undefined) versions.set(file, [id]);
		else ids.push(id);
	}
	let current = "";
	let clean = new Set<string>();
	for (const batch of objectBatches([...versions.values()].flat(), sizes, batchBytes)) {
		const out = git(["cat-file", "--batch"], `${batch.join("\n")}\n`);
		let at = 0;
		for (const id of batch) {
			const end = out.indexOf(10, at);
			const [name, type, size] = out.subarray(at, end).toString().split(" ");
			if (name !== id) throw new Error(`private_scan_git_batch:${id}`);
			const body = out.subarray(end + 1, end + 1 + Number(size));
			at = end + 1 + Number(size) + 1;
			const content = type === "commit" || type === "tag" ? Buffer.from(body.toString().split("\n").map((line, index, lines) =>
				index < lines.indexOf("") && /^(?:author|committer|tagger) /.test(line) ? " ".repeat(line.length) : line).join("\n")) : body;
			const file = fileOf(id, type!);
			if (file !== current) {
				current = file;
				clean = new Set();
			}
			checkedAs(id, file, scanBytes(file, content, set, clean));
		}
	}
	for (const id of pending) findings.push(...results.get(id) ?? []);
	if (record !== null) {
		const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.keys);
		const bytes = (list: readonly string[]) => list.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);
		record.cache.onStats?.({ state: record.state, entries, hits: checked.length - pending.length, skippedBytes: bytes(checked) - bytes(pending),
			read: toRead.length, readBytes: bytes(toRead), reused: pending.length - toRead.length, added, saved: error === null, error });
	}
	return findings;
}

/** Lines of a list file, trimmed and lower-cased; blank lines and # comments are skipped. */
export function parseList(text: string): string[] {
	return text.split("\n").map((line) => line.trim().toLowerCase()).filter((line) => line !== "" && !line.startsWith("#"));
}

export function loadPrivateSet(source: BaselineSource, hashesFile = HASHES_FILE, machine = { home: homedir(), user: userInfo().username }): LoadedPrivateSet {
	let terms: readonly string[];
	let allow: readonly BaselineAllow[] = [];
	switch (source.kind) {
		case "baseline": {
			const result = readBaseline(source);
			if (!result.ok) throw new RepoScanError(`private_scan_baseline_${result.error}`, result.error === "missing" || result.error === "empty" ? 3 : 2);
			terms = result.file.terms;
			allow = result.file.allow;
			break;
		}
		case "legacy-list":
			try { terms = parseList(readFileSync(source.path, "utf8")); }
			catch (error) {
				if (error instanceof Error && "code" in error) throw new RepoScanError(error.code === "ENOENT" ? "private_scan_baseline_missing" : "private_scan_baseline_unreadable", error.code === "ENOENT" ? 3 : 2);
				throw error;
			}
			if (terms.length === 0) throw new RepoScanError("private_scan_baseline_empty", 3);
			break;
		case "hash-only": terms = []; break;
		case "missing": throw new RepoScanError("private_scan_baseline_missing", 3);
		default: {
			const unreachable: never = source;
			throw new RepoScanError(`private_scan_source_invalid:${unreachable}`);
		}
	}
	let hashes: ReadonlySet<string> = new Set(), hashCount: number | "absent" = "absent";
	try {
		const parsed: unknown = JSON.parse(readFileSync(hashesFile, "utf8"));
		if (typeof parsed !== "object" || parsed === null || !("salt" in parsed) || parsed.salt !== HASH_SALT
			|| !("hashes" in parsed) || !Array.isArray(parsed.hashes)
			|| !parsed.hashes.every((hash): hash is string => typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash))) {
			throw new RepoScanError("private_scan_hashes_invalid");
		}
		hashes = new Set(parsed.hashes);
		hashCount = hashes.size;
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw new RepoScanError("private_scan_hashes_invalid");
	}
	const automatic = machineTerms(machine).terms.filter((term) => !terms.includes(term));
	return { hashes, terms: [...terms, ...automatic], hashCount, listTerms: terms.length, allow, machine: { ...machine } };
}
