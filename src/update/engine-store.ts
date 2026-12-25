import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { agentState, bootstrap, KILL_WAIT_MS, type LaunchdContext, type LaunchdDeps, plistPath, registeredElsewhere, slotLabel, STOP_WAIT_MS } from "../cli/launchd.ts";
import { supportedSchema } from "../engine/thread-schema.ts";
import { agentDir } from "../model-accounts.ts";
import { moveFolder } from "../runtime/move-folder.ts";
import { descendsFrom, openFiles } from "../runtime/open-files.ts";
import { RUNTIME_SLOTS, slotSuffix } from "../runtime/paths.ts";
import { insideFolder, isWindows } from "../runtime/platform.ts";
import { replaceFile } from "../runtime/replace-file.ts";
import { readRegistry, type SlotRecord } from "../runtime/slots.ts";
import { say, type Text } from "../server-text.ts";
import type { ServiceStatus } from "../supervisor/core.ts";
import { PREV_ENGINE_FILE, readJson, updateDir, writeJson } from "./state.ts";

/**
 * Engine 5.1.188 port plan 3.9: a new engine raises the shared store `<agent folder>/gateway/gateway.sqlite` when it opens its first
 * session, also the one of the update's own check, and the old engine then refuses the store. So the handoff copies the store before
 * the new engine starts, and puts the copy back when the update returns to the old engine.
 *
 * The live store is only read as bytes, never opened with SQLite. A copy counts only when the database, its WAL and the inbox were the
 * same before and after it (copyQuiet) and SQLite accepts the copy in the copy's own folder (checkCopy), which also folds the WAL into
 * the copied database. The live -shm is not copied: it is an index over the WAL that SQLite builds again.
 *
 * The new engine also rewrites the user's settings `~/.omo/omo.jsonc` when it opens a session: it merges retired kinds of subtasks
 * (`deep-low`, `deep-high` and `ultrabrain` become `deep`), and the old engine then ignores the models set for the merged ones. The
 * file is copied and put back with the store, but never over a change the user made since (putSettingsBack).
 *
 * `<home>/update/engine-store/<id>/` holds the copy and manifest.json. States: `ready` (an update is under way), `restoring` (being put
 * back), `done` (the update succeeded, or the copy was put back). A folder ending in .partial was cut off and is never used. A copy
 * goes when its update failed without raising the store, when the next copy is complete, or KEEP_MS after it was made (at an update).
 */

export const COPY_FOLDER = "engine-store";
export const KEEP_MS = 7 * 24 * 60 * 60_000;
export const QUIET_ATTEMPTS = 40;
export const QUIET_RETRY_MS = 500;
/** An engine closes a store it does not use after 60 s (its GATEWAY_STORE_IDLE_RETIRE_MS), so another OMO often lets go within this. */
export const HOLD_WAIT_MS = 75_000;
const HOLD_POLL_MS = 1000;
const DB = "gateway.sqlite";
const WAL = `${DB}-wal`;
const SHM = `${DB}-shm`;
const INBOX = "inbox";
const MANIFEST = "manifest.json";
const PARTIAL = ".partial";
/** The prepared database next to the live one; it is gone once it took the live one's place. */
const STAGED = `${DB}.putback`;
const SETTINGS = "omo-settings";

