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
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { dexStrings } from "./dex-strings.ts";
import { findPrivate, HASH_SALT, machineTerms, normalizeTerm, PUBLIC_ACCOUNT, candidates, PATTERNS, HOME_PATH, NON_PERSONAL_HOMES } from "./terms.ts";
import type { PrivateHit as TermHit, PrivateSet } from "./terms.ts";
import { readBaseline, type BaselineAllow, type BaselineSource } from "./baseline.ts";
import { canonicalSecurityValue } from "../security-allow.ts";
import { compileRules, entropy, isAllowed, validateAllow, type Rule } from "./secret-rules.ts";
import ruleConfig from "./secret-scan.rules.json";
import allowConfig from "./secret-scan.allow.json";
import { cleanKey, loadCleanRecord, saveCleanRecord, scanFingerprint, type ScanCacheStats } from "./scan-cache.ts";
export {
	HASH_SALT, PATTERNS, HOME_PATH, NON_PERSONAL_HOMES, homePaths, tildeHome, normalizeTerm, hashTerm,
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
}
export interface LoadedPrivateSet extends PrivateSet {
	/** Report absent hashes separately from an empty, valid hash file. */
	readonly hashCount: number | "absent";
	readonly listTerms: number;
	readonly allow: readonly BaselineAllow[];
	readonly machine: { readonly home: string; readonly user: string };
}

/** Exact approved tokens own spans in one file; every occurrence of a finding must be covered. */
export function applyRepoAllow(findings: readonly PrivateFinding[], allow: readonly BaselineAllow[], machine: { readonly home: string; readonly user: string }) {
	const accounts = new Set(machineTerms(machine).terms.map(normalizeTerm));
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
		if (hit.rule === "user-home-path" || accounts.has(normalizeTerm(hit.value)) || !hit.occurrences?.length) return true;
		const allowedSpans = spans.get(hit.sourceId ?? hit.file) ?? [];
		return !hit.occurrences.every((occurrence) => allowedSpans.some((span) => span.start <= occurrence.start && occurrence.end <= span.end));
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

/** Enrich existing detections without changing their order, values, or count. */
function locatedPrivate(text: string, set: PrivateSet, binary: boolean, file?: string, body = text, offset = 0): PrivateHit[] {
	const hits = findPrivate(text, set, binary, file);
	if (hits.length === 0) return [];
	const positions = new Map<string, PrivateOccurrence[][]>();
	const remember = (rule: string, value: string, occurrence: PrivateOccurrence) => {
		const key = JSON.stringify([rule, value]);
		const list = positions.get(key) ?? [];
		list.push([occurrence]); positions.set(key, list);
	};
	for (const { id, regex } of PATTERNS) for (const match of text.matchAll(regex)) {
		remember(id, match[0], { start: match.index, end: match.index + match[0].length, token: match[0] });
	}
	for (const match of text.matchAll(HOME_PATH)) if (!NON_PERSONAL_HOMES.has(match[1] ?? "")) {
		remember("user-home-path", match[0], { start: match.index, end: match.index + match[0].length, token: match[0] });
	}
	let lineOffset = 0;
	for (const line of text.split("\n")) {
		for (const rule of RULES) for (const match of line.matchAll(rule.regex)) {
			const value = match[rule.group ?? 0], range = match.indices?.[rule.group ?? 0];
			if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, file)) continue;
			const start = lineOffset + range[0], end = lineOffset + range[1];
			const token = canonicalSecurityValue(body, rule.id, offset + start, offset + end);
			// The canonical value is a body substring enclosing this capture, not necessarily the first equal string.
			const tokenStart = body.lastIndexOf(token, offset + start);
			remember(rule.id, value, { start: tokenStart - offset, end: tokenStart + token.length - offset, token });
		}
		lineOffset += line.length + 1;
	}
	return hits.map((hit) => {
		const occurrences = hit.rule === "private-list" || hit.rule === "private-term" ? termOccurrences(text, hit)
			: positions.get(JSON.stringify([hit.rule, hit.value]))?.shift() ?? [];
		return { ...hit, occurrences: occurrences.map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end + offset })) };
	});
}

/** Output limit of one git command below; object contents are read in batches of GIT_BATCH_BYTES, so history size never reaches it. */
const GIT_OUTPUT_LIMIT = 2 ** 30;

/**
 * Bug 468: one `cat-file --batch` read holds at most this many object bytes. A single read of every object reached 1 GiB once
 * the history grew past it and the scan failed with ENOBUFS; an object larger than this is read alone.
 */
