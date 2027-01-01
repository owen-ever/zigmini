import { existsSync, readFileSync, statfsSync } from "node:fs";
import { createConnection } from "node:net";
import { join, relative, resolve, sep } from "node:path";
import { consentState, loadNotice, readConsent } from "../consent/consent.ts";
import { engineOmo } from "../engine/build-id.ts";
import { OMO_REGISTRY_URL, engine } from "../engine/index.ts";
import { bunInstallDir, checkSchema, globalEngineVersion, globalEngineWarning, readStoreSchema, SCHEMA_TOO_NEW, type SchemaCheck } from "../engine/schema-guard.ts";
import { HOUSEKEEPING_PATH } from "../housekeeping/api.ts";
import { agentDir } from "../model-accounts.ts";
import { findGitBash } from "../engine/git-bash.ts";
import { ensureGit, gitWorks, ownGitPath } from "../engine/own-git.ts";
import { type InstallKind } from "../runtime/install-kind.ts";
import { isWindows } from "../runtime/platform.ts";
import { readCapacity } from "../heavy-capacity.ts";
import { heavySlotsDir, isAlive, readHeavySlots, slotsInUse } from "../heavy-slots.ts";
import { heavySlotsEnabled } from "../heavy-switch.ts";
import { capacityWords } from "../heavy-words.ts";
import { readVoiceSetting } from "../voice-setting.ts";
import { voiceInstalled, voiceLayout } from "../voice/install.ts";
import { parseUpdateStatus, UPDATE_STATUS_PATH, type UpdateStatus } from "../update/check.ts";
import { installedVersion } from "../update/helper.ts";
import { runCommand } from "../update/cli.ts";
import { clearStaleSlots } from "../update/handoff.ts";
import { type SlotControl, slotControl } from "../update/handoff-system.ts";
import { activeRecord, type SlotRegistry } from "../runtime/slots.ts";
import { type InstallList, judgeInstallList, PROBLEM_TEXT, problemValues, readInstallList, type Repair, repairInstallList } from "../update/install-list.ts";
import { updateUnfinished } from "../update/state.ts";
import { textIn } from "../server-text.ts";
import { readEngineLink } from "../runtime/engine-link.ts";
import { unknownRuleIds } from "./rules.ts";
import type { SavedAccess } from "../phone-ports.ts";
import { phoneAccessItem, readAccess } from "./access.ts";
import { type FirewallDeps, systemFirewallDeps } from "./windows-firewall.ts";
import { message } from "./messages.ts";
import { loginHint, setupPageUrl } from "./setup.ts";
import { agentState, bootstrap, bridgeAgents, bunInstallRoot, healthUrl, type LaunchdContext, type LaunchdDeps, ownership, plistPath, serviceLabels, updaterJob, waitReady } from "./launchd.ts";

/**
 * `zigmini doctor` (plan Todo 11): the checks of doctor.sh on a host install. Every system access comes in through
 * `DoctorDeps`, so tests and a future macOS app drive the same functions. `--fix` restarts only the broken launchd
 * agents; it never sends a signal to a process (the RPC host daemons are listed, not stopped). Bug 513: `--fix` also
 * repairs a tangled global install list with the update helper's repair (the installed version again from the same
 * registry, no version change) and removes runtime slots an interrupted update left behind whose engine is gone. A version
 * change, a restart for the list, a DB restore, `bun remove -g` and engine or generation folders stay with the operator.
 * Improvement 700: on Windows the items and repairs that would need launchd come from src/cli/doctor-windows.ts.
 * Improvement 1027: `--fix` also brings Git to an install from before setup did that, or whose Git has gone since.
 */

const windowsDoctor = () => import("./doctor-windows.ts");

export type Status = "ok" | "bad" | "warn" | "off" | "info";
export const MIN_FREE_BYTES = 5 * 1024 ** 3;
export const SERVICES = ["gateway", "bridge"] as const;
export type Service = (typeof SERVICES)[number];
const MARK: Readonly<Record<Status, string>> = { ok: "정상", bad: "이상", warn: "경고", off: "꺼짐(설정)", info: "정보" };

export interface DoctorItem { readonly id: string; readonly label: string; readonly status: Status; readonly detail: string }
/** Open candidates per housekeeping role, or why they are not known. */
export type HousekeepingScan = { readonly reconcile: number; readonly gc: number } | { readonly unchecked: string };
export const HOUSEKEEPING_LIMIT_MS = 60_000;
/** Bug 1018: longer than the 30 seconds a gateway pauses at most between two tries to connect (src/omo/client.ts). */
export const CONNECT_WAIT_MS = 60_000;
/** `encrypted`: whether a phone uses the encrypted port or waits there to be allowed (bug 825); an older gateway does not say. */
export interface DoctorCounts { readonly devices: { readonly approved: number; readonly encrypted?: boolean }; readonly conversations: { readonly turns: number }; readonly providers: number }
export interface ConsentView { readonly state: "valid" | "stale" | "missing" | "skipped"; readonly version: number | null; readonly noticeVersion: number | null }