const COPY_FAILED: Text = { en: "The engine's shared store could not be copied, so the new engine was not started: {reason}", ko: "엔진의 공유 저장소를 복사하지 못해 새 엔진을 시작하지 않았습니다: {reason}" };
const BUSY: Text = { en: "it kept changing for {seconds} seconds. Try again when less work is running", ko: "{seconds}초 동안 내용이 계속 바뀌었습니다. 도는 작업이 적을 때 다시 하세요" };
const NO_SPACE: Text = { en: "there is not enough free disk space", ko: "디스크 여유 공간이 부족합니다" };
const DAMAGED: Text = { en: "the copy did not pass its check ({detail})", ko: "사본이 검사를 통과하지 못했습니다({detail})" };
const RESTORED: Text = {
	en: "The new engine had already raised the shared store, so all engines were stopped and the copy from before the update was put back. Turns that were running were cut off, and messages between sessions after {at} are gone. The conversations themselves stay",
	ko: "새 엔진이 공유 저장소를 이미 올려서, 엔진을 모두 멈추고 업데이트 전 사본을 되돌려 놓았습니다. 돌고 있던 턴은 끊겼고 {at} 뒤에 세션끼리 주고받은 메시지는 없어졌습니다. 대화 기록은 그대로입니다",
};
const NOT_RESTORED: Text = {
	en: "The new engine may have raised the shared store, and the copy was not put back: {reason}. The old engine cannot open a raised store again. Fix this, then update again. The copy is in {folder}",
	ko: "새 엔진이 공유 저장소를 올렸을 수 있는데 사본을 되돌려 놓지 못했습니다: {reason}. 옛 엔진은 올라간 저장소를 다시 열지 못합니다. 이 문제를 해결한 뒤 다시 업데이트하세요. 사본은 {folder}에 있습니다",
};
const HELD: Text = { en: "another program uses the store ({programs}); close it", ko: "다른 프로그램이 저장소를 쓰고 있습니다({programs}). 그 프로그램을 끄세요" };
const HOLDERS_UNKNOWN: Text = { en: "could not check which programs use the store", ko: "어떤 프로그램이 저장소를 쓰는지 확인하지 못했습니다" };
const ENGINE_LEFT: Text = { en: "an engine of this gateway did not stop", ko: "이 게이트웨이의 엔진이 멈추지 않았습니다" };
const SETTINGS_CHANGED: Text = {
	en: "Your settings file {file} was changed after the new engine had rewritten it, so it stays as it is. If models you set for subtasks no longer apply, put {before} in its place: that is the file from before the update",
	ko: "설정 파일 {file}은(는) 새 엔진이 고쳐 쓴 뒤에 다시 바뀌어서 그대로 두었습니다. 하위 작업에 정해 둔 모델이 적용되지 않으면 {before}의 내용으로 바꾸세요. 업데이트 전의 파일입니다",
};
const SETTINGS_NOT_RESTORED: Text = {
	en: "The settings file {file} could not be put back: {reason}. The engine left the file from before the update next to it, with .bak in its name",
	ko: "설정 파일 {file}을(를) 되돌리지 못했습니다: {reason}. 엔진이 업데이트 전의 파일을 이름에 .bak을 붙여 같은 폴더에 남겼습니다",
};
const START_FAILED: Text = { en: "The old engine did not start again: {error}", ko: "옛 엔진을 다시 시작하지 못했습니다: {error}" };

export interface Holder { readonly pid: number; readonly name: string; readonly ours: boolean }

export interface EngineStoreDeps {
	/** `<home>/update/engine-store`. */
	readonly folder: string;
	/** A path as the user sees it (~ for the home folder). */
	readonly shownPath: (path: string) => string;
	/** `<agent folder>/gateway`; throws when config.env cannot be read. */
	readonly store: () => string;
	/** The user's OMO settings file, or null when there is none. A link is followed, as the engine does. */
	readonly settings: () => string | null;
	/** The highest store schema an engine folder supports, or null when it cannot be read. */
	readonly support: (engine: string) => number | null;
	/** The engine folder omo/current pointed at before this update; an old bridge without a pinned engine runs it. */
	readonly previousEngine: () => string | null;
	/** Who has one of the files open; null when that cannot be told. */
	readonly holders: (files: readonly string[]) => readonly Holder[] | null | Promise<readonly Holder[] | null>;
	/** Stops this gateway's processes of one engine folder, or with null both bridges and every engine; false when one is left. */
	readonly stop: (engine: string | null) => Promise<boolean>;
	readonly start: (record: SlotRecord) => Promise<string | null>;
	readonly copy?: (from: string, to: string) => void;
	readonly log: (line: string) => void;
	readonly now: () => number;
	readonly sleep: (ms: number) => Promise<void>;
}

export interface PutBack {
	/** What the user has to know, or null when nothing was done. */
	readonly note: string | null;
	/** The old bridge is down and only the helper's full rollback can start it (it has no package copy and engine of its own). */
	readonly full: boolean;
	/** The old bridge was stopped for it. Absent when the bridge was not touched. */
	readonly bridgeStopped?: true;
}

export interface EngineStore {
	/** True when an earlier run died while it put the copy back; also removes what is no longer needed. */
	interrupted(): boolean;
	/** Resolves to why the update must not start, or null. */
	copy(old: SlotRecord, engine: string | null): Promise<string | null>;
	/** The new engine has opened its first session: remembers what it made of the settings file, to tell a later change of the user apart. */
	checked(): void;
	/** The new engine serves from here on, so nothing goes back by itself any more. */
	promoted(): void;
	putBack(old: SlotRecord, engine: string | null, restart: boolean): Promise<PutBack>;
}

