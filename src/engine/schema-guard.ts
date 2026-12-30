import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { tildeHome } from "../security/terms.ts";
import { say, type Text } from "../server-text.ts";

/**
 * Bug 73 prevention (plan Todo 12). The gateway's OMO shares the user's agent folder, whose thread gateway store
 * (`<agent dir>/gateway/gateway.sqlite`, schema = SQLite `PRAGMA user_version`) another, newer OMO can migrate past
 * what the gateway's pinned engine supports. Before the bridge starts (bridge.ts, `zigmini start`) this guard compares
 * the two and, when the store is newer, keeps the bridge down and says why. The store is only ever read from a temp
 * copy: the live file is never opened with SQLite, changed or migrated down.
 *
 * Bug 724: the pinned engine must state what it can read. When a store exists and the engine's support cannot be read,
 * the bridge stays down the same way. Only a ZGW_OMO_BIN override (development and tests) starts without that value.
 *
 * `ZGW_SCHEMA_GUARD=warn` (set by this Mac's old shell scripts) only logs the warning and still starts the bridge.
 */

export const STORE = join("gateway", "gateway.sqlite");
export const GUARD_FILE = "schema-guard.json";
export const GLOBAL_ENGINE_PACKAGE = join("install", "global", "node_modules", "omo-ai", "package.json");
export const SCHEMA_TOO_NEW = "schema_too_new";
export const NOTICE_TITLE: Text = { en: "Engine schema conflict: the bridge was stopped", ko: "엔진 스키마 충돌: 브리지를 멈췄습니다" };

const TOO_NEW: Text = {
	en: "The shared folder schema is {schema}, which this gateway engine cannot read (global OMO installed now: {version}; who raised the schema was not checked). " +
		"Get a matching version with `zigmini update`, or use an agent folder only for this gateway (`zigmini setup --agent-dir`)",
	ko: "공유 폴더 스키마가 {schema}이라 이 게이트웨이 엔진이 읽지 못합니다(지금 설치된 전역 OMO: {version}, 스키마를 올린 주체는 확인하지 않음). " +
		"`zigmini update`로 맞는 버전을 받거나, 이 게이트웨이 전용 에이전트 폴더를 쓰세요(`zigmini setup --agent-dir`)",
};
const ENGINE_UNKNOWN_TITLE: Text = { en: "Engine check failed: the bridge was stopped", ko: "엔진 확인 실패: 브리지를 멈췄습니다" };
const ENGINE_UNKNOWN: Text = {
	en: "Could not read which shared folder schema this gateway engine supports ({reason}), so it is unknown whether the engine can read the shared folder. " +
		"Get another version with `zigmini update`, or run `zigmini setup` if the engine is not installed",
	ko: "이 게이트웨이 엔진이 지원하는 공유 폴더 스키마를 읽지 못해({reason}) 엔진이 공유 폴더를 읽을 수 있는지 알 수 없습니다. " +
		"`zigmini update`로 다른 버전을 받거나, 엔진이 설치되어 있지 않으면 `zigmini setup`을 실행하세요",
};
const ENGINE_UNKNOWN_REFUSAL: Text = { en: "The bridge refused to start with engine {engine}. {message}", ko: "브리지가 시작을 거부했습니다(엔진 {engine}). {message}" };
const VERSION_UNKNOWN: Text = { en: "version unknown", ko: "버전 알 수 없음" };

export type StoreReading =
	/** `floor`: the oldest schema an engine must know to use this store, as the engine that raised it recorded. */
	| { readonly state: "ok"; readonly version: number; readonly floor?: number }
	| { readonly state: "missing" }
	| { readonly state: "unreadable"; readonly reason: string };
export type GuardMode = "enforce" | "warn";
export type GuardState = "too_new" | "ok" | "missing" | "unknown";
export type Env = Readonly<Record<string, string | undefined>>;

export interface SchemaCheck {
	readonly state: GuardState;
	readonly store: number | null;
	readonly supported: number | null;
	readonly globalVersion: string | null;
	readonly message: string | null;
}

