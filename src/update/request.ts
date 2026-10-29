import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CONSENT_WORD, type ConsentRecord, noticeSha256, type PermissionNotice, writePending } from "../consent/consent.ts";
import { SCHEMA_INCOMPATIBLE, storeIncompatibility, type StoreReading, updateSchemaNotice } from "../engine/schema-guard.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import { type Origin, REQUEST_FILE, type UpdateRequest, readState, updateDir, updateRunning, writeJson, writeState } from "./state.ts";
import { TargetError, type TargetInfo } from "./target.ts";
import { engineBuildId } from "../engine/build-id.ts";

/**
 * POST /api/update and POST /api/update/consent in the gateway (plan Todo 23). The pre-check refuses with 409 and a
 * code the web, the app and `zigmini update` act on; an accepted request backs the DB up with the gateway's own
 * connection, writes request.json and starts the one-shot helper job.
 */

export const BUSY_MESSAGE = "진행 중인 턴이 끊깁니다";
export const CONSENT_ON_MAC_MESSAGE = "맥에서 새 권한 안내에 동의해야 합니다";
export const ROLLBACK_SCHEMA_WARNING = "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다";
export const UNKNOWN_SCHEMA_LINE = "새 엔진이 공유 스키마를 몇으로 올리는지 알 수 없습니다.";
export const CHECKOUT_MESSAGE = "이 설치(checkout)는 저장소에서 배포합니다. 업데이트는 npm 설치에서만 씁니다";

export const DRAINING_MESSAGE = "이전 업데이트가 아직 이전 세대를 정리하고 있습니다. 정리가 끝난 뒤 다시 하세요";

export type RefusalCode = "not_updatable" | "in_progress" | "same_version" | "busy" | "consent_on_mac" | "consent_required" | "schema_confirm" | "pending_questions" | typeof SCHEMA_INCOMPATIBLE;

export interface Refusal {
	readonly ok: false;
	readonly code: RefusalCode;
	readonly message: string;
	readonly notice?: PermissionNotice;
	readonly lines?: readonly string[];
	readonly count?: number;
	readonly titles?: readonly string[];
}

/**
 * 2026-10-18 user decision (improvement 77): an update waits until every inbox question that waits for the user (status
 * pending or needs_review, main and works, the inbox badge) is answered or deleted. The new generation cannot take over a
 * session stopped on a question, so the update is refused instead; `force` does not override it. A question that appears
 * after the update started stays with the old generation (docs/patch-notes-next.md).
 */
export function questionRefusal(titles: readonly string[]): Refusal | null {
	if (titles.length === 0) return null;
	return { ok: false, code: "pending_questions", message: `답을 기다리는 질문이 ${titles.length}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.`,
		count: titles.length, titles };
}

export type Precheck = { readonly ok: true; readonly noticeChanged: boolean; readonly engineChanged: boolean } | Refusal;

export interface PrecheckInput {
	readonly kind: InstallKind;
	readonly origin: Origin;
	readonly current: { readonly version: string; readonly engineOmo: string | null; readonly engineRevision?: number };
	readonly target: TargetInfo;
	readonly consent: ConsentRecord | null;
	readonly pending: ConsentRecord | null;
	readonly busy: boolean;
	readonly force: boolean;
	readonly confirmSchema: boolean;
	readonly running: boolean;
	readonly store: StoreReading;
	readonly globalEngine: string | null;
}

function refuse(code: RefusalCode, message: string, extra: { notice?: PermissionNotice; lines?: readonly string[] } = {}): Refusal {
	return { ok: false, code, message, ...extra };
}

export function pendingMatches(pending: ConsentRecord | null, notice: PermissionNotice): boolean {
	return pending !== null && pending.noticeVersion === notice.version && pending.noticeSha256 === noticeSha256(notice.text);
}

/** The lines to confirm before an engine change, or null when the shared store needs no warning. */
export function schemaLines(target: TargetInfo, store: StoreReading, globalEngine: string | null): readonly string[] | null {
	const next = target.engine?.threadSchema ?? null;
	if (next === null) return [UNKNOWN_SCHEMA_LINE, ROLLBACK_SCHEMA_WARNING];
	const notice = updateSchemaNotice({ store, next, other: globalEngine === null ? null : { version: globalEngine, supported: null } });
	return notice.confirm ? [...notice.lines, ROLLBACK_SCHEMA_WARNING] : null;
}

