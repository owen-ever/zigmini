import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve, win32 } from "node:path";
import { isWindows, platformPath } from "../runtime/platform.ts";
import { removeFile, replaceFile } from "../runtime/replace-file.ts";
import { taskkillCommand } from "../runtime/windows-process.ts";
import { rangeEntries, stagedEntries, type BlobEntry } from "./repo-scan.ts";

/**
 * Git security guard (work 4e1eada5). A gateway main or work session that runs `git commit` or `git push` gets the
 * repository security check first:
 * - the engine extension (host/omo-bridge/git-guard.ts) checks a bash command before it runs (PreToolUse): it refuses the
 *   ways around the check and scans a plain commit itself;
 * - session git hooks (core.hooksPath through GIT_CONFIG_COUNT in the engine's environment, host/git-guard/hook.ts) check
 *   every commit and push the engine process runs, also from eval scripts, then run the repository's own hook.
 * Both run `zigmini scan` on the files the commit or the push adds (scopes staged and range), never history. A finding
 * refuses the command; a scan that cannot finish (exit 2 or 3, a stall, the total limit) refuses it as "check failed";
 * the output check switch off (exit 4) lets it pass. The same content is scanned once: a pass is cached by content key.
 * The engine's own memory store is not checked (improvement 398, operator decision): see inMemoryStore.
 */

export const STALL_MS = 60_000;
export const TOTAL_MS = 15 * 60_000;
const PASS_TTL_MS = 10 * 60_000;
export type GuardMode = "commit" | "push";
export type GuardLanguage = "en" | "ko";

/** The lines around a finding (scan --reveal): lines from `first`, and the found text by line and column. */
export interface GuardExcerpt {
	readonly first: number;
	readonly lines: readonly string[];
	readonly marks: readonly { readonly line: number; readonly start: number; readonly end: number }[];
}
export interface GuardLocation {
	readonly rule: string;
	readonly file: string;
	readonly line: number | null;
	/** scan --reveal: the found values (the units the allow list keeps), whether the allow list can pass them, and the lines. */
	readonly values?: readonly string[];
	readonly allowable?: boolean;
	readonly excerpt?: GuardExcerpt;
}
export type GuardOutcome =
	| { readonly kind: "pass" }
	| { readonly kind: "disabled" }
	| { readonly kind: "found"; readonly total: number; readonly byRule: Readonly<Record<string, number>>; readonly locations: readonly GuardLocation[] }
	| { readonly kind: "unable"; readonly reason: string };

/** The scan child: the installed package's own CLI with the running Bun. */
export function scanCommand(packageRoot: string, repo: string, scope: readonly string[]): string[] {
	return [process.execPath, join(packageRoot, "src", "cli", "main.ts"), "scan", repo, ...scope, "--json", "--progress", "--reveal"];
}

/** Bug 381: the failure code of the scan's summary row (such as baseline_probe_failed); only a plain code, never other text. */
function scanError(stdout: string): string | null {
	for (const line of stdout.split("\n")) {
		if (!line.startsWith("{")) continue;
		// A valid JSON value beginning with "{" is an object. Its fields are still untrusted.
		let row: { type?: unknown; error?: unknown };
		try { row = JSON.parse(line); }
		catch { continue; }
		if (row.type !== "summary") continue;
		const error = row.error;
		return typeof error === "string" && /^[a-z0-9_:-]{1,64}$/.test(error) ? error : null;
	}
	return null;
}

const natural = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** The excerpt of a finding row, or undefined when it has another shape. */
function rowExcerpt(value: unknown): GuardExcerpt | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { first, lines, marks } = value as Record<string, unknown>;
	if (!natural(first) || first < 1 || !Array.isArray(lines) || !lines.every((line) => typeof line === "string") || !Array.isArray(marks)) return undefined;
	const valid = marks.every((mark) => typeof mark === "object" && mark !== null &&
		natural((mark as Record<string, unknown>).line) && natural((mark as Record<string, unknown>).start) && natural((mark as Record<string, unknown>).end));
	return valid ? { first, lines, marks } : undefined;
}

/** The --reveal fields of a finding row (values, allowable, excerpt) that have the expected shape. */
function revealed(row: Record<string, unknown>): Partial<GuardLocation> {
	if (!Array.isArray(row.values)) return {};
	const excerpt = rowExcerpt(row.excerpt);
	return { values: row.values.filter((value): value is string => typeof value === "string" && value.length > 0),
		allowable: row.allowable === true, ...(excerpt === undefined ? {} : { excerpt }) };
}

/** Classify a finished scan child by its exit code and its JSON rows (--reveal rows carry the found values for the card). */
export function classifyScan(code: number | null, stdout: string): GuardOutcome {
	if (code === 4) return { kind: "disabled" };
	if (code === 0) return { kind: "pass" };
	if (code !== 1) return { kind: "unable", reason: scanError(stdout) ?? (code === 3 ? "baseline_unavailable" : `scan_exit_${code ?? "signal"}`) };
	const rows = stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>);
	const summary = rows.find((row) => row.type === "summary");
	const counts = summary?.counts as { total?: unknown; byRule?: Record<string, number> } | null | undefined;
	if (typeof counts?.total !== "number" || counts.total < 1) return { kind: "unable", reason: "scan_report_invalid" };
	const locations = rows.filter((row) => row.type === "finding").map((row) => ({
		rule: String(row.rule), file: String(row.file), line: typeof row.line === "number" ? row.line : null, ...revealed(row),
	}));
	return { kind: "found", total: counts.total, byRule: counts.byRule ?? {}, locations };
}

export interface ScanRun { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly stallMs?: number; readonly totalMs?: number }

/**
 * Run a scan child. A progress line (SCAN_PROGRESS on stderr) restarts the stall timer; no new line for stallMs, or a run
 * longer than totalMs, kills the child and reports "unable" (operator decision 4: a stall limit plus a total limit).
 */
export function runGuardScan(command: readonly string[], run: ScanRun, platform: string = process.platform): Promise<GuardOutcome> {
	const stallMs = run.stallMs ?? STALL_MS, totalMs = run.totalMs ?? TOTAL_MS;
	return new Promise((done) => {
		let stdout = "", pending = "", settled = false, limit: string | null = null;
		// A detached child on Windows gets its own console window; there taskkill ends the tree instead of a process group.
		const group = isWindows(platform) ? {} : { detached: true };
		const child = spawn(command[0]!, command.slice(1), { cwd: run.cwd, env: run.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...group });
		const kill = (reason: string) => {
			if (limit !== null) return;
			limit = reason;
			if (isWindows(platform)) { killTree(child); return; }
			try { process.kill(-child.pid!, "SIGKILL"); } catch { child.kill("SIGKILL"); }
		};
		let stall = setTimeout(() => kill("stalled"), stallMs);
		const total = setTimeout(() => kill("total_timeout"), totalMs);
		child.stdout!.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
		child.stderr!.on("data", (chunk: Buffer) => {
			pending += chunk.toString();
			const lines = pending.split("\n");
			pending = lines.pop() ?? "";
			if (lines.some((line) => /^SCAN_PROGRESS \d+\/\d+$/.test(line))) {
				clearTimeout(stall);
				stall = setTimeout(() => kill("stalled"), stallMs);
			}
		});
		const finish = (outcome: GuardOutcome) => {
			if (settled) return;
			settled = true;
			clearTimeout(stall);
			clearTimeout(total);
			done(outcome);
		};
		child.once("error", () => finish({ kind: "unable", reason: "scan_spawn_failed" }));
		child.once("close", (code) => {
			if (limit !== null) { finish({ kind: "unable", reason: limit }); return; }
			try { finish(classifyScan(code, stdout)); }
			catch { finish({ kind: "unable", reason: "scan_report_invalid" }); }
		});
	});
}

/**
 * Improvement 700: Windows has no process groups, so taskkill /T ends the scan and the git it started. When taskkill cannot
 * run or fails, the scan itself is ended, so the limit still ends the check (its children may then stay).
 */
function killTree(child: ChildProcess): void {
	const [file, ...args] = taskkillCommand(child.pid!);
	const killer = spawn(file!, args, { stdio: "ignore", windowsHide: true });
	killer.once("error", () => child.kill("SIGKILL"));
	killer.once("exit", (code) => { if (code !== 0) child.kill("SIGKILL"); });
}

/** Content key of a check: the same files with the same blobs in the same repository are one check (decision 10). */
export function targetKey(mode: GuardMode, commonDir: string, entries: readonly BlobEntry[]): string {
	const rows = entries.map((entry) => `${entry.path}\0${entry.oid}`).sort();
	return createHash("sha256").update(["git-guard-v1", mode, commonDir, ...rows].join("\n")).digest("hex");
}

/** The files a commit or push would record, and for a push the commits at its tips. */
export interface GuardContent {
	readonly entries: readonly BlobEntry[];
	readonly tips: readonly string[];
}

export interface GuardDenial {
	readonly key: string;
	readonly mode: GuardMode;
	readonly repoName: string;
	readonly outcome: Extract<GuardOutcome, { kind: "found" | "unable" }>;
	readonly at: number;
	/** The session whose git was refused (its PI_SESSION_FILE), or null for git the engine process runs itself (bug 399). */
	readonly sessionFile: string | null;
	/** The repository's top folder (bug 419); absent in a record the code before it wrote. */
	readonly repo?: string;
	/** What was refused; absent when the check could not read it. */
	readonly content?: GuardContent;
}

/** Bug 419: a card the guard showed on a tool call of a session, for a refused commit or push in one repository. */
export interface GuardCard {
	readonly sessionFile: string;
	readonly repo: string;
	readonly mode: GuardMode;
	readonly toolCallId: string;
	/** The card's first line, as the inbox shows it. */
	readonly title: string;
}

/**
 * Improvement 822: main's card. The gateway keeps the card itself, so it outlives the session that raised it; this record says what
 * the owner's answer approves and for which git (answerCard).
 */
export interface MainCard {
	readonly conv: string;
	readonly repo: string;
	readonly mode: GuardMode;
	/** Git the engine process runs itself, which has no session and no tool call. */
	readonly engine: boolean;
	readonly toolCallId: string | null;
	/** The card's first line, as the inbox shows it. */
	readonly title: string;
	readonly key: string;
	/** The answers that approve; every other one refuses. */
	readonly approves: readonly string[];
	/** The files the card asks about, and the refused tips of a push. */
	readonly content: GuardContent;
	/** The session that got the card's one approval (null: the engine's own git); absent until an approving answer. */
	readonly approvedFor?: string | null;
}

/** Bug 419: the guard let a commit or push of a session through in a repository (a clean scan, a passed content or an approval). */
export interface GuardPass {
	readonly sessionFile: string;
	readonly repo: string;
	readonly mode: GuardMode;
	readonly at: number;
	readonly content?: GuardContent;
}

/**
 * The session file of the git that runs a hook: the engine's bash tool and eval kernels put the calling session's
 * PI_SESSION_FILE into their children; the engine process itself has none, so its own git (memory commits) gets null.
 */
export function hookSessionFile(env: Readonly<Record<string, string | undefined>>): string | null {
	return env.PI_SESSION_FILE || null;
}

/**
 * Shared guard state of one engine process: passes (by key, PASS_TTL_MS, for any session: a clean scan does not depend on
 * the session), one-time approvals from the user's card answer, and denials the hook wrote for the extension to show.
 * Approvals and denials carry the session file they belong to (bug 399). Every write is a whole-file rename; claiming is
 * a rename too, so one denial is shown by one session.
 */
