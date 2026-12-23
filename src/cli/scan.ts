import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { accessSync, closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { runtimePaths, securityBaselinePaths, type Env } from "../runtime/paths.ts";
import { replaceFile } from "../runtime/replace-file.ts";
import { hashOnlySource, readBaseline, resolveBaselineSource, type BaselineFile } from "../security/baseline.ts";
import { accountTerms, applyRepoAllow, loadPrivateSet, parseList, repoAllowable, parseObjectExceptions, rangeEntries, scanBlobs, scanGitObjects, scanTracked, stagedEntries, type PrivateFinding, type ScanPass } from "../security/repo-scan.ts";
import { findPrivate, hashTerm, HASH_SALT, machineTerms, normalizeTerm, PUBLIC_ACCOUNT, tildeHome, type PrivateSet } from "../security/terms.ts";
import type { RevisionResult, RevisionTrace } from "../security/revision-probe.ts";
import type { Language } from "./messages.ts";

export type ScanExitCode = 0 | 1 | 2 | 3;
/** staged and range are the git guard's scopes (work 4e1eada5): the files a commit or a push adds, not history. */
export type ScanScope = "all" | "tracked" | "git" | "staged" | "range";
export interface ScanOptions {
	readonly repo: string;
	readonly scope: ScanScope;
	readonly tip?: string;
	readonly base?: string;
	readonly remote?: string;
	/** Write SCAN_PROGRESS <done>/<total> lines to stderr so a caller can tell a slow scan from a stalled one. */
	readonly progress?: boolean;
	/**
	 * The git guard's card: each JSON finding row also carries its located values, whether the repository allow list can
	 * pass it, and the lines around it. Only with --json and a guard scope (staged, range).
	 */
	readonly reveal?: boolean;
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
const USAGE = "zigmini scan [<repo>] [--scope all|tracked|git|staged|range] [--tip <rev> (--base <rev>|--remote <name>)] [--progress] [--reveal] [--dev-ref <ref>] [--git-dir <path>] [--baseline <file>] [--json] [--out <file>] [--sync-hashes] [--prune] [--exceptions <file>] [--quiet] [--help]";
const TEXT = {
	en: { usage: "Usage", invalid: "Invalid argument or combination", error: "Scan error", output: "Report output failed",
		legacy: "Warning: using the legacy private list; import it into the security baseline." },
	ko: { usage: "사용법", invalid: "잘못된 인자 또는 조합", error: "검사 오류", output: "보고 출력 실패",
		legacy: "경고: 기존 비공개 목록을 사용합니다. 보안 기준으로 가져오세요." },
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
		if (["--json", "--quiet", "--sync-hashes", "--prune", "--progress", "--reveal"].includes(flag)) {
			if (switches.has(flag)) return fail(flag);
			switches.add(flag);
		} else if (["--scope", "--dev-ref", "--git-dir", "--baseline", "--out", "--exceptions", "--tip", "--base", "--remote"].includes(flag)) {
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
	if (scope !== "all" && scope !== "tracked" && scope !== "git" && scope !== "staged" && scope !== "range") return fail("--scope");
	const tip = values.get("--tip"), base = values.get("--base"), remote = values.get("--remote");
	if (scope === "range" ? tip === undefined || (base === undefined) === (remote === undefined) : tip !== undefined || base !== undefined || remote !== undefined) {
		return fail("--scope range --tip --base|--remote");
	}
	const guardScope = scope === "staged" || scope === "range";
	if (guardScope && (values.has("--dev-ref") || values.has("--exceptions") || switches.has("--sync-hashes"))) return fail(`--scope ${scope}`);
	if (switches.has("--reveal") && (!guardScope || !switches.has("--json") || switches.has("--quiet"))) return fail("--reveal --json --scope staged|range");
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
		...(tip === undefined ? {} : { tip }), ...(base === undefined ? {} : { base }), ...(remote === undefined ? {} : { remote }),
		...(switches.has("--progress") ? { progress: true } : {}),
		...(switches.has("--reveal") ? { reveal: true } : {}),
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
export function prepareScan(options: ScanOptions, protectedPaths: readonly string[] = scanBaselinePaths(options)): ScanTarget {
	const requested = realpathSync(options.repo);
	const git = (args: readonly string[]) => execFileSync("git", [...args], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], windowsHide: true }).trim();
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
	const head = options.scope === "tracked" || options.scope === "staged" || options.syncHashes ? null : git([...selected, "rev-parse", "--verify", "HEAD"]);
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
export interface ResolvedScanBaseline extends ScanBaseline {
	/** Keep the validated snapshot for revision checks and execution; never reopen the source. */
	readonly file: BaselineFile | null;
	readonly terms: readonly string[];
	readonly home: string;
	readonly user: string;
}
export interface ScanBaselineDeps {
	readonly env?: Env;
	readonly machine?: { readonly home: string; readonly user: string };
	readonly lang?: Language;
	readonly err: (text: string) => void;
}

/** Protect every candidate, including absent defaults, before selecting or reading a baseline. */
export function scanBaselinePaths(options: ScanOptions, env: Env = process.env): readonly string[] {
	const defaults = securityBaselinePaths({ ...env, ZGW_SECURITY_BASELINE_FILE: undefined, ZIGMINI_PRIVATE_STRINGS: undefined }, runtimePaths(env));
	return [defaults.securityBaselineFile, defaults.legacyPrivateStringsFile,
		options.baseline, env.ZGW_SECURITY_BASELINE_FILE, env.ZIGMINI_PRIVATE_STRINGS]
		.filter((path): path is string => path !== undefined && path.trim().length > 0);
}

/** Select once, validate that source, then append current-machine terms only after nonempty validation. */
export function resolveScanBaseline(options: ScanOptions, deps: ScanBaselineDeps): ResolvedScanBaseline {
	const env = deps.env ?? process.env;
	for (const value of [env.ZGW_SECURITY_BASELINE_FILE, env.ZIGMINI_PRIVATE_STRINGS]) {
		if (value !== undefined && value.trim().length === 0) throw new ScanError("baseline_env_empty");
	}
	const source = resolveBaselineSource({ baselineFlag: options.baseline, env });
	let file: BaselineFile | null = null;
	let terms: readonly string[];
	switch (source.kind) {
		case "baseline": {
			const result = readBaseline(source);
			if (!result.ok) throw new ScanError(`baseline_${result.error}`, result.error === "missing" || result.error === "empty" ? 3 : 2);
			file = result.file;
			terms = file.terms;
			break;
		}
		case "legacy-list":
			deps.err(`${TEXT[deps.lang ?? "en"].legacy}\n`);
			try { terms = parseList(readFileSync(source.path, "utf8")); }
			catch (error) {
				if (!(error instanceof Error) || !("code" in error)) throw error;
				throw new ScanError(error.code === "ENOENT" ? "baseline_missing" : "baseline_unreadable", error.code === "ENOENT" ? 3 : 2);
			}
			if (terms.length === 0) throw new ScanError("baseline_empty", 3);
			break;
		case "missing": throw new ScanError("baseline_missing", 3);
		case "hash-only": throw new ScanError("baseline_source_invalid");
		default: {
			const unreachable: never = source;
			throw new ScanError(`baseline_source_invalid:${unreachable}`);
		}
	}
	const machine = deps.machine ?? { home: homedir(), user: userInfo().username };
	const automatic = machineTerms(machine);
	return { source: source.kind, revision: file?.revision ?? null, file,
		terms: [...terms, ...automatic.terms.filter((term) => !terms.includes(term))], home: automatic.home, user: machine.user };
}
export interface ScanResult {
	readonly counts: { readonly total: number };
	readonly findings?: readonly ScanFinding[];
	readonly allowedRepo?: number;
	readonly hashes?: number | "absent";
	/** Internal snapshot only. Never serialize a result or a finding directly. */
	readonly redaction?: { readonly home: string; readonly set: PrivateSet };
	readonly sync?: HashSyncCounts;
}
export interface HashSyncCounts {
	readonly inputTerms: number;
	readonly uniqueTerms: number;
	readonly duplicates: number;
	readonly excluded: Readonly<Record<HashSyncExclusion, number>>;
	readonly exportedHashes: number;
	readonly changed: boolean;
}
export type HashSyncExclusion = "tooShort" | "asciiShort" | "automatic" | "loopback" | "publicGithub";
export interface HashSyncResult extends ScanResult { readonly sync: HashSyncCounts }

/** D8 reasons are exclusive; automatic/public values take precedence over length. */
export function hashSyncExclusion(term: string, baseline: ResolvedScanBaseline): HashSyncExclusion | null {
	const value = normalizeTerm(term);
	if ([baseline.home, baseline.user, baseline.file?.home, baseline.file?.user]
		.some((automatic) => automatic !== undefined && normalizeTerm(automatic) === value)) return "automatic";
	if (/^(?:(?:wss?|https?):\/\/)?(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|\[::1\]|::1)(?::\d+)?\/?$/.test(value)) return "loopback";
	if (value.replace(PUBLIC_ACCOUNT, "") !== value) return "publicGithub";
	if ([...value].length < 8) return "tooShort";
	if (/^[a-z]+$/.test(value) && value.length < 10) return "asciiShort";
	return null;
}

/** Publish the complete hash file only if the destination is absent or is still a regular file. */
export function replacePreparedHashFile(temporary: string, destination: string): void {
	const current = lstatSync(destination, { throwIfNoEntry: false });
	if (current !== undefined && !current.isFile()) throw new ScanError("hash_sync_file_invalid");
	replaceFile(temporary, destination);
}

/** Synchronize only the validated in-memory baseline; never scan, stage or commit. */
export async function syncHashes(options: ScanOptions, target: ScanTarget, baseline: ResolvedScanBaseline): Promise<HashSyncResult> {
	const scripts = join(target.root, "scripts"), file = join(scripts, "private-strings.hashes.json");
	const parent = lstatSync(scripts, { throwIfNoEntry: false });
	if (parent === undefined) mkdirSync(scripts);
	else if (!parent.isDirectory()) throw new ScanError("hash_sync_scripts_invalid");
	let previous: string | null = null;
	try {
		const entry = lstatSync(file);
		if (!entry.isFile()) throw new ScanError("hash_sync_file_invalid");
		previous = readFileSync(file, "utf8");
	} catch (error) {
		if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
	}
	// Reuse the scanner's salt/hash validation, even for --prune. Invalid files fail closed.
	const existing = loadPrivateSet(hashOnlySource(), file, { home: baseline.home, user: baseline.user }).hashes;
	const terms = new Set(baseline.terms.map(normalizeTerm));
	const excluded = { tooShort: 0, asciiShort: 0, automatic: 0, loopback: 0, publicGithub: 0 };
	const hashes = new Set(options.prune ? [] : existing);
	for (const term of terms) {
		const reason = hashSyncExclusion(term, baseline);
		if (reason === null) hashes.add(hashTerm(term));
		else excluded[reason]++;
	}
	const text = `${JSON.stringify({ salt: HASH_SALT, hashes: [...hashes].sort() }, null, 2)}\n`;
	const changed = text !== previous;
	if (changed) {
		const temporary = join(scripts, `.private-strings.hashes-${randomUUID()}.tmp`);
		const fd = openSync(temporary, "wx", 0o600);
		let renamed = false;
		try {
			try { writeFileSync(fd, text); fsyncSync(fd); }
			finally { closeSync(fd); }
			replacePreparedHashFile(temporary, file);
			renamed = true;
		} finally { if (!renamed) unlinkSync(temporary); }
	}
	return { counts: { total: 0 }, hashes: hashes.size, sync: {
		inputTerms: baseline.terms.length, uniqueTerms: terms.size, duplicates: baseline.terms.length - terms.size,
		excluded, exportedHashes: hashes.size, changed,
	} };
}
/** A finding of a reveal scan: whether the repository allow list can pass it (repoAllowable). */
export type ScanFinding = PrivateFinding & { readonly allowable?: boolean };
export interface RepositoryScanResult extends ScanResult {
	readonly findings: readonly ScanFinding[];
	readonly allowedRepo: number;
	readonly hashes: number | "absent";
	readonly redaction: { readonly home: string; readonly set: PrivateSet };
}

/** Where the Git object check keeps its clean-object record (improvement 472) and where its SCAN_CACHE line goes. */
export interface ScanCacheTarget {
	readonly file: string;
	readonly err: (text: string) => void;
}

/** Scan the selected snapshot, then apply repository permissions before counting or reporting. Without a cache target every
 * reachable object is read. */
export async function scanRepository(options: ScanOptions, target: ScanTarget, baseline: ResolvedScanBaseline, cache?: ScanCacheTarget): Promise<RepositoryScanResult> {
	const machine = { home: baseline.home, user: baseline.user };
	const loaded = loadPrivateSet(hashOnlySource(), join(target.root, "scripts/private-strings.hashes.json"), machine);
	const set = { hashes: loaded.hashes, terms: baseline.terms };
	const progress = options.progress ? (done: number, total: number) => { process.stderr.write(`SCAN_PROGRESS ${done}/${total}\n`); } : undefined;
	// Bug 455: the all, tracked and git scopes name each phase once before its SCAN_PROGRESS lines.
	const pass: ScanPass = { tracked: new Map(), ...(progress === undefined ? {} : { progress: (phase: "tracked" | "git", done: number, total: number) => {
		if (done === 0) process.stderr.write(`SCAN_PHASE ${phase} ${total}\n`);
		progress(done, total);
	} }) };
	const reveal = options.reveal === true;
	const findings = options.scope === "staged" ? scanBlobs(target.root, stagedEntries(target.root), set, progress, process.env, reveal)
		: options.scope === "range" ? scanBlobs(target.root, rangeEntries(target.root, options.tip ?? "", { base: options.base, remote: options.remote }), set, progress, process.env, reveal)
		: [
			...(options.scope === "git" ? [] : scanTracked(target.root, set, pass)),
			...(options.scope === "tracked" ? [] : scanGitObjects(target.gitDir, set, target.exceptions, undefined, cache === undefined ? undefined : {
				file: cache.file,
				context: { source: baseline.source, revision: baseline.revision, allow: baseline.file?.allow ?? [] },
				onStats: (stats) => cache.err(`SCAN_CACHE ${JSON.stringify(stats)}\n`),
			}, pass)),
		];
	const { kept, allowedRepo } = applyRepoAllow(findings, baseline.file?.allow ?? [], machine);
	const accounts = reveal ? accountTerms(machine) : null;
	return { findings: accounts === null ? kept : kept.map((hit) => ({ ...hit, allowable: repoAllowable(hit, accounts) })),
		counts: { total: kept.length }, allowedRepo, hashes: loaded.hashCount,
		redaction: { home: baseline.home, set: { hashes: set.hashes,
			terms: [...baseline.terms, ...(baseline.file?.allow.map(({ value }) => value) ?? [])] } } };
}

export interface ScanReport {
	readonly status: "complete" | "incomplete" | "not_scanned";
	readonly didScan: boolean;
	readonly source: ScanBaseline["source"] | null;
	readonly revision: number | null;
	readonly freshness: ScanFreshness | null;
	readonly counts: ScanResult["counts"] | null;
	/** Bug 381: why a run failed (a ScanError code such as baseline_probe_failed, never a value or path); null otherwise. */
	readonly error: string | null;
	/** Bug 381: how the revision check ended (reason code and milliseconds); null when no check ran. */
	readonly probe: RevisionTrace | null;
}

/** Remove complete values before escaping terminal controls; never leave a value prefix. */
export function redactScanLocation(file: string, redaction: NonNullable<ScanResult["redaction"]>): string {
	const path = tildeHome(file, redaction.home).normalize("NFC");
	const values = [...redaction.set.terms, ...findPrivate(path, redaction.set).map((hit) => hit.value)]
		.filter((value) => value.length > 0).map((value) => value.normalize("NFC"));
	const pattern = [...new Set(values)].sort((a, b) => b.length - a.length)
		.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
	const safe = pattern.length === 0 ? path : path.replace(new RegExp(pattern, "gi"), "<redacted>");
	return safe.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
		(value) => `\\u${value.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * Project trusted metadata and safe locations, never values, tokens or baseline contents. The one exception is --reveal
 * (the git guard's card for the user): its rows add the finding's located values (the allow units), allowable and excerpt.
 */
export function renderScanReport(report: ScanReport, options: ScanOptions, result: ScanResult | null): string {
	const findings = result?.findings ?? [];
	const byRule: Record<string, number> = {};
	for (const finding of findings) byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
	const summary = { type: "summary", ...report,
		counts: report.counts === null ? null : { ...report.counts, byRule },
		allowedRepo: result?.allowedRepo ?? null, hashes: result?.hashes ?? null,
		...(result?.sync === undefined ? {} : { sync: result.sync }) };
	const locations = options.quiet ? [] : findings.slice(0, options.json ? findings.length : 50).map((finding) => {
		if (result?.redaction === undefined) throw new ScanError("report_redaction_missing");
		const row = { type: "finding", rule: finding.rule, file: redactScanLocation(finding.file, result.redaction), line: finding.line ?? null };
		if (!options.reveal) return row;
		return { ...row, values: [...new Set((finding.occurrences ?? []).map((occurrence) => occurrence.token))], allowable: finding.allowable === true,
			...(finding.excerpt === undefined ? {} : { excerpt: finding.excerpt }) };
	});
	if (options.json) return `${[...locations, summary].map((row) => JSON.stringify(row)).join("\n")}\n`;
	const lines = [`SECURITY_FINDING_COUNTS ${JSON.stringify(summary.counts)}`,
		...locations.map((location) => `${location.rule} ${location.file}:${location.line ?? "-"}`)];
	if (result?.sync !== undefined) lines.push("Hash synchronization only; the repository was not scanned.");
	if (!options.quiet && findings.length > 50) lines.push(`... ${findings.length} findings`);
	lines.push(`SECURITY_SCAN_SUMMARY ${JSON.stringify(summary)}`);
	return `${lines.join("\n")}\n`;
}

/** Exclusive creation also rejects symlinks and races after prepareScan's preflight. */
export function reportScan(report: ScanReport, options: ScanOptions, result: ScanResult | null,
	out: (text: string) => void = (text) => { process.stdout.write(text); }): void {
	const text = renderScanReport(report, options, result);
	if (options.out === undefined) out(text);
	else writeFileSync(options.out, text, { flag: "wx", mode: 0o600 });
}
/** Later todos supply real baseline/probe/scan/sync/report adapters; no default adapter silently succeeds. */
export interface ScanDeps<B extends ScanBaseline = ScanBaseline, R extends ScanResult = ScanResult> {
	readonly lang: Language;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	readonly prepare: (options: ScanOptions) => ScanTarget | Promise<ScanTarget>;
	readonly baseline: (options: ScanOptions, target: ScanTarget) => B | Promise<B>;
	readonly revision: (baseline: B) => Promise<RevisionResult>;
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
		let report: ScanReport = { status: "not_scanned", didScan: false, source: null, revision: null, freshness: null, counts: null, error: null, probe: null };
		let result: R | null = null;
		let code: ScanExitCode;
		try {
			const target = await deps.prepare(options);
			phase = "baseline";
			const baseline = await deps.baseline(options, target);
			report = { ...report, source: baseline.source, revision: baseline.revision };
			phase = "revision";
			const { freshness, trace } = await deps.revision(baseline);
			report = { ...report, freshness, probe: trace };
			if (freshness !== "verified" && freshness !== "unchecked_offline") throw new ScanError(`baseline_${freshness}`, 3);
			phase = "execution";
			report = { ...report, status: "incomplete", didScan: !options.syncHashes };
			result = options.syncHashes ? await deps.syncHashes(options, target, baseline) : await deps.scan(options, target, baseline);
			report = { ...report, status: "complete", counts: result.counts };
			code = options.syncHashes ? 0 : scanExitCode(result.counts.total);
		} catch (error) {
			code = phase === "baseline" || phase === "revision" ? (error instanceof ScanError ? error.exitCode : 2) : 2;
			const reason = error instanceof ScanError ? error.code : `scan_${phase}_failed`;
			report = { ...report, error: reason };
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
