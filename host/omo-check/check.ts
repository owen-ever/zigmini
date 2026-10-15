#!/usr/bin/env bun
/**
 * omo 버전 시험 (./check-omo.sh 가 부릅니다).
 *
 *   ./check-omo.sh [버전|latest]            그 omo 를 $ZGW_HOME/omo/<버전> 에 따로 설치하고(쓰던 omo 는 그대로)
 *                                          게이트웨이 연동 테스트와 단위 테스트를 돌려 결과를 보여 줍니다.
 *   ./check-omo.sh <버전> --accept          통과하면 그 버전을 게이트웨이가 쓰는 omo 로 고정하고(omo/current),
 *                                          src/engine/compat.json 을 갱신합니다. 브리지를 다시 띄워야 적용됩니다.
 *   ./check-omo.sh latest --nightly        매일 밤 자동 점검용. 새 버전이 없거나, 시험을 통과해 게이트웨이를 무사히
 *                                          올렸으면 조용히 끝납니다. 게이트웨이가 쉬고 있을 때만 올리고(06:30 까지 대기),
 *                                          올린 뒤 브리지가 살아 있는지 다시 확인합니다. 안 되면 이전 버전으로 되돌리고,
 *                                          스스로 못 푼 문제만 폰 알림으로 남깁니다(게이트웨이가 07:00 까지 보류).
 *                                          실패한 버전은 omo/blocked 에 적어 다음 밤에 다시 시도하지 않습니다.
 *   ./check-omo.sh --install-nightly       위 점검을 매일 04:00 에 돌리는 launchd 작업을 설치합니다.
 *
 * patches/omo-<버전>-gateway-port.manifest.json 이 있는 버전은 순정 설치를 그대로 두고, 그 복사본에 게이트웨이 패치를
 * 적용한 $ZGW_HOME/omo/<버전>-zgw 를 만들어 그것을 시험·고정합니다. 게이트웨이가 쓰는 omo 는 omo/current 하나로만 정합니다.
 *
 * 결과는 $ZGW_HOME/omo/checks/*.json 과 $ZGW_HOME/logs/omo-check.log 에 남습니다(홈은 src/runtime/paths.ts 가 정함).
 * ./check-omo.sh 는 ZGW_HOME 이 없으면 이 맥의 운영 홈을 넣어 실행합니다.
 */
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MaintenanceError, maintenanceRequest, type MaintenanceLease } from "../../src/maintenance.ts";
import { ENGINE_PACKAGE, omoAi } from "../../src/engine/omo-ai.ts";
import { acquire as acquireHeavySlot, isBypassed, needsSlot, slotDir, type Env, type Slot } from "../heavy-slot.ts";
import { buildFailureContext, failureFields, PS_ARGS, runSuites, type FailureContext, type HeldSlot, type SuiteSpec } from "./failure-context.ts";
import { resultLines, suiteResult, type SuiteResult } from "./suite-result.ts";
import { candidateReport, defaultAgentDir } from "./thread-gateway-schema.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const HOME = process.env.HOME ?? "";
const PATHS = runtimePaths();
const ZGW_HOME = PATHS.home;
const OMO_DIR = PATHS.omo;
const CURRENT = join(OMO_DIR, "current");
const CHECKS = join(OMO_DIR, "checks");
const LOG = join(PATHS.logs, "omo-check.log");
const COMPAT = join(ROOT, "src", "engine", "compat.json");
const GATEWAY = process.env.ZGW_TRUSTED_URL ?? "http://127.0.0.1:8700";
const PLIST_LABEL = "com.zigmini.omo-check";
const BLOCKED = join(OMO_DIR, "blocked");
const PATCHES = join(ROOT, "host", "omo-check", "patches");
const PATCHED_SUFFIX = "-zgw";
const TOKEN = PATHS.omoTokenFile;

function guard(body: Record<string, unknown>): Promise<MaintenanceLease> {
	return maintenanceRequest(
		GATEWAY,
		readFileSync(TOKEN, "utf8").trim(),
		body,
		AbortSignal.timeout(120_000),
	);
}