/** What only the Windows doctor reads. */
export interface WindowsChecks {
	readonly gitBash: () => string | null;
	readonly firewall: FirewallDeps;
	/** How the phone connects. */
	readonly access: () => SavedAccess;
	/** What the active bridge says of its engine; null when it does not answer. */
	readonly bridgeEngine: () => Promise<"running" | "exited" | null>;
	/** The version of the installed package; null when it cannot be read. */
	readonly installedVersion: () => string | null;
}

export interface DoctorDeps extends LaunchdDeps {
	readonly portOpen: (port: number) => Promise<boolean>;
	/** Ids in rules.md that the package rules lack; defaults to reading <home>/rules.md and the package file. */
	readonly unknownRuleIds?: () => string[];
	readonly probe: (url: string) => Promise<boolean>;
	readonly doctorApi: (url: string) => Promise<DoctorCounts | null>;
	/** Version folder name `omo/current` points at, or null. */
	readonly pinnedEngine: () => string | null;
	/** The OMO release that engine is based on: what the global OMO and npm's latest are compared with. */
	readonly pinnedOmo: () => string | null;
	readonly globalEngine: () => string | null;
	readonly latestEngine: () => Promise<string | null>;
	/** One line per RPC host daemon (listing only); null when the listing failed. */
	readonly rpcDaemons: () => readonly string[] | null;
	readonly schema: () => SchemaCheck;
	readonly diskFree: (path: string) => number | null;
	readonly consent: () => ConsentView;
	/** One scan of the running gateway serves both cleanup lines: gc (회수) and reconcile (상태 정리). */
	readonly housekeeping?: () => HousekeepingScan | Promise<HousekeepingScan>;
	/** npm install only (Todo 26): the raw voice setting and whether the voice install is complete (bug 679); null elsewhere. */
	readonly voiceInstall?: () => { readonly on: boolean; readonly installed: boolean } | null;
	/** GET /api/update/status of the running gateway; null when it did not answer. */
	readonly updateStatus?: (url: string) => Promise<UpdateStatus | null>;
	readonly access?: () => Promise<DoctorItem>;
	/** Improvement 514: the 헤비슬롯 cap item, or null while the switch is off. Reads only. */
	readonly heavySlots?: () => DoctorItem | null;
	/** npm install only: Bun's global install list of this package; null when it is not in a Bun global folder. */
	readonly installList?: () => InstallList | null;
	readonly repairInstallList?: (list: InstallList) => Promise<Repair>;
	/** Slots left starting or draining whose engine no longer runs, as `<slot>(<state>)`; null when they cannot be read. */
	readonly staleSlots?: () => Promise<readonly string[] | null>;
	/** Removes those slots and returns them; null when an update runs (its new slot may still be starting). */
	readonly clearStaleSlots?: () => Promise<readonly string[] | null>;
	readonly windowsChecks?: WindowsChecks;
	/** Mac only: whether the agents have a Git that works. Windows has the item git.bash for it. */
	readonly gitReady?: () => boolean;
	readonly bringGit?: () => Promise<void>;
}

export const VOICE_NOT_INSTALLED = "음성 설정은 켜짐인데 음성이 설치되어 있지 않습니다. 웹 설정에서 '음성 설치'를 누르세요";

export interface DoctorReport {
	readonly ok: boolean;
	readonly items: readonly DoctorItem[];
	readonly consent: ConsentView;
	readonly omo: { readonly status: string | null; readonly pinned: string | null; readonly global: string | null; readonly latest: string | null };
	readonly counts: DoctorCounts | null;
	readonly rpcDaemons: readonly string[];
	readonly gcCandidates: number | null;
	readonly reconcileCandidates: number | null;
	readonly fix?: { readonly targets: readonly Service[]; readonly failed: readonly Service[] };
}

function launchdItem(deps: DoctorDeps, ctx: LaunchdContext, name: Service): DoctorItem {
	const label = serviceLabels(deps, ctx, name)[0]!;
	const id = `launchd.${name}`;
	const owner = ownership(deps.readAgent(plistPath(ctx.userHome, label)), ctx, name);
	if (owner === "foreign") return { id, label, status: "bad", detail: "이 패키지의 에이전트가 아님" };
	const state = agentState(deps, ctx, label);
	if (state.pid !== null) return { id, label, status: "ok", detail: `pid ${state.pid}` };
	if (!state.loaded) return { id, label, status: "bad", detail: owner === "missing" ? "등록 안 됨" : "plist는 있으나 launchd에 올라 있지 않음" };
	return { id, label, status: "bad", detail: `멈춤${state.lastExit === null ? "" : ` (마지막 종료 코드 ${state.lastExit})`}` };
}