/**
 * Findings 214-217: the target's engine cannot read the shared store, so the update is refused before any package
 * install or engine-link change. Neither `force` nor `confirmSchema` overrides it; null when not known to be incompatible.
 */
export function schemaRefusal(target: TargetInfo, store: StoreReading): Refusal | null {
	const found = storeIncompatibility(store, target.engine?.threadSchema ?? null);
	if (found === null) return null;
	return refuse(SCHEMA_INCOMPATIBLE, `공유 폴더 스키마 ${found.store}를 ${target.version}의 엔진 ${target.engine?.omo ?? ""}(지원 ${found.supported})이 읽지 못해 업데이트하지 않았습니다. 스키마 ${found.store}를 지원하는 버전이 필요합니다`,
		{ lines: [`저장소 스키마 ${found.store}`, `대상 엔진 지원 ${found.supported}`] });
}

export function precheck(input: PrecheckInput): Precheck {
	if (input.kind !== "npm") return refuse("not_updatable", CHECKOUT_MESSAGE);
	if (input.running) return refuse("in_progress", "업데이트가 이미 진행 중입니다");
	if (input.target.version === input.current.version) return refuse("same_version", `이미 ${input.current.version}입니다`);
	const incompatible = schemaRefusal(input.target, input.store);
	if (incompatible !== null) return incompatible;
	if (input.busy && !input.force && input.target.handoff !== true) return refuse("busy", BUSY_MESSAGE);
	const notice = input.target.notice;
	const noticeChanged = input.consent?.noticeVersion !== notice.version;
	if (noticeChanged && input.origin === "app") return refuse("consent_on_mac", CONSENT_ON_MAC_MESSAGE);
	if (noticeChanged && !pendingMatches(input.pending, notice)) {
		return refuse("consent_required", `새 권한 안내(안내문 버전 ${notice.version})에 동의해야 업데이트합니다`, { notice });
	}
	const engineChanged = input.target.engine !== null && (input.current.engineOmo === null ||
		engineBuildId(input.target.engine.omo, input.target.engine.revision) !== engineBuildId(input.current.engineOmo, input.current.engineRevision));
	const lines = engineChanged && !input.confirmSchema ? schemaLines(input.target, input.store, input.globalEngine) : null;
	if (lines !== null) return refuse("schema_confirm", ROLLBACK_SCHEMA_WARNING, { lines });
	return { ok: true, noticeChanged, engineChanged };
}

export interface UpdateBody { readonly version: string; readonly force: boolean; readonly confirmSchema: boolean }

export function parseUpdateBody(body: unknown): UpdateBody | null {
	if (body === null || typeof body !== "object") return null;
	const { version, force, confirmSchema } = body as Record<string, unknown>;
	if (version !== undefined && typeof version !== "string") return null;
	if (force !== undefined && typeof force !== "boolean") return null;
	if (confirmSchema !== undefined && typeof confirmSchema !== "boolean") return null;
	return { version: version === undefined || version === "" ? "latest" : version, force: force === true, confirmSchema: confirmSchema === true };
}

export interface UpdateApiDeps {
	readonly kind: InstallKind;
	readonly home: string;
	readonly backups: string;
	readonly current: { readonly version: string; readonly engineOmo: string | null; readonly engineRevision?: number };
	readonly resolve: (version: string) => Promise<TargetInfo>;
	readonly busy: () => boolean;
	/** Titles of the inbox questions that wait for the user ([questionRefusal]). */
	readonly questions: () => readonly string[];
	/** Improvement 77: the previous handoff still drains its old generation (its helper job must not be replaced). */
	readonly draining?: () => boolean;
	readonly consent: () => ConsentRecord | null;
	readonly pending: () => ConsentRecord | null;
	readonly store: () => StoreReading;
	readonly globalEngine: () => string | null;
	/** VACUUM INTO with the gateway's own DB connection. */
	readonly snapshot: (path: string) => void;
	/** Starts the helper job; resolves to an error text, or null. */
	readonly launch: () => Promise<string | null>;
	readonly now: () => Date;
}

export interface ApiAnswer { readonly status: number; readonly body: unknown }

function stamp(now: Date): string {
	return now.toISOString().replaceAll(":", "").replace(".", "-");
}

