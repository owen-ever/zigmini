#!/usr/bin/env bun
// Secret and personal value scanner (npm distribution plan, Todo 5).
// Inputs: --history (every commit of every ref), --pack <tarball | npm/bun dry-run list>, --apk-sources (Android main sources).
// Output: JSON with rule, place and a redacted value (first 4 characters + length). Raw values are never printed or stored.
// Exit codes: 0 clean, 1 failing findings, 2 usage or input error.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { loadPrivateSet, resolvePrivateList, scanPrivateFiles, type PrivateFinding } from "./private-strings.ts";

export type Severity = "secret" | "personal";
export type Source = "history" | "pack" | "apk-sources";
export type Field = "diff" | "message" | "author" | "file";

export interface Rule {
	readonly id: string;
	readonly severity: Severity;
	readonly pattern: string;
	readonly flags?: string;
	readonly group?: number;
	readonly minEntropy?: number;
}
export interface CompiledRule extends Rule { readonly regex: RegExp }
export interface AllowEntry {
	readonly value?: string;
	readonly cidr?: string;
	readonly domain?: string;
	readonly reason: string;
}
export interface Hit { readonly rule: string; readonly severity: Severity; readonly value: string }
export interface Finding {
	readonly rule: string;
	readonly severity: Severity;
	readonly source: Source;
	readonly field: Field;
	readonly file?: string;
	readonly line?: number;
	readonly commit?: string;
	readonly redacted: string;
}
export type GitleaksResult =
	| { readonly target: string; readonly status: "not_installed" }
	| { readonly target: string; readonly status: "ran"; readonly exitCode: number; readonly findings: readonly { rule: string; file: string; line: number; commit?: string }[] }
	| { readonly target: string; readonly status: "failed"; readonly exitCode: number };

export const APK_SOURCE_DIRS = ["android/app/src/main", "android/core/src/main"] as const;
export const HISTORY_FORMAT = "@@ZGW-COMMIT %H%n@@ZGW-AUTHOR %an <%ae> | %cn <%ce>%n@@ZGW-MESSAGE%n%B%n@@ZGW-DIFF";

/** First 4 characters and the length; the only form a matched value ever leaves this module in. */
export function redact(value: string): string {
	return `${value.slice(0, 4)}...(${value.length})`;
}

export function entropy(value: string): number {
	const counts = new Map<string, number>();
	for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
	let bits = 0;
	for (const n of counts.values()) {
		const p = n / value.length;
		bits -= p * Math.log2(p);
	}
	return bits;
}

export function compileRules(rules: readonly Rule[]): CompiledRule[] {
	return rules.map((rule) => {
		if (!rule.id || (rule.severity !== "secret" && rule.severity !== "personal")) throw new Error(`secret_scan_rule_invalid:${rule.id}`);
		try {
			return { ...rule, regex: new RegExp(rule.pattern, `${rule.flags ?? ""}g`) };
		} catch {
			throw new Error(`secret_scan_rule_invalid:${rule.id}`);
		}
	});
}

export function validateAllow(entries: readonly AllowEntry[]): AllowEntry[] {
	return entries.map((entry, index) => {
		const kinds = [entry.value, entry.cidr, entry.domain].filter((kind) => kind !== undefined).length;
		if (kinds !== 1 || typeof entry.reason !== "string" || entry.reason.trim() === "") throw new Error(`secret_scan_allow_invalid:${index}`);
		return entry;
	});
}

export function ipv4ToInt(ip: string): number | null {
	const parts = ip.split(".");
	if (parts.length !== 4) return null;
	let value = 0;
	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
		value = value * 256 + Number(part);
	}
	return value;
}

