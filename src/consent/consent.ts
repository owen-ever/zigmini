import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { InstallKind } from "../runtime/install-kind.ts";
import { isWindows } from "../runtime/platform.ts";
import { message } from "../cli/messages.ts";
import { replaceFile } from "../runtime/replace-file.ts";

/**
 * The full-access permission notice and the consent record (plan Todo 38). An npm install does nothing and starts
 * nothing until the user typed exactly `동의` for the current notice version. There is no flag or variable that skips it.
 * A checkout (this Mac's Docker/launchd run before the migration) is not gated.
 */

export const CONSENT_WORD = "동의";
export const EXIT_DECLINED = 3;
export const CONSENT_FILE = "consent.json";
export const PENDING_FILE = "consent.pending.json";
export const PREV_FILE = "consent.prev.json";
export const NOTICE_FILE = join(import.meta.dir, "../../assets/permission-notice.json");
/** Improvement 700: Windows has its own notice, so the Mac notice (and every Mac consent record) never changes for it. */
export const WINDOWS_NOTICE_FILE = join(import.meta.dir, "../../assets/permission-notice.windows.json");
export const CONSENT_QUESTION = "동의하려면 '동의'를 입력하세요. 다른 입력이나 Enter는 동의 안 함입니다: ";
export const DECLINED_MESSAGE = "동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다.";

export interface PermissionNotice { readonly version: number; readonly text: string }

export interface ConsentRecord {
	readonly noticeVersion: number;
	readonly noticeSha256: string;
	readonly acceptedAt: string;
	readonly zigminiVersion: string;
}

export type ConsentState =
	| { readonly kind: "missing" }
	| { readonly kind: "stale"; readonly record: ConsentRecord }
	| { readonly kind: "valid"; readonly record: ConsentRecord };

export interface ConsentIo {
	readonly prompt: (question: string) => Promise<string | null>;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

export function parseNotice(value: unknown): PermissionNotice {
	if (typeof value !== "object" || value === null) throw new Error("permission_notice_invalid");
	const { version, text } = value as Record<string, unknown>;
	if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new Error("permission_notice_invalid");
	if (typeof text !== "string" || text.trim() === "") throw new Error("permission_notice_invalid");
	return { version, text };
}

export function loadNotice(file?: string, platform: string = process.platform): PermissionNotice {
	return parseNotice(JSON.parse(readFileSync(file ?? (isWindows(platform) ? WINDOWS_NOTICE_FILE : NOTICE_FILE), "utf8")));
}

export function noticeSha256(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}

function parseRecord(text: string): ConsentRecord | null {
	try {
		return recordFrom(JSON.parse(text));
	} catch {
		return null;
	}
}

function recordFrom(value: unknown): ConsentRecord | null {
	const { noticeVersion, noticeSha256: sha, acceptedAt, zigminiVersion } = Object(value) as Record<string, unknown>;
	if (typeof noticeVersion !== "number" || !Number.isInteger(noticeVersion)) return null;
	if (typeof sha !== "string" || typeof acceptedAt !== "string" || typeof zigminiVersion !== "string") return null;
	return { noticeVersion, noticeSha256: sha, acceptedAt, zigminiVersion };
}

function readRecord(path: string): ConsentRecord | null {
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return null;
	}
	return parseRecord(text);
}

/** Written to a temp file and renamed, so a reader never sees half a record; always 0600. */
function writeRecord(path: string, text: string): void {
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, text, { mode: 0o600 });
	chmodSync(tmp, 0o600);
	replaceFile(tmp, path);
}

function recordText(record: ConsentRecord): string {
	return `${JSON.stringify(record, null, 2)}\n`;
}

export function newRecord(notice: PermissionNotice, zigminiVersion: string, now: Date): ConsentRecord {
	return { noticeVersion: notice.version, noticeSha256: noticeSha256(notice.text), acceptedAt: now.toISOString(), zigminiVersion };
}

export function readConsent(home: string): ConsentRecord | null {
	return readRecord(join(home, CONSENT_FILE));
}

export function writeConsent(home: string, record: ConsentRecord): void {
	mkdirSync(home, { recursive: true });
	writeRecord(join(home, CONSENT_FILE), recordText(record));
}

export function removeConsent(home: string): void {
	rmSync(join(home, CONSENT_FILE), { force: true });
}

export function readPending(home: string): ConsentRecord | null {
	return readRecord(join(home, PENDING_FILE));
}

export function writePending(home: string, record: ConsentRecord): void {
	mkdirSync(home, { recursive: true });
	writeRecord(join(home, PENDING_FILE), recordText(record));
}

/**
 * Makes the pending record current and keeps what it replaced in consent.prev.json (`null` when there was none),
 * so `restorePrev` can undo it. Returns false and changes nothing when no valid record is pending.
 */
export function promotePending(home: string): boolean {
	const pending = join(home, PENDING_FILE);
	if (readRecord(pending) === null) return false;
	const current = join(home, CONSENT_FILE);
	const before = readRecord(current);
	writeRecord(join(home, PREV_FILE), before === null ? "null\n" : recordText(before));
	replaceFile(pending, current);
	return true;
}