interface Manifest {
	readonly id: string;
	readonly at: string;
	readonly store: string;
	/** 0: there was no store. */
	readonly schema: number;
	readonly state: "ready" | "restoring" | "done";
	/** Path below the store folder to SHA-256. */
	readonly files: Readonly<Record<string, string>>;
	readonly settings?: SavedSettings;
}

/**
 * What 5.1.188 calls each kind of subtask (omo omo-config-core/src/schema/legacy-category-names.ts). Every engine rewrites the settings
 * file at its start to its own names: 5.1.188 turns `deep-low` and `deep-high` into `deep`, 5.1.79 turns `deep` into `deep-low`.
 * An update runs both, so the file can go back and forth.
 */
export const KIND_NAMES: Readonly<Record<string, string>> = {
	artistry: "visual-engineering", "deep-low": "deep", "deep-high": "deep", git: "quick", ultrabrain: "deep", writing: "unspecified-low",
};
const kindName = (name: string): string => Object.hasOwn(KIND_NAMES, name) ? KIND_NAMES[name]! : name;

/** The settings under the names of 5.1.188, by the engine's own rule: that name itself wins, then the first older one. */
export function withKindNames(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withKindNames);
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
		if (key === "category" && typeof entry === "string") return [key, kindName(entry)];
		if (key !== "categories" || typeof entry !== "object" || entry === null || Array.isArray(entry)) return [key, withKindNames(entry)];
		const kinds = new Map<string, unknown>();
		for (const [name, kind] of Object.entries(entry)) if (kindName(name) === name || !(Object.hasOwn(entry, kindName(name)) || kinds.has(kindName(name)))) kinds.set(kindName(name), kind);
		return [key, Object.fromEntries(kinds)];
	}));
}

/** True when the two settings files differ in the engines' names for kinds only. A file that does not parse is an edit. */
function renamedOnly(a: string, b: string): boolean {
	try {
		const [one, other] = [a, b].map((path) => withKindNames(Bun.JSONC.parse(readFileSync(path, "utf8"))));
		return isDeepStrictEqual(one, other);
	} catch (error) {
		if (error instanceof SyntaxError) return false;
		throw error;
	}
}

/** The settings file in the copy (SETTINGS), with the SHA-256 it had and the one the new engine left. */
interface SavedSettings {
	readonly path: string;
	readonly sha256: string;
	readonly written?: string;
}

class CopyError extends Error {}

const NOTHING: PutBack = { note: null, full: false };

function codeOf(error: unknown): string | undefined {
	return (error as NodeJS.ErrnoException | null)?.code;
}

function reasonOf(error: unknown): string {
	if (error instanceof CopyError) return error.message;
	if (codeOf(error) === "ENOSPC") return say(NO_SPACE);
	return codeOf(error) ?? (error instanceof Error ? error.message : String(error));
}

function eachChunk(path: string, use: (bytes: Uint8Array) => void): void {
	const fd = openSync(path, "r");
	try {
		const buffer = new Uint8Array(1024 * 1024);
		for (let read = readSync(fd, buffer); read > 0; read = readSync(fd, buffer)) use(buffer.subarray(0, read));
	} finally {
		closeSync(fd);
	}
}

export function digest(path: string): string {
	const hash = createHash("sha256");
	eachChunk(path, (bytes) => { hash.update(bytes); });
	return hash.digest("hex");
}

/** A plain read and write, not a file clone, so that the copy cannot touch anything of the source that fingerprint looks at. */
export function copyBytes(from: string, to: string): void {
	mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
	const fd = openSync(to, "w", 0o600);
	try {
		eachChunk(from, (bytes) => {
			for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at);
		});
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

function inboxFiles(dir: string): string[] {
	const root = join(dir, INBOX);
	if (!existsSync(root)) return [];
	return readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1)).sort();
}

/** The database first, then its WAL, then the inbox: copyQuiet's proof needs this order. */
function storeFiles(dir: string): string[] {
	return [...[DB, WAL].filter((name) => existsSync(join(dir, name))), ...inboxFiles(dir)];
}

