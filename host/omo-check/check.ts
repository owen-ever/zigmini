#!/usr/bin/env bun
/**
 * omo 버전 시험 (./check-omo.sh 가 부릅니다).
 *
 *   ./check-omo.sh [버전|latest]            그 omo 를 ~/.zigmini-gateway/omo/<버전> 에 따로 설치하고(쓰던 omo 는 그대로)
 *                                          게이트웨이 연동 테스트와 단위 테스트를 돌려 결과를 보여 줍니다.
 *   ./check-omo.sh <버전> --accept          통과하면 그 버전을 게이트웨이가 쓰는 omo 로 고정하고(omo/current),
 *                                          test/contract/compat.json 을 갱신합니다. 브리지를 다시 띄워야 적용됩니다.
 *   ./check-omo.sh latest --nightly        매일 밤 자동 점검용. 새 버전이 없거나, 시험을 통과해 게이트웨이를 무사히
 *                                          올렸으면 조용히 끝납니다. 게이트웨이가 쉬고 있을 때만 올리고(06:30 까지 대기),
 *                                          올린 뒤 브리지가 살아 있는지 다시 확인합니다. 안 되면 이전 버전으로 되돌리고,
 *                                          스스로 못 푼 문제만 폰 알림으로 남깁니다(게이트웨이가 07:00 까지 보류).
 *                                          실패한 버전은 omo/blocked 에 적어 다음 밤에 다시 시도하지 않습니다.
 *   ./check-omo.sh --install-nightly       위 점검을 매일 04:00 에 돌리는 launchd 작업을 설치합니다.
 *
 * 결과는 ~/.zigmini-gateway/omo/checks/*.json 과 ~/.zigmini-gateway/logs/omo-check.log 에 남습니다.
 */
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const HOME = process.env.HOME ?? "";
const ZGW_HOME = process.env.ZGW_HOME ?? join(HOME, ".zigmini-gateway");
const OMO_DIR = join(ZGW_HOME, "omo");
const CURRENT = join(OMO_DIR, "current");
const CHECKS = join(OMO_DIR, "checks");
const LOG = join(ZGW_HOME, "logs", "omo-check.log");
const COMPAT = join(ROOT, "test", "contract", "compat.json");
const GATEWAY = process.env.ZGW_TRUSTED_URL ?? "http://127.0.0.1:8700";
const KEEP_VERSIONS = 3;
const PLIST_LABEL = "com.zigmini.omo-check";
const BLOCKED = join(OMO_DIR, "blocked");
const RESTART = join(ZGW_HOME, "run", "restart-bridge.sh");

async function health(): Promise<{ omo?: string; busy?: boolean } | null> {
	try {
		return (await (await fetch(`${GATEWAY}/api/health`, { signal: AbortSignal.timeout(3000) })).json()) as { omo?: string; busy?: boolean };
	} catch {
		return null;
	}
}

/** Waits (polling every minute) until no chat turn is running twice in a row, or gives up at 06:30 local time. */
async function waitIdle(): Promise<boolean> {
	let quiet = 0;
	while (new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour12: false }) < "06:30:00") {
		const h = await health();
		quiet = h?.omo === "ready" && h.busy === false ? quiet + 1 : 0;
		if (quiet >= 2) return true;
		await Bun.sleep(60_000);
	}
	return false;
}

/** Restarts the bridge, then checks it is still up a minute later (a bridge that dies right after start was the 2026-09-28 outage). */
async function restartAndVerify(version: string): Promise<boolean> {
	const r = run(["bash", RESTART]);
	log(`브리지 재시작: exit ${r.code}`);
	await Bun.sleep(60_000);
	const h = await health();
	const running = run([binOf(version), "--version"]).out.includes(`omo ${version}`) && pinnedVersion() === version;
	const bridgeUp = run(["lsof", "-nP", "-iTCP:18990", "-sTCP:LISTEN", "-t"]).out.trim() !== "";
	return h?.omo === "ready" && running && bridgeUp;
}

