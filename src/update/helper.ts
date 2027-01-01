import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PREV_FILE, promotePending, restorePrev } from "../consent/consent.ts";
import { type Phase, PREV_ENGINE_FILE, readState, STALE_MS, type UpdateRequest, type UpdateResult, updateDir, writeState } from "./state.ts";
import { say, setServerLanguage, textIn, type Text } from "../server-text.ts";
import { readUiLanguage } from "../ui-language.ts";
import { lineDied } from "../engine/idle-line.ts";
import { HANDOFF_STRATEGY, type RestartTarget, type ServedFailure, type UntouchedFailure, type UpdateStrategy } from "./strategy.ts";
import { keepRecords, replaceDatabase } from "./keep-records.ts";
import { judgeInstallList, PROBLEM_TEXT, problemValues, readInstallList, registrySpec, repairInstallList } from "./install-list.ts";
import { readEngineLink, setEngineLink } from "../runtime/engine-link.ts";

/**
 * `zigmini _update-helper` (plan Todo 23), the one-shot launchd job the gateway starts. It runs outside the gateway
 * and the bridge, so it survives their restart. Order: load the files of every later step (bug 970) → check the global install list and
 * repair a tangled one (install-list.ts) → keep the running package as prev-<from>.tgz (`bun pm pack`, no npm) and the engine link →
 * `bun add -g` the target → promote the pending consent (before the engine installer, which checks consent) →
 * `setup --engine-only` when the engine pin changed → strategy restart → wait for omo ready on the new version → on Windows, the new
 * version's supervisor. The update has worked by then, so a supervisor that stays the old one is told in its result and fails nothing.
 * A failure before anything running was restarted (install, consent, engine, or an untouched strategy failure) only
 * reinstalls the previous package and restores the engine link and the consent. A later failure also stops, restores
 * the DB backup (not an old one, bug 706), starts and waits for the old version's web. Once the new gateway served conversations
 * (bug 704) no DB backup comes back: every record stays (keep-records.ts), and with `engineKept` the old engine goes on with its
 * running work, too. The previous package comes back from the registry when it was installed from there (`zigmini@<from>`), else
 * from the prev tarball; the install list is checked again after it.
 */

/** The same 600 s as `zigmini start` (bug 104): reconnect recovery can keep a correct new version from being ready for minutes. */
export const READY_WAIT_MS = 600_000;
export const STOP_WAIT_MS = 15_000;
export const LOST_RECORDS: Text = { en: "Records made after the pre-update backup (conversations and so on) may be lost.", ko: "업데이트 전 백업 뒤에 생긴 기록(대화 등)은 없어졌을 수 있습니다." };
export const KEPT_RECORDS: Text = { en: "The DB backup of this update was old, so it was not restored. Your conversations stay as they are.", ko: "이 업데이트의 DB 백업이 오래돼 되돌리지 않았습니다. 대화 기록은 그대로입니다." };
export const RECORDS_STAY: Text = { en: "Your conversations stay as they are.", ko: "대화 기록은 그대로입니다." };
export const ENGINE_KEPT: Text = { en: "Running work goes on with the old engine.", ko: "도는 작업은 옛 엔진에서 그대로 이어집니다." };
export const UPDATE_AGAIN: Text = { en: "The old engine could not read the shared folder schema, so the bridge stopped. Update again (a new engine is required).", ko: "옛 엔진이 공유 폴더 스키마를 읽지 못해 브리지가 멈췄습니다. 다시 업데이트하세요(새 엔진 필요)." };