export function installListItem(list: InstallList | null): DoctorItem {
	const id = "install.list";
	const label = "설치 목록";
	if (list === null) return { id, label, status: "info", detail: "전역 bun 설치 목록을 찾지 못해 확인하지 않았습니다" };
	const judged = judgeInstallList(list);
	if (judged.state === "clean") return { id, label, status: "ok", detail: `zigmini ${list.installed ?? "?"} (${list.spec})` };
	if (judged.state === "file") return { id, label, status: "info", detail: `파일에서 설치한 판 ${list.installed ?? "?"}. 레지스트리에서 다시 설치할 대상이 없어 확인만 합니다` };
	return { id, label, status: "bad", detail: `${textIn("ko", PROBLEM_TEXT[judged.problem], problemValues(list))}. \`zigmini doctor --fix\`로 정리합니다` };
}

/** The new version check (Todo 22): its lookup failure shows here and nowhere else. */
export function updateItem(status: UpdateStatus | null): DoctorItem {
	const id = "update";
	const label = "새 버전 확인";
	if (status === null) return { id, label, status: "warn", detail: `${UPDATE_STATUS_PATH} 응답 없음` };
	const last = status.latest === null ? "" : `, 마지막으로 확인한 최신 ${status.latest}`;
	if (status.error !== null) return { id, label, status: "warn", detail: `레지스트리 조회 실패 (${status.error})${last}. 다음 주기에 다시 확인합니다` };
	if (status.checkedAt === null) return { id, label, status: "info", detail: `지금 ${status.current}, 아직 확인하지 않음` };
	if (status.available) return { id, label, status: "info", detail: `새 버전 ${status.latest} (지금 ${status.current})` };
	return { id, label, status: "ok", detail: `최신 버전 사용 중 (${status.current})` };
}

async function voiceItems(deps: DoctorDeps, ctx: LaunchdContext, voice: string | null): Promise<DoctorItem[]> {
	if (voice === "off") return ["stt", "tts"].map((id) => ({ id: `voice.${id}`, label: id.toUpperCase(), status: "off" as const, detail: "" }));
	if (voice !== "on") return [];
	const items: DoctorItem[] = [];
	for (const [id, port] of [["stt", ctx.paths.ports.stt], ["tts", ctx.paths.ports.tts]] as const) {
		const url = `http://127.0.0.1:${port}/health`;
		const up = await deps.probe(url);
		items.push({ id: `voice.${id}`, label: id.toUpperCase(), status: up ? "ok" : "bad", detail: up ? url : `${url} 응답 없음` });
	}
	return items;
}

/**
 * Improvement 514 todo 16: the 헤비슬롯 (heavy slot) cap. ok with `<used>/<total> (<why>)` from a fresh capacity file; warn when
 * the file is missing or stale, because every command then uses the default total. No item while the switch is off. Doctor
 * only reads here: it never creates the slot folder and never writes in it.
 */
export function heavySlotsItem(dir: string, now: number): DoctorItem | null {
	if (!heavySlotsEnabled(dir)) return null;
	const capacity = readCapacity(dir, now);
	const used = slotsInUse(readHeavySlots(dir, isAlive, now), capacity.total);
	if (capacity.source === "default") return { id: "heavy-slots", label: "헤비슬롯", status: "warn", detail: `기본값 ${capacity.total} 사용 (사용 중 ${used}/${capacity.total})` };
	const words = capacityWords({ ...capacity, used, reason: capacity.reason ?? "default" }, "ko");
	return { id: "heavy-slots", label: "헤비슬롯", status: "ok", detail: `${used}/${capacity.total}${words.length === 0 ? "" : ` (${words.join(", ")})`}` };
}