/** Only definite unfenced activity is retryable; unknown authority defers. */
async function acquire(nightly: boolean): Promise<MaintenanceLease> {
	for (;;) {
		if (
			nightly &&
			new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour12: false }) >= "06:30:00"
		) {
			throw new MaintenanceError("maintenance_window_closed");
		}
		const id = crypto.randomUUID();
		try {
			const lease = await guard({ operation: "acquire", id });
			if (lease.id !== id || lease.phase !== "held" || lease.failure) {
				throw new MaintenanceError("maintenance_acquisition_unproved");
			}
			return lease;
		} catch (error) {
			const retryable =
				error instanceof MaintenanceError &&
				[
					"maintenance_gateway_work",
					"maintenance_admission_pending",
					"maintenance_decisions_pending",
					"maintenance_command_unknown",
					"maintenance_transport_pending",
					"native_state_not_idle",
					"native_worker_not_idle",
					"native_native_run",
					"native_native_queue",
				].includes(error.code);
			if (
				!nightly ||
				!retryable ||
				new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour12: false }) >= "06:30:00"
			) {
				throw error;
			}
			await Bun.sleep(60_000);
		}
	}
}

/** Restart the fenced bridge's native child, never an unscoped shell script. */
async function restartAndVerify(lease: MaintenanceLease, version: string): Promise<MaintenanceLease> {
	const restarted = await guard({ ...lease, operation: "restart", step: crypto.randomUUID() });
	await Bun.sleep(60_000);
	const current = await guard({ operation: "status", id: lease.id });
	if (
		current.id !== lease.id ||
		current.epoch !== lease.epoch ||
		current.generation !== restarted.generation ||
		current.generation === lease.generation ||
		current.phase !== "mutating" ||
		current.failure ||
		current.binary !== realpathSync(binOf(version)) ||
		pinnedVersion() !== version
	) {
		throw new MaintenanceError("maintenance_restart_unproved");
	}
	return current;
}

/** Accept and nightly apply share one non-expiring ownership transaction. */
async function applyVersion(
	version: string,
	versions: { omo: string; senpi: string },
	previous: string | null,
	nightly: boolean,
): Promise<void> {
	if (nightly && previous === null) throw new MaintenanceError("maintenance_rollback_version_missing");
	const prevCompat = readFileSync(COMPAT, "utf8");
	let lease = await acquire(nightly);
	let pinAttempted = false;
	let restartAttempted = false;
	let releaseAttempted = false;
	try {
		lease = await guard({ ...lease, operation: "begin" });
		if (lease.phase !== "mutating") throw new MaintenanceError("maintenance_begin_unproved");
		pinAttempted = true;
		pin(version, versions);
		if (nightly) {
			restartAttempted = true;
			lease = await restartAndVerify(lease, version);
		}
		releaseAttempted = true;
		const released = await guard({ ...lease, operation: "release" });
		if (
			released.id !== lease.id ||
			released.generation !== lease.generation ||
			released.phase !== "released"
		) {
			throw new MaintenanceError("maintenance_release_unproved");
		}
	} catch (error) {
		if (releaseAttempted) throw error;
		lease = await guard({ operation: "status", id: lease.id });
		if (lease.failure === "restart_unconfirmed") {
			throw new MaintenanceError("maintenance_restart_unconfirmed");
		}
		if (pinAttempted) {
			if (existsSync(CURRENT) || pinnedVersion()) rmSync(CURRENT, { force: true });
			if (previous) symlinkSync(previous, CURRENT);
			writeFileSync(COMPAT, prevCompat);
			if (restartAttempted) {
				if (!previous) throw new MaintenanceError("maintenance_rollback_version_missing");
				lease = await restartAndVerify(lease, previous);
			}
		}
		const operation = lease.phase === "mutating" ? "release" : "cancel";
		const released = await guard({ ...lease, operation });
		if (released.phase !== "released") throw new MaintenanceError("maintenance_release_unproved");
		throw error;
	}
	log(`omo ${version} ${nightly ? "적용" : "고정"} 완료 (maintenance ${lease.id})`);
}

function log(line: string): void {
	const stamped = `[${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })}] ${line}`;
	console.log(stamped);
	mkdirSync(join(ZGW_HOME, "logs"), { recursive: true });
	appendFileSync(LOG, `${stamped}\n`);
}

