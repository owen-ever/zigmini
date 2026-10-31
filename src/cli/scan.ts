import { execFileSync } from "node:child_process";
import { accessSync, constants, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { parseObjectExceptions } from "../security/repo-scan.ts";
import type { Language } from "./messages.ts";

export type ScanExitCode = 0 | 1 | 2 | 3;
export type ScanScope = "all" | "tracked" | "git";
export interface ScanOptions {
	readonly repo: string;
	readonly scope: ScanScope;
	readonly devRef?: string;
	readonly gitDir?: string;
	readonly baseline?: string;
	readonly out?: string;
	readonly exceptions?: string;
	readonly json: boolean;
	readonly quiet: boolean;
	readonly syncHashes: boolean;
	readonly prune: boolean;
	readonly help: boolean;
}
export class ScanError extends Error {
	constructor(readonly code: string, readonly exitCode: 2 | 3 = 2) { super(code); }
}
const USAGE = "zigmini scan [<repo>] [--scope all|tracked|git] [--dev-ref <ref>] [--git-dir <path>] [--baseline <file>] [--json] [--out <file>] [--sync-hashes] [--prune] [--exceptions <file>] [--quiet] [--help]";
const TEXT = {
	en: { usage: "Usage", invalid: "Invalid argument or combination", error: "Scan error", output: "Report output failed" },
	ko: { usage: "사용법", invalid: "잘못된 인자 또는 조합", error: "검사 오류", output: "보고 출력 실패" },
} as const;
export function scanHelp(lang: Language): string {
	return `${TEXT[lang].usage}: ${USAGE}\n`;
}

/** Parse once. Help takes precedence even over unknown flags and missing values. */
export function parseScanArgs(argv: readonly string[], cwd = process.cwd(), lang: Language = "en"): ScanOptions | string {
	const defaults: ScanOptions = { repo: resolve(cwd), scope: "all", json: false, quiet: false, syncHashes: false, prune: false, help: false };
	if (argv.includes("--help") || argv.includes("-h")) return { ...defaults, help: true };
	const fail = (flags: string) => `${TEXT[lang].invalid}: ${flags}`;
	const values = new Map<string, string>();
	const switches = new Set<string>();
	let repo: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i] ?? "";
		if (["--json", "--quiet", "--sync-hashes", "--prune"].includes(flag)) {
			if (switches.has(flag)) return fail(flag);
			switches.add(flag);
		} else if (["--scope", "--dev-ref", "--git-dir", "--baseline", "--out", "--exceptions"].includes(flag)) {
			if (values.has(flag)) return fail(flag);
			const value = argv[++i];
			if (value === undefined || value === "" || value.startsWith("-") || /[\0\r\n]/.test(value)) return fail(flag);
			values.set(flag, value);
		} else {
			if (flag.startsWith("-")) return fail("unknown option");
			if (repo !== undefined || flag === "" || /[\0\r\n]/.test(flag)) return fail("<repo>");
			repo = resolve(cwd, flag);
		}
	}
	const scope = values.get("--scope") ?? "all";
	if (scope !== "all" && scope !== "tracked" && scope !== "git") return fail("--scope");
	const devRef = values.get("--dev-ref");
	if (devRef !== undefined && !["dev", "refs/heads/dev", "origin/dev", "refs/remotes/origin/dev"].includes(devRef)) return fail("--dev-ref");
	const syncHashes = switches.has("--sync-hashes"), prune = switches.has("--prune");
	if (syncHashes && values.has("--scope")) return fail("--sync-hashes --scope");
	if (syncHashes && devRef !== undefined) return fail("--sync-hashes --dev-ref");
	if (scope === "tracked" && devRef !== undefined) return fail("--scope tracked --dev-ref");
	if (prune && !syncHashes) return fail("--prune --sync-hashes");
	if (values.has("--exceptions") && scope === "tracked") return fail("--exceptions --scope tracked");
	if (values.has("--exceptions") && syncHashes) return fail("--exceptions --sync-hashes");
	const path = (flag: string) => { const value = values.get(flag); return value === undefined ? undefined : resolve(cwd, value); };
	return { ...defaults, repo: repo ?? defaults.repo, scope, devRef, gitDir: path("--git-dir"),
		baseline: path("--baseline"), out: path("--out"), exceptions: path("--exceptions"),
		json: switches.has("--json"), quiet: switches.has("--quiet"), syncHashes, prune };
}

export interface ScanTarget {
	readonly root: string;
	/** Per-worktree metadata, not the common directory: its HEAD selects the requested branch. */
	readonly gitDir: string;
	readonly commonGitDir: string;
	readonly head: string | null;
	readonly bare: boolean;
	readonly exceptions: ReadonlySet<string>;
}