/** Pins a version that passed, restarts, and rolls back if the live gateway does not come back on it. */
async function upgrade(version: string, versions: { omo: string; senpi: string }, previous: string | null): Promise<void> {
	const prevCompat = readFileSync(COMPAT, "utf8");
	pin(version, versions);
	if (await restartAndVerify(version)) {
		const c = run(["git", "commit", "-q", "-m", `Verify and pin omo ${versions.omo} / senpi ${versions.senpi} (nightly check)`, "--", "test/contract/compat.json"]);
		log(`게이트웨이를 omo ${version} 으로 올렸습니다${c.code === 0 ? " (compat.json 커밋)" : ` (커밋 실패: ${c.out.trim().slice(-200)})`}`);
		return;
	}
	log(`omo ${version} 로 올린 뒤 게이트웨이가 정상으로 돌아오지 않아 되돌립니다`);
	writeFileSync(BLOCKED, `${version}\n`);
	if (!previous) {
		await notifyPhone(`omo ${version} 적용 실패`, "되돌릴 이전 고정 버전이 없습니다. 게이트웨이 omo 연결을 확인해야 합니다.");
		return;
	}
	rmSync(CURRENT, { force: true });
	symlinkSync(previous, CURRENT);
	writeFileSync(COMPAT, prevCompat);
	const back = await restartAndVerify(previous);
	log(back ? `omo ${previous} 로 되돌렸습니다` : `omo ${previous} 로 되돌렸지만 게이트웨이가 아직 정상이 아닙니다`);
	await notifyPhone(
		back ? `omo ${version} 적용 실패, 되돌림` : `게이트웨이 omo 연결 이상`,
		back
			? `시험은 통과했지만 실제 게이트웨이에서 안 떠서 ${previous} 로 되돌렸습니다. 지금은 정상입니다. 원인은 제가 확인하겠습니다.`
			: `omo ${version} 적용과 ${previous} 복구 모두 실패했습니다. ./doctor.sh --fix 가 필요할 수 있습니다. 로그: logs/omo-check.log`,
	);
}

function log(line: string): void {
	const stamped = `[${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })}] ${line}`;
	console.log(stamped);
	mkdirSync(join(ZGW_HOME, "logs"), { recursive: true });
	appendFileSync(LOG, `${stamped}\n`);
}