function fingerprint(dir: string): string {
	return storeFiles(dir).map((name) => {
		const s = statSync(join(dir, name), { bigint: true });
		return [name, s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(" ");
	}).join("\n");
}

/**
 * One attempt to copy a store that an engine may be writing. True only when nothing changed meanwhile: the same files with the same
 * size and times before and after, and every file read again after all copies equals its copy.
 *
 * Why that is enough in WAL mode: a commit only appends to the WAL, and a half-written one has no valid checksum, so SQLite ignores it.
 * A checkpoint writes pages the WAL still has, so an old or half-updated database with that WAL is complete. The one dangerous mix is a
 * database from before a checkpoint with a WAL that started over after it. A WAL that starts over gets a new salt in its header, and
 * the database changed too, so either the second read or the times differ and the attempt does not count.
 */
export function copyQuiet(from: string, to: string, copy: (from: string, to: string) => void): boolean {
	rmSync(to, { recursive: true, force: true });
	mkdirSync(to, { recursive: true, mode: 0o700 });
	try {
		const before = fingerprint(from);
		const names = storeFiles(from);
		for (const name of names) copy(join(from, name), join(to, name));
		return names.every((name) => digest(join(from, name)) === digest(join(to, name))) && fingerprint(from) === before;
	} catch (error) {
		// A file that went away while it was copied is a change like any other.
		if (codeOf(error) === "ENOENT") return false;
		throw error;
	}
}

/** Checks the copy with SQLite, folds its WAL into the database file and returns the schema; 0 without a database. */
export function checkCopy(dir: string): number {
	const file = join(dir, DB);
	if (!existsSync(file)) return 0;
	try {
		const db = new Database(file);
		let version: number;
		try {
			const check = db.query("PRAGMA integrity_check").get() as { integrity_check: string } | null;
			if (check?.integrity_check !== "ok") throw new Error(check?.integrity_check ?? "integrity_check");
			version = Number((db.query("PRAGMA user_version").get() as { user_version: number }).user_version);
			const folded = db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number } | null;
			if (folded?.busy !== 0) throw new Error("wal_checkpoint");
		} finally {
			db.close();
		}
		for (const name of [WAL, SHM]) rmSync(join(dir, name), { force: true });
		return version;
	} catch (error) {
		throw new CopyError(say(DAMAGED, { detail: error instanceof Error ? error.message : String(error) }));
	}
}

function parseManifest(value: unknown): Manifest | null {
	const m = value as Partial<Manifest> | null;
	if (typeof m?.id !== "string" || typeof m.at !== "string" || typeof m.store !== "string" || typeof m.schema !== "number") return null;
	if (typeof m.files !== "object" || m.files === null || !["ready", "restoring", "done"].includes(String(m.state))) return null;
	return m as Manifest;
}

