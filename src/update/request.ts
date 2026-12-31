import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localize, message } from "../cli/messages.ts";
import { CONSENT_WORD, type ConsentRecord, noticeSha256, type PermissionNotice, writePending } from "../consent/consent.ts";
import { acceptNextEngineLicense } from "../engine/install.ts";
import { SCHEMA_INCOMPATIBLE, storeIncompatibility, type StoreReading, updateSchemaNotice } from "../engine/schema-guard.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import { removeFile } from "../runtime/replace-file.ts";
import { type HelperJob, type Origin, REQUEST_FILE, STATE_FILE, type UpdateRequest, launching, readState, updateDir, updateRunning, writeJson, writeRecord, writeState } from "./state.ts";
import { type EngineLicense, TargetError, type TargetInfo } from "./target.ts";
import { engineBuildId } from "../engine/build-id.ts";
import { say, serverLanguage, type Text } from "../server-text.ts";

/**
 * POST /api/update and POST /api/update/consent in the gateway (plan Todo 23). The pre-check refuses with 409 and a
 * code the web, the app and `zigmini update` act on; an accepted request backs the DB up with the gateway's own
 * connection, writes request.json and starts the one-shot helper job.
 */

export const BUSY_MESSAGE: Text = { en: "Running turns will be cut off", ko: "진행 중인 턴이 끊깁니다" };
export const CONSENT_ON_MAC_MESSAGE: Text = { en: "You must agree to the new permission notice on the Mac", ko: "맥에서 새 권한 안내에 동의해야 합니다",
	windows: { en: "You must agree to the new permission notice on the PC", ko: "PC에서 새 권한 안내에 동의해야 합니다" } };
export const CONSENT_ONLY_ON_MAC_MESSAGE: Text = { en: "Permission consent is only accepted on the Mac", ko: "권한 동의는 맥에서만 받습니다",
	windows: { en: "Permission consent is only accepted on the PC", ko: "권한 동의는 PC에서만 받습니다" } };
export const ROLLBACK_SCHEMA_WARNING: Text = { en: "If you roll back, the old engine may not be able to read the shared folder", ko: "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다" };
export const UNKNOWN_SCHEMA_LINE: Text = { en: "Cannot tell which shared schema version the new engine upgrades to.", ko: "새 엔진이 공유 스키마를 몇으로 올리는지 알 수 없습니다." };
export const CHECKOUT_MESSAGE: Text = { en: "This installation (checkout) is deployed from the repository. Updates only work for npm installations", ko: "이 설치(checkout)는 저장소에서 배포합니다. 업데이트는 npm 설치에서만 씁니다" };

/** The limits are STEP_DRAIN_WAIT_MS (src/update/handoff.ts) and LONG_OVERLAP_MS (src/runtime/overlap-policy.ts). A helper that runs again after a restart ends at once (bug 706). */
export const DRAINING_MESSAGE: Text = {
	en: "The previous update is still cleaning up, so nothing was changed. This usually takes less than a minute. If work is still running in the old engine, it can take up to 15 minutes, or up to 6 hours with an older engine. Try again when it's done. If it never finishes, restart the computer, then update again.",
	ko: "이전 업데이트가 아직 뒷정리를 하고 있어 아무것도 바꾸지 않았습니다. 보통 1분 안에 끝납니다. 옛 엔진에서 작업이 돌고 있으면 최대 15분, 더 오래된 엔진이면 최대 6시간까지 걸립니다. 끝난 뒤 다시 업데이트해 주세요. 계속 끝나지 않으면 컴퓨터를 다시 시작한 뒤 업데이트해 주세요.",
};
export const HELPER_UNKNOWN: Text = {
	en: "Could not check whether the previous update is still cleaning up, so nothing was changed. Try again in a minute. If you keep seeing this, restart the computer, then update again.",
	ko: "이전 업데이트의 뒷정리가 끝났는지 확인하지 못해 아무것도 바꾸지 않았습니다. 1분 뒤 다시 해 주세요. 이 안내가 계속 나오면 컴퓨터를 다시 시작한 뒤 업데이트해 주세요.",
};

