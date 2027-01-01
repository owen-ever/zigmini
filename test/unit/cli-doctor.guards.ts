import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as DoctorModule from "../../src/cli/doctor.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type { InstallList } from "../../src/update/install-list.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsDoctor from "./windows-doctor.guards.ts";
import { BRIDGE_PLIST, context, fakeSystem, GATEWAY_PLIST, legacyPlist, READY } from "./cli-launchd.guards.ts";
import { join } from "node:path";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { type AddressInfo, createServer } from "node:net";
import { claim } from "../../src/heavy-slot.ts";

// Mutation guard tests for plan Todo 11 (src/cli/doctor.ts). They take the modules as parameters so the mutation run can
// execute them against a mutated copy of src/. node:assert keeps a killed mutant from failing the test. launchctl, the
// plist files, the health URL, the probes and the clock are an in-memory fake.

export interface Modules { readonly doctor: typeof DoctorModule; readonly launchd: typeof LaunchdModule }
type Report = DoctorModule.DoctorReport;
type System = ReturnType<typeof fakeSystem>;

const GATEWAY = "com.zigmini.qa-9.gateway";
const BRIDGE = "com.zigmini.qa-9.bridge";
const GIB = 1024 ** 3;
export const SCHEMA_OK = { state: "ok", store: 7, supported: 7, globalVersion: null, message: null } as const;

export function installedFiles(launchd: Modules["launchd"]): Record<string, string> {
	return { [GATEWAY_PLIST]: launchd.plistXml(launchd.agentSpec(context(), "gateway", {})), [BRIDGE_PLIST]: launchd.plistXml(launchd.agentSpec(context(), "bridge", {})) };
}

export interface DoctorOptions {
	readonly files?: Record<string, string>;
	readonly loaded?: Record<string, number | null>;
	readonly health?: () => LaunchdModule.HealthSummary | null;
	readonly deps?: Partial<DoctorModule.DoctorDeps>;
}

export function doctorSystem(launchd: Modules["launchd"], options: DoctorOptions = {}) {
	const fake = fakeSystem({ files: options.files ?? installedFiles(launchd), loaded: options.loaded ?? { [GATEWAY]: 1001, [BRIDGE]: 1002 }, health: options.health });
	const probes: string[] = [];
	const ports: number[] = [];
	const deps: DoctorModule.DoctorDeps = {
		...fake.deps,
		portOpen: async (port) => { ports.push(port); return (fake.loaded.get(BRIDGE) ?? null) !== null; },
		probe: async (url) => { probes.push(url); return true; },
		doctorApi: async () => ({ devices: { approved: 2 }, conversations: { turns: 7 }, providers: 1 }),
		pinnedEngine: () => "5.1.30",
		pinnedOmo: () => "5.1.30",
		globalEngine: () => "5.1.30",
		latestEngine: async () => "5.1.30",
		rpcDaemons: () => [],
		schema: () => SCHEMA_OK,
		diskFree: () => 50 * GIB,
		consent: () => ({ state: "valid", version: 1, noticeVersion: 1 }),
		...options.deps,
	};
	return { fake, deps, probes, ports };
}

function status(report: Report, id: string): string | undefined {
	return report.items.find((item) => item.id === id)?.status;
}

function detail(report: Report, id: string): string {
	return report.items.find((item) => item.id === id)?.detail ?? "";
}

function statuses(report: Report): Record<string, string> {
	return Object.fromEntries(report.items.map((item) => [item.id, item.status]));
}

async function collectWith(modules: Modules, options?: DoctorOptions): Promise<{ report: Report; system: ReturnType<typeof doctorSystem> }> {
	const system = doctorSystem(modules.launchd, options);
	return { report: await modules.doctor.collect(system.deps, context()), system };
}

function cleanupItems(report: Report): Report["items"] {
	return report.items.filter((item) => item.id === "gc" || item.id === "reconcile");
}

/** The two cleanup lines as the real reader of the gateway on `port` fills them. */
async function cleanupDetails(modules: Modules, port: number): Promise<string[]> {
	const real = modules.doctor.systemDoctorDeps(modules.launchd.systemDeps(), context({ ...process.env, ZGW_PORT: String(port) }), "checkout");
	const { report } = await collectWith(modules, { deps: { housekeeping: real.housekeeping } });
	return cleanupItems(report).map((item) => item.detail);
}

function mutating(system: System): string[] {
	return system.calls.filter((call) => !call.startsWith("print "));
}

const CONNECT_NOTE = "게이트웨이가 엔진에 아직 연결되지 않았습니다. 연결하는 중일 수 있어 최대 60초 동안 기다립니다.\n";