function run(cmd: string[], env: Record<string, string | undefined> = {}, cwd = ROOT): { code: number; out: string; signal: string | null } {
	const merged = Object.entries({ ...process.env, ...env }).filter((entry): entry is [string, string] => entry[1] !== undefined);
	const p = Bun.spawnSync(cmd, { cwd, env: Object.fromEntries(merged), stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode ?? 1, out: p.stdout.toString() + p.stderr.toString(), signal: p.signalCode ?? null };
}

function binOf(version: string): string {
	return join(omoAi.installDir(ZGW_HOME, version), "node_modules", ".bin", "omo");
}

interface PatchManifest {
	patchRoot: string;
	patches: string[];
	files: { path: string; originalSha256: string; patchedSha256: string }[];
}

function manifestOf(version: string, patchDir = PATCHES): PatchManifest | null {
	const file = join(patchDir, `omo-${version}-gateway-port.manifest.json`);
	return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as PatchManifest) : null;
}

function mismatched(prefix: string, manifest: PatchManifest, side: "originalSha256" | "patchedSha256"): string[] {
	return manifest.files
		.filter((f) => {
			const file = join(prefix, f.path);
			return !existsSync(file) || new Bun.CryptoHasher("sha256").update(readFileSync(file)).digest("hex") !== f[side];
		})
		.map((f) => f.path);
}

/**
 * Builds <version>-zgw: a copy of the stock install with the gateway patches applied.
 * The stock install stays untouched; original and patched hashes must both match the manifest.
 */
export function buildPatched(version: string, omoDir = OMO_DIR, patchDir = PATCHES): string {
	const manifest = manifestOf(version, patchDir);
	if (!manifest) throw new Error(`omo ${version} 패치 매니페스트가 없습니다`);
	const target = `${version}${PATCHED_SUFFIX}`;
	const dest = join(omoDir, target);
	if (existsSync(dest)) {
		const bad = mismatched(dest, manifest, "patchedSha256");
		if (bad.length) throw new Error(`${dest} 가 매니페스트와 다릅니다: ${bad.join(", ")}`);
		return target;
	}
	const stock = join(omoDir, version);
	const changed = mismatched(stock, manifest, "originalSha256");
	if (changed.length) throw new Error(`순정 omo ${version} 가 매니페스트와 다릅니다: ${changed.join(", ")}`);
	const partial = `${dest}.partial`;
	rmSync(partial, { recursive: true, force: true });
	try {
		const copy = run(["cp", "-a", stock, partial]);
		if (copy.code !== 0) throw new Error(`복사 실패: ${copy.out.trim().slice(-300)}`);
		const patches = manifest.patches.map((p) => join(patchDir, p));
		for (const check of [["--check"], []]) {
			const r = run(["git", "apply", ...check, ...patches], {}, join(partial, manifest.patchRoot));
			if (r.code !== 0) throw new Error(`패치 적용 실패: ${r.out.trim().slice(-600)}`);
		}
		const bad = mismatched(partial, manifest, "patchedSha256");
		if (bad.length) throw new Error(`패치 결과가 매니페스트와 다릅니다: ${bad.join(", ")}`);
		renameSync(partial, dest);
	} finally {
		rmSync(partial, { recursive: true, force: true });
	}
	return target;
}

export function pinnedVersion(): string | null {
	try {
		return lstatSync(CURRENT).isSymbolicLink() ? readlinkSync(CURRENT) : null;
	} catch {
		return null;
	}
}

