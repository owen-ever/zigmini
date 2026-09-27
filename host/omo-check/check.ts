#!/usr/bin/env bun
/**
 * omo 버전 시험 (./check-omo.sh 가 부릅니다).
 *
 *   ./check-omo.sh [버전|latest]            그 omo 를 ~/.zigmini-gateway/omo/<버전> 에 따로 설치하고(쓰던 omo 는 그대로)
 *                                          게이트웨이 연동 테스트와 단위 테스트를 돌려 결과를 보여 줍니다.
 *   ./check-omo.sh <버전> --accept          통과하면 그 버전을 게이트웨이가 쓰는 omo 로 고정하고(omo/current),
 *                                          test/contract/compat.json 을 갱신합니다. 브리지를 다시 띄워야 적용됩니다.
 *   ./check-omo.sh latest --nightly        매일 밤 자동 점검용. 새 버전이 없으면 조용히 끝나고, 있으면 시험한 뒤
 *                                          결과를 폰 알림으로 보냅니다. 고정 버전은 바꾸지 않습니다.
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
	log(`omo ${version} 시험 시작 (게이트웨이가 쓰는 omo: ${pinned ?? "고정 없음, 전역 omo"})`);
	let versions: { omo: string; senpi: string };
	try {
		versions = install(version);
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		log(msg);
		if (values.nightly) await notifyPhone(`omo ${version} 설치 실패`, "게이트웨이는 지금 버전을 그대로 씁니다. 로그: logs/omo-check.log");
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
	if (values.nightly) {
		const failed = results.flatMap((r) => r.failures).slice(0, 2).join(" / ");
		await notifyPhone(
			passed ? `omo ${version} 시험 통과` : `omo ${version} 시험 실패`,
			passed
				? `게이트웨이에 올려도 됩니다. 지금은 ${pinned ?? "전역 omo"} 사용 중.`
				: `게이트웨이는 ${pinned ?? "전역 omo"} 를 그대로 씁니다. ${failed}`.slice(0, 300),
		);
	}
	const now = pinnedVersion();
	prune([now, version].filter((v): v is string => !!v));
	if (!passed) process.exitCode = 1;
}

if (import.meta.main) await main();
