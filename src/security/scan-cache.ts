// Improvement 472, candidate 1: the record of Git objects the private-data check already found clean.
// A Git object ID is the hash of the object's content, so the same ID always holds the same bytes. The check of one object
// depends only on those bytes, the name it is checked under (its first path), the private set, and the scanner code. A record
// entry is the hash of (object ID, name); the record as a whole belongs to one fingerprint of every other input. A different
// fingerprint, or a record that is missing, unreadable or damaged, gives an empty record: every object is read and checked.
// Only clean objects enter the record. An object with a finding is never recorded, so it is checked again on every run.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { replaceFile } from "../runtime/replace-file.ts";
import type { PrivateSet } from "./terms.ts";

export const SCAN_CACHE_FORMAT = "zigmini-scan-clean 1";
const KEY = /^[0-9a-f]{64}$/;
const BODY = /^keys ([0-9a-f]{64})$/;
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** The record file under the zigmini home, beside the other caches (src/runtime/compile-cache.ts: <home>/cache/<name>). */
export function scanCacheFile(home: string): string {
	return join(home, "cache", "security-scan", "clean-objects");
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The record key of one object: its ID and the name the check gave it, never the name in plain text. */
export function cleanKey(oid: string, name: string): string {
	return sha256(`${oid}\0${name}`);
}

/** The scanner's source files: the entry and every file it reaches through relative imports (rules and allow lists included). */
export function scannerSources(entry = join(import.meta.dir, "repo-scan.ts")): string[] {
	const files = new Set<string>();
	const queue = [resolve(entry)];
	while (queue.length > 0) {
		const file = queue.shift() as string;
		if (files.has(file)) continue;
		files.add(file);
		if (!/\.ts$/.test(file)) continue;
		let text: string;
		try { text = readFileSync(file, "utf8"); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			throw error;
		}
		for (const match of text.matchAll(RELATIVE_IMPORT)) queue.push(resolve(dirname(file), match[1] as string));
	}
	return [...files].sort();
}

/** The scanner code: the content of every scanner source file and the Bun version that runs it. */
export function scannerCodeDigest(entry = join(import.meta.dir, "repo-scan.ts")): string {
	const root = resolve(import.meta.dir, "..");
	const hash = createHash("sha256").update(`bun ${process.versions.bun}\n`);
	for (const file of scannerSources(entry)) {
		let body: Buffer | string;
		try { body = readFileSync(file); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			body = "missing";
		}
		hash.update(`${relative(root, file)}\0`).update(body).update("\0");
	}
	return hash.digest("hex");
}

/** Every input of the check besides the objects: the record format, the scanner code, the private set and the caller's context. */
export function scanFingerprint(set: PrivateSet, context: unknown, code = scannerCodeDigest()): string {
	return sha256(JSON.stringify({ format: SCAN_CACHE_FORMAT, code, hashes: [...set.hashes].sort(), terms: [...set.terms].sort(), context: context ?? null }));
}

/** loaded: the record matches; missing/unreadable/invalid/stale: it is not used, so every object is checked. */
export type CleanRecordState = "loaded" | "missing" | "unreadable" | "invalid" | "stale";
export interface CleanRecord {
	readonly state: CleanRecordState;
	readonly keys: Set<string>;
}

export function loadCleanRecord(file: string, fingerprint: string): CleanRecord {
	let text: string;
	try { text = readFileSync(file, "utf8"); }
	catch (error) {
		return { state: (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable", keys: new Set() };
	}
	const lines = text.split("\n");
	if (lines.at(-1) === "") lines.pop();
	if (lines[0] !== SCAN_CACHE_FORMAT || !lines[1]?.startsWith("fingerprint ")) return { state: "invalid", keys: new Set() };
	if (lines[1] !== `fingerprint ${fingerprint}`) return { state: "stale", keys: new Set() };
	const body = BODY.exec(lines[2] ?? "");
	const keys = lines.slice(3);
	if (body === null || !keys.every((key) => KEY.test(key)) || sha256(keys.join("\n")) !== body[1]) {
		return { state: "invalid", keys: new Set() };
	}
	return { state: "loaded", keys: new Set(keys) };
}

/** Replace the record in one rename, so a reader sees the old or the new record and never a part. Returns the error code or null. */
export function saveCleanRecord(file: string, fingerprint: string, keys: ReadonlySet<string>): string | null {
	const sorted = [...keys].sort();
	const text = `${SCAN_CACHE_FORMAT}\nfingerprint ${fingerprint}\nkeys ${sha256(sorted.join("\n"))}\n${sorted.map((key) => `${key}\n`).join("")}`;
	const temporary = `${file}.${process.pid}-${randomUUID()}.tmp`;
	let written = false;
	try {
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
		writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
		written = true;
		replaceFile(temporary, file);
		return null;
	} catch (error) {
		if (written) unlinkSync(temporary);
		return (error as NodeJS.ErrnoException).code ?? "scan_cache_write_failed";
	}
}

/** What one Git object check did with the record; the CLI prints it as a SCAN_CACHE line. */
export interface ScanCacheStats {
	readonly state: CleanRecordState;
	/** Entries in the record that was used (0 unless loaded). */
	readonly entries: number;
	/** Objects skipped because the record holds them, and their bytes. */
	readonly hits: number;
	readonly skippedBytes: number;
	/** Objects read and checked, and their bytes. */
	readonly read: number;
	readonly readBytes: number;
	/** Blobs not read because the working-copy phase of the same run checked them under the same name (bug 455). */
	readonly reused: number;
	/** Clean objects added to the record by this run. */
	readonly added: number;
	readonly saved: boolean;
	readonly error: string | null;
}
