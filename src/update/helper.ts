import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PREV_FILE, promotePending, restorePrev } from "../consent/consent.ts";
import { type Phase, PREV_ENGINE_FILE, type UpdateRequest, type UpdateResult, updateDir, writeState } from "./state.ts";
import type { RestartTarget, UntouchedFailure, UpdateStrategy } from "./strategy.ts";

/**
 * `zigmini _update-helper` (plan Todo 23), the one-shot launchd job the gateway starts. It runs outside the gateway
 * and the bridge, so it survives their restart. Order: keep the running package as prev-<from>.tgz (`bun pm pack`, no
 * npm) and the engine link → `bun add -g` the target → promote the pending consent (before the engine installer, which
 * checks consent) → `setup --engine-only` when the engine pin changed → strategy restart → wait for omo ready on the
 * new version. Any failure rolls back: stop, restore the DB backup, `bun add -g` the prev tarball, restore the engine
 * link and the consent, start, and wait for the old version's web.
 */

/** The same 600 s as `zigmini start` (bug 104): reconnect recovery can keep a correct new version from being ready for minutes. */
export const READY_WAIT_MS = 600_000;
export const STOP_WAIT_MS = 15_000;
export const LOST_RECORDS = "업데이트 전 백업 뒤에 생긴 기록(대화 등)은 없어졌을 수 있습니다.";
export const UPDATE_AGAIN = "옛 엔진이 공유 폴더 스키마를 읽지 못해 브리지가 멈췄습니다. 다시 업데이트하세요(새 엔진 필요).";

/** The installer's refusal code (src/engine/install.ts ENGINE_SCHEMA_INCOMPATIBLE) as printed by `setup --engine-only`. */
export const ENGINE_SCHEMA_REFUSAL = "engine_schema_incompatible";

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
	readonly run: (args: readonly string[], cwd: string, env: Readonly<Record<string, string>>) => Promise<CommandOutput>;
	readonly restart: (target: RestartTarget) => Promise<string | null>;
	readonly stop: (target: RestartTarget) => Promise<void>;
	readonly start: (target: RestartTarget) => Promise<string | null>;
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

export function engineLink(omoCurrent: string): string | null {
	try {
		return readlinkSync(omoCurrent);
	} catch {
		return null;
	}
}

/** Points omo/current at `target` with a temp link and a rename, so the link is never missing. */
export function setEngineLink(omoCurrent: string, target: string): void {
	const temp = join(omoCurrent, "..", `.current-${crypto.randomUUID()}`);
	try {
		symlinkSync(target, temp);
		renameSync(temp, omoCurrent);
	} finally {
		rmSync(temp, { force: true });
	}
}