function resolveVersion(spec: string): string {
	const r = run(["npm", "view", `${ENGINE_PACKAGE}@${spec}`, "version"]);
	const version = r.out.trim().split("\n").pop()?.replace(/'/g, "").trim();
	if (r.code !== 0 || !version) throw new Error(`npm 에서 omo-ai@${spec} 을 찾지 못했습니다: ${r.out.trim().slice(-300)}`);
	return version;
}

function install(version: string): { omo: string; senpi: string } {
	const dir = omoAi.installDir(ZGW_HOME, version);
	if (!existsSync(binOf(version))) {
		log(`omo ${version} 을 ${dir} 에 설치합니다`);
		mkdirSync(dir, { recursive: true });
		const r = run(["npm", "install", "--prefix", dir, "--no-audit", "--no-fund", "--loglevel=error", `${ENGINE_PACKAGE}@${version}`]);
		if (r.code !== 0 || !existsSync(binOf(version))) throw new Error(`설치 실패: ${r.out.trim().slice(-600)}`);
	}
	const out = run([binOf(version), "--version"]).out;
	const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
	if (!m) throw new Error(`omo --version 결과를 읽지 못했습니다: ${out.trim().slice(-300)}`);
	return { omo: m[1] as string, senpi: m[2] as string };
}

export function suite(name: string, files: string[], env: Record<string, string | undefined>, cwd = ROOT): SuiteResult {
	// ZIGMINI_HOME would win over the ZGW_HOME in env (src/runtime/paths.ts order), so it is dropped; callers pass the resolved home as ZGW_HOME (suiteEnv).
	const r = run(["bun", "test", ...files], { ...env, ZIGMINI_HOME: undefined }, cwd);
	return suiteResult(name, r.code, r.signal ? `${r.out}\n(bun test가 신호 ${r.signal}로 끝났습니다)\n` : r.out);
}

async function notifyPhone(title: string, note: string): Promise<void> {
	try {
		const res = await fetch(`${GATEWAY}/api/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, note }) });
		if (!res.ok) log(`폰 알림 실패: ${res.status}`);
	} catch (error) {
		log(`폰 알림 실패: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function pin(version: string, versions: { omo: string; senpi: string }): void {
	if (existsSync(CURRENT) || pinnedVersion()) rmSync(CURRENT, { force: true });
	symlinkSync(version, CURRENT);
	writeFileSync(COMPAT, `${JSON.stringify({ omo: versions.omo, senpi: versions.senpi, verifiedAt: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }) }, null, 2)}\n`);
	log(`게이트웨이 omo 를 ${version} 으로 고정했습니다 (compat.json 갱신, 실행 중 버전 변경은 별도 guarded restart).`);
}

/** launchd 작업에 적을 PATH: 없는 폴더와, 실행 중인 에이전트가 끼워 넣은 폴더(node_modules 안의 .bin, ~/.omo)를 뺍니다. */
export function servicePath(path = process.env.PATH ?? "", home = HOME): string {
	const omoHome = join(home, ".omo");
	return [...new Set(path.split(":").filter((dir) =>
		dir && !dir.includes("/node_modules/") && dir !== omoHome && !dir.startsWith(`${omoHome}/`) && existsSync(dir)))].join(":");
}

function installNightly(): void {
	const plist = join(HOME, "Library", "LaunchAgents", `${PLIST_LABEL}.plist`);
	const bun = run(["which", "bun"]).out.trim() || "/opt/homebrew/bin/bun";
	writeFileSync(
		plist,
		`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>${PLIST_LABEL}</string>
	<key>ProgramArguments</key>
	<array><string>${bun}</string><string>${join(ROOT, "host", "omo-check", "check.ts")}</string><string>latest</string><string>--nightly</string></array>
	<key>WorkingDirectory</key><string>${ROOT}</string>
	<key>AbandonProcessGroup</key><true/>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key><string>${servicePath()}</string>
		<key>ZGW_HOME</key><string>${ZGW_HOME}</string>
	</dict>
	<key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>
	<key>StandardOutPath</key><string>${join(ZGW_HOME, "logs", "omo-check.launchd.log")}</string>
	<key>StandardErrorPath</key><string>${join(ZGW_HOME, "logs", "omo-check.launchd.log")}</string>
</dict>
</plist>
`,
	);
	const uid = run(["id", "-u"]).out.trim();
	run(["launchctl", "bootout", `gui/${uid}/${PLIST_LABEL}`]);
	const r = run(["launchctl", "bootstrap", `gui/${uid}`, plist]);
	if (r.code !== 0) throw new Error(`launchd 등록 실패: ${r.out}`);
	log(`매일 04:00 omo 점검을 launchd 에 등록했습니다 (${plist})`);
}

export const SUITES: readonly SuiteSpec[] = [
	{ name: "연동 테스트", files: ["test/contract/senpi-rpc.contract.test.ts", "test/contract/omo-plugin.contract.test.ts", "test/contract/provider-accounts.contract.test.ts"] },
	{ name: "단위 테스트", files: ["test/unit"] },
];

/** The suites always run against the home this check resolved, never against a default home of the tests. */
export function suiteEnv(bin: string, home = ZGW_HOME): Record<string, string> {
	return { ZGW_OMO_BIN: bin, ZGW_HOME: home };
}

export function checkSlot(env: Env = process.env): Promise<Slot> | null {
	return needsSlot(env, "omo-check") ? acquireHeavySlot(slotDir(env), "omo-check") : null;
}

function heldSlots(dir: string): HeldSlot[] {
	try {
		return readdirSync(dir).filter((name) => !name.startsWith(".")).flatMap((name) => {
			try {
				const pid = Number(readFileSync(join(dir, name, "pid"), "utf8").trim());
				return Number.isInteger(pid) && pid > 0 ? [{ name, pid }] : [];
			} catch {
				return [];
			}
		});
	} catch {
		return [];
	}
}

export function captureFailureContext(env: Env = process.env, ps: () => string = () => run([...PS_ARGS]).out): FailureContext {
	const dir = slotDir(env);
	return buildFailureContext({ psOutput: ps(), slotDir: dir, bypassed: isBypassed(env), held: heldSlots(dir), capturedAt: new Date().toISOString() });
}

export async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		args: Bun.argv.slice(2),
		allowPositionals: true,
		options: { accept: { type: "boolean" }, nightly: { type: "boolean" }, "install-nightly": { type: "boolean" } },
	});
	if (values["install-nightly"]) return installNightly();
	mkdirSync(CHECKS, { recursive: true });
	const version = resolveVersion(positionals[0] ?? "latest");
	const pinned = pinnedVersion();
	if (values.nightly && (version === pinned || `${version}${PATCHED_SUFFIX}` === pinned)) {
		log(`최신 omo ${version} 을 이미 쓰고 있습니다`);
		return;
	}
	if (values.nightly && existsSync(BLOCKED) && readFileSync(BLOCKED, "utf8").trim() === version) {
		log(`omo ${version} 은 이전에 실패해서 건너뜁니다 (${BLOCKED} 를 지우면 다시 시도)`);
		return;
	}
	log(`omo ${version} 시험 시작 (게이트웨이가 쓰는 omo: ${pinned ?? "고정 없음, 전역 omo"})`);
	let versions: { omo: string; senpi: string };
	let target = version;
	try {
		versions = install(version);
		if (manifestOf(version)) {
			target = buildPatched(version);
			log(`omo ${version} 에 게이트웨이 패치를 적용한 ${join(OMO_DIR, target)} 를 시험합니다`);
		}
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		log(msg);
		// Not risky (the gateway keeps its pinned omo); the next night simply tries again.
		process.exitCode = 1;
		return;
	}
	const threadGatewaySchema = candidateReport(join(OMO_DIR, target), existsSync(CURRENT) ? CURRENT : null, defaultAgentDir());
	for (const line of threadGatewaySchema.lines) log(line);
	const env = suiteEnv(binOf(target));
	const slot = await checkSlot();
	let results: SuiteResult[];
	let failureContext: FailureContext | null;
	try {
		({ results, failureContext } = runSuites(SUITES, (spec) => suite(spec.name, spec.files, env), () => captureFailureContext()));
	} finally {
		slot?.release();
	}
	const passed = results.every((r) => r.fail === 0 && r.pass > 0);
	const report = { checkedAt: new Date().toISOString(), version, target, versions, pinned, passed, threadGatewaySchema: threadGatewaySchema.data, results, ...failureFields(failureContext) };
	writeFileSync(join(CHECKS, `${report.checkedAt.replace(/[:.]/g, "-")}-${target}.json`), `${JSON.stringify(report, null, 2)}\n`);
	for (const line of resultLines(results)) log(line);
	log(`omo ${target} (senpi ${versions.senpi}): ${passed ? "통과" : "실패"}`);
	if ((values.accept || values.nightly) && passed) {
		try {
			await applyVersion(target, versions, pinned, values.nightly === true);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			log(`적용 보류/확인 필요: ${reason}. maintenance hold는 확인 없이 해제하지 않습니다.`);
			writeFileSync(
				join(CHECKS, `${report.checkedAt.replace(/[:.]/g, "-")}-${version}-maintenance.json`),
				`${JSON.stringify({ version, outcome: "deferred_or_held", reason }, null, 2)}\n`,
			);
			process.exitCode = 2;
		}
	} else if (values.nightly) {
		writeFileSync(BLOCKED, `${version}\n`);
		const failed = results.flatMap((r) => r.failures).slice(0, 2).join(" / ");
		await notifyPhone(`omo ${version} 시험 실패`, `게이트웨이는 ${pinned ?? "전역 omo"} 를 그대로 씁니다. 게이트웨이 코드를 맞춰야 합니다: ${failed}`.slice(0, 300));
	}
	// Retained native generations may still own old installations. Check-only
	// and post-release cleanup must not remove them based on age/count.
	if (!passed) process.exitCode = 1;
}

if (import.meta.main) await main();