const PENDING_QUESTIONS: Text = { en: "{count} question(s) are waiting for an answer. Answer them in the Inbox first. You can update after that.", ko: "답을 기다리는 질문이 {count}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다." };
const SCHEMA_UNREADABLE: Text = { en: "Engine {omo} of {version} (supports {supported}) cannot read the shared folder schema {store}, so the update was not applied. A version that supports schema {store} is required", ko: "공유 폴더 스키마 {store}를 {version}의 엔진 {omo}(지원 {supported})이 읽지 못해 업데이트하지 않았습니다. 스키마 {store}를 지원하는 버전이 필요합니다" };
const STORE_SCHEMA_LINE: Text = { en: "Store schema {store}", ko: "저장소 스키마 {store}" };
const TARGET_SUPPORT_LINE: Text = { en: "Target engine supports {supported}", ko: "대상 엔진 지원 {supported}" };
const IN_PROGRESS: Text = { en: "An update is already in progress", ko: "업데이트가 이미 진행 중입니다" };
const SAME_VERSION: Text = { en: "Already on {version}", ko: "이미 {version}입니다" };
const CONSENT_REQUIRED: Text = { en: "You must agree to the new permission notice (notice version {version}) before updating", ko: "새 권한 안내(안내문 버전 {version})에 동의해야 업데이트합니다" };
const LICENSE_REQUIRED: Text = {
	en: "You haven't accepted this text of the engine license yet. Read it, then type '동의' (I agree) to update. If you don't agree, the version you have now keeps running",
	ko: "이 엔진 라이선스의 내용에 아직 동의하지 않았습니다. 읽고 '동의'를 입력하면 업데이트합니다. 동의하지 않으면 지금 버전이 그대로 돕니다",
};
const LICENSE_ON_MAC: Text = { en: "You must agree to the engine license of this version on the Mac. Update there in the web settings", ko: "맥에서 이 버전의 엔진 라이선스에 동의해야 합니다. 맥의 웹 설정에서 업데이트하세요",
	windows: { en: "You must agree to the engine license of this version on the PC. Update there in the web settings", ko: "PC에서 이 버전의 엔진 라이선스에 동의해야 합니다. PC의 웹 설정에서 업데이트하세요" } };
const BAD_UPDATE_BODY: Text = { en: "The body must be { version?, force?, confirmSchema? }", ko: "본문은 { version?, force?, confirmSchema? } 입니다" };
const TARGET_CHECK_FAILED: Text = { en: "Could not check the target version: {error}", ko: "대상 버전을 확인하지 못했습니다: {error}" };
const BACKUP_FAILED: Text = { en: "DB backup failed: {error}", ko: "DB 백업 실패: {error}" };
const HELPER_START_FAILED: Text = { en: "Could not start the update helper: {error}", ko: "업데이트 도우미를 시작하지 못했습니다: {error}" };
const BAD_CONSENT_BODY: Text = { en: "The body must be { version, noticeVersion or licenseSha256, answer }", ko: "본문은 { version, noticeVersion 또는 licenseSha256, answer } 입니다" };
const DECLINED: Text = { en: "Update cancelled because you did not agree", ko: "동의하지 않아 업데이트하지 않습니다" };
const NOTICE_CHANGED: Text = { en: "The permission notice changed in the meantime. Check it again", ko: "권한 안내문이 그사이 바뀌었습니다. 다시 확인하세요" };
const LICENSE_CHANGED: Text = { en: "The engine license changed in the meantime. Check it again", ko: "엔진 라이선스가 그사이 바뀌었습니다. 다시 확인하세요" };

export type RefusalCode = "not_updatable" | "in_progress" | "same_version" | "busy" | "consent_on_mac" | "consent_required" | "license_required" | "schema_confirm" | "pending_questions" | typeof SCHEMA_INCOMPATIBLE;

export interface Refusal {
	readonly ok: false;
	readonly code: RefusalCode;
	readonly message: string;
	readonly notice?: PermissionNotice;
	readonly license?: EngineLicense;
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
	return { ok: false, code: "pending_questions", message: say(PENDING_QUESTIONS, { count: titles.length }),
		count: titles.length, titles };
}

export type Precheck = { readonly ok: true; readonly noticeChanged: boolean; readonly engineChanged: boolean } | Refusal;