export function inCidr(ip: string, cidr: string): boolean {
	const [base, bits] = cidr.split("/");
	const address = ipv4ToInt(ip);
	const network = ipv4ToInt(base ?? "");
	const prefix = Number(bits);
	if (address === null || network === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
	const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
	return ((address & mask) >>> 0) === ((network & mask) >>> 0);
}

export function isAllowed(rule: string, value: string, allow: readonly AllowEntry[]): boolean {
	for (const entry of allow) {
		if (entry.value !== undefined && entry.value === value) return true;
		if (entry.cidr !== undefined && rule === "ipv4" && inCidr(value, entry.cidr)) return true;
		if (entry.domain !== undefined && rule === "email") {
			const host = value.slice(value.lastIndexOf("@") + 1).toLowerCase();
			const domain = entry.domain.toLowerCase();
			if (host === domain || host.endsWith(`.${domain}`)) return true;
		}
	}
	return false;
}

export function scanLine(text: string, rules: readonly CompiledRule[], allow: readonly AllowEntry[]): Hit[] {
	const hits: Hit[] = [];
	for (const rule of rules) {
		for (const match of text.matchAll(rule.regex)) {
			const value = match[rule.group ?? 0];
			if (!value) continue;
			if (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) continue;
			if (isAllowed(rule.id, value, allow)) continue;
			hits.push({ rule: rule.id, severity: rule.severity, value });
		}
	}
	return hits;
}

export interface HistoryChunk {
	readonly commit: string;
	readonly field: "diff" | "message" | "author";
	readonly file?: string;
	readonly line?: number;
	readonly text: string;
}

/** Splits `git log -p --format=HISTORY_FORMAT` output into author, message and added diff lines. Removed lines are skipped: every value enters history as an added line. */
export function* parseHistory(log: string): Generator<HistoryChunk> {
	let commit = "";
	let mode: "message" | "diff" = "diff";
	let inHeader = false;
	let file: string | undefined;
	let line = 0;
	for (const raw of log.split("\n")) {
		if (raw.startsWith("@@ZGW-COMMIT ")) {
			commit = raw.slice("@@ZGW-COMMIT ".length).trim();
			mode = "diff";
			inHeader = false;
			file = undefined;
			continue;
		}
		if (raw === "@@ZGW-MESSAGE") { mode = "message"; continue; }
		if (raw === "@@ZGW-DIFF") { mode = "diff"; continue; }
		if (mode === "message") { yield { commit, field: "message", text: raw }; continue; }
		if (raw.startsWith("@@ZGW-AUTHOR ")) { yield { commit, field: "author", text: raw.slice("@@ZGW-AUTHOR ".length) }; continue; }
		if (raw.startsWith("diff --git ")) { inHeader = true; file = undefined; continue; }
		if (inHeader) {
			if (raw.startsWith("+++ ")) file = raw === "+++ /dev/null" ? undefined : raw.slice(4).replace(/^b\//, "");
			const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
			if (hunk) { inHeader = false; line = Number(hunk[1]); }
			continue;
		}
		const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
		if (hunk) { line = Number(hunk[1]); continue; }
		if (file === undefined) continue;
		if (raw.startsWith("+")) {
			yield { commit, field: "diff", file, line, text: raw.slice(1) };
			line++;
		} else if (raw.startsWith(" ")) line++;
	}
}

/** Diff lines get every rule; commit messages and author lines get credential (secret) rules only. */
export function scanHistoryLog(log: string, rules: readonly CompiledRule[], allow: readonly AllowEntry[]): { findings: Finding[]; commits: number } {
	const secretRules = rules.filter((rule) => rule.severity === "secret");
	const findings: Finding[] = [];
	const commits = new Set<string>();
	for (const chunk of parseHistory(log)) {
		commits.add(chunk.commit);
		const hits = scanLine(chunk.text, chunk.field === "diff" ? rules : secretRules, allow);
		for (const hit of hits) {
			findings.push({ rule: hit.rule, severity: hit.severity, source: "history", field: chunk.field, commit: chunk.commit,
				...(chunk.file === undefined ? {} : { file: chunk.file, line: chunk.line }), redacted: redact(hit.value) });
		}
	}
	return { findings, commits: commits.size };
}

export function gitHistory(repo: string): string {
	const run = Bun.spawnSync(["git", "-c", "core.quotePath=false", "-C", repo, "log", "-p", "--all", "--no-color", "--no-ext-diff", "--no-textconv", `--format=${HISTORY_FORMAT}`],
		{ stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(`secret_scan_git_failed:${run.stderr.toString().split("\n")[0]}`);
	return run.stdout.toString();
}

export function isBinary(bytes: Uint8Array): boolean {
	const n = Math.min(bytes.length, 8000);
	for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
	return false;
}

export function walk(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...walk(path));
		else if (entry.isFile()) out.push(path);
	}
	return out.sort();
}

export function scanFiles(root: string, files: readonly string[], source: Source, rules: readonly CompiledRule[], allow: readonly AllowEntry[]): { findings: Finding[]; skipped: string[] } {
	const findings: Finding[] = [];
	const skipped: string[] = [];
	for (const file of files) {
		const bytes = readFileSync(join(root, file));
		if (isBinary(bytes)) { skipped.push(file); continue; }
		const lines = new TextDecoder().decode(bytes).split("\n");
		lines.forEach((text, index) => {
			for (const hit of scanLine(text, rules, allow)) {
				findings.push({ rule: hit.rule, severity: hit.severity, source, field: "file", file, line: index + 1, redacted: redact(hit.value) });
			}
		});
	}
	return { findings, skipped };
}

/** Reads a pack file list: `npm pack --dry-run --json` output, `bun pm pack --dry-run` output ("packed <size> <path>" lines) or one path per line. */
export function parsePackList(text: string): string[] {
	const trimmed = text.trim();
	if (trimmed.startsWith("[")) {
		const parsed = JSON.parse(trimmed) as { files?: { path?: unknown }[] }[];
		const files = parsed[0]?.files;
		if (!Array.isArray(files)) throw new Error("secret_scan_pack_list_invalid");
		return files.map((entry) => {
			if (typeof entry.path !== "string") throw new Error("secret_scan_pack_list_invalid");
			return entry.path;
		});
	}
	const lines = trimmed.split("\n").map((line) => line.trim()).filter((line) => line !== "");
	const packed = lines.map((line) => /^packed\s+\S+\s+(.+)$/.exec(line)?.[1]).filter((path): path is string => path !== undefined);
	return packed.length > 0 ? packed : lines;
}

/** A tarball is extracted to a temp directory (call cleanup); a list is resolved against root and every path must exist. */
export function packFiles(spec: string, root: string): { root: string; files: string[]; cleanup: () => void } {
	if (!existsSync(spec)) throw new Error(`secret_scan_pack_missing:${spec}`);
	if (spec.endsWith(".tgz") || spec.endsWith(".tar.gz")) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-secret-scan-"));
		const cleanup = () => rmSync(dir, { recursive: true, force: true });
		const tar = Bun.spawnSync(["tar", "-xzf", spec, "-C", dir], { stdout: "pipe", stderr: "pipe" });
		if (tar.exitCode !== 0) { cleanup(); throw new Error("secret_scan_pack_extract_failed"); }
		const base = existsSync(join(dir, "package")) ? join(dir, "package") : dir;
		return { root: base, files: walk(base).map((path) => relative(base, path)), cleanup };
	}
	const files = parsePackList(readFileSync(spec, "utf8"));
	for (const file of files) if (!existsSync(join(root, file))) throw new Error(`secret_scan_pack_missing:${file}`);
	return { root, files, cleanup: () => {} };
}

export function apkSourceFiles(root: string): string[] {
	const files: string[] = [];
	for (const dir of APK_SOURCE_DIRS) {
		if (!existsSync(join(root, dir))) throw new Error(`secret_scan_apk_sources_missing:${dir}`);
		files.push(...walk(join(root, dir)).map((path) => relative(root, path)));
	}
	return files;
}

/** History personal values are reported only; everything else fails the run. */
export function isFailing(finding: Finding): boolean {
	return finding.severity === "secret" || finding.source !== "history";
}

/** Optional second opinion. It never changes the exit code and keeps only rule, file, line and commit from the gitleaks report. */
export function runGitleaks(target: string, args: readonly string[], which: (bin: string) => string | null = Bun.which): GitleaksResult {
	const bin = which("gitleaks");
	if (!bin) return { target, status: "not_installed" };
	const dir = mkdtempSync(join(tmpdir(), "zgw-gitleaks-"));
	try {
		const report = join(dir, "report.json");
		const run = Bun.spawnSync([bin, ...args, "--redact", "--no-banner", "--report-format", "json", "--report-path", report], { stdout: "pipe", stderr: "pipe", timeout: 600_000 });
		if ((run.exitCode !== 0 && run.exitCode !== 1) || !existsSync(report)) return { target, status: "failed", exitCode: run.exitCode ?? -1 };
		const rows = JSON.parse(readFileSync(report, "utf8") || "[]") as { RuleID?: string; File?: string; StartLine?: number; Commit?: string }[];
		return { target, status: "ran", exitCode: run.exitCode, findings: rows.map((row) => ({ rule: String(row.RuleID), file: String(row.File),
			line: Number(row.StartLine), ...(row.Commit ? { commit: row.Commit } : {}) })) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export interface Options {
	readonly history: boolean;
	readonly pack?: string;
	readonly apkSources: boolean;
	readonly root: string;
	readonly rules: string;
	readonly allow: string;
	readonly out?: string;
	/** The release Mac's private string list (scripts/private-strings.ts); null when there is none. */
	readonly privateList: string | null;
}

export function parseArgs(argv: readonly string[], cwd: string): Options {
	let history = false;
	let apkSources = false;
	let pack: string | undefined;
	let out: string | undefined;
	let root = cwd;
	let rules = join(import.meta.dir, "secret-scan.rules.json");
	let allow = join(import.meta.dir, "secret-scan.allow.json");
	let privateList: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const value = () => {
			const next = argv[++i];
			if (next === undefined || next.startsWith("--")) throw new Error(`secret_scan_usage:${arg} needs a value`);
			return next;
		};
		if (arg === "--history") history = true;
		else if (arg === "--apk-sources") apkSources = true;
		else if (arg === "--pack") pack = value();
		else if (arg === "--root") root = value();
		else if (arg === "--rules") rules = value();
		else if (arg === "--allow") allow = value();
		else if (arg === "--out") out = value();
		else if (arg === "--private-list") privateList = value();
		else throw new Error(`secret_scan_usage:unknown argument ${arg}`);
	}
	if (!history && !apkSources && pack === undefined) throw new Error("secret_scan_usage:choose --history, --pack <file> or --apk-sources");
	const absRoot = resolve(cwd, root);
	return { history, apkSources, root: absRoot, rules: resolve(cwd, rules), allow: resolve(cwd, allow),
		privateList: privateList === undefined ? resolvePrivateList() : resolve(cwd, privateList),
		...(pack === undefined ? {} : { pack: resolve(cwd, pack) }), ...(out === undefined ? {} : { out: resolve(cwd, out) }) };
}

export function runScan(options: Options, which: (bin: string) => string | null = Bun.which) {
	const rules = compileRules((JSON.parse(readFileSync(options.rules, "utf8")) as { rules: Rule[] }).rules);
	const allow = validateAllow((JSON.parse(readFileSync(options.allow, "utf8")) as { allow: AllowEntry[] }).allow);
	const privateSet = loadPrivateSet(options.privateList);
	const privateFindings = (found: readonly PrivateFinding[], source: Source): Finding[] => found.map((hit) => ({ rule: hit.rule, severity: "personal",
		source, field: "file", file: hit.file, ...(hit.line === undefined ? {} : { line: hit.line }), redacted: redact(hit.value) }));
	const findings: Finding[] = [];
	const skipped: string[] = [];
	const gitleaks: GitleaksResult[] = [];
	const inputs: Record<string, unknown> = {};
	if (options.history) {
		const result = scanHistoryLog(gitHistory(options.root), rules, allow);
		findings.push(...result.findings);
		inputs.history = { commits: result.commits };
		gitleaks.push(runGitleaks("history", ["detect", "--source", options.root], which));
	}
	if (options.pack !== undefined) {
		const pack = packFiles(options.pack, options.root);
		try {
			const result = scanFiles(pack.root, pack.files, "pack", rules, allow);
			findings.push(...result.findings, ...privateFindings(scanPrivateFiles(pack.root, pack.files, privateSet), "pack"));
			skipped.push(...result.skipped.map((file) => `pack:${file}`));
			inputs.pack = { files: pack.files.length };
			if (pack.root !== options.root) gitleaks.push(runGitleaks("pack", ["detect", "--no-git", "--source", pack.root], which));
		} finally {
			pack.cleanup();
		}
	}
	if (options.apkSources) {
		const files = apkSourceFiles(options.root);
		const result = scanFiles(options.root, files, "apk-sources", rules, allow);
		findings.push(...result.findings, ...privateFindings(scanPrivateFiles(options.root, files, privateSet), "apk-sources"));
		skipped.push(...result.skipped.map((file) => `apk-sources:${file}`));
		inputs.apkSources = { files: files.length };
		for (const dir of APK_SOURCE_DIRS) gitleaks.push(runGitleaks(`apk-sources:${dir}`, ["detect", "--no-git", "--source", join(options.root, dir)], which));
	}
	const byRule: Record<string, number> = {};
	for (const finding of findings) byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
	const failing = findings.filter(isFailing).length;
	return {
		tool: "scripts/secret-scan.ts",
		inputs,
		rules: rules.length,
		allowEntries: allow.length,
		privateStrings: { hashes: privateSet.hashes.size, list: options.privateList !== null, listTerms: privateSet.terms.length },
		counts: {
			total: findings.length,
			failing,
			secret: findings.filter((finding) => finding.severity === "secret").length,
			personal: findings.filter((finding) => finding.severity === "personal").length,
			byRule,
		},
		findings,
		skipped,
		gitleaks,
	};
}

export function main(argv: readonly string[], cwd = process.cwd()): number {
	let options: Options;
	let report: ReturnType<typeof runScan>;
	try {
		options = parseArgs(argv, cwd);
		report = runScan(options);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		return 2;
	}
	const json = `${JSON.stringify(report, null, 2)}\n`;
	if (options.out !== undefined) {
		writeFileSync(options.out, json);
		console.log(`secret-scan: total=${report.counts.total} failing=${report.counts.failing} secret=${report.counts.secret} personal=${report.counts.personal} out=${relative(cwd, options.out)}`);
	} else process.stdout.write(json);
	return report.counts.failing > 0 ? 1 : 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