/** The DB file as it was at the backup; the WAL and SHM of the newer run go, or SQLite would replay them. */
export function restoreDatabase(backup: string, dataDir: string): void {
	const db = join(dataDir, "gateway.sqlite");
	for (const suffix of ["-wal", "-shm"]) rmSync(`${db}${suffix}`, { force: true });
	copyFileSync(backup, db);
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
	const dir = updateDir(deps.home);
	mkdirSync(dir, { recursive: true });
	const logPath = join(dir, `update-${request.id}.log`);
	const log = (line: string) => appendFileSync(logPath, `${new Date(deps.now()).toISOString()} ${line}\n`);
	const phase = (name: Phase) => {
		log(`단계: ${name}`);
		writeState(deps.home, { id: request.id, from: request.from, to: request.to, phase: name, at: new Date(deps.now()).toISOString(), result: null });
	};
	const env = { BUN_INSTALL: deps.bunInstall };
	const bun = async (args: readonly string[], what: string) => {
		const out = await deps.run([deps.bunPath, ...args], dir, env);
		log(`$ bun ${args.join(" ")} -> ${out.code}`);
		if (out.code !== 0) throw new StepError(`${what} 실패: ${tail(out.stderr || out.stdout)}`);
	};
	const prevTgz = join(dir, `prev-${request.from}.tgz`);
	const finish = (result: Omit<UpdateResult, "from" | "to" | "logPath" | "finishedAt">): UpdateResult => {
		const done: UpdateResult = { ...result, from: request.from, to: request.to, logPath, finishedAt: new Date(deps.now()).toISOString() };
		log(`결과: ${JSON.stringify(done)}`);
		writeState(deps.home, { id: request.id, from: request.from, to: request.to, phase: "done", at: done.finishedAt, result: done });
		return done;
	};

	log(`업데이트 ${request.from} → ${request.to} (출처 ${request.source}, 요청 ${request.origin}, 전략 ${deps.strategy.name})`);
	try {
		phase("pack");
		rmSync(prevTgz, { force: true });
		await deps.run([deps.bunPath, "pm", "pack", "--filename", prevTgz, "--ignore-scripts", "--quiet"], deps.packageRoot, env)
			.then((out) => {
				log(`$ bun pm pack -> ${out.code}`);
				if (out.code !== 0 || !existsSync(prevTgz)) throw new StepError(`지금 버전 저장 실패: ${tail(out.stderr || out.stdout)}`);
			});
		writeFileSync(join(dir, PREV_ENGINE_FILE), `${engineLink(deps.omoCurrent) ?? ""}\n`);
	} catch (error) {
		return finish({ ok: false, rolledBack: false, omo: null, message: `업데이트를 시작하지 못했습니다(바뀐 것 없음): ${(error as Error).message}` });
	}

	let failure: string | null = null;
	try {
		phase("install");
		await bun(["add", "-g", request.source, ...(deps.registry === null ? [] : ["--registry", deps.registry])], "새 버전 설치");
		const installed = installedVersion(deps.packageRoot);
		if (installed !== request.to) throw new StepError(`설치된 버전이 ${installed ?? "알 수 없음"}입니다(기대 ${request.to})`);
		if (request.noticeChanged) {
			phase("consent");
			if (!promotePending(deps.home)) throw new StepError("새 권한 안내에 대한 동의 기록이 없습니다");
		}
		if (request.engineChanged) {
			phase("engine");
			try {
				await bun([join(deps.packageRoot, "src/cli/main.ts"), "setup", "--non-interactive", "--engine-only"], "새 엔진 설치");
			} catch (error) {
				// Findings 214-217: the installer refused before selecting the engine and nothing running was restarted.
				if (!(error instanceof StepError) || !error.message.includes(ENGINE_SCHEMA_REFUSAL)) throw error;
				log(`실패(실행 중인 것은 그대로): ${error.message}`);
				return await untouchedRollback(request, deps, { failure: { untouched: true, message: error.message }, prevTgz, log, phase, bun, finish });
			}
		}
		phase("restart");
		const restarted = await deps.strategy.run({ restart: deps.restart, log, request });
		if (typeof restarted === "object" && restarted !== null) {
			log(`실패(실행 중인 것은 그대로): ${restarted.message}`);
			return await untouchedRollback(request, deps, { failure: restarted, prevTgz, log, phase, bun, finish });
		}
		if (restarted !== null) throw new StepError(restarted);
		phase("health");
		const probe = await waitFor(deps, (p) => p?.omo === "ready" && p.version === request.to, deps.readyWaitMs ?? READY_WAIT_MS);
		if (probe?.omo !== "ready" || probe.version !== request.to) {
			throw new StepError(`새 버전이 ${(deps.readyWaitMs ?? READY_WAIT_MS) / 1000}초 안에 준비되지 않았습니다(health ${probe === null ? "응답 없음" : `omo=${probe.omo}, 버전 ${probe.version}`})`);
		}
		rmSync(join(deps.home, PREV_FILE), { force: true });
		const done = finish({ ok: true, rolledBack: false, omo: probe.omo, message: `${request.to}으로 업데이트했습니다` });
		await deps.strategy.settle?.().catch((error: unknown) => log(`업데이트 뒤 정리 실패: ${error instanceof Error ? error.message : String(error)}`));
		return done;
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
		log(`실패: ${failure}`);
	}
	return await rollback(request, deps, { failure, prevTgz, log, phase, bun, finish });
}