/** What runs now: the gateway's version and the names of the engine it pins. */
export interface CurrentVersions {
	readonly version: string;
	readonly engineOmo: string | null;
	readonly engineVersion?: string;
	readonly engineRevision?: number;
}

export interface PrecheckInput {
	readonly kind: InstallKind;
	readonly origin: Origin;
	readonly current: CurrentVersions;
	readonly target: TargetInfo;
	readonly consent: ConsentRecord | null;
	readonly pending: ConsentRecord | null;
	/** The SHA-256 of every engine license text the user has accepted. */
	readonly licenses: readonly string[];
	readonly busy: boolean;
	readonly force: boolean;
	readonly confirmSchema: boolean;
	readonly running: boolean;
	readonly store: StoreReading;
	readonly globalEngine: string | null;
}

function refuse(code: RefusalCode, message: string, extra: Pick<Refusal, "notice" | "license" | "lines"> = {}): Refusal {
	return { ok: false, code, message, ...extra };
}

export function pendingMatches(pending: ConsentRecord | null, notice: PermissionNotice): boolean {
	return pending !== null && pending.noticeVersion === notice.version && pending.noticeSha256 === noticeSha256(notice.text);
}

/** The lines to confirm before an engine change, or null when the shared store needs no warning. */
export function schemaLines(target: TargetInfo, store: StoreReading, globalEngine: string | null): readonly string[] | null {
	const next = target.engine?.threadSchema ?? null;
	if (next === null) return [say(UNKNOWN_SCHEMA_LINE), say(ROLLBACK_SCHEMA_WARNING)];
	const notice = updateSchemaNotice({ store, next, other: globalEngine === null ? null : { version: globalEngine, supported: null } });
	return notice.confirm ? [...notice.lines, say(ROLLBACK_SCHEMA_WARNING)] : null;
}

/**
 * Findings 214-217: the target's engine cannot read the shared store, so the update is refused before any package
 * install or engine-link change. Neither `force` nor `confirmSchema` overrides it; null when not known to be incompatible.
 */
export function schemaRefusal(target: TargetInfo, store: StoreReading): Refusal | null {
	const found = storeIncompatibility(store, target.engine?.threadSchema ?? null);
	if (found === null) return null;
	return refuse(SCHEMA_INCOMPATIBLE, say(SCHEMA_UNREADABLE, { store: found.store, version: target.version, omo: target.engine?.omo ?? "", supported: found.supported }),
		{ lines: [say(STORE_SCHEMA_LINE, { store: found.store }), say(TARGET_SUPPORT_LINE, { supported: found.supported })] });
}