export const GIT_BATCH_BYTES = 256 * 2 ** 20;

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
		if (method !== 0 && method !== 8) throw new RepoScanError("private_scan_zip_method");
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
	if (isZip(file, bytes)) return zipEntries(bytes).flatMap((entry) => {
		const sourceId = Symbol();
		return scanBytes(`${file}!${entry.name}`, entry.data, set).map((hit) => ({ ...hit, sourceId: hit.sourceId ?? sourceId }));
	});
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
	if (isBinary(bytes)) return locatedPrivate(binaryStrings(bytes).join("\n"), set, true, file).map((hit) => ({ ...hit, file }));
	const findings: PrivateFinding[] = [];
	const body = new TextDecoder().decode(bytes);
	let offset = 0;
	body.split("\n").forEach((text, index) => {
		for (const hit of locatedPrivate(text, set, false, file, body, offset)) findings.push({ ...hit, file, line: index + 1 });
		offset += text.length + 1;
	});
	return findings;
}

export function scanPrivateFiles(root: string, files: readonly string[], set: PrivateSet): PrivateFinding[] {
	return files.flatMap((file) => scanBytes(file, readFileSync(join(root, file)), set));
}

/** Findings in every file git tracks in a checkout (the working copy; deleted files and symbolic links are skipped). */
export function scanTracked(root: string, set: PrivateSet): PrivateFinding[] {
	const files = execFileSync("git", ["-C", root, "ls-files", "-z"], { maxBuffer: GIT_OUTPUT_LIMIT }).toString().split("\0").filter((file) => file !== "");
	return scanPrivateFiles(root, files.filter((file) => existsSync(join(root, file)) && !lstatSync(join(root, file)).isSymbolicLink()), set);
}

/** One file version the git guard checks: its path and the blob that holds its content. */
export interface BlobEntry { readonly path: string; readonly oid: string }
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function gitText(root: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
	return execFileSync("git", ["-C", root, ...args], { env, maxBuffer: GIT_OUTPUT_LIMIT, stdio: ["pipe", "pipe", "pipe"] }).toString();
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

/** Findings in the given blobs, named by their path; `progress` hears (done, total) before the first and after each blob. */
export function scanBlobs(root: string, entries: readonly BlobEntry[], set: PrivateSet, progress?: (done: number, total: number) => void, env: NodeJS.ProcessEnv = process.env): PrivateFinding[] {
	progress?.(0, entries.length);
	const findings: PrivateFinding[] = [];
	entries.forEach((entry, index) => {
		const body = execFileSync("git", ["-C", root, "cat-file", "blob", entry.oid], { env, maxBuffer: GIT_OUTPUT_LIMIT });
		findings.push(...scanBytes(entry.path, body, set));
		progress?.(index + 1, entries.length);
	});
	return findings;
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
 * With a cache, an object the record holds as clean under the same inputs is not read again (improvement 472). */
export function scanGitObjects(gitDir: string, set: PrivateSet, exceptions: ReadonlySet<string> = new Set(), batchBytes = GIT_BATCH_BYTES,
	cache?: GitObjectCache): PrivateFinding[] {
	if ([...exceptions].some((oid) => !/^[0-9a-f]{40}$/.test(oid))) throw new RepoScanError("private_scan_exceptions_invalid");
	const git = (args: string[], input?: string) => execFileSync("git", ["--git-dir", gitDir, ...args], { input, maxBuffer: GIT_OUTPUT_LIMIT });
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
	let added = 0;
	for (const batch of objectBatches(pending, sizes, batchBytes)) {
		const out = git(["cat-file", "--batch"], `${batch.join("\n")}\n`);
		let at = 0;
		for (const id of batch) {
			const end = out.indexOf(10, at);
			const [name, type, size] = out.subarray(at, end).toString().split(" ");
			if (name !== id) throw new Error(`private_scan_git_batch:${id}`);
			const body = out.subarray(end + 1, end + 1 + Number(size));
			at = end + 1 + Number(size) + 1;
			const label = labelOf(id, type!);
			const content = type === "commit" || type === "tag" ? Buffer.from(body.toString().split("\n").map((line, index, lines) =>
				index < lines.indexOf("") && /^(?:author|committer|tagger) /.test(line) ? " ".repeat(line.length) : line).join("\n")) : body;
			const file = fileOf(id, type!);
			const found = scanBytes(file, content, set);
			if (record !== null && found.length === 0) {
				record.keys.add(cleanKey(id, file));
				added++;
			}
			findings.push(...found.map((hit) => ({ ...hit, file: `${label}${hit.file.slice(file.length)}` })));
		}
	}
	if (record !== null) {
		const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.keys);
		const bytes = (list: readonly string[]) => list.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);
		record.cache.onStats?.({ state: record.state, entries, hits: checked.length - pending.length, skippedBytes: bytes(checked) - bytes(pending),
			read: pending.length, readBytes: bytes(pending), added, saved: error === null, error });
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
