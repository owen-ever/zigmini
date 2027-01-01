import { join } from "node:path";
import { CONSENT_QUESTION, CONSENT_WORD, EXIT_DECLINED } from "../consent/consent.ts";
import { agentLabel, bootstrap, bunInstallRoot, gatewayPort, HEALTH_REQUEST_MS, type LaunchdContext, type LaunchdDeps, plistPath, registeredElsewhere } from "../cli/launchd.ts";
import { localRequest } from "../local-request.ts";
import { UPDATE_STATUS_PATH } from "./check.ts";
import { type CommandOutput, type HelperDeps, type Probe, runHelper } from "./helper.ts";
import { PHASE_LABELS, parseRequest, parseState, readJson, readState, REQUEST_FILE, UPDATE_CONSENT_PATH, UPDATE_PATH, UPDATE_STATE_PATH, type UpdateState, updateDir } from "./state.ts";
import { BUN_IDLE } from "../engine/idle-line.ts";
import { isWindows } from "../runtime/platform.ts";
import { activeRecord, readRegistry } from "../runtime/slots.ts";
import { slotLabel } from "../cli/launchd.ts";
import { chooseStrategy, externalHandoff, HANDOFF_COMMAND, type HandoffProcess, type RestartTarget } from "./strategy.ts";

export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const WATCH_LIMIT_MS = 15 * 60_000;

export interface UpdateCliDeps {
	readonly webPort: number;
	readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
	readonly prompt: (question: string) => Promise<string | null>;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	readonly sleep: (ms: number) => Promise<void>;
	readonly now: () => number;
}

export interface UpdateArgs { readonly version: string; readonly force: boolean }

export function parseUpdateArgs(argv: readonly string[]): UpdateArgs | string {
	let version: string | null = null;
	let force = false;
	for (const arg of argv) {
		if (arg === "--force") force = true;
		else if (arg.startsWith("-")) return `알 수 없는 옵션: ${arg}`;
		else if (version === null) version = arg;
		else return `버전은 하나만 줍니다: ${arg}`;
	}
	return { version: version ?? "latest", force };
}

