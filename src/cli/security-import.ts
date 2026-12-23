import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { localRequest } from "../local-request.ts";
import { runtimePaths, securityBaselinePaths, type Env } from "../runtime/paths.ts";
import { parseList } from "../security/repo-scan.ts";
import { findPrivate, normalizeTerm, PUBLIC_ACCOUNT, tildeHome } from "../security/terms.ts";
import type { FetchLike } from "./pair.ts";

export interface ImportOptions {
	readonly from?: string;
	readonly dryRun: boolean;
}

interface ImportMarker {
	readonly importedAt: string;
	readonly count: number;
	readonly source: string;
}

export interface ImportDeps {
	readonly env: Env;
	readonly fetch: FetchLike;
	readonly readFile: (path: string) => Promise<string>;
	readonly writeMarker: (path: string, marker: ImportMarker) => void;
	readonly now: () => Date;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

const USAGE = "zigmini security import-baseline [--from <file>] [--dry-run]";

export function parseImportArgs(argv: readonly string[]): ImportOptions | string {
	let from: string | undefined;
	let dryRun = false;
	for (let i = 0; i < argv.length; i++) {
		switch (argv[i]) {
			case "--from": {
				const value = argv[++i];
				if (from !== undefined || !value || value.startsWith("-") || /[\r\n\0]/.test(value)) return USAGE;
				from = value;
				break;
			}
			case "--dry-run":
				if (dryRun) return USAGE;
				dryRun = true;
				break;
			default: return USAGE;
		}
	}
	return { ...(from === undefined ? {} : { from }), dryRun };
}

class ImportError extends Error {
	constructor(readonly code: "gateway_down" | "gateway_response" | "revision_conflict" | "list_unreadable" | "receipt_failed") {
		super(code);
	}
}

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function revision(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** The list is the only input file; every gateway change crosses its revision-checked HTTP boundary. */
export async function runImport(options: ImportOptions, deps: ImportDeps): Promise<number> {
	const counts = { read: 0, added: 0, duplicates: 0, rejected: 0 };
	const request = async (method: "GET" | "POST", body?: unknown) => {
		let response: Awaited<ReturnType<FetchLike>>;
		try {
			response = await localRequest(`http://127.0.0.1:${runtimePaths(deps.env).ports.web}/api/settings/security-check/baseline`, {
				method, redirect: "error", ...(body === undefined ? {} : {
					headers: { "content-type": "application/json" }, body: JSON.stringify(body),
				}),
			}, deps.fetch);
		} catch { throw new ImportError("gateway_down"); }
		let data: unknown;
		try { data = await response.json(); }
		catch { throw new ImportError("gateway_response"); }
		if (!object(data)) throw new ImportError("gateway_response");
		return { status: response.status, data };
	};
	try {
		const home = deps.env.HOME || homedir();
		const selected = options.from ?? securityBaselinePaths(deps.env).legacyPrivateStringsFile;
		const source = resolve(selected.startsWith("~/") ? join(home, selected.slice(2)) : selected);
		let text: string;
		try { text = await deps.readFile(source); }
		catch { throw new ImportError("list_unreadable"); }
		const values = parseList(text).map(normalizeTerm);
		counts.read = values.length;
		const initial = await request("GET");
		if (initial.status !== 200 || !revision(initial.data.revision) || !Array.isArray(initial.data.terms)) {
			throw new ImportError("gateway_response");
		}
		const seen = new Set<string>();
		for (const term of initial.data.terms) {
			if (!object(term) || typeof term.value !== "string") throw new ImportError("gateway_response");
			seen.add(term.value);
		}
		let expectedRevision = initial.data.revision;
		for (const value of values) {
			// Reuse the list predicate, including its public-account masking exception, without loading gateway state.
			if (value.length < 3 || (!value.match(PUBLIC_ACCOUNT) &&
				!findPrivate(value, { terms: [value], hashes: new Set() }).some((hit) => hit.rule === "private-list"))) {
				counts.rejected++;
				continue;
			}
			if (seen.has(value)) { counts.duplicates++; continue; }
			seen.add(value);
			if (options.dryRun) { counts.added++; continue; }
			const response = await request("POST", { value, expectedRevision });
			if (response.status === 400 && response.data.error === "term_duplicate") { counts.duplicates++; continue; }
			if (response.status === 400 && response.data.error === "term_invalid") { counts.rejected++; continue; }
			if (response.status === 409) throw new ImportError("revision_conflict");
			if (response.status !== 200 || !revision(response.data.revision) || response.data.revision !== expectedRevision + 1) {
				throw new ImportError("gateway_response");
			}
			expectedRevision = response.data.revision;
			counts.added++;
		}
		if (!options.dryRun) {
			try {
				deps.writeMarker(join(runtimePaths(deps.env).secrets, "baseline-imported"), {
					importedAt: deps.now().toISOString(), count: counts.added, source: tildeHome(source, home),
				});
			} catch { throw new ImportError("receipt_failed"); }
		}
		deps.out(`${JSON.stringify(counts)}\n`);
		return 0;
	} catch (error) {
		// The CLI boundary never renders file contents, paths, response bodies or adapter error messages.
		const code = error instanceof ImportError ? error.code : "gateway_response";
		deps.out(`${JSON.stringify(counts)}\n`);
		deps.err(code === "gateway_down" ? "게이트웨이가 켜져 있어야 가져올 수 있습니다.\n" : `security_import_${code}\n`);
		return 2;
	}
}

export function systemImportDeps(env: Env = process.env): ImportDeps {
	return {
		env, fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }),
		readFile: (path) => readFile(path, "utf8"),
		writeMarker: (path, marker) => {
			mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
			chmodSync(dirname(path), 0o700);
			writeFileSync(path, JSON.stringify(marker) + "\n", { mode: 0o600 });
			chmodSync(path, 0o600);
		},
		now: () => new Date(), out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text),
	};
}