const INSTALL_NEW: Text = { en: "Installing the new version", ko: "새 버전 설치" };
const INSTALL_ENGINE: Text = { en: "Installing the new engine", ko: "새 엔진 설치" };
const INSTALL_PREV: Text = { en: "Reinstalling the previous version", ko: "이전 버전 설치" };
const LIST_REPAIRED: Text = { en: "The install list was tangled ({problem}) and was repaired with `{command}`.", ko: "설치 목록이 꼬여 있어({problem}) `{command}`로 정리했습니다." };
const LIST_TANGLED: Text = {
	en: "The install list is tangled ({problem}) and could not be repaired ({detail}). When the Mac is online, run `zigmini doctor --fix`. If this version is a development build from a .tgz file, install that file again with `bun add -g <file>`.",
	ko: "설치 목록이 꼬여 있고({problem}) 정리하지 못했습니다({detail}). 맥이 인터넷에 연결된 때 `zigmini doctor --fix`를 실행하세요. 이 버전이 .tgz 파일로 설치한 개발판이면 `bun add -g <파일>`로 그 파일을 다시 설치하세요.",
	windows: {
		en: "The install list is tangled ({problem}) and could not be repaired ({detail}). When the PC is online, run `zigmini doctor --fix`. If this version is a development build from a .tgz file, install that file again with `bun add -g <file>`.",
		ko: "설치 목록이 꼬여 있고({problem}) 정리하지 못했습니다({detail}). PC가 인터넷에 연결된 때 `zigmini doctor --fix`를 실행하세요. 이 버전이 .tgz 파일로 설치한 개발판이면 `bun add -g <파일>`로 그 파일을 다시 설치하세요.",
	},
};
const STEP_FAILED: Text = { en: "{what} failed: {detail}", ko: "{what} 실패: {detail}" };
const LINE_DIED: Text = {
	en: "{what} stopped because the internet connection broke or brought nothing. Check the internet connection, then update again",
	ko: "{what} 중에 인터넷 연결이 끊기거나 멈췄습니다. 인터넷 연결을 확인한 뒤 다시 업데이트하세요",
};
const SAVE_FAILED: Text = { en: "Saving the current version failed: {detail}", ko: "지금 버전 저장 실패: {detail}" };
const LOAD_FAILED: Text = { en: "Could not read the files this update needs: {detail}", ko: "업데이트에 필요한 파일을 읽지 못했습니다: {detail}" };
const NOT_STARTED: Text = { en: "Could not start the update (nothing changed): {error}", ko: "업데이트를 시작하지 못했습니다(바뀐 것 없음): {error}" };
const WRONG_VERSION: Text = { en: "The installed version is {installed} (expected {expected})", ko: "설치된 버전이 {installed}입니다(기대 {expected})" };
const UNKNOWN: Text = { en: "unknown", ko: "알 수 없음" };
const NO_CONSENT: Text = { en: "There is no consent record for the new permission notice", ko: "새 권한 안내에 대한 동의 기록이 없습니다" };
const NOT_READY: Text = { en: "The new version was not ready within {seconds} seconds (health {detail})", ko: "새 버전이 {seconds}초 안에 준비되지 않았습니다(health {detail})" };
const NO_ANSWER: Text = { en: "no response", ko: "응답 없음" };
const HEALTH_DETAIL: Text = { en: "omo={omo}, version {version}", ko: "omo={omo}, 버전 {version}" };
const UPDATED: Text = { en: "Updated to {to}", ko: "{to} 버전으로 업데이트했습니다" };
const SUPERVISOR_OLD: Text = {
	en: "The program that keeps zigmini running could not be changed to the new version. Run `zigmini doctor` to see what to do. Reason: {detail}",
	ko: "zigmini를 켜 두는 프로그램은 새 버전으로 바꾸지 못했습니다. `zigmini doctor`를 실행하면 할 일을 알려 줍니다. 까닭: {detail}",
};
const UPDATE_FAILED: Text = { en: "Update failed: {failure}.", ko: "업데이트에 실패했습니다: {failure}." };
const BRIDGE_STOPPED: Text = {
	en: "The running gateway was not restarted. The bridge was stopped to put the engine's store back, and the installation was rolled back to {from}.",
	ko: "실행 중인 게이트웨이는 다시 시작하지 않았습니다. 엔진의 저장소를 되돌리려고 브리지를 멈췄고, 설치를 {from} 버전으로 되돌렸습니다.",
};
const NOT_RESTARTED: Text = { en: "The running gateway and bridge were not restarted, and the installation was rolled back to {from}.", ko: "실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고, 설치를 {from} 버전으로 되돌렸습니다." };
const ROLLED_BACK: Text = { en: "Rolled back to {from}. {lost}", ko: "{from} 버전으로 되돌렸습니다. {lost}" };
const ROLLBACK_PARTLY_FAILED: Text = { en: "Rollback also partly failed: {problems}. Check the log and run `zigmini doctor`.", ko: "되돌리기도 일부 실패했습니다: {problems}. 로그를 확인하고 `zigmini doctor`를 실행하세요." };
const OLD_WEB_DOWN: Text = { en: "The web of the previous version {from} does not respond", ko: "이전 버전 {from}의 웹이 응답하지 않습니다" };
const STEP_STOP: Text = { en: "Stop", ko: "정지" };
const STEP_RESTORE_DB: Text = { en: "Restore the DB", ko: "DB 복원" };
const STEP_KEEP_RECORDS: Text = { en: "Keep the records", ko: "기록 유지" };
const STEP_RESTORE_LINK: Text = { en: "Restore the engine link", ko: "엔진 링크 복원" };
const STEP_RESTORE_CONSENT: Text = { en: "Restore the consent", ko: "동의 복원" };
const STEP_START: Text = { en: "Start", ko: "시작" };