export function engineStore(deps: EngineStoreDeps): EngineStore {
	const copyFile = deps.copy ?? copyBytes;
	const pathOf = (id: string) => join(deps.folder, id);
	const drop = (name: string) => rmSync(pathOf(name), { recursive: true, force: true });
	const save = (manifest: Manifest) => writeJson(join(pathOf(manifest.id), MANIFEST), manifest);
	const entries = () => existsSync(deps.folder) ? readdirSync(deps.folder) : [];
	const manifests = () => entries().filter((name) => !name.endsWith(PARTIAL))
		.map((name) => parseManifest(readJson(join(pathOf(name), MANIFEST)))).filter((manifest) => manifest !== null);
	/** The copy of an update that has neither succeeded nor gone back yet. */
	const pending = () => manifests().find((manifest) => manifest.state !== "done") ?? null;
	const supportOf = (engine: string | null) => engine === null ? null : deps.support(engine);
	const engineOf = (old: SlotRecord) => old.engine ?? deps.previousEngine();

	/** A proven and checked copy of the live store in `<name>.partial`; returns its schema. */
	const take = async (dir: string, name: string): Promise<number> => {
		const target = pathOf(`${name}${PARTIAL}`);
		for (let attempt = 1; !copyQuiet(dir, target, copyFile); attempt++) {
			if (attempt >= QUIET_ATTEMPTS) throw new CopyError(say(BUSY, { seconds: QUIET_ATTEMPTS * QUIET_RETRY_MS / 1000 }));
			await deps.sleep(QUIET_RETRY_MS);
		}
		return checkCopy(target);
	};

	/** The schema of the live store now, or null when it cannot be told. */
	const liveSchema = async (dir: string): Promise<number | null> => {
		try {
			return await take(dir, "read");
		} catch (error) {
			deps.log(`공유 저장소의 스키마를 읽지 못했습니다: ${reasonOf(error)}`);
			return null;
		} finally {
			drop(`read${PARTIAL}`);
		}
	};

	/** Waits until nobody (or, with `foreignOnly`, no process of others) has the store open; resolves to why not, or null. */
	const waitFree = async (dir: string, foreignOnly: boolean): Promise<string | null> => {
		const deadline = deps.now() + HOLD_WAIT_MS;
		for (;;) {
			const found = await deps.holders([DB, WAL, SHM].map((name) => join(dir, name)).filter((file) => existsSync(file)));
			const left = foreignOnly ? found?.filter((holder) => !holder.ours) : found;
			if (left?.length === 0) return null;
			if (deps.now() >= deadline) return left == null ? say(HOLDERS_UNKNOWN) : say(HELD, { programs: left.map((holder) => `${holder.name} pid ${holder.pid}`.trim()).join(", ") });
			await deps.sleep(HOLD_POLL_MS);
		}
	};

	const saveSettings = (target: string): SavedSettings | null => {
		const path = deps.settings();
		if (path === null) return null;
		copyFile(path, join(target, SETTINGS));
		return { path, sha256: digest(join(target, SETTINGS)) };
	};

	/** The new engine is stopped here. Resolves to what the user has to know, or null. */
	const putSettingsBack = ({ id, settings }: Manifest): string | null => {
		if (settings === undefined || !existsSync(settings.path)) return null;
		const live = digest(settings.path);
		if (live === settings.sha256) return null;
		const before = `${settings.path}.bak.before-update-${id}`;
		try {
			copyFile(join(pathOf(id), SETTINGS), before);
			if (digest(before) !== settings.sha256) throw new CopyError(say(DAMAGED, { detail: SETTINGS }));
			chmodSync(before, statSync(settings.path).mode & 0o777);
			if (settings.written !== undefined && live !== settings.written && !renamedOnly(before, settings.path)) return say(SETTINGS_CHANGED, { file: deps.shownPath(settings.path), before: deps.shownPath(before) });
			// Nobody saw the engine write this content (it failed before its first session was checked, or the old engine wrote again): it stays next to the file.
			if (live !== settings.written) copyFile(settings.path, `${settings.path}.bak.new-engine-${id}`);
			replaceFile(before, settings.path);
			deps.log(`설정 파일을 업데이트 전으로 되돌려 놓았습니다: ${deps.shownPath(settings.path)}`);
			return null;
		} catch (error) {
			rmSync(before, { force: true });
			return say(SETTINGS_NOT_RESTORED, { file: deps.shownPath(settings.path), reason: reasonOf(error) });
		}
	};

	/**
	 * Every engine is stopped here. The raised WAL goes before the old database takes its place, or SQLite would replay it into the old
	 * one. While STAGED exists the swap has not happened, so a run that dies in between is told apart and done again.
	 */
	const place = (manifest: Manifest) => {
		const { store: dir, files } = manifest;
		const source = pathOf(manifest.id);
		for (const [name, sha256] of Object.entries(files)) {
			if (!existsSync(join(source, name)) || digest(join(source, name)) !== sha256) throw new CopyError(say(DAMAGED, { detail: basename(name) }));
		}
		const staged = join(dir, STAGED);
		try {
			if (DB in files) copyFile(join(source, DB), staged);
			else writeFileSync(staged, "");
			save({ ...manifest, state: "restoring" });
		} catch (error) {
			// Nothing of the live store changed yet, unless this finishes an earlier run: that one still needs the file as its mark.
			if (manifest.state === "ready") rmSync(staged, { force: true });
			throw error;
		}
		// File by file and not the folder, so an OMO that watches its inbox keeps the watch.
		for (const name of inboxFiles(dir)) if (!(name in files)) rmSync(join(dir, name), { force: true });
		for (const name of Object.keys(files)) if (name !== DB) copyFile(join(source, name), join(dir, name));
		for (const name of [WAL, SHM]) rmSync(join(dir, name), { force: true });
		if (DB in files) replaceFile(staged, join(dir, DB));
		else {
			rmSync(join(dir, DB), { force: true });
			rmSync(staged);
		}
		save({ ...manifest, state: "done" });
	};

	return {
		interrupted() {
			for (const name of entries()) if (name.endsWith(PARTIAL)) drop(name);
			for (const manifest of manifests()) if (manifest.state === "done" && deps.now() - Date.parse(manifest.at) >= KEEP_MS) drop(manifest.id);
			const manifest = pending();
			if (manifest?.state !== "restoring") return false;
			if (existsSync(join(manifest.store, STAGED))) return true;
			save({ ...manifest, state: "done" });
			return false;
		},

		async copy(old, engine) {
			const before = supportOf(engineOf(old));
			const next = supportOf(engine);
			// Only an update to an engine with another schema needs a copy; any other one does not even look at the store.
			if ((engine !== null && engine === engineOf(old)) || (next !== null && next === before)) return null;
			const id = new Date(deps.now()).toISOString().replaceAll(":", "").replace(".", "-");
			try {
				const store = deps.store();
				const schema = await take(store, id);
				// Nothing to raise, or a store the old engine cannot open anyway: a copy from an earlier attempt stays the one to put back.
				if ((next !== null && schema >= next) || (before !== null && schema > before)) {
					drop(`${id}${PARTIAL}`);
					return null;
				}
				const partial = pathOf(`${id}${PARTIAL}`);
				const settings = saveSettings(partial);
				const files = Object.fromEntries(storeFiles(partial).map((name) => [name, digest(join(partial, name))]));
				const manifest: Manifest = { id, at: new Date(deps.now()).toISOString(), store, schema, state: "ready", files, ...(settings === null ? {} : { settings }) };
				writeJson(join(partial, MANIFEST), manifest);
				moveFolder(partial, pathOf(id));
				for (const name of entries()) if (name !== id) drop(name);
				deps.log(`공유 저장소 사본을 만들었습니다: ${id} (스키마 ${schema}, 새 엔진 지원 ${next ?? "?"})`);
				return null;
			} catch (error) {
				drop(`${id}${PARTIAL}`);
				return say(COPY_FAILED, { reason: reasonOf(error) });
			}
		},

		checked() {
			const manifest = pending();
			const settings = manifest?.settings;
			if (manifest === null || settings === undefined || !existsSync(settings.path)) return;
			save({ ...manifest, settings: { ...settings, written: digest(settings.path) } });
		},

		promoted() {
			const manifest = pending();
			if (manifest !== null) save({ ...manifest, state: "done" });
		},

		async putBack(old, engine, restart) {
			const manifest = pending();
			if (manifest === null) return NOTHING;
			const failed = (reason: string, full = false): PutBack => {
				deps.log(`공유 저장소 사본을 되돌려 놓지 못했습니다: ${reason}`);
				return { note: say(NOT_RESTORED, { reason, folder: deps.shownPath(pathOf(manifest.id)) }), full };
			};
			const readable = Math.max(manifest.schema, supportOf(engineOf(old)) ?? 0);
			const raised = async () => {
				if (manifest.state === "restoring") return true;
				const live = await liveSchema(manifest.store);
				return live === null || live > readable;
			};
			// The refused engine first: one that is still ending could raise the store or rewrite the settings after they were read.
			if (engine !== null && engine !== engineOf(old) && !await deps.stop(engine)) return failed(say(ENGINE_LEFT));
			const settings = putSettingsBack(manifest);
			const told = (result: PutBack): PutBack => settings === null ? result : { ...result, note: result.note === null ? settings : `${result.note}. ${settings}` };
			if (!await raised()) {
				drop(manifest.id);
				return told(NOTHING);
			}
			// Asked while the old engine still works: when another program keeps the store, nothing of the running work is cut.
			const held = await waitFree(manifest.store, true);
			if (held !== null) return told(failed(held));

			const pinned = old.snapshot !== null && old.engine !== null;
			const full = restart && !pinned;
			let result: PutBack;
			try {
				const problem = await deps.stop(null) ? await waitFree(manifest.store, false) : say(ENGINE_LEFT);
				if (problem !== null) result = failed(problem, full);
				else {
					place(manifest);
					deps.log(`공유 저장소 사본을 되돌려 놓았습니다: ${manifest.id} (스키마 ${manifest.schema})`);
					result = { note: say(RESTORED, { at: manifest.at }), full };
				}
			} catch (error) {
				result = failed(reasonOf(error), full);
			}
			result = { ...result, bridgeStopped: true };
			// A bridge without its own package copy and engine would start from the new package and the new engine link here.
			const error = restart && pinned ? await deps.start(old) : null;
			return told(error === null ? result : { ...result, note: `${result.note}. ${say(START_FAILED, { error })}` });
		},
	};
}