export function precheck(input: PrecheckInput): Precheck {
	if (input.kind !== "npm") return refuse("not_updatable", say(CHECKOUT_MESSAGE));
	if (input.running) return refuse("in_progress", say(IN_PROGRESS));
	if (input.target.version === input.current.version) return refuse("same_version", say(SAME_VERSION, { version: input.current.version }));
	const incompatible = schemaRefusal(input.target, input.store);
	if (incompatible !== null) return incompatible;
	if (input.busy && !input.force && input.target.handoff !== true) return refuse("busy", say(BUSY_MESSAGE));
	const notice = input.target.notice;
	const noticeChanged = input.consent?.noticeVersion !== notice.version;
	if (noticeChanged && input.origin === "app") return refuse("consent_on_mac", say(CONSENT_ON_MAC_MESSAGE));
	if (noticeChanged && !pendingMatches(input.pending, notice)) {
		return refuse("consent_required", say(CONSENT_REQUIRED, { version: notice.version }), { notice });
	}
	const { engineOmo, engineVersion, engineRevision } = input.current;
	const engineChanged = input.target.engine !== null && (engineOmo === null ||
		engineBuildId(input.target.engine.omo, input.target.engine) !== engineBuildId(engineOmo, { version: engineVersion, revision: engineRevision }));
	// Bug 983: the installer of the new engine stops without this consent, and nobody can answer there. An unchanged engine is not installed.
	const { license } = input.target;
	if (engineChanged && license !== undefined && !input.licenses.includes(license.sha256)) {
		return input.origin === "app" ? refuse("license_required", say(LICENSE_ON_MAC)) : refuse("license_required", say(LICENSE_REQUIRED), { license });
	}
	const lines = engineChanged && !input.confirmSchema ? schemaLines(input.target, input.store, input.globalEngine) : null;
	if (lines !== null) return refuse("schema_confirm", say(ROLLBACK_SCHEMA_WARNING), { lines });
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
	readonly current: CurrentVersions;
	readonly resolve: (version: string) => Promise<TargetInfo>;
	readonly busy: () => boolean;
	/** Titles of the inbox questions that wait for the user ([questionRefusal]). */
	readonly questions: () => readonly string[];
	/** Improvement 77: the previous handoff still drains its old generation (its helper job must not be replaced). */
	readonly draining?: () => boolean;
	/** Bug 835: the helper job itself, because the link to the old engine can be gone while the helper still runs. */
	readonly helper: () => Promise<HelperJob>;
	readonly consent: () => ConsentRecord | null;
	readonly pending: () => ConsentRecord | null;
	readonly licenses: () => readonly string[];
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

function helperRefusal(job: HelperJob): ApiAnswer | null {
	return job === "stopped" ? null : { status: 409, body: refuse("in_progress", say(job === "running" ? DRAINING_MESSAGE : HELPER_UNKNOWN)) };
}

export async function requestUpdate(raw: unknown, origin: Origin, deps: UpdateApiDeps): Promise<ApiAnswer> {
	const body = parseUpdateBody(raw);
	if (body === null) return { status: 400, body: { ok: false, code: "bad_request", message: say(BAD_UPDATE_BODY) } };
	if (deps.kind !== "npm") return { status: 409, body: refuse("not_updatable", say(CHECKOUT_MESSAGE)) };
	if (launching.has(deps.home) || updateRunning(readState(deps.home), deps.now().getTime())) return { status: 409, body: refuse("in_progress", say(IN_PROGRESS)) };
	if (deps.draining?.() === true) return { status: 409, body: refuse("in_progress", say(DRAINING_MESSAGE)) };
	const waiting = questionRefusal(deps.questions());
	if (waiting !== null) return { status: 409, body: waiting };
	// Bug 800: hold the home from the first job query through launch and any rollback.
	launching.add(deps.home);
	try {
		return await queueRequest(body, origin, deps);
	} finally {
		launching.delete(deps.home);
	}
}

/** Preserve unknown fields, whitespace and even a record that cannot be parsed. */
function undoRecord(path: string): () => void {
	try {
		const bytes = readFileSync(path);
		return () => writeRecord(path, bytes);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return () => removeFile(path);
	}
}

function detail(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** These two refusals happen before dispatch. The job that refused us is not the one we asked to start. */
function previousHelper(error: string): boolean {
	if (error === "supervisor_request_409_already_running") return true;
	const pid = error.match(/\d+/)?.[0];
	return pid !== undefined && (["en", "ko"] as const).some((lang) => error === message(lang, "updaterRunning", { pid }));
}

/** Nothing yields between the second job check and writing both files. */
async function queueRequest(body: UpdateBody, origin: Origin, deps: UpdateApiDeps): Promise<ApiAnswer> {
	const cleaning = helperRefusal(await deps.helper());
	if (cleaning !== null) return cleaning;
	let target: TargetInfo;
	try {
		target = await deps.resolve(body.version);
	} catch (error) {
		const message = error instanceof TargetError ? error.message : say(TARGET_CHECK_FAILED, { error: detail(error) });
		return { status: 502, body: { ok: false, code: "target_unavailable", message } };
	}
	const started = helperRefusal(await deps.helper());
	if (started !== null) return started;
	const check = precheck({ kind: deps.kind, origin, current: deps.current, target, consent: deps.consent(), pending: deps.pending(), licenses: deps.licenses(), busy: deps.busy(),
		force: body.force, confirmSchema: body.confirmSchema, running: false, store: deps.store(), globalEngine: deps.globalEngine() });
	if (!check.ok) return { status: 409, body: check };
	const now = deps.now();
	const id = `u${now.getTime().toString(36)}`;
	const backup = join(deps.backups, `preupdate-${stamp(now)}.sqlite`);
	const request: UpdateRequest = { id, from: deps.current.version, to: target.version, source: target.source, noticeChanged: check.noticeChanged,
		engineChanged: check.engineChanged, backup, origin, requestedAt: now.toISOString() };
	const undo: (() => void)[] = [];
	// Last made, first undone: the records are back before a copy that cannot be removed (Windows, a program that reads it) ends this.
	const withdraw = () => { for (const restore of undo.reverse()) restore(); };
	try {
		mkdirSync(deps.backups, { recursive: true });
		// Only this gateway makes these copies. VACUUM INTO needs an absent path, even for an empty file.
		if (existsSync(backup)) throw new Error("preupdate backup already exists");
		undo.push(() => removeFile(backup));
		deps.snapshot(backup);
		const path = join(updateDir(deps.home), REQUEST_FILE);
		const restoreRequest = undoRecord(path);
		const restoreState = undoRecord(join(updateDir(deps.home), STATE_FILE));
		writeJson(path, request);
		undo.push(restoreRequest);
		writeState(deps.home, { id, from: request.from, to: request.to, phase: "queued", at: request.requestedAt, result: null });
		undo.push(restoreState);
	} catch (error) {
		withdraw();
		return { status: 500, body: { ok: false, code: "backup_failed", message: say(BACKUP_FAILED, { error: detail(error) }) } };
	}
	let failed: string | null;
	try {
		failed = await deps.launch();
	} catch (error) {
		failed = detail(error);
	}
	if (failed !== null) {
		// A supervisor reply can time out after spawn. Read the file *after* asking: even a helper that
		// already exited owns its progress and result. An unknown job is not proof that it stopped.
		const job = await deps.helper();
		const state = readState(deps.home);
		const queued = state?.id === id && state.phase === "queued";
		if (queued && previousHelper(failed)) {
			withdraw();
			return { status: 409, body: refuse("in_progress", say(DRAINING_MESSAGE)) };
		}
		if (queued && job === "stopped") withdraw();
		if (state?.id !== id || (queued && job !== "running")) {
			return { status: 500, body: { ok: false, code: "helper_failed", message: say(HELPER_START_FAILED, { error: localize(failed, serverLanguage()) }) } };
		}
	}
	return { status: 202, body: { ok: true, id, from: request.from, to: request.to } };
}

/** The web window's (or the terminal's) `동의` for the target's new notice, kept as consent.pending.json until the helper promotes it, or for its engine license. */
export async function acceptUpdateConsent(raw: unknown, deps: Pick<UpdateApiDeps, "kind" | "home" | "resolve" | "now">): Promise<ApiAnswer> {
	const { version, noticeVersion, licenseSha256, answer } = (raw ?? {}) as Record<string, unknown>;
	if (deps.kind !== "npm") return { status: 409, body: refuse("not_updatable", say(CHECKOUT_MESSAGE)) };
	if (typeof version !== "string" || (typeof noticeVersion !== "number" && typeof licenseSha256 !== "string") || typeof answer !== "string") {
		return { status: 400, body: { ok: false, code: "bad_request", message: say(BAD_CONSENT_BODY) } };
	}
	if (answer.normalize("NFC") !== CONSENT_WORD) return { status: 400, body: { ok: false, code: "declined", message: say(DECLINED) } };
	let target: TargetInfo;
	try {
		target = await deps.resolve(version);
	} catch (error) {
		return { status: 502, body: { ok: false, code: "target_unavailable", message: error instanceof Error ? error.message : String(error) } };
	}
	if (typeof licenseSha256 === "string") {
		if (target.license?.sha256 !== licenseSha256) return { status: 409, body: { ok: false, code: "license_changed", message: say(LICENSE_CHANGED) } };
		acceptNextEngineLicense(deps.home, licenseSha256);
		return { status: 200, body: { ok: true } };
	}
	if (target.notice.version !== noticeVersion) return { status: 409, body: { ok: false, code: "notice_changed", message: say(NOTICE_CHANGED) } };
	writePending(deps.home, { noticeVersion: target.notice.version, noticeSha256: noticeSha256(target.notice.text), acceptedAt: deps.now().toISOString(), zigminiVersion: target.version });
	return { status: 200, body: { ok: true } };
}