export async function requestUpdate(raw: unknown, origin: Origin, deps: UpdateApiDeps): Promise<ApiAnswer> {
	const body = parseUpdateBody(raw);
	if (body === null) return { status: 400, body: { ok: false, code: "bad_request", message: "본문은 { version?, force?, confirmSchema? } 입니다" } };
	if (deps.kind !== "npm") return { status: 409, body: refuse("not_updatable", CHECKOUT_MESSAGE) };
	if (updateRunning(readState(deps.home), deps.now().getTime())) return { status: 409, body: refuse("in_progress", "업데이트가 이미 진행 중입니다") };
	if (deps.draining?.() === true) return { status: 409, body: refuse("in_progress", DRAINING_MESSAGE) };
	const waiting = questionRefusal(deps.questions());
	if (waiting !== null) return { status: 409, body: waiting };
	let target: TargetInfo;
	try {
		target = await deps.resolve(body.version);
	} catch (error) {
		const message = error instanceof TargetError ? error.message : `대상 버전을 확인하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`;
		return { status: 502, body: { ok: false, code: "target_unavailable", message } };
	}
	const check = precheck({ kind: deps.kind, origin, current: deps.current, target, consent: deps.consent(), pending: deps.pending(), busy: deps.busy(),
		force: body.force, confirmSchema: body.confirmSchema, running: false, store: deps.store(), globalEngine: deps.globalEngine() });
	if (!check.ok) return { status: 409, body: check };
	const now = deps.now();
	const id = `u${now.getTime().toString(36)}`;
	mkdirSync(deps.backups, { recursive: true });
	const backup = join(deps.backups, `preupdate-${stamp(now)}.sqlite`);
	try {
		deps.snapshot(backup);
	} catch (error) {
		return { status: 500, body: { ok: false, code: "backup_failed", message: `DB 백업 실패: ${error instanceof Error ? error.message : String(error)}` } };
	}
	const request: UpdateRequest = { id, from: deps.current.version, to: target.version, source: target.source, noticeChanged: check.noticeChanged,
		engineChanged: check.engineChanged, backup, origin, requestedAt: now.toISOString() };
	writeJson(join(updateDir(deps.home), REQUEST_FILE), request);
	writeState(deps.home, { id, from: request.from, to: request.to, phase: "queued", at: now.toISOString(), result: null });
	const failed = await deps.launch();
	if (failed !== null) {
		writeState(deps.home, { id, from: request.from, to: request.to, phase: "done", at: now.toISOString(), result: { ok: false, from: request.from, to: request.to,
			rolledBack: false, logPath: "", message: `업데이트 도우미를 시작하지 못했습니다: ${failed}`, omo: null, finishedAt: now.toISOString() } });
		return { status: 500, body: { ok: false, code: "helper_failed", message: failed } };
	}
	return { status: 202, body: { ok: true, id, from: request.from, to: request.to } };
}

/** The web window's (or the terminal's) `동의` for the target's new notice, kept as consent.pending.json until the helper promotes it. */
export async function acceptUpdateConsent(raw: unknown, deps: Pick<UpdateApiDeps, "kind" | "home" | "resolve" | "now">): Promise<ApiAnswer> {
	const { version, noticeVersion, answer } = (raw ?? {}) as Record<string, unknown>;
	if (deps.kind !== "npm") return { status: 409, body: refuse("not_updatable", CHECKOUT_MESSAGE) };
	if (typeof version !== "string" || typeof noticeVersion !== "number" || typeof answer !== "string") {
		return { status: 400, body: { ok: false, code: "bad_request", message: "본문은 { version, noticeVersion, answer } 입니다" } };
	}
	if (answer.normalize("NFC") !== CONSENT_WORD) return { status: 400, body: { ok: false, code: "declined", message: "동의하지 않아 업데이트하지 않습니다" } };
	let target: TargetInfo;
	try {
		target = await deps.resolve(version);
	} catch (error) {
		return { status: 502, body: { ok: false, code: "target_unavailable", message: error instanceof Error ? error.message : String(error) } };
	}
	if (target.notice.version !== noticeVersion) return { status: 409, body: { ok: false, code: "notice_changed", message: "권한 안내문이 그사이 바뀌었습니다. 다시 확인하세요" } };
	writePending(deps.home, { noticeVersion, noticeSha256: noticeSha256(target.notice.text), acceptedAt: deps.now().toISOString(), zigminiVersion: target.version });
	return { status: 200, body: { ok: true } };
}