/** Validate inputs without opening a baseline. protectedPaths contains all selectable baseline paths (todo 14). */
export function prepareScan(options: ScanOptions, protectedPaths: readonly string[] = []): ScanTarget {
	const requested = realpathSync(options.repo);
	const git = (args: readonly string[]) => execFileSync("git", [...args], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
	const selected = ["-C", requested];
	const gitDir = realpathSync(git([...selected, "rev-parse", "--absolute-git-dir"]));
	const commonGitDir = realpathSync(git([...selected, "rev-parse", "--path-format=absolute", "--git-common-dir"]));
	const bare = git([...selected, "rev-parse", "--is-bare-repository"]) === "true";
	if (bare && (options.scope !== "git" || options.syncHashes)) throw new ScanError("bare_requires_scope_git");
	const root = bare ? commonGitDir : realpathSync(git([...selected, "rev-parse", "--show-toplevel"]));
	if (options.gitDir !== undefined) {
		const supplied = realpathSync(git(["--git-dir", options.gitDir, "rev-parse", "--path-format=absolute", "--git-common-dir"]));
		if (supplied !== commonGitDir) throw new ScanError("git_dir_repo_mismatch");
	}
	// Canonical refs avoid Git's ambiguous short-name resolution; this check adds no traversal roots.
	if (options.devRef !== undefined) {
		const ref = options.devRef === "dev" ? "refs/heads/dev" : options.devRef === "origin/dev" ? "refs/remotes/origin/dev" : options.devRef;
		git([...selected, "show-ref", "--verify", "--", ref]);
	}
	const head = options.scope === "tracked" || options.syncHashes ? null : git([...selected, "rev-parse", "--verify", "HEAD"]);
	if (options.out !== undefined) {
		try { lstatSync(options.out); throw new ScanError("out_exists"); }
		catch (error) {
			if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
		}
		const output = join(realpathSync(dirname(options.out)), basename(options.out));
		const protectedFiles = [...protectedPaths, ...(options.baseline === undefined ? [] : [options.baseline]),
			join(root, "scripts/private-strings.hashes.json")];
		for (const file of protectedFiles) {
			let canonical = resolve(file);
			try { canonical = join(realpathSync(dirname(file)), basename(file)); }
			catch (error) {
				if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
			}
			if (output === canonical) throw new ScanError("out_protected_file");
		}
		if ([gitDir, commonGitDir, join(root, ".git")].some((dir) => output === dir || output.startsWith(`${dir}${sep}`))) {
			throw new ScanError("out_git_data");
		}
		accessSync(dirname(output), constants.W_OK);
	}
	const exceptions = options.exceptions === undefined ? new Set<string>() : parseObjectExceptions(readFileSync(options.exceptions, "utf8"));
	return { root, gitDir, commonGitDir, head, bare, exceptions };
}

export type ScanFreshness = "verified" | "unchecked_offline" | "stale" | "mismatch" | "probe_failed" | "legacy_unverifiable";
export interface ScanBaseline { readonly source: "baseline" | "legacy-list"; readonly revision: number | null }
export interface ScanResult { readonly counts: { readonly total: number } }
export interface ScanReport {
	readonly status: "complete" | "incomplete" | "not_scanned";
	readonly didScan: boolean;
	readonly source: ScanBaseline["source"] | null;
	readonly revision: number | null;
	readonly freshness: ScanFreshness | null;
	readonly counts: ScanResult["counts"] | null;
}
/** Later todos supply real baseline/probe/scan/sync/report adapters; no default adapter silently succeeds. */
export interface ScanDeps<B extends ScanBaseline = ScanBaseline, R extends ScanResult = ScanResult> {
	readonly lang: Language;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	readonly prepare: (options: ScanOptions) => ScanTarget | Promise<ScanTarget>;
	readonly baseline: (options: ScanOptions, target: ScanTarget) => B | Promise<B>;
	readonly revision: (baseline: B) => Promise<ScanFreshness>;
	readonly scan: (options: ScanOptions, target: ScanTarget, baseline: B) => Promise<R>;
	readonly syncHashes: (options: ScanOptions, target: ScanTarget, baseline: B) => Promise<R>;
	readonly report: (report: ScanReport, options: ScanOptions, result: R | null) => void | Promise<void>;
}
export function scanExitCode(total: number): 0 | 1 {
	return total > 0 ? 1 : 0;
}

/** The orchestration boundary owns precedence: usage/input, baseline, freshness, execution, output. */
export async function runScan<B extends ScanBaseline, R extends ScanResult>(options: ScanOptions | string, deps: ScanDeps<B, R>): Promise<ScanExitCode> {
	try {
		if (typeof options === "string") { deps.err(`${options}\n${scanHelp(deps.lang)}`); return 2; }
		if (options.help) { deps.out(scanHelp(deps.lang)); return 0; }
		let phase: "input" | "baseline" | "revision" | "execution" = "input";
		let report: ScanReport = { status: "not_scanned", didScan: false, source: null, revision: null, freshness: null, counts: null };
		let result: R | null = null;
		let code: ScanExitCode;
		try {
			const target = await deps.prepare(options);
			phase = "baseline";
			const baseline = await deps.baseline(options, target);
			report = { ...report, source: baseline.source, revision: baseline.revision };
			phase = "revision";
			const freshness = await deps.revision(baseline);
			report = { ...report, freshness };
			if (freshness !== "verified" && freshness !== "unchecked_offline") throw new ScanError(`baseline_${freshness}`, 3);
			phase = "execution";
			report = { ...report, status: "incomplete", didScan: !options.syncHashes };
			result = options.syncHashes ? await deps.syncHashes(options, target, baseline) : await deps.scan(options, target, baseline);
			report = { ...report, status: "complete", counts: result.counts };
			code = options.syncHashes ? 0 : scanExitCode(result.counts.total);
		} catch (error) {
			code = phase === "baseline" || phase === "revision" ? (error instanceof ScanError ? error.exitCode : 2) : 2;
			const reason = error instanceof ScanError ? error.code : `scan_${phase}_failed`;
			deps.err(`${TEXT[deps.lang].error}: ${reason}\n`);
		}
		// Failed input validation must not send a report to an unvalidated or forbidden output path.
		const reportOptions = phase === "input" ? { ...options, out: undefined } : options;
		try { await deps.report(report, reportOptions, result); }
		catch (error) {
			// I/O error messages can contain private paths or values.
			deps.err(`${TEXT[deps.lang].output}: ${error instanceof ScanError ? error.code : "scan_output_failed"}\n`);
			return 2;
		}
		return code;
	} catch {
		// The final CLI boundary cannot report a broken stdout/stderr through that same stream.
		return 2;
	}
}