/** Improvement 77: nothing running was restarted, so only the package, the engine link and the consent go back. */
async function untouchedRollback(request: UpdateRequest, deps: HelperDeps, ctx: {
	readonly failure: UntouchedFailure;
	readonly prevTgz: string;
	readonly log: (line: string) => void;
	readonly phase: (name: Phase) => void;
	readonly bun: (args: readonly string[], what: string) => Promise<void>;
	readonly finish: (result: Omit<UpdateResult, "from" | "to" | "logPath" | "finishedAt">) => UpdateResult;
}): Promise<UpdateResult> {
	ctx.phase("rollback");
	const problems: string[] = [];
	const attempt = async (what: string, step: () => unknown) => {
		try {
			await step();
		} catch (error) {
			problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
			ctx.log(`되돌리기 ${what} 실패: ${problems.at(-1)}`);
		}
	};
	await attempt("이전 버전 설치", () => ctx.bun(["add", "-g", ctx.prevTgz], "이전 버전 설치"));
	await attempt("엔진 링크 복원", () => {
		const prev = readFileSync(join(updateDir(deps.home), PREV_ENGINE_FILE), "utf8").trim();
		if (prev !== "" && engineLink(deps.omoCurrent) !== prev) setEngineLink(deps.omoCurrent, prev);
	});
	await attempt("동의 복원", () => restorePrev(deps.home));
	const probe = await deps.probe();
	const message = [`업데이트에 실패했습니다: ${ctx.failure.message}.`,
		problems.length === 0 ? `실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고, 설치를 ${request.from}으로 되돌렸습니다.`
			: `되돌리기도 일부 실패했습니다: ${problems.join("; ")}. 로그를 확인하고 \`zigmini doctor\`를 실행하세요.`].join(" ");
	return ctx.finish({ ok: false, rolledBack: problems.length === 0, omo: probe?.omo ?? null, message });
}

async function rollback(request: UpdateRequest, deps: HelperDeps, ctx: {
	readonly failure: string;
	readonly prevTgz: string;
	readonly log: (line: string) => void;
	readonly phase: (name: Phase) => void;
	readonly bun: (args: readonly string[], what: string) => Promise<void>;
	readonly finish: (result: Omit<UpdateResult, "from" | "to" | "logPath" | "finishedAt">) => UpdateResult;
}): Promise<UpdateResult> {
	ctx.phase("rollback");
	const problems: string[] = [];
	const attempt = async (what: string, step: () => unknown) => {
		try {
			await step();
		} catch (error) {
			problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
			ctx.log(`되돌리기 ${what} 실패: ${problems.at(-1)}`);
		}
	};
	await attempt("정지", async () => {
		await deps.stop("gateway");
		await deps.stop("bridge");
		await waitFor(deps, (probe) => probe === null, STOP_WAIT_MS);
	});
	await attempt("DB 복원", () => restoreDatabase(request.backup, deps.dataDir));
	await attempt("이전 버전 설치", () => ctx.bun(["add", "-g", ctx.prevTgz], "이전 버전 설치"));
	await attempt("엔진 링크 복원", () => {
		const prev = readFileSync(join(updateDir(deps.home), PREV_ENGINE_FILE), "utf8").trim();
		if (prev !== "" && engineLink(deps.omoCurrent) !== prev) setEngineLink(deps.omoCurrent, prev);
	});
	await attempt("동의 복원", () => restorePrev(deps.home));
	await attempt("시작", async () => {
		for (const target of ["bridge", "gateway"] as const) {
			const error = await deps.start(target);
			if (error !== null) throw new Error(`${target}: ${error}`);
		}
	});
	const settled = (p: Probe | null) => p?.status === 200 && p.version === request.from && (p.omo === "ready" || p.omo === "schema_too_new");
	const probe = await waitFor(deps, settled, deps.readyWaitMs ?? READY_WAIT_MS);
	const back = probe?.status === 200 && probe.version === request.from;
	if (!back) problems.push(`이전 버전 ${request.from}의 웹이 응답하지 않습니다`);
	const omo = probe?.omo ?? null;
	const message = [`업데이트에 실패했습니다: ${ctx.failure}.`,
		problems.length === 0 ? `${request.from}으로 되돌렸습니다. ${LOST_RECORDS}` : `되돌리기도 일부 실패했습니다: ${problems.join("; ")}. 로그를 확인하고 \`zigmini doctor\`를 실행하세요.`,
		...(omo === "schema_too_new" ? [UPDATE_AGAIN] : [])].join(" ");
	return ctx.finish({ ok: false, rolledBack: problems.length === 0, omo, message });
}