function output(command: readonly string[]): { readonly code: number; readonly out: string; readonly err: string } | null {
	try {
		const result = Bun.spawnSync([...command], { stdout: "pipe", stderr: "pipe", windowsHide: true });
		return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString().trim() };
	} catch {
		return null;
	}
}

/** The pids that have one of `files` open, or null. lsof exits 1 when nobody has and also when it failed; only a failure prints why. */
export function openedBy(files: readonly string[], run: typeof output = output): number[] | null {
	if (files.length === 0) return [];
	const found = run(["lsof", "-w", "-t", "--", ...files]);
	if (found === null) return null;
	const pids = found.out.split("\n").filter((line) => /^\d+$/.test(line)).map(Number);
	return pids.length > 0 || (found.code === 1 && found.err === "") ? pids : null;
}

/** The processes in `ps -o pid=,command=` output that run from an engine folder below one of `roots`, or from `engine` only. */
export function engineProcesses(ps: string, roots: readonly string[], engine: string | null): number[] {
	return ps.split("\n").flatMap((line) => {
		const match = /^\s*(\d+)\s+(.+)$/.exec(line);
		if (match === null) return [];
		const words = match[2]!.split(/\s+/);
		const ours = roots.some((root) => words.some((word) => word.startsWith(`${engine === null ? root : join(root, engine)}/`) && word.includes("/node_modules/")));
		return ours ? [Number(match[1])] : [];
	});
}