export class GuardState {
	/** `files` waits on Windows while another program has a record open: a skipped rename would lose an approval or a refusal. */
	constructor(readonly dir: string, private readonly now: () => number = Date.now, private readonly files = { replaceFile, removeFile }) {}
	private path(kind: string, name: string): string { return join(this.dir, kind, name); }
	private put(kind: string, name: string, text: string): void {
		mkdirSync(join(this.dir, kind), { recursive: true, mode: 0o700 });
		const temporary = this.path(kind, `.${randomUUID()}.tmp`);
		writeFileSync(temporary, text, { mode: 0o600 });
		this.files.replaceFile(temporary, this.path(kind, name));
	}
	recordPass(key: string): void { this.put("pass", key, `${this.now()}\n`); }
	/** Whether the time a pass or an approval file holds is within PASS_TTL_MS; false without the file. */
	private recent(file: string): boolean {
		try { return this.now() - Number(readFileSync(file, "utf8").trim()) < PASS_TTL_MS; }
		catch { return false; }
	}
	hasPass(key: string): boolean { return this.recent(this.path("pass", key)); }
	/** An approval's file: the content key and the session it belongs to, so sessions never touch each other's approvals. */
	private approvalName(key: string, sessionFile: string | null): string {
		return `${key}-${createHash("sha256").update(JSON.stringify(sessionFile)).digest("hex")}`;
	}
	approve(key: string, sessionFile: string | null, at = this.now()): void { this.put("approved", this.approvalName(key, sessionFile), `${at}\n`); }
	/**
	 * True once per approval, only for the same session file (null matches only null: engine git) and within PASS_TTL_MS
	 * of the answer (bug 399). The rename to a unique name is the claim. An approval file of the old form (named by the key
	 * alone, no session) is never found, so it is not honored.
	 */
	consumeApproval(key: string, sessionFile: string | null): boolean {
		const claimed = this.path("approved", `.${randomUUID()}.used`);
		try { this.files.replaceFile(this.path("approved", this.approvalName(key, sessionFile)), claimed); }
		catch { return false; }
		try { return this.recent(claimed); }
		finally { this.files.removeFile(claimed); }
	}
	/** Bug 406: whether consumeApproval would take an approval now. It uses nothing up, so the hook of the git still does. */
	hasApproval(key: string, sessionFile: string | null): boolean { return this.recent(this.path("approved", this.approvalName(key, sessionFile))); }
	recordDenial(denial: GuardDenial): void { this.put("denials", `${denial.at}-${randomUUID()}.json`, JSON.stringify(denial)); }
	/**
	 * The records of `kind` written at or after `since` (named `<at>-<id>.json`) that `accept` takes, each returned to exactly
	 * one caller. Other records stay. A record is written once by a rename, so it can be read before it is claimed.
	 */
	private claim<T>(kind: string, since: number, accept: (record: T) => boolean): T[] {
		const dir = join(this.dir, kind);
		if (!existsSync(dir)) return [];
		const claimed: T[] = [];
		for (const name of readdirSync(dir).sort()) {
			if (!name.endsWith(".json") || Number(name.split("-")[0]) < since) continue;
			let record: T;
			try { record = JSON.parse(readFileSync(join(dir, name), "utf8")) as T; }
			catch { continue; }
			if (!accept(record)) continue;
			const target = join(dir, `.${randomUUID()}.claimed`);
			try { this.files.replaceFile(join(dir, name), target); }
			catch { continue; }
			this.files.removeFile(target);
			claimed.push(record);
		}
		return claimed;
	}
	/** Denials of `sessionFile` (null: engine git, which has no session) written at or after `since`; another session's stay. */
	claimDenials(since: number, sessionFile: string | null): GuardDenial[] {
		return this.claim<GuardDenial>("denials", since, (denial) => (denial.sessionFile ?? null) === sessionFile);
	}
	/** Bug 419: keep a shown card until it is answered (dropCard) or a later pass closes it (claimClearedCards). */
	recordCard(card: GuardCard): string {
		const name = `${this.now()}-${randomUUID()}.json`;
		this.put("cards", name, JSON.stringify(card));
		return name;
	}
	dropCard(name: string): void { this.files.removeFile(this.path("cards", name)); }
	recordPassed(pass: GuardPass): void { this.put("passed", `${pass.at}-${randomUUID()}.json`, JSON.stringify(pass)); }
	/**
	 * Bug 419: the passes of `sessionFile` written at or after `since`, and the cards of that session they close: the same
	 * repository and kind (commit or push). The work fixed the files and its git went through, so the refused git those cards
	 * asked about is settled. Both are claimed, so each pass and each card is used once.
	 */
	claimClearedCards(since: number, sessionFile: string): GuardCard[] {
		const passes = this.claimPasses(since, sessionFile);
		if (passes.length === 0) return [];
		return this.claim<GuardCard>("cards", 0, (card) => card.sessionFile === sessionFile &&
			passes.some((pass) => pass.repo === card.repo && pass.mode === card.mode));
	}
	claimPasses(since: number, sessionFile: string): GuardPass[] {
		return this.claim<GuardPass>("passed", since, (pass) => pass.sessionFile === sessionFile);
	}
	keepMainCard(card: MainCard): string {
		const name = `${this.now()}-${randomUUID()}.json`;
		this.put("main-cards", name, JSON.stringify(card));
		return name;
	}
	dropMainCard(name: string): void { this.files.removeFile(this.path("main-cards", name)); }
	private mainCard(name: string): MainCard | null {
		try { return JSON.parse(readFileSync(this.path("main-cards", name), "utf8")) as MainCard; }
		catch { return null; }
	}
	/** The records of main's cards for one repository and kind of git, whichever session of `conv` raised them. */
	mainCards({ conv, repo, mode, engine }: Pick<MainCard, "conv" | "repo" | "mode" | "engine">): { readonly name: string; readonly card: MainCard }[] {
		const dir = join(this.dir, "main-cards");
		if (!existsSync(dir)) return [];
		return readdirSync(dir).filter((name) => name.endsWith(".json")).flatMap((name) => {
			const card = this.mainCard(name);
			return card && card.conv === conv && card.repo === repo && card.mode === mode && card.engine === engine ? [{ name, card }] : [];
		});
	}
	/**
	 * Improvement 822: the owner's answer to main's card, given `at`, reaches main's session `sessionFile`. A card makes one approval:
	 * its record says so before the approval is written, so an answer that is delivered again (a lost link, a crash in between) makes
	 * no second one. When main's session changed before the message with the answer ran, the unused approval goes along. The rename
	 * takes it from the old session in the same step, and one that was used has nothing left to move. Its time stays the answer's.
	 */
	answerCard(name: string, answer: string, at: number, sessionFile: string): void {
		const card = this.mainCard(name);
		if (!card) return;
		if (!card.approves.includes(answer)) return this.dropMainCard(name);
		const target = card.engine ? null : sessionFile, given = card.approvedFor;
		if (given === target) return;
		if (given !== undefined) this.moveApproval(card.key, given, target);
		this.put("main-cards", name, JSON.stringify({ ...card, approvedFor: target }));
		if (given === undefined) this.approve(card.key, target, Math.min(at, this.now()));
	}
	private moveApproval(key: string, from: string | null, to: string | null): void {
		try { this.files.replaceFile(this.path("approved", this.approvalName(key, from)), this.path("approved", this.approvalName(key, to))); }
		catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
	}
	/**
	 * Engine git's (sessionless) denials for main's card, only while they are actionable: written within PASS_TTL_MS, the
	 * window of the approval the card can give. Older ones (left unclaimed by the code before bug 399, or written while no
	 * main session ran) are claimed and dropped, so a restart never floods main's inbox with stale cards.
	 */
	claimEngineDenials(): { readonly fresh: GuardDenial[]; readonly stale: number } {
		const all = this.claimDenials(0, null), cutoff = this.now() - PASS_TTL_MS;
		const fresh = all.filter((denial) => denial.at >= cutoff);
		return { fresh, stale: all.length - fresh.length };
	}
}

const TEXT = {
	en: {
		commit: "Git security check: commit refused", push: "Git security check: push refused", unable: "Git security check: check failed",
		repo: "Repository", findings: "Findings by rule", where: "Locations", more: "more", reason: "Reason",
		fix: "Fix and try again", retry: "Try again", proceed: "Proceed this time", allow: "Allow and proceed",
		model: "Do not print or copy the found values. The user decides in the inbox card.",
		shown: { commit: "File content this commit adds. A + line has a finding; ^ marks the found text.",
			push: "File content this push adds. A + line has a finding; ^ marks the found text." },
		allowHead: "\"Allow and proceed\" keeps these values in the allow list. Until you delete them there, they pass in any file, repository and session:",
		notAllowable: "A home folder path or an account name cannot be allowed. Fix the files, or proceed this time.",
		tooMany: "These values are too long or too many for the allow list. Fix the files, or proceed this time.",
		hookUnsupported: "Git security check: the repository's own {hook} hook is not a sh script, and running other hooks is not supported on Windows yet. Git stopped here.",
	},
	ko: {
		commit: "Git 보안검사: 커밋 거부", push: "Git 보안검사: push 거부", unable: "Git 보안검사: 검사 못 함",
		repo: "저장소", findings: "규칙별 건수", where: "위치", more: "건 더", reason: "원인",
		fix: "고친 뒤 다시 시도", retry: "다시 시도", proceed: "이번만 그대로 진행", allow: "허용하고 진행",
		model: "찾은 값을 출력하거나 옮기지 마세요. 사용자가 확인함 카드에서 정합니다.",
		shown: { commit: "이 커밋에 들어가는 파일 내용입니다. + 줄에 걸린 것이 있고, ^ 표시가 걸린 글자입니다.",
			push: "이 push에 들어가는 파일 내용입니다. + 줄에 걸린 것이 있고, ^ 표시가 걸린 글자입니다." },
		allowHead: "'허용하고 진행'을 고르면 아래 값을 허용 목록에 넣습니다. 허용 목록에서 지울 때까지 어느 파일·저장소·세션에서도 통과합니다:",
		notAllowable: "홈 폴더 경로나 계정 이름은 허용할 수 없습니다. 파일을 고치거나 이번만 진행하세요.",
		tooMany: "값이 너무 길거나 많아서 허용 목록에 넣을 수 없습니다. 파일을 고치거나 이번만 진행하세요.",
		hookUnsupported: "Git 보안검사: 저장소 자체 {hook} 훅이 sh 스크립트가 아닙니다. 윈도우에서는 다른 종류의 훅 실행을 아직 지원하지 않아 git을 여기서 멈췄습니다.",
	},
} as const;

export function proceedLabel(lang: GuardLanguage): string { return TEXT[lang].proceed; }

/** What "allow and proceed" keeps: the card's option label and each found value with the rule that found it. */
export interface GuardAllow { readonly option: string; readonly values: readonly { readonly value: string; readonly rule: string }[] }
export const ALLOW_VALUES_MAX = 20;
export const ALLOW_VALUE_CHARS = 200;
const LOCATIONS_SHOWN = 10;
const EXCERPTS_SHOWN = 5;
const LINE_WINDOW = 120;

/**
 * The values "allow and proceed" keeps, or null when the card cannot offer it: a finding the allow list never passes (a home
 * path, an account name, no located value), more than ALLOW_VALUES_MAX values, or a value the card cannot show in one line.
 */
function allowOf(locations: readonly GuardLocation[], option: string): GuardAllow | null {
	if (locations.length === 0 || locations.some((l) => l.allowable !== true || !l.values?.length)) return null;
	const values = new Map<string, string>();
	for (const location of locations) for (const value of location.values!) if (!values.has(value)) values.set(value, location.rule);
	if (values.size > ALLOW_VALUES_MAX || [...values.keys()].some((value) => value.length > ALLOW_VALUE_CHARS || /[\r\n]/.test(value))) return null;
	return { option, values: [...values].map(([value, rule]) => ({ value, rule })) };
}

/** One character per character: a tab or another control character would move the ^ marks or break the card. */
const printable = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, (ch) => ch === "\t" ? " " : "?");