/** Without Bun's own limit of six minutes: the gateway answers once it has the whole package of the new version, and a slow line needs longer. */
async function post(deps: UpdateCliDeps, path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> } | null> {
	try {
		const res = await localRequest(`http://127.0.0.1:${deps.webPort}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeout: false } as BunFetchRequestInit, deps.fetch);
		return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
	} catch {
		return null;
	}
}

async function readRemoteState(deps: UpdateCliDeps): Promise<UpdateState | null> {
	try {
		const res = await deps.fetch(`http://127.0.0.1:${deps.webPort}${UPDATE_STATE_PATH}`, { signal: AbortSignal.timeout(3000) });
		return res.ok ? parseState(await res.json()) : null;
	} catch {
		return null;
	}
}

/** Follows state.json through the gateway (which the helper restarts, so failed reads are expected) until the result. */
export async function watchUpdate(id: string, deps: UpdateCliDeps): Promise<number> {
	const deadline = deps.now() + WATCH_LIMIT_MS;
	let shown: string | null = null;
	while (deps.now() < deadline) {
		const state = await readRemoteState(deps);
		if (state?.id === id) {
			if (state.result !== null) {
				const r = state.result;
				(r.ok ? deps.out : deps.err)(`${r.message}\n결과: ok=${r.ok} rolledBack=${r.rolledBack} ${r.from} → ${r.to}\n로그: ${r.logPath}\n`);
				return r.ok ? 0 : EXIT_FAILED;
			}
			if (shown !== state.phase) {
				shown = state.phase;
				deps.out(`- ${PHASE_LABELS[state.phase]}\n`);
			}
		}
		await deps.sleep(1000);
	}
	deps.err(`${WATCH_LIMIT_MS / 60_000}분 안에 결과가 없습니다. \`zigmini status\`와 ~/.zigmini/update/ 로그를 확인하세요.\n`);
	return EXIT_FAILED;
}

/** `zigmini update [version] [--force]`: the same pre-checks as the web button, answered in the terminal. */
export async function updateCommand(argv: readonly string[], deps: UpdateCliDeps): Promise<number> {
	const args = parseUpdateArgs(argv);
	if (typeof args === "string") {
		deps.err(`${args}\n사용법: zigmini update [버전] [--force]\n`);
		return EXIT_USAGE;
	}
	let confirmSchema = false;
	for (;;) {
		const answer = await post(deps, UPDATE_PATH, { version: args.version, force: args.force, confirmSchema, origin: "cli" });
		if (answer === null) {
			deps.err(`게이트웨이(http://127.0.0.1:${deps.webPort})가 응답하지 않습니다. \`zigmini start\` 뒤에 다시 하세요.\n`);
			return EXIT_FAILED;
		}
		const body = answer.body;
		if (answer.status === 202 && typeof body.id === "string") {
			deps.out(`업데이트 시작: ${String(body.from)} → ${String(body.to)}\n`);
			return await watchUpdate(body.id, deps);
		}
		const message = typeof body.message === "string" ? body.message : `HTTP ${answer.status}`;
		const notice = body.code === "consent_required" ? body.notice as { version: number; text: string } : null;
		const license = body.code === "license_required" ? body.license as { sha256: string; text: string } : null;
		if (notice !== null || license !== null) {
			deps.out(notice !== null ? `\n${notice.text}\n\n` : `\n${license!.text}\n${message}\n\n`);
			const reply = await deps.prompt(CONSENT_QUESTION);
			if (reply === null || reply.normalize("NFC") !== CONSENT_WORD) {
				deps.err("동의하지 않아 업데이트하지 않았습니다.\n");
				return EXIT_DECLINED;
			}
			const accepted = await post(deps, UPDATE_CONSENT_PATH, { version: args.version, ...(notice !== null ? { noticeVersion: notice.version } : { licenseSha256: license!.sha256 }), answer: reply });
			if (accepted?.status !== 200) {
				deps.err(`동의를 기록하지 못했습니다: ${String(accepted?.body.message ?? "게이트웨이 응답 없음")}\n`);
				return EXIT_FAILED;
			}
			continue;
		}
		if (body.code === "schema_confirm" && !confirmSchema) {
			deps.out(`${(body.lines as string[]).join("\n")}\n`);
			const reply = await deps.prompt("계속하려면 y를 입력하세요: ");
			if (reply?.trim().toLowerCase() !== "y") {
				deps.err("업데이트하지 않았습니다.\n");
				return EXIT_FAILED;
			}
			confirmSchema = true;
			continue;
		}
		if (body.code === "pending_questions") {
			const titles = Array.isArray(body.titles) ? body.titles.filter((title): title is string => typeof title === "string") : [];
			deps.err(`${message}\n${titles.map((title) => `- ${title}\n`).join("")}`);
			return EXIT_FAILED;
		}
		deps.err(`${message}${body.code === "busy" ? " (그래도 하려면 --force)" : ""}\n`);
		return EXIT_FAILED;
	}
}

/** One health and update-status read; a busy gateway can take 5-15 s to answer (bug 104), so each request may take HEALTH_REQUEST_MS. */
export async function probe(webPort: number): Promise<Probe | null> {
	try {
		const health = await fetch(`http://127.0.0.1:${webPort}/api/health`, { signal: AbortSignal.timeout(HEALTH_REQUEST_MS) });
		const body = await health.json().catch(() => ({})) as { omo?: unknown };
		const status = await fetch(`http://127.0.0.1:${webPort}${UPDATE_STATUS_PATH}`, { signal: AbortSignal.timeout(HEALTH_REQUEST_MS) })
			.then((res) => res.json() as Promise<{ current?: unknown }>).catch(() => null);
		return { status: health.status, omo: typeof body.omo === "string" ? body.omo : null, version: typeof status?.current === "string" ? status.current : null };
	} catch {
		return null;
	}
}

/** The commands of an update and the repair of `zigmini doctor --fix`. They load packages: no limit in all, but one for a line that brings nothing. */
export async function runCommand(args: readonly string[], cwd: string, env: Readonly<Record<string, string>>): Promise<CommandOutput> {
	const child = Bun.spawn([...args], { cwd, env: { ...process.env, ...BUN_IDLE, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return { code: await child.exited, stdout, stderr };
}

/** Runs the installed (new) package's handoff command; its stdout is read to the end so later writes never hit a closed pipe. */
export function spawnHandoff(ctx: LaunchdContext): (requestId: string) => HandoffProcess {
	return (requestId) => {
		const child = Bun.spawn([ctx.bunPath, join(ctx.packageRoot, "src/cli/main.ts"), HANDOFF_COMMAND, requestId], {
			cwd: ctx.paths.home, env: { ...process.env }, stdin: "ignore", stdout: "pipe", stderr: "inherit", windowsHide: true,
		});
		const queue: string[] = [];
		const waiter: { wake: (() => void) | null } = { wake: null };
		let ended = false;
		void (async () => {
			const decoder = new TextDecoder();
			let buffer = "";
			for await (const chunk of child.stdout) {
				buffer += decoder.decode(chunk, { stream: true });
				for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
					queue.push(buffer.slice(0, at));
					buffer = buffer.slice(at + 1);
				}
				waiter.wake?.();
			}
			if (buffer !== "") queue.push(buffer);
			ended = true;
			waiter.wake?.();
		})();
		const lines: AsyncIterable<string> = {
			async *[Symbol.asyncIterator]() {
				for (;;) {
					const line = queue.shift();
					if (line !== undefined) {
						yield line;
						continue;
					}
					if (ended) return;
					await new Promise<void>((resolve) => { waiter.wake = resolve; });
					waiter.wake = null;
				}
			},
		};
		return { lines, exited: child.exited };
	};
}

/**
 * Improvement 700: the same three steps through the Windows supervisor. A stop that failed is an error there: the DB file cannot be put back while the gateway holds it.
 * Bug 970: `prepare` has loaded commands.ts, and with it all it needs, so these steps and the probe's gatewayPort stay on this version's files.
 */
function windowsServices(launchd: LaunchdDeps, ctx: LaunchdContext): Pick<HelperDeps, "prepare" | "restart" | "stop" | "start" | "renewSupervisor"> {
	const commands = () => import("../supervisor/commands.ts");
	const restart = async (target: RestartTarget) => await (await commands()).restartService(launchd, ctx, target);
	return {
		prepare: async () => { await commands(); },
		restart,
		start: restart,
		stop: async (target) => {
			const error = await (await commands()).stopService(launchd, ctx, target);
			if (error !== null) throw new Error(error);
		},
		renewSupervisor: async () => await (await commands()).renewSupervisor(launchd, ctx),
	};
}

export function systemHelperDeps(launchd: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): HelperDeps {
	// Improvement 77: after a generation handoff the running bridge may be slot b's agent.
	const label = (target: RestartTarget) => {
		if (target === "gateway") return agentLabel(ctx.paths.launchdPrefix, target);
		let registry = null;
		try {
			registry = readRegistry(ctx.paths.slotsFile);
		} catch {
			registry = null;
		}
		return slotLabel(ctx.paths.launchdPrefix, registry === null ? "a" : activeRecord(registry).slot);
	};
	const domain = `gui/${ctx.uid}`;
	return {
		home: ctx.paths.home,
		packageRoot: ctx.packageRoot,
		bunPath: ctx.bunPath,
		bunInstall: bunInstallRoot(ctx.packageRoot, ctx.bunPath, ctx.env),
		registry: ctx.env.ZIGMINI_REGISTRY_URL || null,
		dataDir: ctx.paths.data,
		omoCurrent: ctx.paths.omoCurrent,
		// On a Mac no step loads a file late, and launchd is no part of the package.
		prepare: async () => {},
		renewSupervisor: async () => null,
		run: runCommand,
		restart: async (target) => {
			const elsewhere = registeredElsewhere(launchd, ctx, [label(target)]);
			if (elsewhere !== null) return elsewhere;
			const kicked = launchd.launchctl(["kickstart", "-k", `${domain}/${label(target)}`]);
			if (kicked.code === 0) return null;
			const booted = await bootstrap(launchd, ctx, plistPath(ctx.userHome, label(target)));
			return booted.code === 0 ? null : booted.stderr.trim() || `launchctl 종료 코드 ${booted.code}`;
		},
		stop: async (target) => {
			if (registeredElsewhere(launchd, ctx, [label(target)]) === null) launchd.launchctl(["bootout", `${domain}/${label(target)}`]);
		},
		start: async (target) => {
			const booted = await bootstrap(launchd, ctx, plistPath(ctx.userHome, label(target)));
			return booted.code === 0 ? null : booted.stderr.trim() || `launchctl 종료 코드 ${booted.code}`;
		},
		...(isWindows(platform) ? windowsServices(launchd, ctx) : {}),
		// Bug 841: the handoff can move the gateway to an edited port, and a rollback moves it back.
		probe: async () => await probe(await gatewayPort(launchd, ctx, platform)),
		strategy: chooseStrategy(ctx.packageRoot, () => externalHandoff(spawnHandoff(ctx))),
		sleep: (ms) => Bun.sleep(ms),
		now: () => Date.now(),
	};
}

/**
 * `zigmini _update-helper`: the launchd job's entry. Reads request.json and always records a result in state.json.
 * Bug 706: the job's plist stays in LaunchAgents with RunAtLoad and request.json stays too, so launchd runs this again at
 * every login. A request that has its result (updated, or failed and rolled back) is over, so nothing is installed or
 * restarted again. A request without a result was cut off and runs again.
 */
export async function helperCommand(launchd: LaunchdDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const request = parseRequest(readJson(join(updateDir(ctx.paths.home), REQUEST_FILE)));
	if (request === null) {
		launchd.err(`업데이트 요청 파일이 없거나 올바르지 않습니다: ${join(updateDir(ctx.paths.home), REQUEST_FILE)}\n`);
		return EXIT_USAGE;
	}
	const last = readState(ctx.paths.home);
	if (last?.id === request.id && last.result !== null) {
		launchd.out(`이미 끝난 업데이트라 아무것도 바꾸지 않았습니다: ${request.from} → ${request.to}\n`);
		return 0;
	}
	const result = await runHelper(request, systemHelperDeps(launchd, ctx, platform));
	launchd.out(`${result.message}\n`);
	return result.ok ? 0 : EXIT_FAILED;
}