/**
 * The helper and the handoff command are separate processes from the gateway, so their texts follow the language saved
 * in the install home: the file is read each time a text is made, like the gateway's own source.
 */
export function followHomeLanguage(home: string): void {
	setServerLanguage(() => readUiLanguage(home));
}

export interface CommandOutput { readonly code: number; readonly stdout: string; readonly stderr: string }

export interface Probe { readonly status: number; readonly omo: string | null; readonly version: string | null }

export interface HelperDeps {
	readonly home: string;
	readonly packageRoot: string;
	readonly bunPath: string;
	/** BUN_INSTALL of the global install this package lives in, so a test install never writes the user's ~/.bun. */
	readonly bunInstall: string;
	readonly registry: string | null;
	readonly dataDir: string;
	readonly omoCurrent: string;
	/** Loads every file the steps below load late: after the install, the files on disk are another version's than the code in memory. */
	readonly prepare: () => Promise<void>;
	readonly run: (args: readonly string[], cwd: string, env: Readonly<Record<string, string>>) => Promise<CommandOutput>;
	readonly restart: (target: RestartTarget) => Promise<string | null>;
	readonly stop: (target: RestartTarget) => Promise<void>;
	readonly start: (target: RestartTarget) => Promise<string | null>;
	/** Puts the new version's supervisor in place; an error text, or null when it is there or the system has none. */
	readonly renewSupervisor: () => Promise<string | null>;
	readonly probe: () => Promise<Probe | null>;
	readonly strategy: UpdateStrategy;
	readonly sleep: (ms: number) => Promise<void>;
	readonly now: () => number;
	readonly readyWaitMs?: number;
}

class StepError extends Error {}

function tail(text: string): string {
	return text.trim().split("\n").slice(-5).join(" | ");
}

export function installedVersion(packageRoot: string): string | null {
	try {
		const pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { version?: unknown };
		return typeof pkg.version === "string" ? pkg.version : null;
	} catch {
		return null;
	}
}

// The engine link lives in src/runtime/engine-link.ts (a junction on Windows); the update-helper guards read it by this name.
export { readEngineLink as engineLink } from "../runtime/engine-link.ts";

/** The DB file as it was at the backup. */
export function restoreDatabase(backup: string, dataDir: string): void {
	const db = join(dataDir, "gateway.sqlite");
	copyFileSync(backup, `${db}.restored`);
	replaceDatabase(`${db}.restored`, db);
}

export async function waitFor(deps: HelperDeps, ok: (probe: Probe | null) => boolean, ms: number): Promise<Probe | null> {
	const deadline = deps.now() + ms;
	for (;;) {
		const probe = await deps.probe();
		if (ok(probe)) return probe;
		if (deps.now() >= deadline) return probe;
		await deps.sleep(1000);
	}
}

