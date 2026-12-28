import { randomUUID } from "node:crypto";
import {
	chmodSync, closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync,
	mkdirSync, openSync, readFileSync, rmSync, writeFileSync, type Stats,
} from "node:fs";
import { win32 } from "node:path";
import { isWindows } from "../runtime/platform.ts";
import { securityBaselinePaths, type Env, type RuntimePaths } from "../runtime/paths.ts";
import { replaceFile } from "../runtime/replace-file.ts";
import { machineTerms } from "./terms.ts";

export const SCHEMA_VERSION = 1;

export interface BaselineAllow {
	readonly value: string;
	readonly scopes: readonly ("transport" | "repo")[];
}

export interface BaselineFile {
	readonly schemaVersion: typeof SCHEMA_VERSION;
	readonly baselineId: string;
	readonly revision: number;
	readonly terms: readonly string[];
	readonly home: string;
	readonly user: string;
	readonly allow: readonly BaselineAllow[];
	readonly exportedAt: string;
	readonly gatewayVersion: string;
}

export type BaselineError = "missing" | "unreadable" | "invalid" | "unsupported" | "empty" | "insecure";
export type BaselineResult =
	| { readonly ok: true; readonly file: BaselineFile }
	| { readonly ok: false; readonly error: BaselineError };
export type BaselineWriteResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly error: "write_failed" };

export interface BaselineFileSource {
	readonly kind: "baseline";
	readonly path: string;
	readonly explicit: boolean;
}
export type BaselineSource =
	| BaselineFileSource
	| { readonly kind: "legacy-list"; readonly path: string }
	| { readonly kind: "hash-only" }
	| { readonly kind: "missing" };

export function legacyListSource(path: string): Extract<BaselineSource, { kind: "legacy-list" }> {
	return { kind: "legacy-list", path };
}