function run(cmd: string[], env: Record<string, string | undefined> = {}, cwd = ROOT): { code: number; out: string } {
	const p = Bun.spawnSync(cmd, { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode ?? 1, out: p.stdout.toString() + p.stderr.toString() };
}

function binOf(version: string): string {
	return join(OMO_DIR, version, "node_modules", ".bin", "omo");
}

export function pinnedVersion(): string | null {
	try {
		return lstatSync(CURRENT).isSymbolicLink() ? readlinkSync(CURRENT) : null;
	} catch {
		return null;
	}
}

function resolveVersion(spec: string): string {
	const r = run(["npm", "view", `omo-ai@${spec}`, "version"]);
	const version = r.out.trim().split("\n").pop()?.replace(/'/g, "").trim();
	if (r.code !== 0 || !version) throw new Error(`npm 에서 omo-ai@${spec} 을 찾지 못했습니다: ${r.out.trim().slice(-300)}`);
	return version;
}

function install(version: string): { omo: string; senpi: string } {
	const dir = join(OMO_DIR, version);
	if (!existsSync(binOf(version))) {
		log(`omo ${version} 을 ${dir} 에 설치합니다`);
		mkdirSync(dir, { recursive: true });
		const r = run(["npm", "install", "--prefix", dir, "--no-audit", "--no-fund", "--loglevel=error", `omo-ai@${version}`]);
		if (r.code !== 0 || !existsSync(binOf(version))) throw new Error(`설치 실패: ${r.out.trim().slice(-600)}`);
	}
	const out = run([binOf(version), "--version"]).out;
	const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
	if (!m) throw new Error(`omo --version 결과를 읽지 못했습니다: ${out.trim().slice(-300)}`);
	return { omo: m[1] as string, senpi: m[2] as string };
}

interface SuiteResult {
	name: string;
	pass: number;
	fail: number;
	failures: string[];
}

function suite(name: string, files: string[], env: Record<string, string>): SuiteResult {
	const r = run(["bun", "test", ...files], env);
	const count = (label: string) => Number(new RegExp(`^\\s*(\\d+) ${label}$`, "m").exec(r.out)?.[1] ?? 0);
	const failures = [...new Set(r.out.split("\n").filter((l) => l.startsWith("(fail)")).map((l) => l.replace(/\s*\[[\d.]+m?s\]$/, "")))];
	const fail = count("fail") || (r.code !== 0 && failures.length === 0 ? 1 : failures.length);
	if (r.code !== 0 && failures.length === 0) failures.push(r.out.trim().split("\n").slice(-5).join(" / "));
	return { name, pass: count("pass"), fail, failures };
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
	log(`게이트웨이 omo 를 ${version} 으로 고정했습니다 (compat.json 갱신). 적용: ${join(ZGW_HOME, "run", "restart-bridge.sh")}`);
}

/** Keeps the pinned version and the newest few others; older installs are removed. */
function prune(keep: string[]): void {
	const dirs = readdirSync(OMO_DIR).filter((d) => /^\d/.test(d) && !keep.includes(d));
	const byAge = dirs.sort((a, b) => Bun.semver.order(b, a));
	for (const d of byAge.slice(Math.max(0, KEEP_VERSIONS - keep.length))) rmSync(join(OMO_DIR, d), { recursive: true, force: true });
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
		<key>PATH</key><string>${process.env.PATH}</string>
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

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		args: Bun.argv.slice(2),
		allowPositionals: true,
		options: { accept: { type: "boolean" }, nightly: { type: "boolean" }, "install-nightly": { type: "boolean" } },
	});
	if (values["install-nightly"]) return installNightly();
	mkdirSync(CHECKS, { recursive: true });
	const version = resolveVersion(positionals[0] ?? "latest");
	const pinned = pinnedVersion();
	if (values.nightly && version === pinned) {
		log(`최신 omo ${version} 을 이미 쓰고 있습니다`);
		return;
	}
	if (values.nightly && existsSync(BLOCKED) && readFileSync(BLOCKED, "utf8").trim() === version) {
		log(`omo ${version} 은 이전에 실패해서 건너뜁니다 (${BLOCKED} 를 지우면 다시 시도)`);
		return;
	}
	log(`omo ${version} 시험 시작 (게이트웨이가 쓰는 omo: ${pinned ?? "고정 없음, 전역 omo"})`);
	let versions: { omo: string; senpi: string };
	try {
		versions = install(version);
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		log(msg);
		// Not risky (the gateway keeps its pinned omo); the next night simply tries again.
		process.exitCode = 1;
		return;
	}
	const env = { ZGW_OMO_BIN: binOf(version) };
	const results = [
		suite("연동 테스트", ["test/contract/senpi-rpc.contract.test.ts", "test/contract/omo-plugin.contract.test.ts"], env),
		suite("단위 테스트", ["test/unit"], env),
	];
	const passed = results.every((r) => r.fail === 0 && r.pass > 0);
	const report = { checkedAt: new Date().toISOString(), version, versions, pinned, passed, results };
	writeFileSync(join(CHECKS, `${report.checkedAt.replace(/[:.]/g, "-")}-${version}.json`), `${JSON.stringify(report, null, 2)}\n`);
	for (const r of results) log(`  ${r.name}: 통과 ${r.pass}, 실패 ${r.fail}${r.failures.length ? ` — ${r.failures.join(" | ")}` : ""}`);
	log(`omo ${version} (senpi ${versions.senpi}): ${passed ? "통과" : "실패"}`);
	if (values.accept) {
		if (passed) pin(version, versions);
		else log("실패해서 고정 버전은 바꾸지 않았습니다");
	}
	if (values.nightly && passed) {
		if (await waitIdle()) await upgrade(version, versions, pinned);
		else log("게이트웨이가 06:30 까지 쉬지 않아 오늘은 올리지 않았습니다 (내일 다시)");
	} else if (values.nightly) {
		writeFileSync(BLOCKED, `${version}\n`);
		const failed = results.flatMap((r) => r.failures).slice(0, 2).join(" / ");
		await notifyPhone(`omo ${version} 시험 실패`, `게이트웨이는 ${pinned ?? "전역 omo"} 를 그대로 씁니다. 게이트웨이 코드를 맞춰야 합니다: ${failed}`.slice(0, 300));
	}
	const now = pinnedVersion();
	prune([now, version].filter((v): v is string => !!v));
	if (!passed) process.exitCode = 1;
}

if (import.meta.main) await main();
