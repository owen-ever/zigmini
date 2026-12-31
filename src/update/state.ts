import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROTOCOL_VERSION, type Envelope } from "../protocol.ts";
import { removeFile, replaceFile } from "../runtime/replace-file.ts";
import { say, type Text } from "../server-text.ts";

/**
 * The files the update request (gateway) and the update helper (one-shot launchd job) share under `<home>/update/`
 * (plan Todo 23). The gateway writes request.json and starts the helper; the helper writes state.json at every step,
 * and the gateway (the old one while it runs, then the new or restored one) turns state.json into `update.progress`
 * and `update.result` events.
 */

export const UPDATE_DIR = "update";
export const REQUEST_FILE = "request.json";
export const STATE_FILE = "state.json";
export const PREV_ENGINE_FILE = "prev-engine";
export const UPDATE_PATH = "/api/update";
export const UPDATE_CONSENT_PATH = "/api/update/consent";
export const UPDATE_STATE_PATH = "/api/update/state";
export const UPDATE_PROGRESS = "update.progress";
export const UPDATE_RESULT = "update.result";
/** A helper whose state has not moved for this long is treated as gone, so a new update may start. */
export const STALE_MS = 20 * 60_000;

export type Phase = "queued" | "pack" | "install" | "consent" | "engine" | "restart" | "health" | "rollback" | "done";

const PHASE_TEXTS: Readonly<Record<Phase, Text>> = {
	queued: { en: "Starting the update helper", ko: "업데이트 도우미를 시작하는 중" },
	pack: { en: "Saving the current version for rollback", ko: "지금 버전을 되돌리기용으로 저장하는 중" },
	install: { en: "Installing the new version", ko: "새 버전을 설치하는 중" },
	consent: { en: "Updating the permission consent record", ko: "권한 동의 기록을 바꾸는 중" },
	engine: { en: "Installing the new engine", ko: "새 엔진을 설치하는 중" },
	restart: { en: "Restarting the gateway and bridge", ko: "게이트웨이와 브리지를 다시 시작하는 중" },
	health: { en: "Checking the health of the new version", ko: "새 버전의 상태를 확인하는 중" },
	rollback: { en: "Update failed; rolling back to the previous version", ko: "실패해 이전 버전으로 되돌리는 중" },
	done: { en: "Done", ko: "끝남" },
};

/** The Korean step labels, for the terminal command (src/update/cli.ts, out of the server-text scope). */
export const PHASE_LABELS: Readonly<Record<Phase, string>> = Object.fromEntries(
	Object.entries(PHASE_TEXTS).map(([phase, text]) => [phase, text.ko])) as Record<Phase, string>;

/** The update progress label of a step in the saved UI language, made when it is asked for. */
export function phaseLabel(phase: Phase): string {
	return say(PHASE_TEXTS[phase]);
}

export type Origin = "web" | "app" | "cli";

export interface UpdateRequest {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	/** What `bun add -g` installs: `zigmini@<to>`, or the ZIGMINI_UPDATE_SOURCE tarball in tests. */
	readonly source: string;
	readonly noticeChanged: boolean;
	readonly engineChanged: boolean;
	/** The VACUUM INTO copy the gateway made before the request (restored on rollback). */
	readonly backup: string;
	readonly origin: Origin;
	readonly requestedAt: string;
}

export interface UpdateResult {
	readonly ok: boolean;
	readonly from: string;
	readonly to: string;
	readonly rolledBack: boolean;
	readonly logPath: string;
	readonly message: string;
	/** `/api/health` omo after the last restart; null when the gateway did not answer. */
	readonly omo: string | null;
	readonly finishedAt: string;
	/** Bug 970: the update worked (`ok`), but the Windows supervisor is not the new version's, and why. */
	readonly supervisorError?: string;
}

export interface UpdateState {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly phase: Phase;
	readonly at: string;
	readonly result: UpdateResult | null;
}

export function updateDir(home: string): string {
	return join(home, UPDATE_DIR);
}

export function readJson(path: string): unknown {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return null;
	}
}