export async function runHelper(request: UpdateRequest, deps: HelperDeps): Promise<UpdateResult> {
	followHomeLanguage(deps.home);
	const dir = updateDir(deps.home);
	mkdirSync(dir, { recursive: true });
	// Bug 706: a request without a result runs again at a later login. The gateway went on writing since the backup, so putting
	// it back would remove those conversations: only the run that the request itself started may do that.
	const last = readState(deps.home);
	const oldBackup = (last?.id === request.id && last.phase !== "queued") || deps.now() - Date.parse(request.requestedAt) >= STALE_MS;
	const logPath = join(dir, `update-${request.id}.log`);
	const log = (line: string) => appendFileSync(logPath, `${new Date(deps.now()).toISOString()} ${line}\n`);
	const record = (name: Phase) => writeState(deps.home, { id: request.id, from: request.from, to: request.to, phase: name, at: new Date(deps.now()).toISOString(), result: null });
	const phase = (name: Phase) => {
		log(`단계: ${name}`);
		record(name);
	};
	const env = { BUN_INSTALL: deps.bunInstall };
	const bun = async (args: readonly string[], what: Text) => {
		const out = await deps.run([deps.bunPath, ...args], dir, env);
		log(`$ bun ${args.join(" ")} -> ${out.code}`);
		if (out.code === 0) return;
		const output = out.stderr || out.stdout;
		log(output.trim());
		throw new StepError(lineDied(output) ? say(LINE_DIED, { what: say(what) }) : say(STEP_FAILED, { what: say(what), detail: tail(output) }));
	};
	const prevTgz = join(dir, `prev-${request.from}.tgz`);
	const registryArgs = deps.registry === null ? [] : ["--registry", deps.registry];
	const notes: string[] = [];
	const finish = (result: Omit<UpdateResult, "from" | "to" | "logPath" | "finishedAt">): UpdateResult => {
		const message = notes.length === 0 ? result.message : [/[.!?]$/.test(result.message) ? result.message : `${result.message}.`, ...notes].join(" ");
		const done: UpdateResult = { ...result, message, from: request.from, to: request.to, logPath,
			finishedAt: new Date(deps.now()).toISOString() };
		log(`결과: ${JSON.stringify(done)}`);
		writeState(deps.home, { id: request.id, from: request.from, to: request.to, phase: "done", at: done.finishedAt, result: done });
		return done;
	};
	/** Repairs a tangled global install list; the check goes to the log, a repair or a failed one also to the result message. */
	const checkInstallList = async (when: string) => {
		const list = readInstallList(deps.packageRoot);
		if (list === null) {
			log(`설치 목록(${when}): 전역 bun 설치 목록이 없어 확인하지 않음`);
			return null;
		}
		const judged = judgeInstallList(list);
		log(`설치 목록(${when}): ${judged.state}, 의존 ${list.spec}, bun.lock 줄 ${list.lockLines}, 설치 ${list.installed ?? "?"}`);
		if (judged.state !== "tangled") return list;
		const problem = say(PROBLEM_TEXT[judged.problem], problemValues(list));
		const repair = await repairInstallList(deps.packageRoot, list, { bunPath: deps.bunPath, bunInstall: deps.bunInstall, registry: deps.registry, run: deps.run });
		log(`$ ${repair.command} -> ${repair.code}${repair.fixed ? "" : ` (정리 안 됨: ${repair.detail})`}`);
		notes.push(repair.fixed ? say(LIST_REPAIRED, { problem, command: repair.command }) : say(LIST_TANGLED, { problem, detail: repair.detail }));
		return repair.after;
	};

	log(`업데이트 ${request.from} → ${request.to} (출처 ${request.source}, 요청 ${request.origin}, 전략 ${deps.strategy.name})`);
	let fromRegistry = false;
	try {
		phase("pack");
		// Before the install list too, whose repair installs a package.
		await deps.prepare().catch((error: unknown) => { throw new StepError(say(LOAD_FAILED, { detail: error instanceof Error ? error.message : String(error) })); });
		const before = await checkInstallList("업데이트 전");
		fromRegistry = before !== null && registrySpec(before.spec);
		rmSync(prevTgz, { force: true });
		await deps.run([deps.bunPath, "pm", "pack", "--filename", prevTgz, "--ignore-scripts", "--quiet"], deps.packageRoot, env)
			.then((out) => {
				log(`$ bun pm pack -> ${out.code}`);
				if (out.code !== 0 || !existsSync(prevTgz)) throw new StepError(say(SAVE_FAILED, { detail: tail(out.stderr || out.stdout) }));
			});
		writeFileSync(join(dir, PREV_ENGINE_FILE), `${readEngineLink(deps.omoCurrent) ?? ""}\n`);
	} catch (error) {
		return finish({ ok: false, rolledBack: false, omo: null, message: say(NOT_STARTED, { error: (error as Error).message }) });
	}

	/**
	 * Bug 513: `bun add -g <prev.tgz>` after a registry install leaves the tangled list (install-list.ts), so a package
	 * that came from the registry comes back from it; the tarball stays the fallback (offline, a development build).
	 * On a dead line both come back at once: Bun takes an exact version that it has in its cache without asking the registry.
	 */
	const reinstall = async () => {
		if (fromRegistry) {
			try {
				await bun(["add", "-g", `zigmini@${request.from}`, ...registryArgs], INSTALL_PREV);
				if (installedVersion(deps.packageRoot) === request.from) return;
			} catch (error) {
				log(`레지스트리에서 이전 버전을 다시 설치하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		await bun(["add", "-g", prevTgz], INSTALL_PREV);
		const installed = installedVersion(deps.packageRoot);
		if (installed !== request.from) throw new StepError(say(WRONG_VERSION, { installed: installed ?? say(UNKNOWN), expected: request.from }));
	};
	const steps: RollbackSteps = { log, phase, reinstall, checkInstallList, finish };

	try {
		phase("install");
		await bun(["add", "-g", request.source, ...registryArgs], INSTALL_NEW);
		const installed = installedVersion(deps.packageRoot);
		if (installed !== request.to) throw new StepError(say(WRONG_VERSION, { installed: installed ?? say(UNKNOWN), expected: request.to }));
		if (request.noticeChanged) {
			phase("consent");
			if (!promotePending(deps.home)) throw new StepError(say(NO_CONSENT));
		}
		if (request.engineChanged) {
			phase("engine");
			await bun([join(deps.packageRoot, "src/cli/main.ts"), "setup", "--non-interactive", "--engine-only"], INSTALL_ENGINE);
		}
	} catch (error) {
		// Bug 513: nothing running was restarted yet (the engine installer only switches omo/current), so no stop or DB restore.
		const message = error instanceof Error ? error.message : String(error);
		log(`실패(실행 중인 것은 그대로): ${message}`);
		return await untouchedRollback(request, deps, { failure: { untouched: true, message }, ...steps });
	}
	let failure: string;
	let served = false;
	try {
		phase("restart");
		const restarted = await deps.strategy.run({ restart: deps.restart, log, alive: () => record("restart"), request });
		if (typeof restarted === "object" && restarted !== null && "served" in restarted) {
			log(`실패(새 게이트웨이가 돈 뒤${restarted.engineKept ? ", 옛 엔진은 그대로" : ""}): ${restarted.message}`);
			return await rollback(request, deps, { failure: restarted, oldBackup, ...steps });
		}
		if (typeof restarted === "object" && restarted !== null) {
			log(`실패(실행 중인 것은 그대로): ${restarted.message}`);
			return await untouchedRollback(request, deps, { failure: restarted, ...steps });
		}
		if (restarted !== null) throw new StepError(restarted);
		// The handoff succeeds only after the new gateway answered and took the sessions.
		served = deps.strategy.name === HANDOFF_STRATEGY;
		phase("health");
		const probe = await waitFor(deps, (p) => p?.omo === "ready" && p.version === request.to, deps.readyWaitMs ?? READY_WAIT_MS);
		if (probe?.omo !== "ready" || probe.version !== request.to) {
			throw new StepError(say(NOT_READY, { seconds: (deps.readyWaitMs ?? READY_WAIT_MS) / 1000,
				detail: probe === null ? say(NO_ANSWER) : say(HEALTH_DETAIL, { omo: String(probe.omo), version: String(probe.version) }) }));
		}
		rmSync(join(deps.home, PREV_FILE), { force: true });
		const updated = { ok: true, rolledBack: false, omo: probe.omo, message: say(UPDATED, { to: request.to }) };
		const done = finish(updated);
		await deps.strategy.settle?.().catch((error: unknown) => log(`업데이트 뒤 정리 실패: ${error instanceof Error ? error.message : String(error)}`));
		// Last, because on Windows this job runs under the supervisor that is replaced; the new one takes the job over with the services.
		const supervisorError = await deps.renewSupervisor().catch((error: unknown) => error instanceof Error ? error.message : String(error));
		if (supervisorError === null) return done;
		notes.push(say(SUPERVISOR_OLD, { detail: supervisorError }));
		return finish({ ...updated, supervisorError });
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
		log(`실패: ${failure}`);
	}
	return await rollback(request, deps, { failure: { served, engineKept: false, message: failure }, oldBackup, ...steps });
}

interface RollbackSteps {
	readonly log: (line: string) => void;
	readonly phase: (name: Phase) => void;
	readonly reinstall: () => Promise<void>;
	readonly checkInstallList: (when: string) => Promise<unknown>;
	readonly finish: (result: Omit<UpdateResult, "from" | "to" | "logPath" | "finishedAt">) => UpdateResult;
}

function rollbackAttempt(ctx: RollbackSteps, problems: string[]) {
	return async (what: Text, step: () => unknown) => {
		try {
			await step();
		} catch (error) {
			problems.push(`${say(what)}: ${error instanceof Error ? error.message : String(error)}`);
			ctx.log(`되돌리기 ${textIn("ko", what)} 실패: ${problems.at(-1)}`);
		}
	};
}

function restoreEngineLink(deps: HelperDeps): void {
	const prev = readFileSync(join(updateDir(deps.home), PREV_ENGINE_FILE), "utf8").trim();
	if (prev !== "" && readEngineLink(deps.omoCurrent) !== prev) setEngineLink(deps.omoCurrent, prev);
}

/** Improvement 77: the running gateway was not restarted, so only the package, the engine link and the consent go back. */
async function untouchedRollback(request: UpdateRequest, deps: HelperDeps, ctx: RollbackSteps & { readonly failure: UntouchedFailure }): Promise<UpdateResult> {
	ctx.phase("rollback");
	const problems: string[] = [];
	const attempt = rollbackAttempt(ctx, problems);
	await attempt(INSTALL_PREV, ctx.reinstall);
	await ctx.checkInstallList("되돌린 뒤");
	await attempt(STEP_RESTORE_LINK, () => restoreEngineLink(deps));
	await attempt(STEP_RESTORE_CONSENT, () => restorePrev(deps.home));
	const probe = await deps.probe();
	const message = [say(UPDATE_FAILED, { failure: ctx.failure.message }),
		problems.length === 0 ? say(ctx.failure.bridgeStopped === true ? BRIDGE_STOPPED : NOT_RESTARTED, { from: request.from })
			: say(ROLLBACK_PARTLY_FAILED, { problems: problems.join("; ") })].join(" ");
	return ctx.finish({ ok: false, rolledBack: problems.length === 0, omo: probe?.omo ?? null, message });
}

async function rollback(request: UpdateRequest, deps: HelperDeps, ctx: RollbackSteps & {
	readonly failure: Omit<ServedFailure, "served"> & { readonly served: boolean }; readonly oldBackup: boolean;
}): Promise<UpdateResult> {
	const { served, engineKept } = ctx.failure;
	ctx.phase("rollback");
	const problems: string[] = [];
	const attempt = rollbackAttempt(ctx, problems);
	await attempt(STEP_STOP, async () => {
		await deps.stop("gateway");
		if (!engineKept) await deps.stop("bridge");
		await waitFor(deps, (probe) => probe === null, STOP_WAIT_MS);
	});
	// Bug 704: main's check alone can take many minutes, so the conversations of that time must stay. A backup that cannot take them
	// is not put back: the old version then starts on the live DB, and the result says what failed.
	if (served) await attempt(STEP_KEEP_RECORDS, () => ctx.log(`DB: ${keepRecords(request.backup, join(deps.dataDir, "gateway.sqlite"))}`));
	else if (ctx.oldBackup) ctx.log(`DB는 되돌리지 않음: 이 요청의 백업(${request.requestedAt})이 오래됨`);
	else await attempt(STEP_RESTORE_DB, () => restoreDatabase(request.backup, deps.dataDir));
	await attempt(INSTALL_PREV, ctx.reinstall);
	await ctx.checkInstallList("되돌린 뒤");
	await attempt(STEP_RESTORE_LINK, () => restoreEngineLink(deps));
	await attempt(STEP_RESTORE_CONSENT, () => restorePrev(deps.home));
	await attempt(STEP_START, async () => {
		for (const target of engineKept ? ["gateway"] as const : ["bridge", "gateway"] as const) {
			const error = await deps.start(target);
			if (error !== null) throw new Error(`${target}: ${error}`);
		}
	});
	const settled = (p: Probe | null) => p?.status === 200 && p.version === request.from && (p.omo === "ready" || p.omo === "schema_too_new");
	const probe = await waitFor(deps, settled, deps.readyWaitMs ?? READY_WAIT_MS);
	const back = probe?.status === 200 && probe.version === request.from;
	if (!back) problems.push(say(OLD_WEB_DOWN, { from: request.from }));
	const omo = probe?.omo ?? null;
	const message = [say(UPDATE_FAILED, { failure: ctx.failure.message }), ...(engineKept ? [say(ENGINE_KEPT)] : []),
		problems.length === 0 ? say(ROLLED_BACK, { from: request.from, lost: say(served ? RECORDS_STAY : ctx.oldBackup ? KEPT_RECORDS : LOST_RECORDS) }) : say(ROLLBACK_PARTLY_FAILED, { problems: problems.join("; ") }),
		...(omo === "schema_too_new" ? [say(UPDATE_AGAIN)] : [])].join(" ");
	return ctx.finish({ ok: false, rolledBack: problems.length === 0, omo, message });
}