/** Undoes `promotePending` (a failed update): the replaced record comes back. Without a prev file only the pending record goes. */
export function restorePrev(home: string): boolean {
	const prev = join(home, PREV_FILE);
	rmSync(join(home, PENDING_FILE), { force: true });
	if (!existsSync(prev)) return false;
	const before = readRecord(prev);
	if (before === null) rmSync(join(home, CONSENT_FILE), { force: true });
	else writeRecord(join(home, CONSENT_FILE), recordText(before));
	rmSync(prev);
	return true;
}

export function consentState(record: ConsentRecord | null, notice: PermissionNotice): ConsentState {
	if (record === null) return { kind: "missing" };
	return record.noticeVersion === notice.version ? { kind: "valid", record } : { kind: "stale", record };
}

/** Web onboarding todo 6: `zigmini setup` now opens the setup page in the Mac's browser; `zigmini consent` stays the terminal way. */
export function gateMessage(version: number, platform: string = process.platform): string {
	if (isWindows(platform)) return message("ko", "consentGateWindows", { version });
	return `권한 동의가 없습니다(안내문 버전 ${version}). 맥 터미널에서 \`zigmini setup\`(브라우저 설치 화면이 열립니다) 또는 \`zigmini consent\`를 실행하세요`;
}

/**
 * The start gate for `zigmini start`, the gateway server and the bridge: null lets them start. The notice is read only
 * for an npm install, so a checkout (whose Docker image has no assets/ folder) never touches it.
 */
export function startRefusal(home: string, kind: InstallKind, notice: () => PermissionNotice): string | null {
	if (kind === "checkout") return null;
	const current = notice();
	return consentState(readConsent(home), current).kind === "valid" ? null : gateMessage(current.version);
}

export const GATED_COMMANDS: readonly string[] = ["start", "restart"];

export function cliGate(command: string | undefined, home: string, kind: InstallKind, notice: () => PermissionNotice): string | null {
	return command !== undefined && GATED_COMMANDS.includes(command) ? startRefusal(home, kind, notice) : null;
}

export function consentSummary(home: string, kind: InstallKind, notice: () => PermissionNotice): string {
	if (kind === "checkout") return "권한 동의: 검사 안 함(checkout 실행)";
	const current = notice();
	const state = consentState(readConsent(home), current);
	if (state.kind === "valid") return `권한 동의: 동의함(안내문 버전 ${current.version}, ${state.record.acceptedAt})`;
	if (state.kind === "stale") return `권한 동의: 만료(동의한 안내문 버전 ${state.record.noticeVersion}, 지금 안내문 버전 ${current.version}). \`zigmini consent\`를 실행하세요`;
	return "권한 동의: 없음. `zigmini consent`를 실행하세요";
}

/** Shows the whole notice and asks once; only the exact word `동의` accepts. Enter, any other text and EOF decline. */
export async function askConsent(notice: PermissionNotice, io: ConsentIo): Promise<boolean> {
	io.out(`\n${notice.text}\n\n`);
	const answer = await io.prompt(CONSENT_QUESTION);
	return answer !== null && answer.normalize("NFC") === CONSENT_WORD;
}

export interface ConsentContext {
	readonly home: string;
	readonly kind: InstallKind;
	readonly notice: () => PermissionNotice;
	readonly zigminiVersion: string;
	readonly now: () => Date;
}

/** Writes the consent record for the current notice: the same bytes from `zigmini consent`, terminal setup and the setup page. */
export function acceptConsent(ctx: ConsentContext): void {
	writeConsent(ctx.home, newRecord(ctx.notice(), ctx.zigminiVersion, ctx.now()));
}

/**
 * The setup step: a valid record for the current notice is kept without asking; otherwise the notice is shown and a
 * yes writes the record. Returns false on a decline, before anything was written.
 */
export async function ensureConsent(ctx: ConsentContext, io: ConsentIo): Promise<boolean> {
	if (ctx.kind === "checkout") return true;
	const notice = ctx.notice();
	const state = consentState(readConsent(ctx.home), notice);
	if (state.kind === "valid") {
		io.out(`권한 동의: 확인됨(안내문 버전 ${notice.version}, ${state.record.acceptedAt})\n`);
		return true;
	}
	if (state.kind === "stale") io.out(`권한 안내문이 바뀌었습니다(동의한 버전 ${state.record.noticeVersion}, 지금 버전 ${notice.version}). 다시 동의해야 합니다.\n`);
	if (!await askConsent(notice, io)) return false;
	acceptConsent(ctx);
	io.out(`권한 동의를 기록했습니다: ${join(ctx.home, CONSENT_FILE)}\n`);
	return true;
}

/** `zigmini consent`: asks again and records the answer. A decline removes the record and stops the services. */
export async function consentCommand(ctx: ConsentContext, io: ConsentIo, stop: () => Promise<number>): Promise<number> {
	if (ctx.kind === "checkout") {
		io.err("이 실행 방식(checkout)에는 권한 동의 게이트가 없습니다. `zigmini consent`는 npm 설치(`bun add -g zigmini`)에서 실행하세요.\n");
		return 2;
	}
	const notice = ctx.notice();
	if (await askConsent(notice, io)) {
		acceptConsent(ctx);
		io.out(`권한 동의를 기록했습니다(안내문 버전 ${notice.version}). \`zigmini start\`로 시작하세요.\n`);
		return 0;
	}
	removeConsent(ctx.home);
	io.err("동의하지 않아 동의 기록을 지웠습니다. 게이트웨이와 브리지를 멈춥니다. 게이트웨이를 쓸 수 없습니다.\n");
	await stop();
	return EXIT_DECLINED;
}