/** Temp file + rename, so a reader never sees half a file. */
export function writeJson(path: string, value: unknown): void {
	writeRecord(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeRecord(path: string, bytes: string | Buffer): void {
	mkdirSync(join(path, ".."), { recursive: true });
	const tmp = `${path}.tmp`;
	const fd = openSync(tmp, "w", 0o600);
	try {
		try {
			writeFileSync(fd, bytes);
		} finally {
			closeSync(fd);
		}
		replaceFile(tmp, path);
	} catch (error) {
		removeFile(tmp);
		throw error;
	}
}

const PHASES = Object.keys(PHASE_LABELS);

export function parseState(value: unknown): UpdateState | null {
	if (typeof value !== "object" || value === null) return null;
	const s = value as Record<string, unknown>;
	if (typeof s.id !== "string" || typeof s.from !== "string" || typeof s.to !== "string" || typeof s.at !== "string") return null;
	if (typeof s.phase !== "string" || !PHASES.includes(s.phase)) return null;
	const r = s.result as Record<string, unknown> | null | undefined;
	const result = typeof r === "object" && r !== null && typeof r.ok === "boolean" && typeof r.rolledBack === "boolean" ? r as unknown as UpdateResult : null;
	return { id: s.id, from: s.from, to: s.to, phase: s.phase as Phase, at: s.at, result };
}

/** A tentative queue must block maintenance, but neither a watcher nor a reconnect may display it yet. */
export const launching = new Set<string>();

export function readState(home: string, audience: "internal" | "client" = "internal"): UpdateState | null {
	const state = parseState(readJson(join(updateDir(home), STATE_FILE)));
	if (audience === "client" && state?.phase === "queued" && launching.has(home)) return null;
	return state;
}

export function writeState(home: string, state: UpdateState): void {
	writeJson(join(updateDir(home), STATE_FILE), state);
}

export function parseRequest(value: unknown): UpdateRequest | null {
	if (typeof value !== "object" || value === null) return null;
	const r = value as Record<string, unknown>;
	for (const key of ["id", "from", "to", "source", "backup", "origin", "requestedAt"]) if (typeof r[key] !== "string") return null;
	if (typeof r.noticeChanged !== "boolean" || typeof r.engineChanged !== "boolean") return null;
	return r as unknown as UpdateRequest;
}

/** True while a helper is working on an update (no result yet and its state moved recently). */
export function updateRunning(state: UpdateState | null, now: number): boolean {
	return state !== null && state.result === null && now - Date.parse(state.at) < STALE_MS;
}

const HELPER_SILENT: Text = {
	en: "The update stopped reporting its progress, so it isn't clear whether it finished. Restart the computer, then check the version.",
	ko: "업데이트가 진행 소식을 더 보내지 않아 끝났는지 알 수 없습니다. 컴퓨터를 다시 시작한 뒤 버전을 확인해 주세요.",
};

/**
 * The update as the web and the app see it, in the events and in GET /api/update/state. Bug 961: a helper that ended without a
 * result left its last step in state.json, and the clients went on showing it as a running update. Once the gateway itself no
 * longer counts the update as running, they get a result that says so. A helper that goes on after that (the computer slept)
 * moves the state again, and its steps show again.
 */
export function clientState(home: string, now: number): UpdateState | null {
	const state = readState(home, "client");
	if (state === null || state.result !== null || updateRunning(state, now)) return state;
	return { ...state, result: { ok: false, from: state.from, to: state.to, rolledBack: false, logPath: join(updateDir(home), `update-${state.id}.log`),
		message: say(HELPER_SILENT), omo: null, finishedAt: new Date((Date.parse(state.at) || 0) + STALE_MS).toISOString() } };
}

/** What the system that runs the update helper says about it (src/cli/launchd.ts updaterJob). `unknown` never counts as stopped. */
export type HelperJob = "running" | "stopped" | "unknown";

/** Bug 835: an update goes on until its helper ended. The result is written before that, while the helper still ends the old engine. */
export async function updateUnfinished(home: string, helper: () => Promise<HelperJob>, now: number): Promise<boolean> {
	return updateRunning(readState(home), now) || await helper() !== "stopped";
}

export function progressEnvelope(state: UpdateState, now = new Date()): Envelope<typeof UPDATE_PROGRESS, { id: string; from: string; to: string; phase: Phase; label: string }> {
	return { v: PROTOCOL_VERSION, id: `up${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: UPDATE_PROGRESS,
		data: { id: state.id, from: state.from, to: state.to, phase: state.phase, label: phaseLabel(state.phase) } };
}

export function resultEnvelope(id: string, result: UpdateResult, now = new Date()): Envelope<typeof UPDATE_RESULT, UpdateResult & { id: string }> {
	return { v: PROTOCOL_VERSION, id: `ur${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: UPDATE_RESULT, data: { id, ...result } };
}

/**
 * Turns state.json into events in the gateway: one `update.progress` per new phase, one `update.result` per finished
 * update. An update given up as silent that goes on ([clientState]) is told anew: its step, and later its real result. A gateway started after the update finished (the new or restored one) still announces a result younger than
 * `recentMs`, because the web and app were disconnected while the helper restarted it.
 */
export class UpdateWatcher {
	private phaseKey: string | null = null;
	private announced: string | null = null;

	constructor(private readonly deps: { readonly read: () => UpdateState | null; readonly publish: (envelope: Envelope) => void; readonly now: () => number; readonly startedAt: number; readonly recentMs?: number }) {}

	tick(): void {
		const state = this.deps.read();
		if (state === null) return;
		if (state.result !== null) {
			if (this.announced === state.id) return;
			this.announced = state.id;
			this.phaseKey = null;
			const age = this.deps.startedAt - Date.parse(state.result.finishedAt);
			if (age > (this.deps.recentMs ?? 10 * 60_000)) return;
			this.deps.publish(resultEnvelope(state.id, state.result, new Date(this.deps.now())));
			return;
		}
		const key = `${state.id}:${state.phase}`;
		if (this.phaseKey === key) return;
		this.phaseKey = key;
		this.announced = null;
		this.deps.publish(progressEnvelope(state, new Date(this.deps.now())));
	}
}