export interface SavedGuard extends SchemaCheck {
	readonly mode: GuardMode;
	readonly at: string;
	/** The refusing bridge's runtime slot and pinned engine folder; null for a bridge that did not say (findings 214-217). */
	readonly slot?: string | null;
	readonly engine?: string | null;
}

/** Which bridge start ran the guard: a slot bridge passes its slot and pinned engine folder. */
export interface GuardOrigin {
	readonly slot: string | null;
	readonly engine: string | null;
}

export interface GuardInput {
	readonly agentDir: string;
	readonly run: string;
	readonly mode: GuardMode;
	/** The pinned engine's highest supported store schema; throws when the engine is missing or unreadable. */
	readonly supported: () => number;
	/** ZGW_OMO_BIN runs another engine than the one `supported` reads, so an unreadable support value is only logged. */
	readonly override?: boolean;
	readonly bunInstall: string;
	readonly now: () => Date;
	readonly origin?: GuardOrigin;
}

export interface GuardResult {
	readonly check: SchemaCheck;
	readonly refuse: boolean;
	readonly log: string | null;
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Bug 724: why an engine's supported schema could not be read, for messages people see (the home folder as ~). */
export function unreadableReason(error: unknown): string {
	return tildeHome(message(error));
}

/** The store's `reader_floor`, by the engine's own rule: anything but a plain positive integer is no floor. */
function readerFloor(db: Database): number | undefined {
	if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gateway_meta'").get() === null) return undefined;
	const row = db.query("SELECT value FROM gateway_meta WHERE key = 'reader_floor'").get() as { value: unknown } | null;
	return /^[1-9]\d*$/.test(String(row?.value)) ? Number(row?.value) : undefined;
}

/** Reads `PRAGMA user_version` and the reader floor from a temp copy of the store (and its WAL); the live file is only read as bytes. */
export function readStoreSchema(agentDir: string): StoreReading {
	const store = join(agentDir, STORE);
	if (!existsSync(store)) return { state: "missing" };
	const dir = mkdtempSync(join(tmpdir(), "zgw-thread-gateway-"));
	try {
		const copy = join(dir, "gateway.sqlite");
		copyFileSync(store, copy);
		if (existsSync(`${store}-wal`)) copyFileSync(`${store}-wal`, `${copy}-wal`);
		const db = new Database(copy);
		try {
			const row = db.query("PRAGMA user_version").get() as { user_version: number } | null;
			const floor = readerFloor(db);
			return { state: "ok", version: Number(row?.user_version), ...(floor === undefined ? {} : { floor }) };
		} finally {
			db.close();
		}
	} catch (error) {
		return { state: "unreadable", reason: message(error) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export function guardMode(env: Env): GuardMode {
	return env.ZGW_SCHEMA_GUARD === "warn" ? "warn" : "enforce";
}

export function bunInstallDir(env: Env): string {
	return env.BUN_INSTALL || join(env.HOME || homedir(), ".bun");
}

export function globalEngineVersion(bunInstall: string): string | null {
	try {
		const pkg = JSON.parse(readFileSync(join(bunInstall, GLOBAL_ENGINE_PACKAGE), "utf8")) as { version?: unknown } | null;
		return typeof pkg?.version === "string" ? pkg.version : null;
	} catch {
		return null;
	}
}

/** Compares `major.minor.patch[-pre]`; a release is newer than its own prerelease. Unparsable parts count as 0. */
export function compareVersions(a: string, b: string): number {
	const [coreA = "", preA] = a.split("-", 2);
	const [coreB = "", preB] = b.split("-", 2);
	const partsA = coreA.split(".").map((part) => Number(part) || 0);
	const partsB = coreB.split(".").map((part) => Number(part) || 0);
	for (let i = 0; i < 3; i++) {
		const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
		if (diff !== 0) return Math.sign(diff);
	}
	if (preA === preB) return 0;
	if (preA === undefined) return 1;
	if (preB === undefined) return -1;
	return preA < preB ? -1 : 1;
}

/** Findings 214-217: the installed global version is an observation, not the proven actor of the schema change. */
export function tooNewMessage(schema: number, globalVersion: string | null): string {
	return say(TOO_NEW, { schema, version: globalVersion ?? say(VERSION_UNKNOWN) });
}

export const SCHEMA_INCOMPATIBLE = "schema_incompatible";

/** Engines from this schema on read the floor. Schema 14 (OMO 5.1.79) and older refuse every newer store (omo-ai gateway/schema.ts). */
const FLOOR_SCHEMA = 15;

/** Whether an engine that supports `supported` opens this store: it knows the schema, or the store's floor lets it in. */
export function opensStore(store: { readonly version: number; readonly floor?: number }, supported: number): boolean {
	return store.version <= supported || (supported >= FLOOR_SCHEMA && store.floor !== undefined && store.floor <= supported);
}

/**
 * Findings 214-217: a known incompatibility is a readable store the engine does not open (opensStore). A missing or
 * unreadable store is not known to be incompatible. An engine whose support cannot be read is not judged here: the
 * install, the update preflight and guardStart refuse it themselves (bug 724).
 */
export function storeIncompatibility(store: StoreReading, supported: number | null): { readonly store: number; readonly supported: number } | null {
	if (store.state !== "ok" || supported === null || opensStore(store, supported)) return null;
	return { store: store.version, supported };
}

export function checkSchema(store: StoreReading, supported: number | null, globalVersion: string | null): SchemaCheck {
	if (store.state === "missing") return { state: "missing", store: null, supported, globalVersion, message: null };
	if (store.state !== "ok") return { state: "unknown", store: null, supported, globalVersion, message: null };
	const { version } = store;
	if (supported === null) return { state: "unknown", store: version, supported, globalVersion, message: null };
	if (!opensStore(store, supported)) return { state: "too_new", store: version, supported, globalVersion, message: tooNewMessage(version, globalVersion) };
	return { state: "ok", store: version, supported, globalVersion, message: null };
}

/**
 * Runs the guard before a bridge start. It refuses a store the engine does not open and, when a store exists, an
 * engine whose support cannot be read (bug 724; not with a ZGW_OMO_BIN override). Refusing writes
 * `<run>/schema-guard.json` (the gateway's health and notice read it); any other outcome removes a stale one. Warn mode
 * never refuses and never writes the file.
 */
export function guardStart(input: GuardInput): GuardResult {
	let supported: number | null = null;
	let supportError: string | null = null;
	try {
		supported = input.supported();
	} catch (error) {
		supportError = unreadableReason(error);
	}
	const store = readStoreSchema(input.agentDir);
	const compared = checkSchema(store, supported, globalEngineVersion(input.bunInstall));
	const engineUnknown = compared.state === "unknown" && supportError !== null && !input.override;
	const refuse = input.mode === "enforce" && (compared.state === "too_new" || engineUnknown);
	const check = refuse && supportError !== null ? { ...compared, message: say(ENGINE_UNKNOWN, { reason: supportError }) } : compared;
	const file = join(input.run, GUARD_FILE);
	if (refuse) {
		mkdirSync(input.run, { recursive: true, mode: 0o700 });
		const saved: SavedGuard = { ...check, mode: input.mode, at: input.now().toISOString(), slot: input.origin?.slot ?? null, engine: input.origin?.engine ?? null };
		writeFileSync(file, `${JSON.stringify(saved)}\n`, { mode: 0o600 });
	} else rmSync(file, { force: true });
	if (check.state === "too_new") {
		const action = refuse ? "브리지를 띄우지 않습니다" : "경고만 합니다(ZGW_SCHEMA_GUARD=warn)";
		return { check, refuse, log: `schema guard: 저장소 스키마 ${check.store} > 엔진 지원 ${check.supported}, ${action}. ${check.message}` };
	}
	if (check.state === "unknown") {
		if (refuse) return { check, refuse, log: `schema guard: 엔진이 지원하는 스키마를 읽지 못해 브리지를 띄우지 않습니다. ${check.message}` };
		const reason = supportError ?? (store.state === "unreadable" ? store.reason : store.state);
		return { check, refuse, log: `schema guard: 스키마를 확인하지 못해 검사 없이 시작합니다(${reason})` };
	}
	return { check, refuse, log: null };
}

export function readGuardState(run: string): SavedGuard | null {
	try {
		const value = JSON.parse(readFileSync(join(run, GUARD_FILE), "utf8")) as Partial<SavedGuard> | null;
		return (value?.state === "too_new" || value?.state === "unknown") && typeof value.message === "string" && typeof value.at === "string" ? value as SavedGuard : null;
	} catch {
		return null;
	}
}

/**
 * Findings 214-217: the refusal of this start attempt only. The shared run/schema-guard.json may be left by another slot,
 * engine or an earlier start, which must not fail (or explain) the current one.
 */
export function attemptRefusal(saved: SavedGuard | null, attempt: { readonly slot: string; readonly engine: string | null; readonly since: string }): string | null {
	if (saved === null || saved.mode !== "enforce" || saved.slot !== attempt.slot || saved.engine !== attempt.engine) return null;
	if (!(Date.parse(saved.at) >= Date.parse(attempt.since))) return null;
	if (saved.state === "unknown") return say(ENGINE_UNKNOWN_REFUSAL, { engine: attempt.engine ?? "current", message: saved.message ?? "" });
	return `저장소 스키마 ${saved.store} > 엔진 ${attempt.engine ?? "current"} 지원 ${saved.supported}로 브리지가 시작을 거부했습니다. ${saved.message}`;
}

/**
 * `/api/health` `omo`: a connected bridge wins over a stale file; otherwise an enforced refusal shows as schema_too_new,
 * also for an engine whose support cannot be read (bug 724): `schemaGuard` next to it names the real cause.
 */
export function healthOmo(status: string, saved: SavedGuard | null): string {
	return status !== "ready" && saved?.mode === "enforce" ? SCHEMA_TOO_NEW : status;
}

/** The one notice per refusal (keyed by its time) the gateway sends to the web and app; null when already sent. */
export function pendingNotice(saved: SavedGuard | null, status: string, sentAt: string | null): { readonly key: string; readonly title: string; readonly note: string } | null {
	if (saved === null || healthOmo(status, saved) !== SCHEMA_TOO_NEW || saved.at === sentAt) return null;
	return { key: saved.at, title: say(saved.state === "unknown" ? ENGINE_UNKNOWN_TITLE : NOTICE_TITLE), note: saved.message ?? "" };
}

/** Doctor: a global OMO newer than the gateway's pinned engine can migrate the shared store past it. */
export function globalEngineWarning(globalVersion: string | null, pinned: string): string | null {
	if (globalVersion === null || compareVersions(globalVersion, pinned) <= 0) return null;
	return `[경고] 전역 OMO ${globalVersion} 버전이 게이트웨이 엔진 고정 버전 ${pinned} 버전보다 새 버전입니다. ` +
		"같은 에이전트 폴더를 쓰면 공유 스키마를 올려 게이트웨이 브리지가 멈출 수 있습니다";
}

export interface UpdateSchemaInput {
	readonly store: StoreReading;
	readonly next: number;
	readonly other: { readonly version: string; readonly supported: number | null } | null;
}

/** Update pre-check (Todo 23): a new engine that raises the shared schema needs the user's confirmation first. */
export function updateSchemaNotice(input: UpdateSchemaInput): { readonly confirm: boolean; readonly lines: readonly string[] } {
	if (input.store.state !== "ok" || input.next <= input.store.version) return { confirm: false, lines: [] };
	const lines = [`이 업데이트는 공유 스키마를 ${input.store.version}→${input.next}로 올립니다.`];
	if (input.other !== null) {
		const verdict = input.other.supported === null ? "지원하는지 알 수 없습니다" : input.other.supported >= input.next ? "지원합니다" : "지원하지 않습니다";
		lines.push(`같은 폴더를 쓰는 다른 OMO ${input.other.version} 버전은 ${input.next} 스키마를 ${verdict}.`);
	}
	return { confirm: true, lines };
}