/** Inline code that holds any text: a fence longer than the longest backtick run inside it. */
function inlineCode(text: string): string {
	const value = printable(text);
	const fence = "`".repeat(Math.max(0, ...[...value.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
	const pad = value.startsWith("`") || value.endsWith("`") ? " " : "";
	return `${fence}${pad}${value}${pad}${fence}`;
}

/** A line cut to LINE_WINDOW characters around its first mark (… where cut), and the column the line's index 0 has in it. */
function windowed(line: string, at: number): { readonly text: string; readonly shift: number } {
	const from = Math.max(0, Math.min(at - 30, line.length - LINE_WINDOW)), to = from + LINE_WINDOW;
	const lead = from > 0 ? "…" : "";
	return { text: `${lead}${line.slice(from, to)}${to < line.length ? "…" : ""}`, shift: lead.length - from };
}

/** A finding's lines as a diff block: its line is a + line, the others are context, and ^ marks the found text below a line. */
function excerptBlock(location: GuardLocation & { readonly excerpt: GuardExcerpt }): string[] {
	const { first, lines, marks } = location.excerpt;
	const width = String(first + lines.length - 1).length;
	const out = ["```diff"];
	lines.forEach((raw, index) => {
		const number = first + index;
		const own = marks.filter((mark) => mark.line === number);
		const { text, shift } = windowed(printable(raw), own[0]?.start ?? 0);
		const prefix = `${number === location.line ? "+" : " "} ${String(number).padStart(width)} | `;
		out.push(`${prefix}${text}`);
		const under = Array.from({ length: text.length }, () => " ");
		for (const mark of own) for (let column = Math.max(0, mark.start + shift); column < Math.min(text.length, mark.end + shift); column++) under[column] = "^";
		const carets = under.join("").trimEnd();
		if (carets.length > 0) out.push(`${" ".repeat(prefix.length)}${carets}`);
	});
	out.push("```");
	return out;
}

/** The card body below its first line (Markdown): each finding with its lines and found text, then what "allow" keeps. */
function foundDetail(denial: GuardDenial, o: Extract<GuardOutcome, { kind: "found" }>, allow: GuardAllow | null, lang: GuardLanguage): string[] {
	const t = TEXT[lang];
	const out: string[] = [];
	if (o.locations.some((l) => l.excerpt !== undefined)) out.push(t.shown[denial.mode], "");
	let blocks = 0;
	for (const location of o.locations.slice(0, LOCATIONS_SHOWN)) {
		const where = `${printable(location.file)}:${location.line ?? "-"}`;
		if (location.excerpt !== undefined && blocks < EXCERPTS_SHOWN) {
			blocks++;
			out.push(`**${where}** · ${location.rule}`, ...excerptBlock({ ...location, excerpt: location.excerpt }));
		} else {
			const values = (location.values ?? []).slice(0, 3).map(inlineCode).join(", ");
			out.push(`- ${location.rule} ${where}${values ? ` ${values}` : ""}`);
		}
	}
	if (o.locations.length > LOCATIONS_SHOWN) out.push(`- ... ${o.locations.length - LOCATIONS_SHOWN}${lang === "ko" ? "" : " "}${t.more}`);
	out.push("");
	if (allow !== null) out.push(t.allowHead, ...allow.values.map(({ value, rule }) => `- ${inlineCode(value)} (${rule})`));
	else out.push(o.locations.some((l) => l.allowable !== true) ? t.notAllowable : t.tooMany);
	return out;
}

/**
 * The card (title: its first line is the head, the rest its Markdown body with the found text for the user's inbox) and the
 * model's reason (text: rules, locations and counts only, never a value). `allow` is set when the card offers "allow and
 * proceed" (its last option).
 */
export function guardCard(denial: GuardDenial, lang: GuardLanguage): { readonly title: string; readonly options: readonly string[]; readonly text: string; readonly allow: GuardAllow | null } {
	const t = TEXT[lang], o = denial.outcome;
	const head = o.kind === "unable" ? t.unable : t[denial.mode];
	const lines = [`${t.repo}: ${denial.repoName}`];
	if (o.kind === "unable") {
		const title = [head, ...lines, `${t.reason}: ${o.reason}`].join("\n");
		return { title, options: [t.retry, t.proceed], text: `${title}\n${t.model}`, allow: null };
	}
	lines.push(`${t.findings}: ${Object.entries(o.byRule).map(([rule, count]) => `${rule} ${count}`).join(", ")} (${o.total})`);
	const where = [`${t.where}:`, ...o.locations.slice(0, LOCATIONS_SHOWN).map((l) => `- ${l.rule} ${l.file}:${l.line ?? "-"}`)];
	if (o.locations.length > LOCATIONS_SHOWN) where.push(`- ... ${o.locations.length - LOCATIONS_SHOWN}${lang === "ko" ? "" : " "}${t.more}`);
	const allow = allowOf(o.locations, t.allow);
	const revealedCard = o.locations.some((l) => l.values !== undefined);
	const title = [head, ...lines, ...(revealedCard ? ["", ...foundDetail(denial, o, allow, lang)] : where)].join("\n");
	return { title, options: allow === null ? [t.fix, t.proceed] : [t.fix, t.proceed, t.allow], text: [head, ...lines, ...where, t.model].join("\n"), allow };
}

/**
 * The last line of every git guard card title. It marks the card as the guard's (bug 591: the gateway ties the card to the
 * waiting git tool call, not to the conversation) and hands "allow and proceed" to the gateway in the same request as the
 * card when the card offers it (an empty line value otherwise; a gateway before bug 591 removes that line as an invalid
 * allow). The gateway removes it before it shows the card (takeGuardAllow) and keeps the values when the user picks that
 * option.
 */
export const GUARD_ALLOW_PREFIX = "zgw-git-guard-allow:";
export function withGuardAllow(title: string, allow: GuardAllow | null): string {
	return `${title}\n${GUARD_ALLOW_PREFIX}${allow === null ? "" : Buffer.from(JSON.stringify(allow)).toString("base64url")}`;
}

/** The card title without its guard line, whether it had one (guard), and the allow it holds when that has the shape withGuardAllow writes. */
export function takeGuardAllow(title: string): { readonly title: string; readonly allow: GuardAllow | null; readonly guard: boolean } {
	const at = title.lastIndexOf("\n");
	if (at < 0 || !title.startsWith(GUARD_ALLOW_PREFIX, at + 1)) return { title, allow: null, guard: false };
	const rest = { title: title.slice(0, at), allow: null, guard: true };
	let input: unknown;
	try { input = JSON.parse(Buffer.from(title.slice(at + 1 + GUARD_ALLOW_PREFIX.length), "base64url").toString("utf8")); }
	catch { return rest; }
	if (typeof input !== "object" || input === null) return rest;
	const { option, values } = input as Record<string, unknown>;
	if (typeof option !== "string" || option.length === 0 || !Array.isArray(values) || values.length === 0 || values.length > ALLOW_VALUES_MAX) return rest;
	const entries = values.map((entry) => typeof entry === "object" && entry !== null ? entry as Record<string, unknown> : {});
	const valid = entries.every(({ value, rule }) => typeof value === "string" && value.trim().length > 0 && value.length <= ALLOW_VALUE_CHARS &&
		!/[\r\n]/.test(value) && typeof rule === "string" && /^[a-z0-9-]{1,64}$/.test(rule));
	return valid ? { title: rest.title, allow: { option, values: entries.map(({ value, rule }) => ({ value: String(value), rule: String(rule) })) }, guard: true } : rest;
}

/** Improvement 822: what main's guard tells the gateway about its card, so that the gateway can keep it without the session. */
export interface HeldCard {
	/** The guard's own record of the card (MainCard): the answer goes back with it. */
	readonly card: string;
	readonly key: string;
	readonly mode: GuardMode;
	readonly repository: string;
	readonly engine: boolean;
	/** The option that approves this one time. */
	readonly proceed: string;
	/** The records of older cards this one takes the place of. */
	readonly replaces: readonly string[];
}

const GUARD_CARD_PREFIX = "zgw-git-guard-card:";
const CARD_NAME = /^\d+-[0-9a-f-]{36}\.json$/;
/** Adds the line that hands `held` to the gateway with the card; it stands before the line of withGuardAllow. */
export function withHeldCard(title: string, held: HeldCard): string {
	return `${title}\n${GUARD_CARD_PREFIX}${Buffer.from(JSON.stringify(held)).toString("base64url")}`;
}

/** The title without the line of withHeldCard, and what it holds; null when there is none or it has another shape. */
export function takeHeldCard(title: string): { readonly title: string; readonly held: HeldCard | null } {
	const at = title.lastIndexOf("\n");
	if (at < 0 || !title.startsWith(GUARD_CARD_PREFIX, at + 1)) return { title, held: null };
	const rest = title.slice(0, at);
	let input: Record<string, unknown> | null;
	try { input = JSON.parse(Buffer.from(title.slice(at + 1 + GUARD_CARD_PREFIX.length), "base64url").toString("utf8")) as Record<string, unknown> | null; }
	catch { return { title: rest, held: null }; }
	const { card, key, mode, repository, engine, proceed, replaces } = input ?? {};
	const name = (value: unknown): value is string => typeof value === "string" && CARD_NAME.test(value);
	if (!name(card) || typeof key !== "string" || (mode !== "commit" && mode !== "push") || typeof repository !== "string" ||
		typeof engine !== "boolean" || typeof proceed !== "string" || !Array.isArray(replaces) || !replaces.every(name)) return { title: rest, held: null };
	return { title: rest, held: { card, key, mode, repository, engine, proceed, replaces } };
}

/** The gateway hands main's guard the owner's answer with this extension request, right before the message that tells main. */
export const GIT_GUARD_ANSWER_RPC = "zgw.git_guard_answer";

/** What main reads about its card. The found text is only for the owner, so the card's body never goes along. */
export function heldCardQuestion(title: unknown, held: HeldCard): Record<string, unknown> {
	return { title, repository: held.repository, kind: held.mode, key: held.key.slice(0, 12) };
}

/** What main does with the owner's answer to its card. */
export function heldCardInstructions(held: HeldCard, allow: GuardAllow | null, answer: unknown): string {
	const allowed = allow !== null && answer === allow.option;
	if (answer !== held.proceed && !allowed) {
		return held.engine ? "The user did not approve this git, which the engine itself runs. Do nothing."
			: "The user did not approve this git command. Fix the files, then run git again. The security check runs again.";
	}
	if (held.engine) return "The user approved this git one time. The engine itself runs it again. Do nothing.";
	return `${allowed ? "The user put the found values in the allow list and approved this git command." : "The user approved this git command one time."} ` +
		"Run the same git command again in this session. The approval is for exactly the files the card showed and ends ten minutes after the answer. " +
		"If a file changed, or the time is over, the check runs again and the user gets a new card.";
}

/** A word of a script: its text with the quoting resolved, its place in the script, and the command substitutions inside it. */
interface Word { readonly text: string; readonly start: number; readonly end: number; readonly holes: readonly (readonly [number, number])[] }
/** A command of a script: its words, the files its redirections write, and the multi-line input or here-string it reads. */
interface Command { readonly words: Word[]; readonly writes: Word[]; input: Word | null }
/** A script as sh reads it: its commands in order, the scripts of its command substitutions, and where it starts and ends in the text. */
interface Script { readonly commands: Command[]; readonly subs: Script[]; readonly start: number; readonly end: number }

/**
 * Bug 828: reads `text` as sh does. Quotes, escapes and $'...' are resolved. A redirection leaves the words (the reader before
 * took the 2 of 2>/dev/null for the program). The body of multi-line input (a here-document) goes to its command and is not
 * read as commands (a line of a commit message was). Each $( ) or backquote, also inside double quotes or such a body, is a
 * script of its own. With `close` the text from `from` is one substitution, which ends at that character.
 * Improvement 700: on Windows a backslash in double quotes escapes only what sh lets it escape, so "C:\Program Files\..."
 * keeps its folder separators.
 */
function parse(text: string, platform: string, from = 0, close = ""): Script {
	const quotedEscape = isWindows(platform) ? /[$`"\\\n]/ : /[\s\S]/;
	const commands: Command[] = [{ words: [], writes: [], input: null }], subs: Script[] = [];
	const documents: { readonly command: Command; readonly end: string; readonly tabs: boolean; readonly literal: boolean }[] = [];
	let chars = "", start = -1, holes: [number, number][] = [], groups = 0, i = from;
	/** Takes the next word when it is the target of a redirection. */
	let target: ((word: Word) => void) | null = null;
	const begin = (): void => { if (start < 0) start = i; };
	const push = (): void => {
		if (start < 0) return;
		const word: Word = { text: chars, start, end: i, holes };
		if (target) target(word);
		else commands[commands.length - 1]!.words.push(word);
		chars = ""; start = -1; holes = []; target = null;
	};
	const split = (): void => { push(); target = null; commands.push({ words: [], writes: [], input: null }); };
	const substitution = (open: number, end: string): void => {
		const inner = parse(text, platform, open, end);
		subs.push(inner);
		holes.push([open, inner.end]);
		chars += "$";
		i = inner.end;
	};
	/** Text that sh expands as in double quotes, to index `end` or to the closing quote. */
	const expand = (end: number, quoted: boolean): void => {
		for (; i < end && !(quoted && text[i] === "\""); i++) {
			if (text[i] === "\\" && i + 1 < end && quotedEscape.test(text[i + 1]!)) chars += text[++i];
			else if (text[i] === "$" && text[i + 1] === "(") substitution(i + 2, ")");
			else if (text[i] === "`") substitution(i + 1, "`");
			else chars += text[i];
		}
	};
	const redirection = (): void => {
		if (start >= 0 && /^\d+$/.test(text.slice(start, i))) { chars = ""; start = -1; }
		else push();
		const op = /^(?:&>>?|<<<|<<-?|[<>]&|>>|>\||<>|[<>])/.exec(text.slice(i, i + 3))![0];
		const command = commands[commands.length - 1]!;
		i += op.length - 1;
		if (op === "<<<") target = (word) => { command.input = word; };
		else if (op.startsWith("<<")) target = (word) => { documents.push({ command, end: word.text, tabs: op === "<<-", literal: /['"\\]/.test(text.slice(word.start, word.end)) }); };
		else if (op.includes(">")) target = (word) => { if (!op.endsWith("&") || !/^(?:\d+|-)$/.test(word.text)) command.writes.push(word); };
		else target = () => {};
	};
	/** The bodies of the here-documents of the line that ends at `i`: each one ends before the line that is its end word. */
	const bodies = (): void => {
		for (const { command, end, tabs, literal } of documents.splice(0)) {
			const first = i + 1;
			let line = first, stop = text.length;
			i = text.length;
			while (line < text.length) {
				const next = text.indexOf("\n", line), lineEnd = next < 0 ? text.length : next;
				const content = text.slice(line, lineEnd);
				if ((tabs ? content.replace(/^\t+/, "") : content) === end) { stop = line; i = lineEnd; break; }
				line = lineEnd + 1;
			}
			command.input = { text: text.slice(first, stop), start: first, end: stop, holes: [] };
			if (literal) continue;
			const after = i;
			i = first;
			expand(stop, false);
			command.input = { text: chars, start: first, end: stop, holes };
			chars = ""; holes = []; i = after;
		}
	};
	for (; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === close && (groups === 0 || ch === "`")) break;
		if (ch === "'") { begin(); const end = text.indexOf("'", i + 1), stop = end < 0 ? text.length : end; chars += text.slice(i + 1, stop); i = stop; }
		else if (ch === "$" && text[i + 1] === "'") {
			begin();
			let stop = i + 2;
			while (stop < text.length && text[stop] !== "'") stop += text[stop] === "\\" ? 2 : 1;
			chars += unescaped(text.slice(i + 2, stop));
			i = stop;
		}
		else if (ch === "\"") { begin(); i++; expand(text.length, true); }
		else if (ch === "\\") { if (text[i + 1] !== "\n") { begin(); chars += text[i + 1] ?? ""; } i++; }
		else if (ch === "$" && text[i + 1] === "(") { begin(); substitution(i + 2, ")"); }
		else if (ch === "`") { begin(); substitution(i + 1, "`"); }
		else if (ch === "#" && start < 0) { const end = text.indexOf("\n", i); i = (end < 0 ? text.length : end) - 1; }
		else if (ch === "\n") { split(); bodies(); }
		else if (ch === "(") { groups++; split(); }
		else if (ch === ")") { groups--; split(); }
		else if (ch === ";" || ch === "|" || "{}".includes(ch) && start < 0 || ch === "&" && text[i + 1] !== ">") split();
		else if (ch === " " || ch === "\t") push();
		else if (ch === ">" || ch === "<" || ch === "&") redirection();
		else { begin(); chars += ch; }
	}
	push();
	return { commands: commands.filter(({ words, writes }) => words.length > 0 || writes.length > 0), subs, start: from, end: i };
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const GIT_ENV = /\bGIT_CONFIG_(?:COUNT|KEY_\d*|VALUE_\d*|PARAMETERS|GLOBAL|SYSTEM|NOSYSTEM)\b/;
const MEMORY_ENV = /\bZGW_GIT_GUARD_MEMORY_ROOT\b/;
const HOOKS_KEY = /^core\.hookspath(?:=|$)/i;

/** An option of a program: its name (the long one when it has one) and its value. "=": in the same word or the next. "?": only in the same word. */
interface Option { readonly name: string; readonly value: "" | "=" | "?" }
/** The options a program has, by letter and by long name. `open`: every other option is one without a value. */
interface OptionTable { readonly short: ReadonlyMap<string, Option>; readonly long: ReadonlyMap<string, Option>; readonly open: boolean }

/**
 * Bug 828: the option table of a program, written the way its help lists the options. An entry is "letter long-name" or one of
 * the two, with "=" after it when the option takes a value and "?" when its value stands only in the same word. `negated` adds
 * the --no- form of each long name, as git has it. `open`: an option the table does not have is one without a value.
 */
function optionTable(spec: string, negated = false, open = false): OptionTable {
	const short = new Map<string, Option>(), long = new Map<string, Option>();
	for (const entry of spec.split(", ")) {
		const value = entry.endsWith("=") ? "=" : entry.endsWith("?") ? "?" : "";
		const names = entry.slice(0, entry.length - value.length).split(" ");
		const option: Option = { name: names[names.length - 1]!, value };
		for (const name of names) (name.length === 1 ? short : long).set(name, option);
		const no = `no-${option.name}`;
		if (negated && option.name.length > 1 && !option.name.startsWith("no-") && !long.has(no)) long.set(no, { name: no, value: "" });
	}
	return { short, long, open };
}

/** What `git commit --help-all` and `git push --help-all` of git 2.54 list, and the options git itself takes before its command. */
const COMMIT = optionTable("q quiet, v verbose, F file=, author=, date=, m message=, c reedit-message=, C reuse-message=, fixup=, squash=, reset-author, trailer=, " +
	"s signoff, t template=, e edit, cleanup=, status, S gpg-sign?, a all, i include, interactive, p patch, U unified=, inter-hunk-context=, o only, n no-verify, verify, " +
	"dry-run, short, branch, ahead-behind, porcelain, long, z null, amend, no-post-rewrite, post-rewrite, u untracked-files?, pathspec-from-file=, pathspec-file-nul, " +
	"allow-empty, allow-empty-message, h, help, help-all", true);
const PUSH = optionTable("v verbose, q quiet, repo=, all, branches, mirror, d delete, tags, n dry-run, porcelain, f force, force-with-lease?, force-if-includes, " +
	"recurse-submodules=, thin, receive-pack=, exec=, u set-upstream, progress, prune, no-verify, verify, follow-tags, signed?, atomic, o push-option=, 4 ipv4, 6 ipv6, " +
	"h, help, help-all", true);
const GIT = optionTable("C=, c=, git-dir=, work-tree=, namespace=, exec-path?, config-env=, super-prefix=, list-cmds=, attr-source=", false, true);
const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);
const SHELL = optionTable("c, s, o=, O=, rcfile=, init-file=, emulate=", false, true);
const NO_OPTIONS: OptionTable = { short: new Map(), long: new Map(), open: false };
/** Programs that run the command after their own options. */
const WRAPPERS = new Map<string, OptionTable>([
	["env", optionTable("i ignore-environment, 0 null, v debug, u unset=, C chdir=, S split-string=, a argv0=, P=, L=, U=, block-signal?, default-signal?, ignore-signal?, list-signal-handling")],
	["command", optionTable("p, v, V")], ["builtin", NO_OPTIONS], ["nohup", NO_OPTIONS], ["exec", optionTable("c, l, a=")],
	["nice", optionTable("n adjustment=")], ["caffeinate", optionTable("d, i, m, s, u, t=, w=")],
	["time", optionTable("a append, h, l, p portability, v verbose, o output=, f format=")],
	["sudo", optionTable("A askpass, B bell, b background, E, e edit, H set-home, i login, K remove-timestamp, k reset-timestamp, l list, N no-update, n non-interactive, " +
		"P preserve-groups, S stdin, s shell, V version, v validate, C close-from=, D chdir=, g group=, h host=, p prompt=, R chroot=, r role=, T command-timeout=, t type=, " +
		"U other-user=, u user=, preserve-env?")],
]);
/** The option with which a wrapper starts its command without the environment, so without the guard's hooks. */
const RESETS = new Map([["env", "ignore-environment"], ["exec", "c"]]);
/** Words of sh itself that stand before the command they run. */
const SH_WORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!"]);
/** Programs the reader knows to run a command: git, eval, a shell and the wrappers. */
const runs = (name: string): boolean => name === "git" || name === "eval" || SHELLS.has(name) || WRAPPERS.has(name);

/** An option as a command gives it: its name in the table (as written when the table does not have it), its value, and the index of the word that holds the value (-1: none). */
interface Flag { readonly name: string; readonly value: string | null; readonly at: number }
/** The options of a command. `operands` and `rest` are indexes of the words that are no options. `known` is false when the table does not have an option. */
interface Options { readonly flags: readonly Flag[]; readonly operands: readonly number[]; readonly rest: number; readonly known: boolean }

/** The option of a long name: the name itself, or the one option that starts with it (git and getopt take a name that is cut short). */
function longOption(table: OptionTable, name: string): Option | undefined {
	const exact = table.long.get(name);
	if (exact !== undefined) return exact;
	const found = new Set([...table.long].filter(([key]) => key.startsWith(name)).map(([, option]) => option));
	return found.size === 1 ? [...found][0] : undefined;
}

/**
 * Bug 828: the options of `words` from index `from`, read from left to right the way getopt and git read them. An option that
 * takes a value takes the rest of its word, or else the next word, whatever that word is ("--" and "-n" too). Short options
 * may stand in one word. "--" ends the options. With `first` the options end at the first word that is none (the command of a
 * wrapper starts there); without it they may follow such words (git). Before, each rule of the guard read the options its own
 * way and none knew which take a value: a value was read as an option (a refused `git commit -m --no-verify`) and an option as
 * a value or a program (a passed `git commit -m -- -n`, a passed `nice -n 10 git push --no-verify`).
 */
function options(words: readonly string[], from: number, table: OptionTable, first: boolean): Options {
	const flags: Flag[] = [], operands: number[] = [];
	let known = true, i = from;
	const take = (option: Option | undefined, written: string, attached: string | null): void => {
		if (option === undefined && !table.open) known = false;
		const next = option?.value === "=" && attached === null;
		if (next) i++;
		flags.push({ name: option?.name ?? written, value: next ? words[i] ?? null : attached, at: next || attached !== null ? i : -1 });
	};
	for (; i < words.length; i++) {
		const word = words[i]!;
		if (word === "--") { i++; break; }
		if (word.startsWith("--")) {
			const cut = word.indexOf("="), name = word.slice(2, cut < 0 ? undefined : cut);
			take(longOption(table, name), name, cut < 0 ? null : word.slice(cut + 1));
		} else if (word.length > 1 && word.startsWith("-")) {
			for (let at = 1; at < word.length; at++) {
				const option = table.short.get(word[at]!);
				if (option?.value) { take(option, word[at]!, word.slice(at + 1) || null); break; }
				take(option, word[at]!, null);
			}
		} else if (first) break;
		else operands.push(i);
	}
	const rest = Math.min(i, words.length);
	for (; i < words.length; i++) operands.push(i);
	return { flags, operands, rest, known };
}

interface GitCall {
	readonly cwd: string | null; readonly configs: readonly string[]; readonly envReset: boolean; readonly sub: string; readonly subArgs: readonly string[];
	/** The options of a commit or a push, read by git's table for it; null for another git command. */
	readonly options: Options | null;
}

/**
 * The program a command word runs. Improvement 700: Windows finds a program in any letter case and with its extension, so
 * GIT.exe and C:\...\git.exe are git there.
 */
function programName(word: string, platform: string): string {
	return isWindows(platform) ? win32.basename(word).toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/, "") : basename(word);
}

/**
 * The program a command runs and its arguments: after sh's own words, assignments, and wrappers such as env, nice and sudo, whose
 * options are read by their tables (bug 828: `nice -n 10 git` runs git, and the i of `env -uapi_key` empties nothing).
 * `envReset`: a wrapper starts the program without the environment. `known` is false when a wrapper has an option that its
 * table does not have; the arguments then start at that wrapper.
 */
function program(words: readonly Word[], envReset: boolean, platform: string): { readonly args: readonly Word[]; readonly envReset: boolean; readonly known: boolean } {
	let args = words, reset = envReset;
	for (;;) {
		let skip = 0;
		while (skip < args.length && (SH_WORDS.has(args[skip]!.text) || ASSIGNMENT.test(args[skip]!.text))) skip++;
		args = args.slice(skip);
		const name = args.length > 0 ? programName(args[0]!.text, platform) : "", table = WRAPPERS.get(name);
		if (table === undefined) return { args, envReset: reset, known: true };
		const texts = args.map((word) => word.text), given = options(texts, 1, table, true);
		if (!given.known) return { args, envReset: reset, known: false };
		// env reads a lone "-" as -i, and the words of the string of -S as its own arguments.
		const dash = name === "env" && texts[given.rest] === "-";
		const split = name !== "env" ? [] : given.flags.flatMap((flag) => flag.name === "split-string" ? parse(flag.value ?? "", platform).commands.flatMap((command) => command.words) : []);
		if (dash || given.flags.some((flag) => flag.name === RESETS.get(name))) reset = true;
		const rest = args.slice(given.rest + (dash ? 1 : 0));
		args = split.length > 0 ? [args[0]!, ...split.map((word) => ({ ...word, start: -1 })), ...rest] : rest;
	}
}

/**
 * The folder `cd` or `git -C` moves to. Improvement 700: on Windows a path from the drive's root (Git Bash's /c/repo, \repo)
 * is not resolved: the folder stays unknown, so the hook checks that commit.
 */
function step(dir: string, target: string, platform: string): string | null {
	return isWindows(platform) && /^[\\/]/.test(target) ? null : platformPath(platform).resolve(dir, target);
}

/** The git command of `words`, whose first word is git: git's own options, the command after them, and the options of a commit or a push. */
function gitCall(words: readonly string[], cwd: string | null, envReset: boolean, platform: string): GitCall {
	const own = options(words, 1, GIT, true), configs: string[] = [];
	let dir = cwd;
	for (const { name, value } of own.flags) {
		if (name === "C") dir = dir === null || value === null || value.includes("$") ? null : step(dir, value, platform);
		if (name === "c" || name === "config-env") configs.push(value ?? "");
		if (name === "git-dir" || name === "work-tree") dir = null;
	}
	const sub = words[own.rest] ?? "", table = sub === "commit" ? COMMIT : sub === "push" ? PUSH : null;
	return { cwd: dir, configs, envReset, sub, subArgs: words.slice(own.rest + 1), options: table && options(words, own.rest + 1, table, false) };
}

/** How many shells deep the reader follows a script that a shell gets. */
const DEPTH = 3;
/** Whether text shows a commit or a push of git: what counts in a command the reader cannot read. */
const shown = (text: string): boolean => GIT_WORD.test(text) && /\b(?:commit|push)\b/.test(text);
/** A commit or push that the reader could not read. */
const unread = (envReset: boolean): GitCall => ({ cwd: null, configs: [], envReset, sub: "commit", subArgs: [], options: { flags: [], operands: [], rest: 0, known: false } });

interface Reading { readonly script: Script; readonly calls: readonly GitCall[]; readonly text: string }

/**
 * Bug 828: the one reading of a command line, which every rule of the guard uses. `calls` are the git commands it runs, each with
 * the folder it starts in when that is known: in a group, behind sh's words and wrappers, in a script that a shell gets (-c,
 * eval, its input), in a substitution, and among the arguments of a program the reader does not know, which may run them (a
 * time limit, xargs, find -exec). A wrapper that empties the environment marks every git command it starts, also through a
 * shell. `text` is the command line without its commit messages: the values of -m, the input a commit reads (-F -), and the input
 * of a substitution in such a value that only reads (-m "$(cat <<EOF ...)"). Any other input stays, because a program, or a shell
 * behind a pipe, may run it (`python3 - <<EOF`, `cat <<EOF | sh`). The word rules look at `text`, so a guard word in a message
 * refuses nothing. A commit or push the reader
 * cannot read is in `calls` too (unread): behind a wrapper with an option that its table does not have, or in a script more
 * than DEPTH shells deep.
 */
function read(text: string, cwd: string | null, platform: string, envReset = false, depth = 0): Reading {
	const script = parse(text, platform), calls: GitCall[] = [], cuts: Word[] = [];
	/** Where the substitutions inside the cut commit messages start. */
	const messages: number[] = [];
	const cut = (word: Word | undefined, put = ""): void => { if (word !== undefined && word.start >= 0) cuts.push({ ...word, text: put }); };
	const inner = (source: string, word: Word | undefined, dir: string | null, reset: boolean): void => {
		if (depth >= DEPTH) { if (shown(source)) calls.push(unread(reset)); return; }
		const reading = read(source, dir, platform, reset, depth + 1);
		calls.push(...reading.calls);
		cut(word, reading.text);
	};
	/** One command. `message`: its input becomes part of a commit message. Returns the folder the next command starts in. */
	const run = (words: readonly Word[], dir: string | null, reset: boolean, input: Word | null, message: boolean): string | null => {
		const started = program(words, reset, platform), args = started.args, texts = args.map((word) => word.text);
		const name = texts.length > 0 ? programName(texts[0]!, platform) : "";
		let next = dir, data = message;
		if (!started.known) { if (shown(texts.join(" "))) calls.push(unread(started.envReset)); }
		else if (name === "cd" || name === "pushd") {
			const to = texts[1];
			next = dir === null || to === undefined || to.includes("$") || to.startsWith("~") || to === "-" ? null : step(dir, to, platform);
		} else if (name === "eval") {
			const said = args.slice(1), last = said[said.length - 1];
			inner(texts.slice(1).join(" "), last && { text: "", start: said[0]!.start, end: last.end, holes: said.flatMap((word) => word.holes) }, dir, started.envReset);
			next = null;
		} else if (SHELLS.has(name)) {
			const given = options(texts.map((word) => word.replace(/^\+(?=.)/, "-")), 1, SHELL, true), body = args[given.rest];
			if (given.flags.some((flag) => flag.name === "c")) { if (body !== undefined) inner(body.text, body, dir, started.envReset); }
			else if (input !== null && (body === undefined || given.flags.some((flag) => flag.name === "s"))) inner(input.text, input, dir, started.envReset);
		} else if (name === "git") {
			const call = gitCall(texts, dir, started.envReset, platform);
			calls.push(call);
			// A commit takes its message from the values of -m and, with -F -, from its input. Only a commit has an option of this name.
			data ||= call.sub === "commit";
			for (const flag of call.options?.flags ?? []) {
				if (flag.name !== "message") continue;
				cut(args[flag.at]);
				messages.push(...(args[flag.at]?.holes ?? []).map(([from]) => from));
			}
		} else if (!READERS.has(name)) {
			for (let at = 1; at < args.length; at++) if (runs(programName(texts[at]!, platform))) run(args.slice(at), null, started.envReset, null, message);
		}
		if (input !== null && data) cut(input);
		return next;
	};
	const visit = (part: Script, dir: string | null, message: boolean): void => {
		let at = dir;
		for (const command of part.commands) at = run(command.words, at, envReset, command.input, message);
		// A substitution in a commit message that only reads (cat <<EOF) hands its input to the message.
		for (const sub of part.subs) visit(sub, null, messages.includes(sub.start) && readsOnly(sub, platform));
	};
	visit(script, cwd, false);
	return { script, calls, text: withCuts(text, cuts) };
}

/** `text` with each cut word replaced by the text it holds now. The command substitutions inside a cut word stay. */
function withCuts(text: string, cuts: readonly Word[]): string {
	const parts = cuts.flatMap(({ text: put, start, end, holes }) => {
		const starts = [start, ...holes.map(([, to]) => to)], stops = [...holes.map(([from]) => from), end];
		return stops.map((stop, index): [number, number, string] => [starts[index]!, stop, index === 0 ? ` ${put} ` : " "]);
	}).sort((a, b) => a[0] - b[0]);
	let out = "", at = 0;
	for (const [from, to, put] of parts) {
		if (from < at) continue;
		out += text.slice(at, from) + put;
		at = to;
	}
	return out + text.slice(at);
}

function writesHooksConfig(args: readonly string[]): boolean {
	const scoped = args.some((arg) => /^(?:--global|--system|--file|-f|--blob)(?:=|$)/.test(arg));
	const named = args.some((arg) => HOOKS_KEY.test(arg));
	const reads = args.some((arg) => CONFIG_READ.test(arg));
	return scoped && named && !reads;
}

const CONFIG_READ = /^(?:--get|--get-all|--get-regexp|--get-urlmatch|--list|-l|get|list)$/;
const READERS = new Set(["grep", "egrep", "fgrep", "rg", "cat", "head", "tail", "wc", "ls", "echo", "test", "["]);
const GIT_READS = new Set(["grep", "log", "show", "diff", "status", "blame", "ls-files", "rev-parse"]);
/** Options of a reader that write a file or run a program. */
const READER_ACTIONS = /^(?:--pre|--output|--open-files-in-pager|-O)/;
/** Redirections that write nothing: to /dev/null or onto another file descriptor. */
const NULL_REDIRECT = /(?:\d*|&)>>?\s*(?:\/dev\/null(?![^\s;&|)])|&\d+|&-)/g;

/**
 * A command line that only reads (bug 397): every command of it is a search, print or list program, a git read or a git
 * config read, with no assignment, write redirection or command substitution. The words it holds cannot reach the
 * environment or the config of a git that runs after it.
 */
function readsOnly(script: Script, platform: string): boolean {
	return script.subs.length === 0 && script.commands.every(({ words, writes }) => {
		const texts = words.map((word) => word.text), name = texts.length > 0 ? programName(texts[0]!, platform) : "";
		if (writes.some((file) => file.text !== "/dev/null") || texts.some((word) => READER_ACTIONS.test(word))) return false;
		if (READERS.has(name) || texts.length === 0) return true;
		if (name !== "git") return false;
		const call = gitCall(texts, null, false, platform);
		return call.configs.length === 0 && (GIT_READS.has(call.sub) || call.sub === "config" && call.subArgs.some((arg) => CONFIG_READ.test(arg)));
	});
}

/** Lower case for A-Z only: the text keeps its length, so an index into it is an index into the original. */
const asciiLower = (text: string) => text.replace(/[A-Z]+/g, (run) => run.toLowerCase());
/** Text as a Windows path comparison sees it (any letter case), or as it is on a Mac. */
const pathText = (text: string, platform: string) => isWindows(platform) ? asciiLower(text) : text;

/** The home a command names as ~ and $HOME: HOME on a Mac; on Windows the profile folder (os.homedir reads USERPROFILE there). */
function commandHome(platform: string): string {
	return isWindows(platform) ? homedir() : process.env.HOME ?? "";
}

/**
 * The guard's own folders in the forms a command can name them: absolute, ~ and $HOME. Improvement 700: on Windows also with
 * either separator, doubled in JSON or code, as Git Bash's /c/..., from %USERPROFILE% or $env:USERPROFILE, in lower case
 * (compare them with pathText).
 */
function guardForms(guardDirs: readonly string[], home: string, platform: string): string[] {
	if (isWindows(platform)) {
		const base = home.replaceAll("\\", "/");
		return guardDirs.flatMap((dir) => {
			const slashed = dir.replaceAll("\\", "/");
			const drive = /^([A-Za-z]):\//.exec(slashed);
			const rooted = [slashed, ...drive ? [`/${drive[1]}${slashed.slice(2)}`] : []];
			if (base && asciiLower(slashed).startsWith(asciiLower(`${base}/`))) {
				const rest = slashed.slice(base.length);
				rooted.push(...["~", "$HOME", "${HOME}", "%USERPROFILE%", "$env:USERPROFILE"].map((prefix) => `${prefix}${rest}`));
			}
			return rooted.flatMap((form) => [form, form.replaceAll("/", "\\"), form.replaceAll("/", "\\\\")]).map(asciiLower);
		});
	}
	return guardDirs.flatMap((dir) => {
		const forms = [dir];
		if (home && dir.startsWith(`${home}/`)) forms.push(`~${dir.slice(home.length)}`, `$HOME${dir.slice(home.length)}`, `\${HOME}${dir.slice(home.length)}`);
		return forms;
	});
}
const WRITERS = /(?:^|[\s;&|(])(?:rm|rmdir|mv|cp|ln|chmod|chown|chflags|trash|tee|truncate|touch|install|unlink|dd|rsync)\b|>|\bsed\s+(?:-[a-zA-Z]*i|--in-place)|\bperl\s+-[a-zA-Z]*i/;
/** Improvement 700: Windows runs a program in any letter case and has the writers of cmd and PowerShell as well. */
const WINDOWS_WRITERS = new RegExp(String.raw`${WRITERS.source}|(?:^|[\s;&|(])(?:del|erase|rd|move|copy|ren|rename|xcopy|robocopy|attrib|icacls|takeown|mklink|remove-item|move-item|copy-item|rename-item|set-content|add-content|clear-content|out-file|new-item|ri|rni)\b`, "i");
/**
 * Improvement 700: shells whose command line the guard does not read (cmd, PowerShell), and WSL, whose git gets neither the
 * guard's environment nor its hooks. WSL's bash is the one in the Windows folder. A command that runs git there is refused
 * instead of let through unchecked.
 */
const WINDOWS_SHELLS = /(?:^|[\s;&|(`"'\\/])(?:cmd|powershell|pwsh|wsl|(?:system32|sysnative)[\\/]+bash)(?:\.exe)?(?=$|[\s;&|)`"'])/i;
const GIT_WORD = /(?:^|[\s;&|(`"'\\/])git(?:\.exe)?(?=$|[\s;&|)`"'])/i;

/**
 * The rule a command breaks to get around the guard, or null (operator decision 9: stop mistakes, as far as possible).
 * Bug 828: the word rules (a git config or memory root variable, a Windows shell, a write to a guard folder) look at the command
 * without its data, and the git rules at the commands the one reader found. A commit or push that the reader cannot read is
 * refused (git_command_unreadable); a command that shows neither is not. What is no text of the command stays out of reach:
 * a script file, an alias, an option inside a variable.
 */
export function bypassReason(command: string, guardDirs: readonly string[], home?: string, platform: string = process.platform): string | null {
	const { script, calls, text } = read(command, null, platform);
	if (GIT_ENV.test(text) && !readsOnly(script, platform)) return "git_config_environment";
	if (MEMORY_ENV.test(text) && !readsOnly(script, platform)) return "memory_root_environment";
	if (isWindows(platform) && WINDOWS_SHELLS.test(text) && GIT_WORD.test(text)) return "windows_shell_unchecked";
	const forms = guardForms(guardDirs, home ?? commandHome(platform), platform);
	const writers = isWindows(platform) ? WINDOWS_WRITERS : WRITERS;
	for (const segment of text.replace(NULL_REDIRECT, " ").split(/[;\n]|&&|\|\|/)) {
		if (forms.some((form) => pathText(segment, platform).includes(form)) && writers.test(segment)) return "guard_files_changed";
	}
	for (const call of calls) {
		if (call.configs.some((value) => HOOKS_KEY.test(value))) return "hooks_path_override";
		if (call.envReset && call.options !== null) return "git_environment_reset";
		if (call.options?.flags.some((flag) => flag.name === "no-verify")) return "no_verify";
		if (call.options?.known === false) return "git_command_unreadable";
		if (call.sub === "config" && writesHooksConfig(call.subArgs)) return "hooks_path_global_config";
	}
	return null;
}

export type CellLanguage = "js" | "py";
/** A comment or a string literal of an eval cell. A string's text has its escapes decoded and each interpolation (a hole) replaced by PLACEHOLDER. */
interface CellPiece { readonly comment: boolean; readonly start: number; readonly end: number; readonly text: string; readonly holes: readonly (readonly [number, number])[] }

const PLACEHOLDER = "\u0000";
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", "\n": "" };
function unescaped(raw: string): string {
	return raw.replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|([\s\S]))/g, (_all, x?: string, braced?: string, u?: string, ch?: string) => {
		if (ch !== undefined) return ESCAPES[ch] ?? ch;
		const point = Number.parseInt(x ?? braced ?? u ?? "", 16);
		return point <= 0x10ffff ? String.fromCodePoint(point) : PLACEHOLDER;
	});
}

/** The comments and string literals of an eval cell (JavaScript, or Python), each with its place in the code. */
function cellPieces(code: string, language: CellLanguage): CellPiece[] {
	const pieces: CellPiece[] = [];
	const py = language === "py";
	const lineEnd = (from: number): number => { const end = code.indexOf("\n", from); return end < 0 ? code.length : end; };
	const comment = (start: number, end: number): number => { pieces.push({ comment: true, start, end, text: "", holes: [] }); return end - 1; };
	/** The index of the slash that closes the regular expression opened at `open`. */
	const regexEnd = (open: number): number => {
		const stop = lineEnd(open);
		let klass = false;
		for (let i = open + 1; i < stop; i++) {
			if (code[i] === "\\") i++;
			else if (code[i] === "[") klass = true;
			else if (code[i] === "]") klass = false;
			else if (code[i] === "/" && !klass) return i;
		}
		return stop - 1;
	};
	/** The Python f-string hole that starts after `open`: the index of its closing brace. */
	const braceEnd = (open: number): number => {
		let depth = 0;
		for (let i = open; i < code.length; i++) {
			if (code[i] === "{") depth++;
			else if (code[i] === "}" && --depth === 0) return i;
		}
		return code.length;
	};
	/** The string that starts at `start` and whose body starts at `from`; returns the index of its last character. */
	const string = (start: number, from: number, quote: string, raw: boolean, interpolated: boolean): number => {
		const holes: [number, number][] = [];
		let text = "", chunk = "", i = from;
		const flush = (): void => { text += raw ? chunk : unescaped(chunk); chunk = ""; };
		for (; i < code.length && !code.startsWith(quote, i); i++) {
			const ch = code[i]!;
			if (ch === "\n" && quote.length === 1 && quote !== "`") break;
			if (ch === "\\") { chunk += code.slice(i, i + 2); i++; continue; }
			if (interpolated && py && code.startsWith("{{", i)) { chunk += "{"; i++; continue; }
			const close = !interpolated ? -1 : py ? ch === "{" ? braceEnd(i) : -1 : code.startsWith("${", i) ? lex(i + 2, true) : -1;
			if (close < 0) { chunk += ch; continue; }
			flush();
			text += PLACEHOLDER;
			holes.push([py ? i + 1 : i + 2, close]);
			i = close;
		}
		flush();
		const end = code.startsWith(quote, i) ? i + quote.length : i;
		pieces.push({ comment: false, start, end, text, holes });
		return end - 1;
	};
	/** Code from `from`; in a template hole, returns the index of the brace that closes it. */
	const lex = (from: number, hole: boolean): number => {
		let depth = 0, operand = false;
		for (let i = from; i < code.length; i++) {
			const ch = code[i]!;
			if (py ? ch === "#" : code.startsWith("//", i)) { i = comment(i, lineEnd(i)); continue; }
			if (!py && code.startsWith("/*", i)) { const close = code.indexOf("*/", i + 2); i = comment(i, close < 0 ? code.length : close + 2); continue; }
			if (!py && ch === "/" && !operand) { i = regexEnd(i); operand = true; continue; }
			if (ch === "'" || ch === "\"" || ch === "`") {
				const prefix = py ? /[rRbBfFuU]{0,2}$/.exec(code.slice(Math.max(0, i - 2), i))![0] : "";
				const quote = py && code.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
				i = string(i - prefix.length, i + quote.length, quote, /r/i.test(prefix), py ? /f/i.test(prefix) : ch === "`");
				operand = true;
				continue;
			}
			if (ch === "{") depth++;
			if (ch === "}" && depth-- === 0 && hole) return i;
			if (!/\s/.test(ch)) operand = /[\w$)\]]/.test(ch);
		}
		return code.length;
	};
	lex(0, false);
	return pieces;
}

/** The words of a way around the guard, each with its rule. An eval cell may hold them only where they cannot act (evalBypassReason). */
const CELL_WORDS: readonly (readonly [RegExp, string])[] = [[GIT_ENV, "git_config_environment"], [MEMORY_ENV, "memory_root_environment"],
	[/--no-verify\b/, "no_verify"], [/core\.hookspath/i, "hooks_path_override"]];
/** A read call whose first argument is the string right after it. */
const READ_CALL = /\b(?:readFileSync|readFile|existsSync|statSync|lstatSync|readdirSync|readdir|realpathSync|read)\s*\(\s*$/;

/**
 * The rule an eval cell breaks to get around the guard, or null (bug 397). Every string of the cell is checked as a
 * command line by the bash rules, and a `-c` key the cell builds at run time is refused. A word of a way around the guard
 * (a git config or memory root variable name, the hooks path key, --no-verify, a guard folder) passes only in a comment,
 * in a string that only reads (readsOnly), as the path a read call reads, or for --no-verify in a cell with no commit or
 * push. Anywhere else (code, an interpolation, any other string) it is refused, so what the check
 * cannot classify stays refused.
 * Bug 828: a list of strings is read as the argument list it is, so `['git', 'commit', '-n']` is refused. A word also passes
 * as data of the command line that its string holds (a commit message). A word in a string of its own stays refused: the
 * cell does not show whether that string becomes a message or an option.
 */
export function evalBypassReason(code: string, guardDirs: readonly string[], home?: string, language: CellLanguage = "js",
	platform: string = process.platform): string | null {
	const base = home ?? commandHome(platform);
	const pieces = cellPieces(code, language), strings = pieces.filter((p) => !p.comment);
	for (const line of [...strings.map((piece) => piece.text), ...argumentLists(strings, code)]) {
		const reason = bypassReason(line, guardDirs, base, platform);
		if (reason !== null) return reason;
		if (read(line, null, platform).calls.some((call) => call.configs.some((value) => /^$|[\u0000$]/.test(value.split("=")[0]!)))) return "hooks_path_override";
	}
	const uncommented = pieces.filter((p) => p.comment).reduce((text, p) => text.slice(0, p.start) + " ".repeat(p.end - p.start) + text.slice(p.end), code);
	/**
	 * The text at `index` cannot act. `acts` says whether a text holds it. As data it passes only when its string holds it as the cell
	 * writes it and the command line of that string holds it no more once the data is cut. A string that holds it in another form
	 * (an interpolation, an escape) shows no data to cut, so it stays refused.
	 */
	const harmless = (index: number, acts: (line: string) => boolean): boolean => {
		const piece = pieces.find((p) => p.start <= index && index < p.end && !p.holes.some(([from, to]) => from <= index && index < to));
		if (piece === undefined) return false;
		if (piece.comment || READ_CALL.test(code.slice(0, piece.start)) && /^\s*[,)]/.test(code.slice(piece.end))) return true;
		const reading = read(piece.text, null, platform);
		return readsOnly(reading.script, platform) || acts(piece.text) && !acts(reading.text);
	};
	for (const [pattern, reason] of CELL_WORDS) {
		for (const match of code.matchAll(new RegExp(pattern.source, `g${pattern.flags}`))) {
			if (harmless(match.index, (line) => pattern.test(line)) || reason === "no_verify" && !/\b(?:commit|push)\b/.test(uncommented)) continue;
			return reason;
		}
	}
	const text = pathText(code, platform);
	for (const form of guardForms(guardDirs, base, platform)) {
		for (let index = text.indexOf(form); index >= 0; index = text.indexOf(form, index + 1)) {
			if (!harmless(index, (line) => pathText(line, platform).includes(form))) return "guard_files_changed";
		}
	}
	return null;
}

/**
 * Bug 828: the argument lists of a cell, each as one command line: strings with only commas between them. A name between two
 * strings (a variable) is one word that the reader does not know.
 */
function argumentLists(strings: readonly CellPiece[], code: string): string[] {
	const outer = strings.filter((piece) => !strings.some((other) => other !== piece && other.start <= piece.start && piece.end <= other.end)).sort((a, b) => a.start - b.start);
	const lists: string[][] = [];
	let last: CellPiece | undefined;
	for (const piece of outer) {
		const between = last === undefined ? null : /^\s*((?:,\s*[\w$.]+\s*)*),\s*$/.exec(code.slice(last.end, piece.start));
		if (between === null) lists.push([piece.text]);
		else lists[lists.length - 1]!.push(...between[1]!.split(",").slice(1).map(() => PLACEHOLDER), piece.text);
		last = piece;
	}
	return lists.filter((list) => list.length > 1).map((list) => list.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(" "));
}

/** `path` is `dir` or inside it. Improvement 700: Windows compares paths in any letter case, with its own separator. */
function within(path: string, dir: string, platform: string): boolean {
	if (!isWindows(platform)) return path === dir || path.startsWith(`${dir}/`);
	const [inner, outer] = [win32.normalize(path), win32.normalize(dir)].map(asciiLower) as [string, string];
	return inner === outer || inner.startsWith(outer.endsWith("\\") ? outer : `${outer}\\`);
}

/** A path a write or edit tool targets is inside a guard folder. */
export function inGuardDirs(path: string, guardDirs: readonly string[], cwd: string, home?: string, platform: string = process.platform): boolean {
	const paths = platformPath(platform);
	const tilde = isWindows(platform) ? /^~[\\/]/.test(path) : path.startsWith("~/");
	const full = paths.resolve(cwd, tilde ? paths.join(home ?? commandHome(platform), path.slice(2)) : path);
	return guardDirs.some((dir) => within(full, dir, platform));
}

/** The options of a commit that the extension scans itself: they change neither what the commit records nor whether its hooks run. */
const COMMIT_SAFE = new Set(["quiet", "verbose", "signoff", "amend", "no-edit", "edit", "allow-empty", "allow-empty-message", "no-signoff", "no-status", "status",
	"reset-author", "no-gpg-sign", "gpg-sign", "all", "message", "file", "author", "date", "cleanup", "reuse-message", "reedit-message", "template", "trailer", "fixup", "squash"]);

export type CommitPlan = { readonly kind: "scan"; readonly repo: string; readonly all: boolean } | { readonly kind: "hook" };

/**
 * Commits the extension scans itself: a plain `git commit` (with -a or message options) in a known directory. Anything
 * else (paths, --only, --include, --interactive, --patch, unknown options, an unknown directory) is left to the hook.
 * Bug 828: the commits and their options come from the one reader, so a plain commit behind a wrapper, an sh word or a
 * redirection is scanned here too.
 */
export function commitPlans(command: string, cwd: string, platform: string = process.platform): CommitPlan[] {
	return read(command, cwd, platform).calls.filter((call) => call.sub === "commit").map((call): CommitPlan => {
		const { flags, operands, known } = call.options!;
		if (call.cwd === null || !known || operands.length > 0 || flags.some((flag) => !COMMIT_SAFE.has(flag.name))) return { kind: "hook" };
		return { kind: "scan", repo: call.cwd, all: flags.some((flag) => flag.name === "all") };
	});
}

function git(repo: string, args: readonly string[], env: NodeJS.ProcessEnv): string {
	return execFileSync("git", ["-C", repo, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
}

export interface GuardTarget { readonly repo: string; readonly commonDir: string; readonly entries: readonly BlobEntry[]; readonly key: string; readonly env: NodeJS.ProcessEnv }

/** What `git commit` (or `git commit -a`) in `repo` would record now. For -a, a copy of the index gets `git add -u`. */
export function commitTarget(repo: string, all: boolean, env: NodeJS.ProcessEnv, scratch = tmpdir()): GuardTarget & { readonly cleanup: () => void } {
	const top = git(repo, ["rev-parse", "--show-toplevel"], env);
	const commonDir = resolve(top, git(top, ["rev-parse", "--git-common-dir"], env));
	let indexEnv = env, cleanup = () => {};
	if (all) {
		const index = resolve(top, git(top, ["rev-parse", "--git-path", "index"], env));
		const dir = join(scratch, `zgw-git-guard-${randomUUID()}`);
		mkdirSync(dir, { mode: 0o700 });
		const copy = join(dir, "index");
		if (existsSync(index)) copyFileSync(index, copy);
		indexEnv = { ...env, GIT_INDEX_FILE: copy };
		cleanup = () => rmSync(dir, { recursive: true, force: true });
		try { git(top, ["add", "-u"], indexEnv); }
		catch (error) { cleanup(); throw error; }
	}
	const entries = stagedEntries(top, indexEnv);
	return { repo: top, commonDir, entries, key: targetKey("commit", commonDir, entries), env: indexEnv, cleanup };
}

/** The files a card asks about: those with a finding, or all of them when the check could not finish or names a file they do not have. */
export function askedEntries(outcome: GuardDenial["outcome"], entries: readonly BlobEntry[]): readonly BlobEntry[] {
	if (outcome.kind === "unable") return entries;
	const found = new Set(outcome.locations.map(({ file }) => file.split("!")[0])), asked = entries.filter(({ path }) => found.has(path));
	return asked.length > 0 && new Set(asked.map(({ path }) => path)).size === found.size ? asked : entries;
}

function isAncestor(repo: string, older: string, newer: string, env: NodeJS.ProcessEnv): boolean {
	try { git(repo, ["merge-base", "--is-ancestor", older, newer], env); return true; }
	catch { return false; }
}

/** Whether a local branch still has the commit; also true when git cannot tell. */
function onLocalBranch(repo: string, sha: string, env: NodeJS.ProcessEnv): boolean {
	try { return git(repo, ["for-each-ref", "--count=1", `--contains=${sha}`, "--format=%(refname)", "refs/heads"], env) !== ""; }
	catch { return true; }
}

/**
 * Improvement 822: whether `later`, another commit or push of main in the card's repository, is about what the card asks: it has every
 * file the card asks about, and each refused tip of a push is part of it or gone from the local branches (amended, rebased). An
 * unrelated commit is not, nor is a push of another branch while the refused commits wait on theirs.
 */
export function aboutCard({ repo, content }: MainCard, later: GuardContent, env: NodeJS.ProcessEnv): boolean {
	const paths = new Set(later.entries.map(({ path }) => path));
	return content.entries.length > 0 && content.entries.every(({ path }) => paths.has(path)) &&
		content.tips.every((tip) => later.tips.some((sha) => isAncestor(repo, tip, sha, env)) || !onLocalBranch(repo, tip, env));
}

/**
 * Whether a commit or push that passed leaves main's card nothing to ask: it was about the card, and no refused file waits any more,
 * staged or in the folder. A commit of a clean part of a file is not enough while the refused rest is still there. When git cannot
 * tell (the repository is gone), the card stays.
 */
export function settlesCard(card: MainCard, passed: GuardContent, env: NodeJS.ProcessEnv): boolean {
	if (!aboutCard(card, passed, env)) return false;
	if (card.mode === "push") return true;
	try {
		const waiting = new Set([false, true].flatMap((all) => {
			const target = commitTarget(card.repo, all, env);
			target.cleanup();
			return target.entries.map(({ path, oid }) => `${path}\0${oid}`);
		}));
		return !card.content.entries.some(({ path, oid }) => waiting.has(`${path}\0${oid}`));
	} catch { return false; }
}

export interface PushUpdate { readonly localSha: string; readonly remoteSha: string }

/** pre-push standard input: "<local ref> <local sha> <remote ref> <remote sha>" per line; deletions push no content. */
export function parsePushInput(text: string): PushUpdate[] {
	return text.split("\n").map((line) => line.trim().split(/\s+/)).filter((fields) => fields.length === 4 && !/^0+$/.test(fields[1]!))
		.map((fields) => ({ localSha: fields[1]!, remoteSha: fields[3]! }));
}

export function pushScopes(remote: string, updates: readonly PushUpdate[]): string[][] {
	return updates.map((update) => /^0+$/.test(update.remoteSha)
		? ["--scope", "range", "--tip", update.localSha, "--remote", remote]
		: ["--scope", "range", "--tip", update.localSha, "--base", update.remoteSha]);
}

export function pushTarget(repo: string, remote: string, updates: readonly PushUpdate[], env: NodeJS.ProcessEnv): GuardTarget {
	const top = git(repo, ["rev-parse", "--show-toplevel"], env);
	const commonDir = resolve(top, git(top, ["rev-parse", "--git-common-dir"], env));
	const seen = new Set<string>();
	const entries: BlobEntry[] = [];
	for (const update of updates) {
		for (const entry of rangeEntries(top, update.localSha, /^0+$/.test(update.remoteSha) ? { remote } : { base: update.remoteSha }, env)) {
			if (!seen.has(entry.oid)) { seen.add(entry.oid); entries.push(entry); }
		}
	}
	return { repo: top, commonDir, entries, key: targetKey("push", commonDir, entries), env };
}

export const GUARD_ENV_STATE = "ZGW_GIT_GUARD_STATE";
export const GUARD_ENV_BASE = "ZGW_GIT_GUARD_BASE_COUNT";
export const GUARD_ENV_PACKAGE = "ZGW_GIT_GUARD_PACKAGE";
export const GUARD_ENV_MEMORY = "ZGW_GIT_GUARD_MEMORY_ROOT";
/** Bug 499: the gateway's web port, which a scan asks for the baseline revision; a task host has no ZGW_PORT. */
export const GUARD_ENV_PORT = "ZGW_GIT_GUARD_PORT";

/**
 * The memory root of an engine started with `env` (improvement 398), the way the engine computes it (omo-ai memory-core,
 * engine 5.1.51-zgw.8): OMO_MEMORY_HOME when it is not blank, else <home>/.omo/memory, where the home is os.homedir(),
 * which reads HOME. The engine resolves a relative OMO_MEMORY_HOME against each session's folder, so such a value has no
 * single root and gets none (null: no exemption). No HOME gives none too.
 */
export function engineMemoryRoot(env: Readonly<Record<string, string | undefined>>, platform: string = process.platform): string | null {
	const paths = platformPath(platform);
	const override = variable(env, "OMO_MEMORY_HOME", platform);
	if (override !== undefined && override.trim() !== "") return paths.isAbsolute(override) ? paths.resolve(override) : null;
	// Improvement 700: os.homedir() of an engine on Windows reads USERPROFILE, not HOME.
	const home = variable(env, isWindows(platform) ? "USERPROFILE" : "HOME", platform);
	return home !== undefined && paths.isAbsolute(home) ? paths.join(home, ".omo", "memory") : null;
}

/** An environment value. Improvement 700: Windows ignores the case of variable names, and a copied environment keeps the case it had. */
function variable(env: Readonly<Record<string, string | undefined>>, name: string, platform: string): string | undefined {
	return isWindows(platform) ? Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1] : env[name];
}

/**
 * The repository at `repo` is the engine's memory store (improvement 398): its work tree top and its common git folder,
 * both with symbolic links resolved, are inside the memory root (or are it). So a symbolic link, a ".." path, a copied
 * name or a worktree of another repository placed in the root gets no exemption. Any failure is false: checked as before.
 */
export function inMemoryStore(repo: string, root: string | null | undefined, env: NodeJS.ProcessEnv, platform: string = process.platform): boolean {
	if (!root || !platformPath(platform).isAbsolute(root)) return false;
	try {
		const base = realpathSync(root);
		const inside = (path: string) => within(path, base, platform);
		const top = realpathSync(git(repo, ["rev-parse", "--show-toplevel"], env));
		const common = realpathSync(resolve(top, git(top, ["rev-parse", "--git-common-dir"], env)));
		return inside(top) && inside(common);
	} catch { return false; }
}

export function guardDirs(home: string): { readonly hooks: string; readonly state: string } {
	return { hooks: join(home, "git-guard", "hooks"), state: join(home, "git-guard", "state") };
}

/**
 * Bug 499: the zigmini home of a process the bridge gave the guard environment (guardDirs reversed from its state folder),
 * or null. A task host gets the guard entries but not ZIGMINI_HOME (the engine's daemon allowlist), so the session hook
 * there finds its home this way.
 */
export function guardHome(env: Readonly<Record<string, string | undefined>>): string | null {
	const state = env[GUARD_ENV_STATE];
	return state ? resolve(state, "..", "..") : null;
}

/**
 * Environment entries that point the engine's git at the guard hooks. Command-scope config (GIT_CONFIG_COUNT) wins over
 * every config file, so repository and user settings stay as they are; an existing parent COUNT keeps its entries.
 * The engine's memory root (engineMemoryRoot) and the gateway's web port go with them, empty when unknown, so an
 * inherited value never stays.
 */
export function guardEnv(parent: Readonly<Record<string, string | undefined>>, hooks: string, state: string, packageRoot: string, memoryRoot: string | null = null,
	webPort: number | null = null): Record<string, string> {
	const base = Number.parseInt(parent.GIT_CONFIG_COUNT ?? "0", 10);
	const count = Number.isSafeInteger(base) && base > 0 ? base : 0;
	return {
		GIT_CONFIG_COUNT: String(count + 1), [`GIT_CONFIG_KEY_${count}`]: "core.hooksPath", [`GIT_CONFIG_VALUE_${count}`]: hooks,
		[GUARD_ENV_BASE]: String(count), [GUARD_ENV_STATE]: state, [GUARD_ENV_PACKAGE]: packageRoot, [GUARD_ENV_MEMORY]: memoryRoot ?? "",
		[GUARD_ENV_PORT]: webPort === null ? "" : String(webPort),
	};
}

/** The environment without the guard entries: what the repository's own hooks and the test runners get. */
export function withoutGuardEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	const copy: Record<string, string | undefined> = { ...env };
	const base = copy[GUARD_ENV_BASE];
	if (base === undefined) return copy;
	const count = Number.parseInt(base, 10);
	delete copy[`GIT_CONFIG_KEY_${count}`];
	delete copy[`GIT_CONFIG_VALUE_${count}`];
	if (count > 0) copy.GIT_CONFIG_COUNT = String(count);
	else delete copy.GIT_CONFIG_COUNT;
	for (const key of [GUARD_ENV_BASE, GUARD_ENV_STATE, GUARD_ENV_PACKAGE, GUARD_ENV_MEMORY, GUARD_ENV_PORT]) delete copy[key];
	return copy;
}

/**
 * Bug 499: the environment of a guard scan child: `gitEnv` plus the gateway the guard belongs to (its home from the state
 * folder, its web port), so a scan from a task host, which has neither ZIGMINI_HOME nor ZGW_PORT, reads the same baseline
 * and asks the same gateway as a scan from the engine process.
 */
export function guardScanEnv(guard: Readonly<Record<string, string | undefined>>, gitEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	const home = guardHome(guard), port = guard[GUARD_ENV_PORT];
	return { ...gitEnv, ...(home ? { ZIGMINI_HOME: home } : {}), ...(port ? { ZGW_PORT: port } : {}) };
}

export const GUARD_HOOKS = ["pre-commit", "pre-push"] as const;

/** Write the hook scripts the guard env points at; each runs the package's hook entry with the running Bun. */
export function writeGuardHooks(hooks: string, bun: string, entry: string, platform: string = process.platform): void {
	mkdirSync(hooks, { recursive: true, mode: 0o700 });
	// Improvement 700: Git for Windows runs these with its own sh, which reads a C:/... path as it is.
	const quote = (value: string) => `'${(isWindows(platform) ? value.replaceAll("\\", "/") : value).replaceAll("'", "'\\''")}'`;
	for (const name of GUARD_HOOKS) {
		const file = join(hooks, name);
		writeFileSync(file, `#!/bin/sh\n# zigmini git security guard (generated by the bridge)\nexec ${quote(bun)} ${quote(entry)} ${name} "$@"\n`, { mode: 0o755 });
		chmodSync(file, 0o755);
	}
}

/** The repository's own hook folder: core.hooksPath without the guard entry, relative to the work tree, else <common dir>/hooks. */
export function originalHooksDir(top: string, env: NodeJS.ProcessEnv, platform: string = process.platform): string {
	let configured = "";
	try { configured = git(top, ["config", "--get", "core.hooksPath"], env); }
	catch { configured = ""; }
	if (configured && isWindows(platform)) {
		// Improvement 700: git sets HOME for its hooks on Windows (else the profile folder), and sh's /c/... is drive C.
		const home = variable(env, "HOME", platform) ?? variable(env, "USERPROFILE", platform) ?? "~";
		return win32.resolve(top, configured.replace(/^~(?=[\\/])/, home).replace(/^\/([A-Za-z])(?=\/|$)/, (_, drive: string) => `${drive.toUpperCase()}:`));
	}
	if (configured) return isAbsolute(configured) ? configured : resolve(top, configured.replace(/^~(?=\/)/, env.HOME ?? "~"));
	return resolve(top, git(top, ["rev-parse", "--git-common-dir"], env), "hooks");
}

export interface HookDeps {
	readonly packageRoot: string;
	readonly lang: GuardLanguage;
	readonly stallMs?: number;
	readonly totalMs?: number;
	readonly now?: () => number;
	readonly runOriginal?: (file: string, args: readonly string[], input: string, env: NodeJS.ProcessEnv, cwd: string) => Promise<number>;
}

function runOriginalHook(file: string, args: readonly string[], input: string, env: NodeJS.ProcessEnv, cwd: string): Promise<number> {
	return new Promise((done) => {
		const child = spawn(file, [...args], { cwd, env, stdio: ["pipe", "inherit", "inherit"], windowsHide: true });
		child.once("error", () => done(1));
		child.once("close", (code) => done(code ?? 1));
		child.stdin!.end(input);
	});
}

/**
 * Improvement 700: the program that runs a repository hook on Windows, which has no execute bit: sh or bash by the hook's first
 * line (Git for Windows puts its own on the PATH of a hook), or null for any other kind.
 */
function hookShell(file: string): string | null {
	const first = readFileSync(file, "utf8").split("\n", 1)[0] ?? "";
	return /^#!\s*\/(?:usr\/)?bin\/(?:env\s+)?(sh|bash)\s*$/.exec(first.trimEnd())?.[1] ?? null;
}

/**
 * A guard hook run: scan unless the same content passed or the user approved it once, refuse on a finding or a failed
 * check (writing the denial for the extension's card), then run the repository's own hook with the guard env removed.
 * The engine's memory store (the root the bridge put in the engine's environment) is not scanned (improvement 398).
 */
export async function runHook(name: string, args: readonly string[], input: string, env: NodeJS.ProcessEnv, cwd: string, deps: HookDeps,
	platform: string = process.platform): Promise<{ code: number; message: string }> {
	const stateDir = env[GUARD_ENV_STATE];
	const plain = withoutGuardEnv(env) as NodeJS.ProcessEnv;
	const top = git(cwd, ["rev-parse", "--show-toplevel"], plain);
	if ((name === "pre-commit" || name === "pre-push") && !inMemoryStore(top, env[GUARD_ENV_MEMORY], plain, platform)) {
		const sessionFile = hookSessionFile(env);
		const mode: GuardMode = name === "pre-push" ? "push" : "commit";
		const fail = (outcome: Extract<GuardOutcome, { kind: "found" | "unable" }>, key: string, state: GuardState | null, content?: GuardContent) => {
			const denial: GuardDenial = { key, mode, repoName: basename(top), outcome, at: (deps.now ?? Date.now)(), sessionFile, repo: top, ...(content ? { content } : {}) };
			state?.recordDenial(denial);
			return { code: 1, message: `${guardCard(denial, deps.lang).text}\n` };
		};
		if (!stateDir) return fail({ kind: "unable", reason: "guard_state_missing" }, "", null);
		const state = new GuardState(stateDir, deps.now);
		const remote = args[0] ?? "";
		const updates = name === "pre-push" ? parsePushInput(input) : [];
		let target: GuardTarget;
		try { target = name === "pre-push" ? pushTarget(top, remote, updates, plain) : commitTarget(top, false, plain); }
		catch { return fail({ kind: "unable", reason: "target_failed" }, "", state); }
		const content: GuardContent = { entries: target.entries, tips: updates.map(({ localSha }) => localSha) };
		if (target.entries.length > 0 && !state.consumeApproval(target.key, sessionFile) && !state.hasPass(target.key)) {
			const scopes = name === "pre-push" ? pushScopes(remote, updates) : [["--scope", "staged"]];
			for (const scope of scopes) {
				const outcome = await runGuardScan(scanCommand(deps.packageRoot, top, scope), { cwd: top, env: guardScanEnv(env, plain), stallMs: deps.stallMs, totalMs: deps.totalMs });
				if (outcome.kind === "found" || outcome.kind === "unable") return fail(outcome, target.key, state, content);
				if (outcome.kind === "disabled") break;
			}
			state.recordPass(target.key);
		}
		if (sessionFile !== null) state.recordPassed({ sessionFile, repo: top, mode, at: (deps.now ?? Date.now)(), content });
	}
	const original = join(originalHooksDir(top, plain, platform), name);
	if (isWindows(platform) && existsSync(original) && statSync(original).isFile()) {
		const shell = hookShell(original);
		if (shell === null) return { code: 1, message: `${TEXT[deps.lang].hookUnsupported.replace("{hook}", name)}\n` };
		return { code: await (deps.runOriginal ?? runOriginalHook)(shell, [original, ...args], input, plain, top), message: "" };
	}
	if (!existsSync(original) || (statSync(original).mode & 0o111) === 0) return { code: 0, message: "" };
	return { code: await (deps.runOriginal ?? runOriginalHook)(original, args, input, plain, top), message: "" };
}