/** `path` with ~ for the home folder. */
export function underHome(userHome: string, path: string, platform: string = process.platform): string {
	return insideFolder(userHome, path, platform) ? `~${path.slice(userHome.length)}` : path;
}

/**
 * Improvement 700: what ps, lsof and launchctl do on a Mac. The supervisor ends a bridge together with its engine, and an engine
 * counts as gone when its pipe no longer answers. A service is stopped and never removed: the full rollback starts it again.
 * Whatever cannot be told comes back as "not stopped" or null, so the store stays as it is.
 */
export function windowsEngines(launchd: LaunchdDeps, ctx: LaunchdContext, config: () => Readonly<Record<string, string>>, log: (line: string) => void,
	read: typeof openFiles = openFiles): Pick<EngineStoreDeps, "holders" | "stop" | "start"> {
	/** The bridges the supervisor of this home knows. None is started for this: it would start the services too. */
	const supervised = async () => {
		if (launchd.windows === undefined) throw new Error("windows_dependencies_missing");
		const win = await launchd.windows(ctx);
		const record = win.control();
		if (record === null || !win.alive(record.pid)) throw new Error("supervisor_not_running");
		const { services } = await win.request(record, { action: "status" }) as { readonly services: readonly ServiceStatus[] };
		return { win, record, bridges: RUNTIME_SLOTS.flatMap((slot) => services.filter(({ name }) => name === `bridge${slotSuffix(slot)}`).map(({ name, pid }) => ({ slot, name, pid }))) };
	};
	return {
		holders: async (files) => {
			if (files.length === 0) return [];
			try {
				const { bridges } = await supervised();
				const roots = new Set(bridges.flatMap(({ pid }) => pid === null ? [] : [pid]));
				const found = read(files);
				return found.holders.map((holder) => ({ ...holder, ours: descendsFrom(holder.pid, roots, found.parents) }));
			} catch (error) {
				log(`공유 저장소를 쓰는 프로그램을 확인하지 못했습니다: ${reasonOf(error)}`);
				return null;
			}
		},
		stop: async (engine) => {
			try {
				const slots = engine === null ? RUNTIME_SLOTS : (readRegistry(ctx.paths.slotsFile)?.slots ?? []).filter((record) => record.engine === engine).map(({ slot }) => slot);
				if (slots.length === 0) return true;
				const { win, record, bridges } = await supervised();
				await Promise.all(bridges.filter(({ slot }) => slots.includes(slot)).map(({ name }) => win.request(record, { action: "stop", name })));
				const agent = agentDir({ ...ctx.env, ...config() });
				const deadline = launchd.now() + STOP_WAIT_MS + KILL_WAIT_MS;
				for (;;) {
					const left = (await win.engines(agent)).filter((name) => slots.some((slot) => name === `engine (slot ${slot})`));
					if (left.length === 0) return true;
					if (launchd.now() >= deadline) {
						log(`엔진이 아직 응답합니다: ${left.join(", ")}`);
						return false;
					}
					await launchd.sleep(HOLD_POLL_MS);
				}
			} catch (error) {
				log(`엔진을 멈추지 못했습니다: ${reasonOf(error)}`);
				return false;
			}
		},
		start: async (record) => {
			try {
				// Loaded on Windows only, because src/supervisor/ imports src/cli/launchd.ts.
				return await (await import("../supervisor/commands.ts")).startSlot(launchd, ctx, record, config());
			} catch (error) {
				return reasonOf(error);
			}
		},
	};
}