/** Only callers with an explicit CI policy or a hash-only test may select this source. */
export function hashOnlySource(): Extract<BaselineSource, { kind: "hash-only" }> {
	return { kind: "hash-only" };
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse the file boundary, not the store's term policy. Errors never contain file contents. */
export function parseBaseline(text: string): BaselineResult {
	let input: unknown;
	try { input = JSON.parse(text); }
	catch (error) {
		if (error instanceof SyntaxError) return { ok: false, error: "invalid" };
		throw error;
	}
	if (!record(input) || !Number.isSafeInteger(input.schemaVersion)) return { ok: false, error: "invalid" };
	if (input.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: "unsupported" };
	if (typeof input.baselineId !== "string" || input.baselineId.trim().length === 0
		|| typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 0
		|| !Array.isArray(input.terms) || !input.terms.every((term): term is string => typeof term === "string" && term.trim().length > 0)
		|| typeof input.home !== "string" || input.home.length === 0 || typeof input.user !== "string"
		|| !Array.isArray(input.allow)
		|| typeof input.exportedAt !== "string" || !Number.isFinite(Date.parse(input.exportedAt))
		|| typeof input.gatewayVersion !== "string" || input.gatewayVersion.length === 0) {
		return { ok: false, error: "invalid" };
	}
	const allow: BaselineAllow[] = [];
	for (const entry of input.allow) {
		if (!record(entry) || typeof entry.value !== "string" || entry.value.trim().length === 0
			|| !Array.isArray(entry.scopes)
			|| !entry.scopes.every((scope): scope is "transport" | "repo" => scope === "transport" || scope === "repo")
			|| !entry.scopes.includes("transport") || new Set(entry.scopes).size !== entry.scopes.length) {
			return { ok: false, error: "invalid" };
		}
		allow.push({ value: entry.value, scopes: entry.scopes });
	}
	// Bug 268: the automatic account term alone is a usable baseline; reject only when no term of either kind exists.
	if (input.terms.length === 0 && machineTerms({ home: input.home, user: input.user }).terms.length === 0) return { ok: false, error: "empty" };
	return { ok: true, file: {
		schemaVersion: input.schemaVersion, baselineId: input.baselineId, revision: input.revision,
		terms: input.terms, home: input.home, user: input.user, allow,
		exportedAt: input.exportedAt, gatewayVersion: input.gatewayVersion,
	} };
}

/** lstat preserves dangling links and unreadable paths for validation instead of silently downgrading. */
function present(path: string): boolean {
	try { lstatSync(path); return true; }
	catch (error) {
		if (error instanceof Error && "code" in error) return error.code !== "ENOENT";
		throw error;
	}
}

export interface BaselineSourceOptions {
	readonly baselineFlag?: string;
	readonly env?: Env;
	readonly paths?: Pick<RuntimePaths, "secrets">;
}

/** Selection only. Explicit missing paths stay selected; the caller validates exactly one source. */
export function resolveBaselineSource(options: BaselineSourceOptions): BaselineSource {
	const env = options.env ?? process.env;
	const paths = securityBaselinePaths(env, options.paths);
	if (options.baselineFlag !== undefined) return { kind: "baseline", path: options.baselineFlag, explicit: true };
	if (env.ZGW_SECURITY_BASELINE_FILE !== undefined) return { kind: "baseline", path: env.ZGW_SECURITY_BASELINE_FILE, explicit: true };
	if (present(paths.securityBaselineFile)) return { kind: "baseline", path: paths.securityBaselineFile, explicit: false };
	if (env.ZIGMINI_PRIVATE_STRINGS !== undefined) return legacyListSource(env.ZIGMINI_PRIVATE_STRINGS);
	if (present(paths.legacyPrivateStringsFile)) return legacyListSource(paths.legacyPrivateStringsFile);
	return { kind: "missing" };
}

/**
 * Owner-only on a Mac: mode 0600 and the running user's uid. Improvement 700: Windows reports a made-up mode and has no
 * process.getuid, so every file failed here; there the caller's regular-file and link checks are the whole contract, and the
 * user folder's own permissions keep the file private.
 */
function privateFile(entry: Stats, platform: string): boolean {
	return isWindows(platform) || (entry.mode & 0o7777) === 0o600 && entry.uid === process.getuid?.();
}

/** Only baseline JSON has this security contract; legacy-list and hash-only are separate consumers. */
export function readBaseline(source: BaselineFileSource, platform: string = process.platform): BaselineResult {
	if (source.path.trim().length === 0) return { ok: false, error: "invalid" };
	try {
		const entry = lstatSync(source.path);
		if (entry.isSymbolicLink()) return { ok: false, error: "insecure" };
		if (!entry.isFile()) return { ok: false, error: "unreadable" };
		if (!privateFile(entry, platform)) return { ok: false, error: "insecure" };
		const fd = openSync(source.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		try {
			// Check the opened inode as well: replacement between lstat and open cannot bypass permissions or ownership.
			const opened = fstatSync(fd);
			if (!opened.isFile()) return { ok: false, error: "unreadable" };
			if (!privateFile(opened, platform)) return { ok: false, error: "insecure" };
			return parseBaseline(readFileSync(fd, "utf8"));
		} finally { closeSync(fd); }
	} catch (error) {
		if (!(error instanceof Error) || !("code" in error)) throw error;
		if (error.code === "ENOENT") return { ok: false, error: "missing" };
		if (error.code === "ELOOP") return { ok: false, error: "insecure" };
		return { ok: false, error: "unreadable" };
	}
}

/** Synchronous export: private temporary inode, flush, close, then same-directory atomic rename. */
export function writeBaselineAtomic(path: string, file: BaselineFile, platform: string = process.platform): BaselineWriteResult {
	// Runtime paths are macOS/POSIX paths; keeping the final slash also handles a file directly under /. A Windows path may use
	// either separator (improvement 700), and Windows also reads the "/" the temporary name adds below.
	const directory = isWindows(platform) ? win32.dirname(path) : path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : ".";
	try {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		chmodSync(directory, 0o700);
		const temporary = `${directory}/.security-baseline-${randomUUID()}.tmp`;
		const fd = openSync(temporary, "wx", 0o600);
		try {
			try {
				// A restrictive umask may remove owner bits; it must never make the exported file unreadable.
				fchmodSync(fd, 0o600);
				writeFileSync(fd, `${JSON.stringify(file)}\n`, "utf8");
				fsyncSync(fd);
			} finally { closeSync(fd); }
			replaceFile(temporary, path);
		} finally { rmSync(temporary, { force: true }); }
		return { ok: true };
	} catch (error) {
		if (error instanceof Error) return { ok: false, error: "write_failed" };
		throw error;
	}
}
