import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { compileRules, scanLine, validateAllow } from "./secret-rules.ts";
import ruleConfig from "./secret-scan.rules.json";
import allowConfig from "./secret-scan.allow.json";
import type { Rule } from "./secret-rules.ts";

const EXPOSURE_RULES = compileRules(ruleConfig.rules as readonly Rule[]).filter((rule) => rule.id !== "user-home-path");
const EXPOSURE_ALLOW = validateAllow(allowConfig.allow);

export const HASH_SALT = "zigmini-private-strings-v1:";

export interface PrivateSet {
	readonly hashes: ReadonlySet<string>;
	/** Lower-case plain values from the release Mac's list. */
	readonly terms: readonly string[];
}
export interface PrivateHit { readonly rule: string; readonly value: string }

export const PATTERNS: readonly { readonly id: string; readonly regex: RegExp }[] = [
	// A run of exactly six colon-separated byte pairs; longer runs (certificate fingerprints) do not match.
	{ id: "mac-address", regex: /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:])/g },
	{ id: "nas-volume-path", regex: /\/volume\d+\//g },
	{ id: "phone-model", regex: /\bSM-[A-Z]\d{3}[A-Z]{0,2}\b/g },
];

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

export function normalizeTerm(value: string): string {
	return value.normalize("NFC").toLowerCase();
}

export function hashTerm(term: string): string {
	return createHash("sha256").update(HASH_SALT + normalizeTerm(term)).digest("hex");
}

/**
 * Bug 455: hashes of recent word candidates. Hashing every candidate of every line was about 40% of the check time of a text
 * file, and the same words come back on many lines and files. The hash depends only on the candidate, so a remembered one is
 * the same value; the record starts again when it holds HASH_MEMORY_SIZE candidates, which keeps its memory bounded.
 */
const HASH_MEMORY_SIZE = 100_000;
const hashed = new Map<string, string>();
function candidateHash(candidate: string): string {
	let hash = hashed.get(candidate);
	if (hash === undefined) {
		if (hashed.size >= HASH_MEMORY_SIZE) hashed.clear();
		hash = hashTerm(candidate);
		hashed.set(candidate, hash);
	}
	return hash;
}

/** Automatic account terms; the home is only used to redact report paths, never as a substring term. */
export function machineTerms({ home, user }: { readonly home: string; readonly user: string }): { readonly terms: readonly string[]; readonly home: string } {
	const name = user.toLowerCase();
	return { terms: name.length < 3 ? [] : [name], home };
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
	for (const candidate of candidates(masked)) if (set.hashes.has(candidateHash(candidate))) hits.push({ rule: "private-term", value: candidate });
	const lower = masked.toLowerCase();
	for (const term of set.terms) if (lower.includes(term) && !LOOPBACK.test(term)) hits.push({ rule: "private-list", value: term });
	if (!binary) for (const { id, regex } of PATTERNS) for (const match of text.matchAll(regex)) hits.push({ rule: id, value: match[0] });
	for (const path of homePaths(text)) hits.push({ rule: "user-home-path", value: path });
	for (const line of text.split("\n")) for (const { rule, value } of scanLine(line, EXPOSURE_RULES, EXPOSURE_ALLOW, file)) hits.push({ rule, value });
	return hits;
}