export function systemEngineStore(launchd: LaunchdDeps, ctx: LaunchdContext, config: () => Readonly<Record<string, string>>, log: (line: string) => void,
	platform: string = process.platform): EngineStore {
	const { paths } = ctx;
	const running = (engine: string | null): number[] | null => {
		const ps = output(["ps", "-axww", "-o", "pid=,command="]);
		const roots = [...new Set([paths.omo, existsSync(paths.omo) ? realpathSync(paths.omo) : paths.omo])];
		return ps === null || ps.code !== 0 ? null : engineProcesses(ps.out, roots, engine);
	};
	const waitGone = async (engine: string | null, ms: number): Promise<number[] | null> => {
		const deadline = launchd.now() + ms;
		for (;;) {
			const left = running(engine);
			if (left === null || left.length === 0 || launchd.now() >= deadline) return left;
			await launchd.sleep(HOLD_POLL_MS);
		}
	};
	return engineStore({
		folder: join(updateDir(paths.home), COPY_FOLDER),
		shownPath: (path) => underHome(ctx.userHome, path, platform),
		settings: () => {
			const env = { ...ctx.env, ...config() };
			const dir = env.OMO_HOME?.trim() || join(ctx.userHome, ".omo");
			const file = ["omo.jsonc", "omo.json"].map((name) => join(dir, name)).find((path) => existsSync(path));
			return file === undefined ? null : realpathSync(file);
		},
		store: () => join(agentDir({ ...ctx.env, ...config() }), "gateway"),
		support: (engine) => {
			try {
				return supportedSchema(join(paths.omo, engine));
			} catch {
				return null;
			}
		},
		previousEngine: () => {
			try {
				return basename(readFileSync(join(updateDir(paths.home), PREV_ENGINE_FILE), "utf8").trim()) || null;
			} catch {
				return null;
			}
		},
		holders: (files) => {
			const pids = openedBy(files);
			const ours = running(null);
			if (pids === null || ours === null) return null;
			return pids.map((pid) => ({ pid, name: basename(launchd.command(pid)?.split(" ")[0] ?? "?"), ours: ours.includes(pid) }));
		},
		// Bug 52: the engine host is detached from the bridge, so stopping the launchd job alone can leave it with the store open.
		stop: async (engine) => {
			if (engine === null) {
				for (const label of RUNTIME_SLOTS.map((slot) => slotLabel(paths.launchdPrefix, slot))) {
					if (!agentState(launchd, ctx, label).loaded || registeredElsewhere(launchd, ctx, [label]) !== null) continue;
					launchd.launchctl(["bootout", `gui/${ctx.uid}/${label}`]);
				}
			}
			for (const pid of running(engine) ?? []) launchd.signal(pid, "SIGTERM");
			for (const pid of await waitGone(engine, STOP_WAIT_MS) ?? []) launchd.signal(pid, "SIGKILL");
			return (await waitGone(engine, KILL_WAIT_MS))?.length === 0;
		},
		start: async (record) => {
			const booted = await bootstrap(launchd, ctx, plistPath(ctx.userHome, slotLabel(paths.launchdPrefix, record.slot)));
			return booted.code === 0 ? null : booted.stderr.trim() || `launchctl ${booted.code}`;
		},
		...(isWindows(platform) ? windowsEngines(launchd, ctx, config, log) : {}),
		log,
		now: launchd.now,
		sleep: launchd.sleep,
	});
}