/** Runs doctor on an install whose bridge works while health says `omo` until the fake clock reaches `readyAt`, or until the bridge was started again. */
async function connects(modules: Modules, argv: readonly string[], omo: string, readyAt: number, { restartConnects = false, bridgeEndsAt = Number.POSITIVE_INFINITY } = {}) {
	const system: ReturnType<typeof doctorSystem> = doctorSystem(modules.launchd, { health: () => {
		const restarted = restartConnects && system.fake.calls.some((call) => call.startsWith("kickstart"));
		if (!restarted && system.fake.deps.now() >= bridgeEndsAt) system.fake.loaded.set(BRIDGE, null);
		return restarted || system.fake.deps.now() >= readyAt ? READY : { ...READY, omo };
	} });
	return { system, code: await modules.doctor.doctorCommand(argv, system.deps, context()) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-healthy-install-reports-every-item-ok-or-info-with-consent-version-1", run: async (modules) => {
		const { report, system } = await collectWith(modules);
		strictEqual(report.ok, true);
		deepStrictEqual(statuses(report), {
			"launchd.gateway": "ok", "launchd.bridge": "ok", "bridge.port": "ok", "gateway.health": "ok", "gateway.omo": "ok", "voice.stt": "off", "voice.tts": "off",
			"gateway.counts": "info", "omo.version": "info", "omo.rpc": "info", "schema": "ok", "disk": "ok", "consent": "ok",
		});
		deepStrictEqual(report.consent, { state: "valid", version: 1, noticeVersion: 1 });
		deepStrictEqual(report.counts, { devices: { approved: 2 }, conversations: { turns: 7 }, providers: 1 });
		deepStrictEqual(report.omo, { status: "ready", pinned: "5.1.30", global: "5.1.30", latest: "5.1.30" });
		strictEqual(detail(report, "launchd.gateway"), "pid 1001");
		strictEqual(detail(report, "gateway.counts"), "승인된 기기 2, 대화 턴 7, 제공자 1");
		deepStrictEqual(system.ports, [18182]);
		deepStrictEqual(mutating(system.fake), []);
		strictEqual(report.gcCandidates, null);
	} },
	{ name: "a-bridge-that-launchd-no-longer-runs-is-bad-in-the-label-and-the-port", run: async (modules) => {
		const { report } = await collectWith(modules, { loaded: { [GATEWAY]: 1001 } });
		strictEqual(report.ok, false);
		strictEqual(status(report, "launchd.bridge"), "bad");
		strictEqual(detail(report, "launchd.bridge"), "plist는 있으나 launchd에 올라 있지 않음");
		strictEqual(status(report, "bridge.port"), "bad");
		strictEqual(detail(report, "bridge.port"), "127.0.0.1:18182 닫힘");
		strictEqual(status(report, "launchd.gateway"), "ok");
		strictEqual(status(report, "gateway.health"), "ok");
	} },
	{ name: "a-missing-a-stopped-and-a-foreign-agent-each-get-their-own-bad-detail", run: async (modules) => {
		const missing = await collectWith(modules, { files: {}, loaded: {} });
		strictEqual(detail(missing.report, "launchd.gateway"), "등록 안 됨");
		strictEqual(detail(missing.report, "launchd.bridge"), "등록 안 됨");
		const stopped = await collectWith(modules, { loaded: { [GATEWAY]: 1001, [BRIDGE]: null } });
		strictEqual(status(stopped.report, "launchd.bridge"), "bad");
		strictEqual(detail(stopped.report, "launchd.bridge"), "멈춤 (마지막 종료 코드 78: EX_CONFIG)");
		const foreign = await collectWith(modules, { files: { ...installedFiles(modules.launchd), [GATEWAY_PLIST]: legacyPlist("/old/checkout", GATEWAY) } });
		strictEqual(status(foreign.report, "launchd.gateway"), "bad");
		strictEqual(detail(foreign.report, "launchd.gateway"), "이 패키지의 에이전트가 아님");
		strictEqual(status(foreign.report, "launchd.bridge"), "ok");
	} },
	{ name: "no-health-answer-makes-the-gateway-and-omo-bad-and-skips-the-statistics", run: async (modules) => {
		const { report, system } = await collectWith(modules, { health: () => null });
		strictEqual(status(report, "gateway.health"), "bad");
		strictEqual(detail(report, "gateway.health"), "응답 없음 (http://127.0.0.1:18180/api/health)");
		strictEqual(status(report, "gateway.omo"), "bad");
		strictEqual(detail(report, "gateway.omo"), "게이트웨이 응답 없음");
		strictEqual(status(report, "gateway.counts"), undefined);
		strictEqual(report.counts, null);
		strictEqual(report.omo.status, null);
		deepStrictEqual(system.probes, []);
	} },
	{ name: "an-omo-state-other-than-ready-or-a-non-200-health-is-bad", run: async (modules) => {
		const starting = await collectWith(modules, { health: () => ({ status: 200, omo: "starting", voice: "off" }) });
		strictEqual(status(starting.report, "gateway.omo"), "bad");
		strictEqual(detail(starting.report, "gateway.omo"), "omo=starting");
		strictEqual(status(starting.report, "gateway.health"), "ok");
		const unknown = await collectWith(modules, { health: () => ({ status: 200, omo: null, voice: null }) });
		strictEqual(detail(unknown.report, "gateway.omo"), "omo=?");
		strictEqual(status(unknown.report, "voice.stt"), undefined);
		const broken = await collectWith(modules, { health: () => ({ status: 503, omo: "ready", voice: "off" }) });
		strictEqual(status(broken.report, "gateway.health"), "bad");
		strictEqual(detail(broken.report, "gateway.health"), "HTTP 503");
		strictEqual(status(broken.report, "gateway.omo"), "ok");
	} },
	{ name: "voice-checks-run-only-when-voice-is-on-and-use-the-stt-and-tts-ports", run: async (modules) => {
		const off = await collectWith(modules);
		deepStrictEqual(off.system.probes, []);
		const on = await collectWith(modules, { health: () => ({ ...READY, voice: "on" }) });
		deepStrictEqual(on.system.probes, ["http://127.0.0.1:18183/health", "http://127.0.0.1:18184/health"]);
		strictEqual(status(on.report, "voice.stt"), "ok");
		strictEqual(detail(on.report, "voice.tts"), "http://127.0.0.1:18184/health");
		const down = await collectWith(modules, { health: () => ({ ...READY, voice: "on" }), deps: { probe: async (url) => url.includes("18183") } });
		strictEqual(status(down.report, "voice.stt"), "ok");
		strictEqual(status(down.report, "voice.tts"), "bad");
		strictEqual(detail(down.report, "voice.tts"), "http://127.0.0.1:18184/health 응답 없음");
		strictEqual(down.report.ok, false);
		strictEqual(off.report.items.find((item) => item.id === "voice.stt")?.label, "STT");
	} },
	{ name: "the-statistics-item-warns-when-the-doctor-endpoint-gives-no-numbers", run: async (modules) => {
		const { report } = await collectWith(modules, { deps: { doctorApi: async () => null } });
		strictEqual(status(report, "gateway.counts"), "warn");
		strictEqual(detail(report, "gateway.counts"), "/api/doctor 응답 없음");
		strictEqual(report.counts, null);
		strictEqual(report.ok, true);
	} },
	{ name: "omo-versions-warn-when-nothing-is-pinned-or-the-global-omo-is-newer", run: async (modules) => {
		const unpinned = await collectWith(modules, { deps: { pinnedEngine: () => null, pinnedOmo: () => null, latestEngine: async () => null } });
		strictEqual(status(unpinned.report, "omo.version"), "warn");
		strictEqual(detail(unpinned.report, "omo.version"), "고정 없음, 전역 5.1.30, npm 최신 확인 실패");
		strictEqual(status(unpinned.report, "omo.global"), undefined);
		const newer = await collectWith(modules, { deps: { globalEngine: () => "5.1.31" } });
		strictEqual(status(newer.report, "omo.version"), "info");
		strictEqual(detail(newer.report, "omo.version"), "고정 5.1.30, 전역 5.1.31, npm 최신 5.1.30");
		strictEqual(status(newer.report, "omo.global"), "warn");
		ok(detail(newer.report, "omo.global").includes("5.1.31"));
		strictEqual(newer.report.ok, true);
		const unknownGlobal = await collectWith(modules, { deps: { globalEngine: () => null } });
		strictEqual(detail(unknownGlobal.report, "omo.version"), "고정 5.1.30, 전역 ?, npm 최신 5.1.30");
	} },
	{ name: "bug-835-stale-slots-stay-until-the-update-helper-has-ended", run: async (modules) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-doctor-slots-"));
		try {
			const ctx = context({ HOME: home, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9" });
			const updater = "com.zigmini.qa-9.updater", bridge = "com.zigmini.qa-9.bridge";
			// The port of a bridge that has ended: nothing listens there.
			const gone = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
			const port = gone.port!;
			await gone.stop(true);
			const slot = (name: string, state: string) => ({ slot: name, state, port, version: "3.1.0", snapshot: null, engine: null, since: "2026-12-23T00:00:00.000Z" });
			const left = { schema: 1, slots: [slot("a", "draining"), slot("b", "active")] };
			const saved = () => JSON.parse(readFileSync(ctx.paths.slotsFile, "utf8")) as unknown;
			const clear = (loaded: Record<string, number | null>, kind: "npm" | "checkout" = "npm", code?: number) => {
				const fake = fakeSystem({ loaded: { [bridge]: null, ...loaded } });
				const deps = code === undefined ? fake.deps : { ...fake.deps, launchctl: () => ({ code, stdout: "", stderr: "" }) };
				return modules.doctor.systemDoctorDeps(deps, ctx, kind, "darwin").clearStaleSlots!().then((cleared) => [cleared, fake.loaded.has(bridge)]);
			};
			deepStrictEqual(await clear({}), [[], true], "no bridge token");
			for (const folder of ["run", "secrets", "update"]) mkdirSync(join(home, folder), { recursive: true });
			writeFileSync(ctx.paths.omoTokenFile, "stand-in\n");
			deepStrictEqual(await clear({}), [[], true], "no slot list");
			writeFileSync(ctx.paths.slotsFile, JSON.stringify(left));
			deepStrictEqual(await clear({ [updater]: 55 }), [null, true]);
			deepStrictEqual(await clear({}, "npm", 112), [null, true]);
			const state = join(home, "update", "state.json");
			writeFileSync(state, JSON.stringify({ id: "u1", from: "1", to: "2", phase: "install", at: new Date().toISOString(), result: null }));
			deepStrictEqual(await clear({ [updater]: null }), [null, true]);
			rmSync(state);
			deepStrictEqual(saved(), left);
			deepStrictEqual(await clear({ [updater]: null }), [["a"], false]);
			deepStrictEqual(saved(), { schema: 1, slots: [slot("b", "active")] });
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "without-an-engine-link-no-engine-and-no-omo-is-pinned", run: (modules) => {
		const home = "/nonexistent-zgw-doctor-home";
		const deps = modules.doctor.systemDoctorDeps(fakeSystem().deps, context({ HOME: home, ZIGMINI_HOME: home }), "checkout");
		deepStrictEqual([deps.pinnedEngine(), deps.pinnedOmo()], [null, null]);
	} },
	...([["5.1.188-zgw", "5.1.188", "5.1.189"], ["5.1.79-zgw.24", "5.1.79", "5.1.188"], ["0.0.1-beta", "5.1.188", "5.1.189"]] as const).map(([folder, omo, newer]): Guard<Modules> => ({
		name: `bug-790-a-global-omo-is-newer-only-than-an-engine-of-an-older-omo-${folder}`, run: async (modules) => {
			const home = mkdtempSync(join(tmpdir(), "zgw-doctor-global-"));
			try {
				const global = join(home, "bun/install/global/node_modules/omo-ai");
				for (const path of [global, join(home, "omo", folder)]) mkdirSync(path, { recursive: true });
				symlinkSync(folder, join(home, "omo/current"));
				if (folder === "0.0.1-beta") writeFileSync(join(home, "omo", folder, "engine.json"), JSON.stringify({ upstream: { omo } }));
				const { pinnedEngine, pinnedOmo, globalEngine } = modules.doctor.systemDoctorDeps(fakeSystem().deps, context({ HOME: home, ZIGMINI_HOME: home, BUN_INSTALL: join(home, "bun") }), "checkout");
				for (const [version, warned] of [[omo, undefined], [newer, "warn"]]) {
					writeFileSync(join(global, "package.json"), JSON.stringify({ version }));
					const { report } = await collectWith(modules, { deps: { pinnedEngine, pinnedOmo, globalEngine } });
					strictEqual(status(report, "omo.global"), warned, `${folder} with global ${version}`);
					strictEqual(detail(report, "omo.version"), `고정 ${folder} (OMO ${omo}), 전역 ${version}, npm 최신 5.1.30`);
				}
			} finally {
				rmSync(home, { recursive: true });
			}
		},
	})),
	{ name: "the-schema-item-warns-only-for-a-too-new-store-and-never-makes-the-report-bad", run: async (modules) => {
		const tooNew = await collectWith(modules, { deps: { schema: () => ({ state: "too_new", store: 8, supported: 7, globalVersion: "5.2.0", message: "스키마가 새롭습니다" }) } });
		strictEqual(status(tooNew.report, "schema"), "warn");
		strictEqual(detail(tooNew.report, "schema"), "스키마가 새롭습니다");
		strictEqual(tooNew.report.ok, true);
		const unknown = await collectWith(modules, { deps: { schema: () => ({ state: "unknown", store: null, supported: 7, globalVersion: null, message: null }) } });
		strictEqual(status(unknown.report, "schema"), "info");
		strictEqual(detail(unknown.report, "schema"), "저장소 ?, 엔진 지원 7");
		const missing = await collectWith(modules, { deps: { schema: () => ({ state: "missing", store: null, supported: 7, globalVersion: null, message: null }) } });
		strictEqual(status(missing.report, "schema"), "info");
		strictEqual(detail((await collectWith(modules)).report, "schema"), "저장소 7, 엔진 지원 7");
	} },
	{ name: "free-disk-below-5-gib-or-unreadable-warns-and-the-home-is-the-measured-path", run: async (modules) => {
		const measured: string[] = [];
		const at = async (free: number | null) => (await collectWith(modules, { deps: { diskFree: (path) => { measured.push(path); return free; } } })).report;
		strictEqual(status(await at(5 * GIB), "disk"), "ok");
		strictEqual(status(await at(5 * GIB - 1), "disk"), "warn");
		const low = await at(1.5 * GIB);
		strictEqual(detail(low, "disk"), "1.5GB");
		strictEqual(detail(await at(100 * GIB), "disk"), "100.0GB");
		strictEqual(low.ok, true);
		const unreadable = await at(null);
		strictEqual(status(unreadable, "disk"), "warn");
		strictEqual(detail(unreadable, "disk"), "확인 실패");
		deepStrictEqual([...new Set(measured)], ["/z"]);
		strictEqual(modules.doctor.MIN_FREE_BYTES, 5 * GIB);
	} },
	{ name: "rpc-daemons-are-listed-only-and-a-failed-listing-warns", run: async (modules) => {
		const some = await collectWith(modules, { deps: { rpcDaemons: () => ["5.1.19 pid 1(host)", "5.1.10 pid 2(host)"] } });
		strictEqual(status(some.report, "omo.rpc"), "info");
		strictEqual(detail(some.report, "omo.rpc"), "2개 (나열만)");
		deepStrictEqual(some.report.rpcDaemons, ["5.1.19 pid 1(host)", "5.1.10 pid 2(host)"]);
		ok(modules.doctor.render(some.report).includes("      RPC 데몬: 5.1.10 pid 2(host)\n"));
		const none = await collectWith(modules);
		strictEqual(detail(none.report, "omo.rpc"), "없음");
		const failed = await collectWith(modules, { deps: { rpcDaemons: () => null } });
		strictEqual(status(failed.report, "omo.rpc"), "warn");
		strictEqual(detail(failed.report, "omo.rpc"), "확인 실패");
		deepStrictEqual(failed.report.rpcDaemons, []);
	} },
	{ name: "consent-is-bad-when-missing-or-stale-and-off-for-a-checkout", run: async (modules) => {
		const missing = await collectWith(modules, { deps: { consent: () => ({ state: "missing", version: null, noticeVersion: 1 }) } });
		strictEqual(status(missing.report, "consent"), "bad");
		strictEqual(detail(missing.report, "consent"), "없음. `zigmini consent`를 실행하세요");
		strictEqual(missing.report.ok, false);
		const stale = await collectWith(modules, { deps: { consent: () => ({ state: "stale", version: 1, noticeVersion: 2 }) } });
		strictEqual(status(stale.report, "consent"), "bad");
		strictEqual(detail(stale.report, "consent"), "만료(동의한 버전 1, 지금 2). `zigmini consent`를 실행하세요");
		const skipped = await collectWith(modules, { deps: { consent: () => ({ state: "skipped", version: null, noticeVersion: null }) } });
		strictEqual(status(skipped.report, "consent"), "off");
		strictEqual(detail(skipped.report, "consent"), "checkout 실행");
		strictEqual(skipped.report.ok, true);
		strictEqual(detail((await collectWith(modules)).report, "consent"), "안내문 버전 1");
	} },
	{ name: "the-cleanup-candidate-count-appears-only-when-the-cleanup-hook-exists", run: async (modules) => {
		const counted = await collectWith(modules, { deps: { housekeeping: () => ({ gc: 3, reconcile: 2 }) } });
		deepStrictEqual(cleanupItems(counted.report), [
			{ id: "gc", label: "정리 후보 (회수)", status: "info", detail: "3개" },
			{ id: "reconcile", label: "정리 후보 (상태 정리)", status: "info", detail: "2개" },
		]);
		deepStrictEqual([counted.report.gcCandidates, counted.report.reconcileCandidates], [3, 2]);
		const unread = await collectWith(modules, { deps: { housekeeping: async () => ({ unchecked: "까닭" }) } });
		deepStrictEqual(cleanupItems(unread.report), [
			{ id: "gc", label: "정리 후보 (회수)", status: "warn", detail: "확인하지 못함: 까닭" },
			{ id: "reconcile", label: "정리 후보 (상태 정리)", status: "warn", detail: "확인하지 못함: 까닭" },
		]);
		deepStrictEqual([unread.report.gcCandidates, unread.report.reconcileCandidates], [null, null]);
		const without = await collectWith(modules);
		deepStrictEqual(cleanupItems(without.report), []);
		deepStrictEqual([without.report.gcCandidates, without.report.reconcileCandidates], [null, null]);
	} },
	{ name: "bug-982-the-last-line-names-every-warning-and-the-exit-code-stays", run: async (modules) => {
		const last = async (deps: Partial<DoctorModule.DoctorDeps>) => {
			const system = doctorSystem(modules.launchd, { deps });
			const report = await modules.doctor.collect(system.deps, context());
			return { line: modules.doctor.render(report).trimEnd().split("\n").at(-1), ok: report.ok, code: await modules.doctor.doctorCommand([], system.deps, context()) };
		};
		const housekeeping = () => ({ unchecked: "까닭" });
		const consent = () => ({ state: "missing", version: null, noticeVersion: 1 }) as const;
		const warned = (names: string) => ({ line: `이상은 없지만 경고가 있습니다: ${names}. 위의 설명을 확인하세요.`, ok: true, code: 0 });
		deepStrictEqual(await last({ housekeeping: () => ({ gc: 0, reconcile: 0 }) }), { line: "모두 정상입니다.", ok: true, code: 0 });
		// Until bug 982 this line said that all was well: only what could not be checked was named.
		deepStrictEqual(await last({ diskFree: () => 1 * GIB }), warned("디스크 여유"));
		deepStrictEqual(await last({ housekeeping, diskFree: () => 1 * GIB }), warned("디스크 여유, 정리 후보 (회수), 정리 후보 (상태 정리)"));
		deepStrictEqual(await last({ consent }), { line: "이상: 권한 동의", ok: false, code: 1 });
		deepStrictEqual(await last({ consent, diskFree: () => 1 * GIB }), { line: "이상: 권한 동의. 경고: 디스크 여유", ok: false, code: 1 });
	} },
	{ name: "an-error-status-an-unreadable-answer-and-no-connection-each-give-their-own-reason", run: async (modules) => {
		let answer = () => new Response("no", { status: 500 });
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => answer() });
		// Promises a longer body than it sends, then hangs up: the connection breaks while the body is read.
		const cut = createServer((socket) => socket.once("data", () => socket.end("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{\"roles\":")));
		try {
			await new Promise<void>((done) => cut.listen(0, "127.0.0.1", done));
			const unchecked = (reason: string) => [`확인하지 못함: ${reason}`, `확인하지 못함: ${reason}`];
			deepStrictEqual(await cleanupDetails(modules, server.port!), unchecked("게이트웨이가 오류로 답함 (HTTP 500)"));
			answer = () => new Response("busy", { status: 503 });
			deepStrictEqual(await cleanupDetails(modules, server.port!), unchecked("게이트웨이가 오류로 답함 (HTTP 503)"));
			answer = () => new Response("<html>");
			deepStrictEqual(await cleanupDetails(modules, server.port!), unchecked("게이트웨이의 답을 읽지 못함"));
			answer = () => Response.json({ roles: { gc: { total: 5 } } });
			deepStrictEqual(await cleanupDetails(modules, server.port!), unchecked("게이트웨이의 답을 읽지 못함"));
			answer = () => Response.json({ roles: { reconcile: { total: 2 }, gc: { total: 5 } } });
			deepStrictEqual(await cleanupDetails(modules, server.port!), ["5개", "2개"]);
			deepStrictEqual(await cleanupDetails(modules, (cut.address() as AddressInfo).port), unchecked("게이트웨이가 답하지 않음"));
			const closed = server.port!;
			server.stop(true);
			deepStrictEqual(await cleanupDetails(modules, closed), unchecked("게이트웨이가 답하지 않음"));
		} finally {
			server.stop(true);
			cut.close();
		}
	} },
	{ name: "a-timeout-is-reported-as-the-60-second-limit", run: (modules) => {
		strictEqual(modules.doctor.uncheckedReason(new DOMException("The operation timed out.", "TimeoutError")), "60초 안에 검사가 끝나지 않음");
		strictEqual(modules.doctor.uncheckedReason(new DOMException("The operation was aborted.", "AbortError")), "게이트웨이가 답하지 않음");
		strictEqual(modules.doctor.uncheckedReason(new SyntaxError("Unexpected token")), "게이트웨이의 답을 읽지 못함");
		strictEqual(modules.doctor.uncheckedReason(new TypeError("fetch failed")), "게이트웨이가 답하지 않음");
	} },
	{ name: "fix-targets-are-only-the-broken-agents-and-never-a-schema-or-consent-problem", run: async (modules) => {
		const targets = async (options?: DoctorOptions) => modules.doctor.fixTargets((await collectWith(modules, options)).report);
		deepStrictEqual(await targets(), []);
		deepStrictEqual(await targets({ loaded: { [GATEWAY]: 1001 } }), ["bridge"]);
		deepStrictEqual(await targets({ loaded: { [BRIDGE]: 1002 } }), ["gateway"]);
		deepStrictEqual(await targets({ health: () => ({ status: 503, omo: "ready", voice: "off" }) }), ["gateway"]);
		deepStrictEqual(await targets({ health: () => ({ status: 200, omo: "starting", voice: "off" }) }), ["bridge"]);
		deepStrictEqual(await targets({ health: () => ({ status: 200, omo: "schema_too_new", voice: "off" }) }), []);
		deepStrictEqual(await targets({ health: () => null }), ["gateway"]);
		deepStrictEqual(await targets({ deps: { consent: () => ({ state: "missing", version: null, noticeVersion: 1 }) } }), []);
		deepStrictEqual(await targets({ health: () => ({ ...READY, voice: "on" }), deps: { probe: async () => false } }), []);
		deepStrictEqual(await targets({ loaded: {}, files: {} }), ["gateway", "bridge"]);
		deepStrictEqual(await targets({ deps: { portOpen: async () => false } }), ["bridge"]);
		deepStrictEqual(await targets({ loaded: { [GATEWAY]: 1001 }, deps: { portOpen: async () => true } }), ["bridge"]);
	} },
	{ name: "fix-boots-an-unregistered-bridge-from-its-plist-and-never-touches-the-gateway", run: async (modules) => {
		const system = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001 } });
		const code = await modules.doctor.doctorCommand(["--fix"], system.deps, context());
		strictEqual(code, 0);
		deepStrictEqual(mutating(system.fake), [`bootstrap gui/501 ${BRIDGE_PLIST}`]);
		ok(system.fake.stdout.includes("다시 띄움: com.zigmini.qa-9.bridge\n"));
		ok(system.fake.stdout.endsWith("모두 정상입니다.\n"));
		strictEqual(system.fake.stderr, "");
		strictEqual(system.fake.alive.has(1001), true);
	} },
	{ name: "fix-kickstarts-a-registered-but-stopped-agent-with-k", run: async (modules) => {
		const system = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001, [BRIDGE]: null } });
		const code = await modules.doctor.doctorCommand(["--fix"], system.deps, context());
		strictEqual(code, 0);
		deepStrictEqual(mutating(system.fake), [`kickstart -k gui/501/${BRIDGE}`]);
		strictEqual(system.fake.alive.has(1001), true);
	} },
	{ name: "fix-leaves-a-foreign-plist-and-a-missing-plist-alone-and-still-exits-1", run: async (modules) => {
		const foreign = doctorSystem(modules.launchd, { files: { ...installedFiles(modules.launchd), [GATEWAY_PLIST]: legacyPlist("/old/checkout", GATEWAY) }, loaded: { [BRIDGE]: 1002 } });
		strictEqual(await modules.doctor.doctorCommand(["--fix", "--json"], foreign.deps, context()), 1);
		deepStrictEqual(mutating(foreign.fake), []);
		deepStrictEqual((JSON.parse(foreign.fake.stdout) as Report).fix, { targets: ["gateway"], failed: ["gateway"] });
		ok(foreign.fake.stderr.includes(`${GATEWAY}: 이 패키지의 plist가 아니라 고치지 않습니다: ${GATEWAY_PLIST}`));
		const missing = doctorSystem(modules.launchd, { files: { [GATEWAY_PLIST]: installedFiles(modules.launchd)[GATEWAY_PLIST]! }, loaded: { [GATEWAY]: 1001 } });
		strictEqual(await modules.doctor.doctorCommand(["--fix", "--json"], missing.deps, context()), 1);
		deepStrictEqual(mutating(missing.fake), []);
		deepStrictEqual((JSON.parse(missing.fake.stdout) as Report).fix, { targets: ["bridge"], failed: ["bridge"] });
		ok(missing.fake.stderr.includes(`${BRIDGE}: plist가 없습니다. \`zigmini start\`로 등록하세요`));
	} },
	{ name: "fix-reports-a-failed-launchctl-call-and-skips-the-ready-wait", run: async (modules) => {
		const system = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001 } });
		const launchctl = system.deps.launchctl;
		const failing: DoctorModule.DoctorDeps = { ...system.deps, launchctl: (args) => args[0] === "bootstrap" ? { code: 5, stdout: "", stderr: "Bootstrap failed\n" } : launchctl(args) };
		strictEqual(await modules.doctor.doctorCommand(["--fix", "--json"], failing, context()), 1);
		ok(system.fake.stderr.includes(`${BRIDGE} 복구 실패: Bootstrap failed`));
		strictEqual(system.fake.healthCalls, 2);
		const report = JSON.parse(system.fake.stdout) as Report;
		deepStrictEqual(report.fix, { targets: ["bridge"], failed: ["bridge"] });
	} },
	{ name: "fix-with-nothing-fixable-says-so-and-changes-nothing", run: async (modules) => {
		const system = doctorSystem(modules.launchd, { deps: { consent: () => ({ state: "missing", version: null, noticeVersion: 1 }) } });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], system.deps, context()), 1);
		deepStrictEqual(mutating(system.fake), []);
		ok(system.fake.stderr.includes("--fix로 고칠 수 있는 이상 구성요소가 없습니다.\n"));
		const healthy = doctorSystem(modules.launchd);
		strictEqual(await modules.doctor.doctorCommand(["--fix"], healthy.deps, context()), 0);
		strictEqual(healthy.fake.stderr, "");
		strictEqual(healthy.fake.healthCalls, 1);
	} },
	...(["connecting", "disconnected"] as const).map((omo): Guard<Modules> => ({ name: `bug-1018-a-gateway-that-is-${omo}-gets-time-to-connect-and-the-bridge-keeps-its-pid`, run: async (modules) => {
		// 40 seconds: longer than the longest pause between two tries of the gateway.
		for (const argv of [["--fix"], [], ["--fix", "--json"]]) {
			const { system, code } = await connects(modules, argv, omo, 40_000);
			deepStrictEqual([code, mutating(system.fake), system.fake.loaded.get(BRIDGE), system.fake.deps.now()], [0, [], 1002, 40_000], argv.join(" "));
			const json = argv.includes("--json");
			strictEqual(json ? system.fake.stderr : system.fake.stdout.split("zigmini 상태")[0], CONNECT_NOTE);
			if (json) strictEqual((JSON.parse(system.fake.stdout) as Report).ok, true);
			else ok(system.fake.stdout.endsWith("모두 정상입니다.\n"), system.fake.stdout);
		}
	} })),
	{ name: "bug-1018-a-gateway-that-never-connects-is-bad-after-60-seconds-and-only-then-is-the-bridge-started-again", run: async (modules) => {
		const plain = await connects(modules, [], "connecting", Number.POSITIVE_INFINITY);
		deepStrictEqual([plain.code, mutating(plain.system.fake), plain.system.fake.deps.now()], [1, [], 60_000]);
		ok(plain.system.fake.stdout.includes("[이상] 엔진 연결  omo=connecting\n"), plain.system.fake.stdout);
		const fixing = await connects(modules, ["--fix", "--json"], "disconnected", Number.POSITIVE_INFINITY, { restartConnects: true });
		deepStrictEqual([fixing.code, mutating(fixing.system.fake), fixing.system.fake.deps.now()], [0, [`kickstart -k gui/501/${BRIDGE}`], 60_000]);
		deepStrictEqual((JSON.parse(fixing.system.fake.stdout) as Report).fix, { targets: ["bridge"], failed: [] });
	} },
	{ name: "bug-1018-there-is-no-wait-for-what-time-does-not-mend", run: async (modules) => {
		const waited = async (health: LaunchdModule.HealthSummary | null, options: DoctorOptions = {}) => {
			const system = doctorSystem(modules.launchd, { health: () => health, ...options });
			strictEqual(await modules.doctor.doctorCommand([], system.deps, context()), 1);
			return [system.fake.deps.now(), system.fake.stdout.includes(CONNECT_NOTE)];
		};
		const connecting = { status: 200, omo: "connecting", voice: "off" };
		deepStrictEqual(await waited(connecting), [60_000, true]);
		deepStrictEqual(await waited(connecting, { loaded: { [GATEWAY]: 1001, [BRIDGE]: null }, deps: { portOpen: async () => true } }), [0, false], "launchd does not run the bridge");
		deepStrictEqual(await waited(connecting, { deps: { portOpen: async () => false } }), [0, false], "the port of the bridge is closed");
		deepStrictEqual(await waited({ ...connecting, status: 503 }), [0, false], "the gateway itself is broken");
		for (const health of [null, { ...connecting, omo: "schema_too_new" }, { ...connecting, omo: null }]) deepStrictEqual(await waited(health), [0, false], JSON.stringify(health));
	} },
	{ name: "bug-1018-a-bridge-that-ends-during-the-wait-is-started-again", run: async (modules) => {
		const { system, code } = await connects(modules, ["--fix"], "connecting", Number.POSITIVE_INFINITY, { restartConnects: true, bridgeEndsAt: 20_000 });
		deepStrictEqual([code, mutating(system.fake)], [0, [`kickstart -k gui/501/${BRIDGE}`]]);
	} },
	{ name: "json-output-is-parseable-exits-by-the-report-and-keeps-fix-notes-on-stderr", run: async (modules) => {
		const good = doctorSystem(modules.launchd);
		strictEqual(await modules.doctor.doctorCommand(["--json"], good.deps, context()), 0);
		const parsed = JSON.parse(good.fake.stdout) as Report;
		strictEqual(parsed.ok, true);
		strictEqual(parsed.consent.version, 1);
		strictEqual(parsed.fix, undefined);
		strictEqual(good.fake.stdout, `${JSON.stringify(parsed, null, 2)}\n`);
		const bad = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001 } });
		strictEqual(await modules.doctor.doctorCommand(["--json"], bad.deps, context()), 1);
		strictEqual((JSON.parse(bad.fake.stdout) as Report).ok, false);
		deepStrictEqual(mutating(bad.fake), []);
		const fixing = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001 } });
		strictEqual(await modules.doctor.doctorCommand(["--fix", "--json"], fixing.deps, context()), 0);
		ok(fixing.fake.stderr.includes("다시 띄움: com.zigmini.qa-9.bridge\n"));
		deepStrictEqual((JSON.parse(fixing.fake.stdout) as Report).fix, { targets: ["bridge"], failed: [] });
	} },
	{ name: "text-output-marks-each-status-and-lists-the-bad-components", run: async (modules) => {
		const system = doctorSystem(modules.launchd, { loaded: { [GATEWAY]: 1001 }, deps: { diskFree: () => 1 * GIB } });
		strictEqual(await modules.doctor.doctorCommand([], system.deps, context()), 1);
		const text = system.fake.stdout;
		ok(text.startsWith("zigmini 상태\n"));
		ok(text.includes("  [이상] com.zigmini.qa-9.bridge  plist는 있으나 launchd에 올라 있지 않음\n"));
		ok(text.includes("  [정상] com.zigmini.qa-9.gateway  pid 1001\n"));
		ok(text.includes("  [경고] 디스크 여유  1.0GB\n"));
		ok(text.includes("  [꺼짐(설정)] STT\n"));
		ok(text.includes("  [정보] 게이트웨이 통계  승인된 기기 2, 대화 턴 7, 제공자 1\n"));
		ok(text.endsWith("\n이상: com.zigmini.qa-9.bridge, 브리지 포트. 경고: 디스크 여유\n"));
	} },
	{ name: "an-unknown-argument-exits-2-with-the-usage-and-checks-nothing", run: async (modules) => {
		for (const argv of [["--force"], ["--json", "extra"], ["fix"]]) {
			const system = doctorSystem(modules.launchd);
			strictEqual(await modules.doctor.doctorCommand(argv, system.deps, context()), 2);
			ok(system.fake.stderr.includes(`잘못된 인자: ${argv.join(" ")}\n사용법: zigmini doctor [--json] [--fix]\n`));
			deepStrictEqual([system.fake.calls, system.fake.stdout, system.ports], [[], "", []]);
		}
	} },
	{ name: "voice-on-but-not-installed-warns-and-installed-or-off-voice-does-not", run: async (modules) => {
		const install = async (on: boolean, installed: boolean) => (await collectWith(modules, { deps: { voiceInstall: () => ({ on, installed }) } })).report;
		const missing = await install(true, false);
		deepStrictEqual(missing.items.find((item) => item.id === "voice.install"), { id: "voice.install", label: "음성 설치", status: "warn", detail: modules.doctor.VOICE_NOT_INSTALLED });
		for (const [on, installed] of [[true, true], [false, false], [false, true]] as const) {
			strictEqual(status(await install(on, installed), "voice.install"), undefined, `on=${on} installed=${installed}`);
		}
		strictEqual(status((await collectWith(modules, { deps: { voiceInstall: () => null } })).report, "voice.install"), undefined);
	} },
	{ name: "doctor-counts-must-be-whole-non-negative-numbers", run: ({ doctor }) => {
		const body = { devices: { approved: 2 }, conversations: { turns: 0 }, providers: 3 };
		deepStrictEqual(doctor.parseCounts(body), body);
		for (const broken of [null, "x", 5, {}, { ...body, providers: -1 }, { ...body, providers: 1.5 }, { ...body, providers: "3" }, { ...body, devices: {} },
			{ ...body, devices: null }, { ...body, conversations: { turns: -1 } }, { ...body, conversations: undefined }]) strictEqual(doctor.parseCounts(broken), null);
		deepStrictEqual(doctor.parseCounts({ ...body, extra: "id-123" }), body);
		// Bug 825: whether a phone uses the encrypted port. An older gateway does not say, and nothing else counts as an answer.
		for (const encrypted of [true, false]) deepStrictEqual(doctor.parseCounts({ ...body, devices: { approved: 2, encrypted } }), { ...body, devices: { approved: 2, encrypted } });
		for (const encrypted of [undefined, null, 1, "true"]) deepStrictEqual(doctor.parseCounts({ ...body, devices: { approved: 2, encrypted } }), body);
	} },
	{ name: "the-engine-folder-is-a-single-name-directly-below-the-omo-folder", run: ({ doctor }) => {
		strictEqual(doctor.engineFolder("/h/omo", "5.1.30-zgw"), "5.1.30-zgw");
		strictEqual(doctor.engineFolder("/h/omo", "/h/omo/5.1.30"), "5.1.30");
		strictEqual(doctor.engineFolder("/h/omo", "../elsewhere"), null);
		strictEqual(doctor.engineFolder("/h/omo", "/h/other/5.1.30"), null);
		strictEqual(doctor.engineFolder("/h/omo", "5.1.30/nested"), null);
		strictEqual(doctor.engineFolder("/h/omo", "."), null);
		strictEqual(doctor.engineFolder("/h/omo", "/h/omo"), null);
	} },
	{ name: "a-single-unknown-rule-id-already-warns-and-none-adds-no-item", run: async (modules) => {
		const one = await collectWith(modules, { deps: { unknownRuleIds: () => ["eeeeee"] } });
		strictEqual(status(one.report, "rules.mapping"), "warn");
		ok(detail(one.report, "rules.mapping").includes("(eeeeee)"));
		const none = await collectWith(modules, { deps: { unknownRuleIds: () => [] } });
		strictEqual(status(none.report, "rules.mapping"), undefined);
	} },
	{ name: "bug-513-the-install-list-item-shows-clean-file-tangled-and-unreadable-lists", run: async (modules) => {
		const item = modules.doctor.installListItem;
		deepStrictEqual(item({ spec: "2.0.0-beta", lockLines: 1, resolved: "2.0.0-beta", installed: "2.0.0-beta" }),
			{ id: "install.list", label: "설치 목록", status: "ok", detail: "zigmini 2.0.0-beta (2.0.0-beta)" });
		strictEqual(item({ spec: "/k/zigmini-2.1.0-beta.dev.3.gabc1234.tgz", lockLines: 1, resolved: "/k/zigmini-2.1.0-beta.dev.3.gabc1234.tgz", installed: "2.1.0-beta.dev.3.gabc1234" }).status, "info");
		const tangled = item({ spec: "/u/prev-2.0.0-beta.tgz", lockLines: 2, resolved: "/u/prev-2.0.0-beta.tgz", installed: "2.0.0-beta" });
		deepStrictEqual([tangled.status, tangled.detail], ["bad", "bun.lock에 zigmini가 2번 있습니다. `zigmini doctor --fix`로 정리합니다"]);
		strictEqual(item(null).status, "info");
		const absent = await collectWith(modules);
		deepStrictEqual([status(absent.report, "install.list"), status(absent.report, "runtime.slots")], [undefined, undefined], "a checkout has neither item");
	} },
	{ name: "bug-513-fix-repairs-a-tangled-install-list-without-restarting-anything", run: async (modules) => {
		const tangled: InstallList = { spec: "/u/prev-2.0.0-beta.tgz", lockLines: 2, resolved: "/u/prev-2.0.0-beta.tgz", installed: "2.0.0-beta" };
		const clean: InstallList = { spec: "2.0.0-beta", lockLines: 1, resolved: "2.0.0-beta", installed: "2.0.0-beta" };
		let current = tangled;
		const repairs: InstallList[] = [];
		const deps = { installList: () => current, repairInstallList: async (list: InstallList) => {
			repairs.push(list);
			current = clean;
			return { command: "bun add -g zigmini@2.0.0-beta", code: 0, after: clean, fixed: true, detail: "" };
		} };
		const check = doctorSystem(modules.launchd, { deps });
		strictEqual(await modules.doctor.doctorCommand([], check.deps, context()), 1, "a tangled list is a problem");
		deepStrictEqual(repairs, [], "doctor without --fix only checks");
		const fixing = doctorSystem(modules.launchd, { deps });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], fixing.deps, context()), 0);
		deepStrictEqual(repairs, [tangled]);
		ok(fixing.fake.stdout.includes("설치 목록 정리: bun add -g zigmini@2.0.0-beta\n"), fixing.fake.stdout);
		ok(fixing.fake.stdout.includes("[정상] 설치 목록  zigmini 2.0.0-beta (2.0.0-beta)"), fixing.fake.stdout);
		deepStrictEqual(mutating(fixing.fake), [], "no launchd agent is touched");
		strictEqual(fixing.fake.stderr.includes("--fix로 고칠 수 있는"), false);
		current = tangled;
		const offline = doctorSystem(modules.launchd, { deps: { installList: () => tangled, repairInstallList: async () =>
			({ command: "bun add -g zigmini@2.0.0-beta", code: 1, after: tangled, fixed: false, detail: "error: ConnectionRefused downloading package manifest zigmini" }) } });
		strictEqual(await modules.doctor.doctorCommand(["--fix", "--json"], offline.deps, context()), 1);
		ok(offline.fake.stderr.includes("설치 목록을 정리하지 못했습니다(bun add -g zigmini@2.0.0-beta: error: ConnectionRefused downloading package manifest zigmini)"), offline.fake.stderr);
		strictEqual(offline.fake.stderr.includes("--fix로 고칠 수 있는"), false);
		deepStrictEqual((JSON.parse(offline.fake.stdout) as Report).fix, { targets: [], failed: [] });
		const clean2 = doctorSystem(modules.launchd, { deps: { installList: () => clean, repairInstallList: async () => { throw new Error("must not repair a clean list"); } } });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], clean2.deps, context()), 0);
		strictEqual(clean2.fake.stdout.includes("설치 목록 정리"), false);
	} },
	{ name: "improvement-1027-a-mac-without-a-working-git-is-warned-and-fix-brings-one", run: async (modules) => {
		let ready = false, brought = 0;
		const without = doctorSystem(modules.launchd, { deps: { gitReady: () => ready, bringGit: async () => { brought++; ready = true; } } });
		const report = await modules.doctor.collect(without.deps, context());
		deepStrictEqual([status(report, "git"), report.ok], ["warn", true]);
		ok(detail(report, "git").includes("`zigmini doctor --fix`"));
		strictEqual(await modules.doctor.doctorCommand([], without.deps, context()), 0);
		strictEqual(brought, 0);
		strictEqual(await modules.doctor.doctorCommand(["--fix"], without.deps, context()), 0);
		strictEqual(brought, 1);
		ok(without.fake.stdout.includes("Git을 설치했습니다"), without.fake.stdout);
		strictEqual(status(await modules.doctor.collect(without.deps, context()), "git"), undefined);
		const offline = doctorSystem(modules.launchd, { deps: { gitReady: () => false, bringGit: async () => { throw new Error("download_failed: github.com: http_503"); } } });
		await modules.doctor.doctorCommand(["--fix"], offline.deps, context());
		ok(offline.fake.stderr.includes("Git을 설치하지 못했습니다: download_failed: github.com: http_503"), offline.fake.stderr);
		strictEqual(offline.fake.stdout.includes("Git을 설치했습니다"), false);
		const fine = doctorSystem(modules.launchd, { deps: { gitReady: () => true, bringGit: async () => { throw new Error("must_not_bring"); } } });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], fine.deps, context()), 0);
		strictEqual(fine.fake.stderr.includes("must_not_bring"), false);
	} },
	{ name: "bug-513-stale-slots-warn-and-fix-clears-them-unless-an-update-runs", run: async (modules) => {
		const cleared: string[] = [];
		const stale = doctorSystem(modules.launchd, { deps: { staleSlots: async () => cleared.length === 0 ? ["a(starting)"] : [], clearStaleSlots: async () => { cleared.push("a"); return ["a"]; } } });
		const { report } = { report: await modules.doctor.collect(stale.deps, context()) };
		deepStrictEqual([status(report, "runtime.slots"), report.ok], ["warn", true]);
		ok(detail(report, "runtime.slots").includes("슬롯 a(starting)"));
		strictEqual(await modules.doctor.doctorCommand(["--fix"], stale.deps, context()), 0);
		deepStrictEqual(cleared, ["a"]);
		ok(stale.fake.stdout.includes("슬롯 정리: a\n"), stale.fake.stdout);
		ok(stale.fake.stdout.includes("[정상] 실행 세대 슬롯  남은 슬롯 없음"), stale.fake.stdout);
		const busy = doctorSystem(modules.launchd, { deps: { staleSlots: async () => ["a(starting)"], clearStaleSlots: async () => null } });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], busy.deps, context()), 0);
		ok(busy.fake.stderr.includes("업데이트가 진행 중이거나 끝났는지 확인하지 못해 슬롯을 정리하지 않았습니다.\n"), busy.fake.stderr);
		const plain = doctorSystem(modules.launchd, { deps: { staleSlots: async () => ["a(starting)"], clearStaleSlots: async () => { throw new Error("must not clear without --fix"); } } });
		strictEqual(await modules.doctor.doctorCommand([], plain.deps, context()), 0);
		const none = doctorSystem(modules.launchd, { deps: { staleSlots: async () => [], clearStaleSlots: async () => { throw new Error("must not clear without a stale slot"); } } });
		strictEqual(await modules.doctor.doctorCommand(["--fix"], none.deps, context()), 0);
		strictEqual(none.fake.stdout.includes("슬롯 정리"), false);
		const unreadable = await collectWith(modules, { deps: { staleSlots: async () => null } });
		strictEqual(status(unreadable.report, "runtime.slots"), undefined);
	} },
	...heavySlotGuards(),
	...borrowed(windowsDoctor, ({ doctor, launchd }: Modules) => ({ doctor, launchd }),
		"a-healthy-pc-shows-the-mac-items-that-apply-and-its-own-and-nothing-of-launchd-or-voice",
		"a-dead-supervisor-is-bad-and-its-services-are-unknown-not-down",
		"a-pc-without-a-model-account-is-sent-to-the-web-page-and-to-no-terminal-command",
		"a-gateway-without-its-engine-restarts-the-bridge-only-when-the-bridges-engine-is-gone",
		"fix-restarts-the-broken-service-alone-and-a-healthy-pc-not-at-all"),
];