export async function collect(deps: DoctorDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<DoctorReport> {
	const windows = isWindows(platform) ? await (await windowsDoctor()).inspectWindows(deps, ctx) : null;
	const items: DoctorItem[] = windows === null ? SERVICES.map((name) => launchdItem(deps, ctx, name)) : [...windows.services];
	// Bug 735: the active slot's bridge listens on the port of its record, not on the configured one.
	const bridgePort = windows?.bridgePort ?? bridgeAgents(deps, ctx)[0]?.record?.port ?? ctx.paths.ports.bridge;
	const bridgeOpen = await deps.portOpen(bridgePort);
	items.push({ id: "bridge.port", label: "브리지 포트", status: bridgeOpen ? "ok" : "bad", detail: bridgeOpen ? `127.0.0.1:${bridgePort}` : `127.0.0.1:${bridgePort} 닫힘` });

	const health = await deps.health(healthUrl(ctx));
	if (health === null) {
		items.push({ id: "gateway.health", label: "게이트웨이", status: "bad", detail: `응답 없음 (${healthUrl(ctx)})` });
		items.push({ id: "gateway.omo", label: "엔진 연결", status: "bad", detail: "게이트웨이 응답 없음" });
	} else {
		items.push({ id: "gateway.health", label: "게이트웨이", status: health.status === 200 ? "ok" : "bad", detail: `HTTP ${health.status}` });
		items.push({ id: "gateway.omo", label: "엔진 연결", status: health.omo === "ready" ? "ok" : "bad", detail: health.omo === "ready" ? "" : `omo=${health.omo ?? "?"}` });
		// Windows has no voice agents.
		items.push(...windows === null ? await voiceItems(deps, ctx, health.voice) : await windows.engine(health.omo, bridgeOpen));
		if (deps.updateStatus !== undefined) items.push(updateItem(await deps.updateStatus(`http://127.0.0.1:${ctx.paths.ports.web}${UPDATE_STATUS_PATH}`)));
	}
	const voiceInstall = deps.voiceInstall?.() ?? null;
	if (windows === null && voiceInstall !== null && voiceInstall.on && !voiceInstall.installed) {
		items.push({ id: "voice.install", label: "음성 설치", status: "warn", detail: VOICE_NOT_INSTALLED });
	}
	const counts = health === null ? null : await deps.doctorApi(`http://127.0.0.1:${ctx.paths.ports.web}/api/doctor`);
	if (health !== null) {
		items.push(counts === null
			? { id: "gateway.counts", label: "게이트웨이 통계", status: "warn", detail: "/api/doctor 응답 없음" }
			: { id: "gateway.counts", label: "게이트웨이 통계", status: "info", detail: `승인된 기기 ${counts.devices.approved}, 대화 턴 ${counts.conversations.turns}, 제공자 ${counts.providers}` });
	}
	// Web onboarding todo 6 (G20): login happens on the gateway web page; the pinned-engine command stays as the terminal alternative.
	if (counts !== null && counts.providers === 0) {
		items.push({ id: "accounts", label: "모델 계정", status: "warn", detail: message("ko", windows === null ? "accountsMissing" : "setupLogin",
			{ url: setupPageUrl(ctx.paths.ports.web), hint: loginHint(agentDir(ctx.env), ctx.paths.home, ctx.bunPath, ctx.env, "ko") }) });
	}

	const pinned = deps.pinnedEngine();
	const pinnedOmo = deps.pinnedOmo();
	const global = deps.globalEngine();
	const latest = await deps.latestEngine();
	items.push({ id: "omo.version", label: "엔진 버전", status: pinned === null ? "warn" : "info",
		detail: `고정 ${pinned ?? "없음"}${pinnedOmo === null || pinnedOmo === pinned ? "" : ` (OMO ${pinnedOmo})`}, 전역 ${global ?? "?"}, npm 최신 ${latest ?? "확인 실패"}` });
	// Bug 790: the folder name 5.1.188-zgw reads as a prerelease of 5.1.188, so the same global OMO looked newer.
	const globalWarning = pinnedOmo === null ? null : globalEngineWarning(global, pinnedOmo);
	if (globalWarning !== null) items.push({ id: "omo.global", label: "전역 OMO", status: "warn", detail: globalWarning });

	const rpc = deps.rpcDaemons();
	items.push({ id: "omo.rpc", label: "엔진 RPC 호스트 데몬", status: rpc === null ? "warn" : "info", detail: rpc === null ? windows?.hostsUnknown ?? "확인 실패" : rpc.length === 0 ? "없음" : `${rpc.length}개 (나열만)` });

	const schema = deps.schema();
	items.push({ id: "schema", label: "thread gateway 스키마", status: schema.state === "too_new" ? "warn" : schema.state === "ok" ? "ok" : "info",
		detail: schema.state === "too_new" ? schema.message ?? "" : `저장소 ${schema.store ?? "?"}, 엔진 지원 ${schema.supported ?? "?"}` });

	const free = deps.diskFree(ctx.paths.home);
	items.push({ id: "disk", label: "디스크 여유", status: free === null ? "warn" : free < MIN_FREE_BYTES ? "warn" : "ok",
		detail: free === null ? "확인 실패" : `${(free / 1024 ** 3).toFixed(1)}GB` });
	const heavySlots = deps.heavySlots?.() ?? null;
	if (heavySlots !== null) items.push(heavySlots);

	// Bug 896: a scan without a result keeps both lines and says why; dropping them read as "nothing to clean".
	const scan = deps.housekeeping === undefined ? null : await deps.housekeeping();
	const found = scan === null || "unchecked" in scan ? null : scan;
	if (scan !== null) {
		for (const [id, label] of [["gc", "정리 후보 (회수)"], ["reconcile", "정리 후보 (상태 정리)"]] as const) {
			items.push("unchecked" in scan ? { id, label, status: "warn", detail: `확인하지 못함: ${scan.unchecked}` }
				: { id, label, status: "info", detail: `${scan[id]}개` });
		}
	}

	if (deps.access !== undefined) items.push(await deps.access());
	if (deps.installList !== undefined) items.push(installListItem(deps.installList()));
	if (deps.gitReady?.() === false) items.push({ id: "git", label: "Git", status: "warn", detail: message("ko", "doctorGitNone") });
	const stale = deps.staleSlots === undefined ? null : await deps.staleSlots();
	if (stale !== null) {
		items.push(stale.length === 0 ? { id: "runtime.slots", label: "실행 세대 슬롯", status: "ok", detail: "남은 슬롯 없음" }
			: { id: "runtime.slots", label: "실행 세대 슬롯", status: "warn", detail: `끝나지 않은 이전 전환의 슬롯 ${stale.join(", ")}. \`zigmini doctor --fix\`로 정리합니다` });
	}

	const unknownIds = (deps.unknownRuleIds ?? (() => unknownRuleIds(ctx.paths.home)))();
	if (unknownIds.length > 0) items.push({ id: "rules.mapping", label: "규칙 매핑", status: "warn",
		detail: `rules.md가 공통 규칙에 없는 ID를 가리킵니다(${unknownIds.join(", ")}). 신규 규칙으로 붙습니다. \`zigmini rules check\`로 확인하세요` });

	if (windows !== null) items.push(...windows.account, ...windows.unusedPorts(counts?.devices.encrypted));

	const consent = deps.consent();
	items.push({ id: "consent", label: "권한 동의", status: consent.state === "valid" ? "ok" : consent.state === "skipped" ? "off" : "bad",
		detail: consent.state === "valid" ? `안내문 버전 ${consent.version}` : consent.state === "skipped" ? "checkout 실행" : consent.state === "stale"
			? `만료(동의한 버전 ${consent.version}, 지금 ${consent.noticeVersion}). \`zigmini consent\`를 실행하세요` : "없음. `zigmini consent`를 실행하세요" });

	return { ok: !items.some((item) => item.status === "bad"), items, consent, omo: { status: health?.omo ?? null, pinned, global, latest },
		counts, rpcDaemons: rpc ?? [], gcCandidates: found?.gc ?? null, reconcileCandidates: found?.reconcile ?? null };
}

/**
 * Bug 1018: nothing but the gateway's link to the engine is missing. The gateway says `connecting` during a try, and `disconnected`
 * between two tries, so one look cannot tell a link that is coming up from a broken one. A restart of the bridge cuts running work.
 */
function notConnectedYet(report: DoctorReport): boolean {
	const broken = report.items.some((item) => item.status === "bad" && ["launchd.bridge", "service.bridge", "bridge.port", "gateway.health"].includes(item.id));
	return !broken && (report.omo.status === "connecting" || report.omo.status === "disconnected");
}

/** Only the broken launchd agents; consent and a too-new schema are not fixed by a restart. */
export function fixTargets(report: DoctorReport): Service[] {
	const bad = new Set(report.items.filter((item) => item.status === "bad").map((item) => item.id));
	const gateway = bad.has("launchd.gateway") || bad.has("gateway.health");
	const bridge = bad.has("launchd.bridge") || bad.has("bridge.port") || (bad.has("gateway.omo") && !bad.has("gateway.health") && report.omo.status !== SCHEMA_TOO_NEW);
	return [...gateway ? ["gateway" as const] : [], ...bridge ? ["bridge" as const] : []];
}

export function render(report: DoctorReport): string {
	const lines = ["zigmini 상태"];
	for (const item of report.items) lines.push(`  [${MARK[item.status]}] ${item.label}${item.detail === "" ? "" : `  ${item.detail}`}`);
	for (const line of report.rpcDaemons) lines.push(`      RPC 데몬: ${line}`);
	const labels = (status: Status) => report.items.filter((item) => item.status === status).map((item) => item.label).join(", ");
	// Bug 982: `ok` and the exit code count only what is bad, so this line has to name the warnings for whoever reads nothing else.
	const warned = labels("warn");
	lines.push("", !report.ok ? `이상: ${labels("bad")}${warned === "" ? "" : `. 경고: ${warned}`}`
		: warned === "" ? "모두 정상입니다." : `이상은 없지만 경고가 있습니다: ${warned}. 위의 설명을 확인하세요.`);
	return `${lines.join("\n")}\n`;
}

async function fixOne(deps: DoctorDeps, ctx: LaunchdContext, name: Service, note: (text: string) => void): Promise<boolean> {
	const label = serviceLabels(deps, ctx, name)[0]!;
	const path = plistPath(ctx.userHome, label);
	const existing = deps.readAgent(path);
	if (ownership(existing, ctx, name) === "foreign") {
		deps.err(`${label}: 이 패키지의 plist가 아니라 고치지 않습니다: ${path}\n`);
		return false;
	}
	let result;
	if (agentState(deps, ctx, label).loaded) result = deps.launchctl(["kickstart", "-k", `gui/${ctx.uid}/${label}`]);
	else if (existing.kind === "missing") {
		deps.err(`${label}: plist가 없습니다. \`zigmini start\`로 등록하세요\n`);
		return false;
	} else result = await bootstrap(deps, ctx, path);
	if (result.code !== 0) {
		deps.err(`${label} 복구 실패: ${result.stderr.trim()}\n`);
		return false;
	}
	note(`다시 띄움: ${label}\n`);
	return true;
}

/** The `--fix` repairs that need no restart: the install list and the stale slots. Returns whether one ran. */
async function tidy(deps: DoctorDeps, report: DoctorReport, note: (text: string) => void): Promise<boolean> {
	const status = (id: string) => report.items.find((item) => item.id === id)?.status;
	let acted = false;
	const list = status("install.list") === "bad" ? deps.installList?.() ?? null : null;
	if (list !== null && deps.repairInstallList !== undefined) {
		acted = true;
		const repair = await deps.repairInstallList(list);
		if (repair.fixed) note(`설치 목록 정리: ${repair.command}\n`);
		else deps.err(`설치 목록을 정리하지 못했습니다(${repair.command}: ${repair.detail}). 인터넷 연결을 확인하세요. .tgz 파일로 설치한 개발판이면 \`bun add -g <파일>\`로 그 파일을 다시 설치하세요.\n`);
	}
	if ((status("git") === "warn" || status("git.bash") === "bad") && deps.bringGit !== undefined) {
		acted = true;
		await deps.bringGit().then(() => note(message("ko", "doctorGitBrought")),
			(error: unknown) => deps.err(message("ko", "doctorGitFailed", { error: error instanceof Error ? error.message : String(error) })));
	}
	if (status("runtime.slots") === "warn" && deps.clearStaleSlots !== undefined) {
		acted = true;
		const cleared = await deps.clearStaleSlots();
		if (cleared === null) deps.err("업데이트가 진행 중이거나 끝났는지 확인하지 못해 슬롯을 정리하지 않았습니다.\n");
		else note(`슬롯 정리: ${cleared.length === 0 ? "없음" : cleared.join(", ")}\n`);
	}
	return acted;
}

export async function doctorCommand(argv: readonly string[], deps: DoctorDeps, ctx: LaunchdContext, platform: string = process.platform): Promise<number> {
	const json = argv.includes("--json");
	const fix = argv.includes("--fix");
	if (argv.some((arg) => arg !== "--json" && arg !== "--fix")) {
		deps.err(`잘못된 인자: ${argv.join(" ")}\n사용법: zigmini doctor [--json] [--fix]\n`);
		return 2;
	}
	let report = await collect(deps, ctx, platform);
	let fixed: DoctorReport["fix"];
	const note = json ? deps.err : deps.out;
	if (notConnectedYet(report)) {
		note(`게이트웨이가 엔진에 아직 연결되지 않았습니다. 연결하는 중일 수 있어 최대 ${CONNECT_WAIT_MS / 1000}초 동안 기다립니다.\n`);
		await waitReady({ ...deps, out: () => {} }, ctx, platform, CONNECT_WAIT_MS);
		report = await collect(deps, ctx, platform);
	}
	const tidied = fix && await tidy(deps, report, note);
	if (fix && isWindows(platform)) {
		const done = await (await windowsDoctor()).fixWindows(deps, ctx, report, tidied, note);
		if (done !== null) report = { ...await collect(deps, ctx, platform), fix: done };
	} else if (fix && (!report.ok || tidied)) {
		const targets = fixTargets(report);
		const failed: Service[] = [];
		for (const name of targets) if (!await fixOne(deps, ctx, name, note)) failed.push(name);
		if (targets.length === 0 && !tidied) deps.err("--fix로 고칠 수 있는 이상 구성요소가 없습니다.\n");
		else if (failed.length < targets.length) await waitReady(deps, ctx);
		fixed = { targets, failed };
		report = { ...await collect(deps, ctx), fix: fixed };
	}
	deps.out(json ? `${JSON.stringify(report, null, 2)}\n` : render(report));
	return report.ok ? 0 : 1;
}

function canConnect(port: number): Promise<boolean> {
	return new Promise((done) => {
		const socket = createConnection({ host: "127.0.0.1", port });
		const finish = (up: boolean) => { socket.destroy(); done(up); };
		socket.setTimeout(2000, () => finish(false));
		socket.once("connect", () => finish(true));
		socket.once("error", () => finish(false));
	});
}

function count(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export function parseCounts(body: unknown): DoctorCounts | null {
	if (typeof body !== "object" || body === null) return null;
	const { devices, conversations, providers } = body as { devices?: { approved?: unknown; encrypted?: unknown }; conversations?: { turns?: unknown }; providers?: unknown };
	const approved = count(devices?.approved);
	const turns = count(conversations?.turns);
	const providerCount = count(providers);
	const encrypted = typeof devices?.encrypted === "boolean" ? { encrypted: devices.encrypted } : {};
	return approved === null || turns === null || providerCount === null ? null : { devices: { approved, ...encrypted }, conversations: { turns }, providers: providerCount };
}

export function gcTotal(body: unknown): number | null {
	return typeof body === "object" && body !== null ? count((body as { total?: unknown }).total) : null;
}

/** Per-role open candidate counts of GET /api/housekeeping; null unless both are counts. */
export function housekeepingCounts(body: unknown): { reconcile: number; gc: number } | null {
	if (typeof body !== "object" || body === null) return null;
	const roles = (body as { roles?: { reconcile?: { total?: unknown }; gc?: { total?: unknown } } }).roles;
	const reconcile = count(roles?.reconcile?.total);
	const gc = count(roles?.gc?.total);
	return reconcile === null || gc === null ? null : { reconcile, gc };
}

/** Why a request for the cleanup counts gave none; an error status and a wrong shape are told apart by the caller. */
export function uncheckedReason(error: unknown): string {
	if (error instanceof DOMException && error.name === "TimeoutError") return `${HOUSEKEEPING_LIMIT_MS / 1000}초 안에 검사가 끝나지 않음`;
	// SyntaxError: an answer arrived and is not JSON. Everything else is a connection that failed or broke.
	return error instanceof SyntaxError ? "게이트웨이의 답을 읽지 못함" : "게이트웨이가 답하지 않음";
}

export function engineFolder(omoRoot: string, target: string): string | null {
	const version = relative(omoRoot, resolve(omoRoot, target));
	return version === "" || version.startsWith("..") || version.includes(sep) ? null : version;
}

/** undefined when runtime-slots.json cannot be read; null when there is none. */
function readSlots(control: SlotControl): SlotRegistry | null | undefined {
	try {
		return control.readRegistry();
	} catch {
		return undefined;
	}
}

export function systemDoctorDeps(base: LaunchdDeps, ctx: LaunchdContext, kind: InstallKind, platform: string = process.platform): DoctorDeps {
	// The slot bridges answer their generation status only with the bridge token.
	const slots = (): SlotControl | null => {
		try {
			return slotControl(base, ctx, readFileSync(ctx.paths.omoTokenFile, "utf8").trim(), platform);
		} catch {
			return null;
		}
	};
	const pinnedEngine = (): string | null => {
		const target = readEngineLink(ctx.paths.omoCurrent);
		return target === null ? null : engineFolder(ctx.paths.omo, target);
	};
	return {
		...base,
		portOpen: canConnect,
		probe: async (url) => {
			try {
				return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
			} catch {
				return false;
			}
		},
		doctorApi: async (url) => {
			try {
				return parseCounts(await (await fetch(url, { signal: AbortSignal.timeout(3000) })).json());
			} catch {
				return null;
			}
		},
		updateStatus: async (url) => {
			try {
				return parseUpdateStatus(await (await fetch(url, { signal: AbortSignal.timeout(3000) })).json());
			} catch {
				return null;
			}
		},
		housekeeping: async () => {
			try {
				const url = `http://127.0.0.1:${ctx.paths.ports.web}${HOUSEKEEPING_PATH}?trigger=doctor`;
				const response = await fetch(url, { signal: AbortSignal.timeout(HOUSEKEEPING_LIMIT_MS) });
				if (!response.ok) return { unchecked: `게이트웨이가 오류로 답함 (HTTP ${response.status})` };
				return housekeepingCounts(await response.json()) ?? { unchecked: "게이트웨이의 답을 읽지 못함" };
			} catch (error) {
				return { unchecked: uncheckedReason(error) };
			}
		},
		pinnedEngine,
		pinnedOmo: () => {
			const folder = pinnedEngine();
			return folder === null ? null : engineOmo(join(ctx.paths.omo, folder));
		},
		globalEngine: () => globalEngineVersion(bunInstallDir(ctx.env)),
		latestEngine: async () => {
			try {
				const body = await (await fetch(OMO_REGISTRY_URL, { signal: AbortSignal.timeout(3000) })).json() as { version?: unknown };
				return typeof body.version === "string" ? body.version : null;
			} catch {
				return null;
			}
		},
		rpcDaemons: () => {
			const run = Bun.spawnSync([ctx.bunPath, `${ctx.packageRoot}/host/omo-bridge/rpc-host-gc.ts`, "list"], { stdout: "pipe", stderr: "ignore", env: { ...ctx.env } as Record<string, string>, windowsHide: true });
			if (run.exitCode !== 0) return null;
			const lines = run.stdout.toString().split("\n").map((line) => line.trim()).filter((line) => line !== "");
			return lines.length === 1 && lines[0] === "없음" ? [] : lines;
		},
		schema: () => {
			let supported: number | null = null;
			try {
				supported = engine.supportedThreadSchema(ctx.paths.home);
			} catch {
				supported = null;
			}
			return checkSchema(readStoreSchema(agentDir(ctx.env)), supported, globalEngineVersion(bunInstallDir(ctx.env)));
		},
		diskFree: (path) => {
			try {
				const stat = statfsSync(path);
				return stat.bavail * stat.bsize;
			} catch {
				return null;
			}
		},
		access: () => phoneAccessItem(ctx.paths.home, ctx.paths.ports.appTls),
		heavySlots: () => heavySlotsItem(heavySlotsDir(ctx.env), Date.now()),
		bringGit: () => ensureGit({ home: ctx.paths.home, env: ctx.env }, platform),
		...isWindows(platform) ? {} : { gitReady: () => ownGitPath(ctx.paths.home, platform) !== null || gitWorks(ctx.env, platform) },
		...isWindows(platform) ? { windowsChecks: {
			gitBash: () => findGitBash({ PATH: ownGitPath(ctx.paths.home, platform) ?? "" }, existsSync) ?? findGitBash(ctx.env, existsSync) ?? null,
			installedVersion: () => installedVersion(ctx.packageRoot),
			firewall: systemFirewallDeps(ctx.paths.run, platform),
			access: () => readAccess(ctx.paths.home),
			bridgeEngine: async () => {
				const control = slots();
				const registry = control === null ? null : readSlots(control);
				return control === null || !registry ? null : (await control.generation(activeRecord(registry), "status"))?.omo ?? null;
			},
		} } : {},
		...kind === "npm" ? {
			installList: () => readInstallList(ctx.packageRoot),
			repairInstallList: (list: InstallList) => repairInstallList(ctx.packageRoot, list, { bunPath: ctx.bunPath,
				bunInstall: bunInstallRoot(ctx.packageRoot, ctx.bunPath, ctx.env, platform), registry: ctx.env.ZIGMINI_REGISTRY_URL || null, run: runCommand }),
		} : {},
		staleSlots: async () => {
			const control = slots();
			const registry = control === null ? null : readSlots(control);
			if (control === null || registry === undefined) return null;
			const stale: string[] = [];
			for (const record of registry?.slots.filter((slot) => slot.state !== "active") ?? []) {
				if ((await control.generation(record, "status"))?.omo !== "running") stale.push(`${record.slot}(${record.state})`);
			}
			return stale;
		},
		clearStaleSlots: async () => {
			if (await updateUnfinished(ctx.paths.home, () => updaterJob(base, ctx, kind, platform), Date.now())) return null;
			const control = slots();
			const registry = control === null ? null : readSlots(control);
			if (control === null || !registry) return [];
			const removed: string[] = [];
			await clearStaleSlots({ ...control, log: () => {}, stopBridge: async (slot) => {
				removed.push(slot);
				await control.stopBridge(slot);
			} }, registry);
			return removed;
		},
		voiceInstall: () => kind === "checkout" ? null
			: { on: readVoiceSetting(ctx.paths.voiceSettingFile), installed: voiceInstalled(voiceLayout(ctx.paths.voice)) },
		consent: () => {
			if (kind === "checkout") return { state: "skipped", version: null, noticeVersion: null };
			const notice = loadNotice();
			const state = consentState(readConsent(ctx.paths.home), notice);
			return { state: state.kind, version: state.kind === "missing" ? null : state.record.noticeVersion, noticeVersion: notice.version };
		},
	};
}