const SLOTS_NOW = Date.parse("2026-12-22T00:00:00.000Z");
const HEAVY_REASONS: Readonly<Record<string, string>> = {
	normal: "정상", cpu_busy: "CPU 사용 많음", memory_low: "메모리 부족", memory_pressure: "메모리 압박", memory_critical: "메모리 매우 부족",
	swap_growth: "스왑 증가", disk_low: "디스크 여유 적음", disk_blocked: "디스크 부족, 새 명령 멈춤", default: "기본값",
};

async function withSlots(on: boolean | null, run: (dir: string) => void | Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-doctor-heavy-"));
	const dir = join(home, "heavy-slots");
	try {
		if (on !== null) {
			mkdirSync(dir);
			writeFileSync(join(dir, ".switch"), on ? "on\n" : "off\n");
		}
		await run(dir);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function publish(dir: string, total: number, reason: string, ageMs: number, growth: { readonly ceiling?: number; readonly lacks?: string } = {}): void {
	writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total, reason, ...growth, at: new Date(SLOTS_NOW - ageMs).toISOString() }));
}

function heavySlotGuards(): readonly Guard<Modules>[] {
	return [
		{ name: "heavy-slots-item-with-a-fresh-capacity-file-is-ok-with-used-total-and-the-reason-word", run: async (modules) => withSlots(true, (dir) => {
			publish(dir, 3, "cpu_busy", 0);
			deepStrictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), { id: "heavy-slots", label: "헤비슬롯", status: "ok", detail: "0/3 (CPU 사용 많음)" });
			strictEqual(claim(dir, "test-1", process.pid), true);
			strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.detail, "1/3 (CPU 사용 많음)");
			publish(dir, 3, "cpu_busy", 60_000);
			strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.status, "ok");
		}) },
		{ name: "every-reason-word-has-its-korean-text-and-an-unknown-word-shows-no-reason-part", run: async (modules) => withSlots(true, (dir) => {
			for (const [reason, korean] of Object.entries(HEAVY_REASONS)) {
				publish(dir, 2, reason, 0);
				strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.detail, `0/2 (${korean})`, reason);
			}
			publish(dir, 4, "a_newer_word", 0);
			strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.detail, "0/4");
		}) },
		{ name: "993-below-the-most-slots-the-item-says-that-they-can-come-back-or-what-is-lacking-and-that-running-commands-go-on", run: async (modules) => withSlots(true, (dir) => {
			const detail = (total: number, reason: string, growth: { readonly ceiling?: number; readonly lacks?: string }) => {
				publish(dir, total, reason, 0, growth);
				return modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.detail;
			};
			strictEqual(detail(1, "normal", { ceiling: 4 }), "0/1 (최대 4개까지 다시 늘릴 수 있음)");
			strictEqual(detail(3, "normal", { ceiling: 4, lacks: "memory" }), "0/3 (빈 메모리가 적어 최대 4개까지 아직 늘리지 못함)");
			strictEqual(detail(3, "normal", { ceiling: 4, lacks: "cpu" }), "0/3 (CPU 사용이 많아 최대 4개까지 아직 늘리지 못함)");
			deepStrictEqual([detail(4, "normal", { ceiling: 4 }), detail(1, "memory_low", { ceiling: 4 }), detail(1, "normal", { ceiling: 4, lacks: "a_newer_word" })], ["0/4 (정상)", "0/1 (메모리 부족)", "0/1 (정상)"]);
			for (const [name, pid] of [["test-1", process.pid], ["test-2", process.ppid]] as const) strictEqual(claim(dir, name, pid), true);
			strictEqual(detail(1, "normal", { ceiling: 4 }), "2/1 (최대 4개까지 다시 늘릴 수 있음, 먼저 시작한 명령은 끝까지 돕니다)");
			strictEqual(detail(2, "normal", { ceiling: 2 }), "2/2 (정상)");
		}) },
		{ name: "a-stale-missing-or-malformed-capacity-file-with-the-switch-on-warns-that-the-default-2-is-used", run: async (modules) => withSlots(true, (dir) => {
			const warned = { id: "heavy-slots", label: "헤비슬롯", status: "warn", detail: "기본값 2 사용 (사용 중 0/2)" };
			deepStrictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), warned);
			publish(dir, 5, "normal", 60_001);
			deepStrictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), warned);
			writeFileSync(join(dir, ".capacity.json"), "{ not json");
			deepStrictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), warned);
			strictEqual(claim(dir, "test-1", process.pid), true);
			strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW)?.detail, "기본값 2 사용 (사용 중 1/2)");
		}) },
		{ name: "heavy-slots-item-is-absent-with-the-switch-off-or-no-folder-and-doctor-creates-nothing", run: async (modules) => {
			await withSlots(null, (dir) => {
				strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), null);
				strictEqual(existsSync(dir), false);
			});
			await withSlots(false, (dir) => {
				publish(dir, 3, "normal", 0);
				strictEqual(modules.doctor.heavySlotsItem(dir, SLOTS_NOW), null);
			});
		} },
		{ name: "heavy-slots-item-only-reads-the-slot-folder", run: async (modules) => withSlots(true, (dir) => {
			publish(dir, 3, "normal", 0);
			strictEqual(claim(dir, "test-1", process.pid), true);
			const state = () => JSON.stringify(readdirSync(dir).sort().map((name) => [name, name.startsWith(".") ? readFileSync(join(dir, name), "utf8") : readdirSync(join(dir, name)).sort()]));
			const before = state();
			modules.doctor.heavySlotsItem(dir, SLOTS_NOW);
			modules.doctor.heavySlotsItem(dir, SLOTS_NOW + 120_000);
			strictEqual(state(), before);
		}) },
		{ name: "collect-puts-the-heavy-slots-item-right-after-disk-and-a-warn-does-not-fail-the-report", run: async (modules) => {
			const item = { id: "heavy-slots", label: "헤비슬롯", status: "warn", detail: "기본값 2 사용 (사용 중 0/2)" } as const;
			const { report } = await collectWith(modules, { deps: { heavySlots: () => item } });
			const ids = report.items.map((entry) => entry.id);
			strictEqual(ids[ids.indexOf("disk") + 1], "heavy-slots");
			deepStrictEqual(report.items.find((entry) => entry.id === "heavy-slots"), item);
			strictEqual(report.ok, true);
			for (const heavySlots of [() => null, undefined]) {
				const plain = await collectWith(modules, { deps: { heavySlots } });
				strictEqual(status(plain.report, "heavy-slots"), undefined);
			}
		} },
	];
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/doctor.ts", anchor: "export const MIN_FREE_BYTES", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "function launchdItem(" },
	{ file: "src/cli/doctor.ts", anchor: "async function voiceItems(" },
	{ file: "src/cli/doctor.ts", anchor: "export async function collect(" },
	{ file: "src/cli/doctor.ts", anchor: "export function fixTargets(" },
	// Bug 1018: a gateway that has not connected yet gets a bounded time before anything is called broken or started again.
	{ file: "src/cli/doctor.ts", anchor: "export const CONNECT_WAIT_MS", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "function notConnectedYet(" },
	{ file: "src/cli/launchd.ts", anchor: "const deadline = started + limitMs", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "export function render(" },
	{ file: "src/cli/doctor.ts", anchor: "async function fixOne(" },
	{ file: "src/cli/doctor.ts", anchor: "export async function doctorCommand(" },
	{ file: "src/cli/doctor.ts", anchor: "function count(" },
	{ file: "src/cli/doctor.ts", anchor: "export function parseCounts(" },
	{ file: "src/cli/doctor.ts", anchor: "export function engineFolder(" },
	{ file: "src/cli/doctor.ts", anchor: "const pinnedEngine = ()" },
	{ file: "src/cli/doctor.ts", anchor: "pinnedOmo: () => {" },
	{ file: "src/cli/doctor.ts", anchor: "export function installListItem(" },
	{ file: "src/cli/doctor.ts", anchor: "async function tidy(" },
	{ file: "src/cli/doctor.ts", anchor: "clearStaleSlots: async () => {" },
	{ file: "src/cli/doctor.ts", anchor: "if (deps.gitReady?.() === false)", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "if ((status(\"git\") === \"warn\"", lines: 5 },
	// Improvement 514 todo 16: the reason words moved to the list the CLI wait line shares.
	{ file: "src/heavy-words.ts", anchor: "function isReason" },
	{ file: "src/heavy-words.ts", anchor: "export function reasonWord" },
	{ file: "src/cli/doctor.ts", anchor: "export function heavySlotsItem(" },
	// Bug 896: the cleanup lines say why they were not checked.
	{ file: "src/cli/doctor.ts", anchor: "export const HOUSEKEEPING_LIMIT_MS", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "export function uncheckedReason(" },
	{ file: "src/cli/doctor.ts", anchor: "housekeeping: async () => {" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	doctor: await import(join(src, "cli", "doctor.ts")) as Modules["doctor"],
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
});
