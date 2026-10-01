#!/usr/bin/env bun
// @bun

// host/omo-check/check.ts
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { parseArgs } from "util";

// src/maintenance.ts
class MaintenanceError extends Error {
  code;
  status;
  constructor(code, status = 409) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function maintenanceLease(value) {
  if (!record(value) || value.version !== 1 || typeof value.id !== "string" || !value.id || typeof value.epoch !== "string" || !value.epoch || typeof value.generation !== "string" || !value.generation || typeof value.binary !== "string" || !value.binary || value.phase !== "checking" && value.phase !== "held" && value.phase !== "mutating" && value.phase !== "released" || value.step !== null && typeof value.step !== "string" || value.failure !== null && typeof value.failure !== "string") {
    throw new MaintenanceError("maintenance_capability_invalid", 503);
  }
  return {
    version: 1,
    id: value.id,
    epoch: value.epoch,
    generation: value.generation,
    binary: value.binary,
    phase: value.phase,
    step: value.step,
    failure: value.failure
  };
}
async function maintenanceRequest(base, token, body, signal = AbortSignal.timeout(15000)) {
  const url = new URL("/internal/maintenance", base.replace(/^ws/, "http"));
  if (!["127.0.0.1", "localhost", "[::1]", "host.docker.internal"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new MaintenanceError("maintenance_listener_not_local", 503);
  }
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const value = await response.json();
  if (!response.ok) {
    throw new MaintenanceError(record(value) && typeof value.error === "string" ? value.error : `maintenance_http_${response.status}`, response.status);
  }
  const lease = maintenanceLease(value);
  if (lease.id !== body.id || body.epoch !== undefined && lease.epoch !== body.epoch || body.operation !== "restart" && body.generation !== undefined && lease.generation !== body.generation) {
    throw new MaintenanceError("maintenance_reply_mismatch", 503);
  }
  return lease;
}

// host/omo-check/check.ts
var ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
var HOME = process.env.HOME ?? "";
var ZGW_HOME = process.env.ZGW_HOME ?? join(HOME, ".zigmini-gateway");
var OMO_DIR = join(ZGW_HOME, "omo");
var CURRENT = join(OMO_DIR, "current");
var CHECKS = join(OMO_DIR, "checks");
var LOG = join(ZGW_HOME, "logs", "omo-check.log");
var COMPAT = join(ROOT, "test", "contract", "compat.json");
var GATEWAY = process.env.ZGW_TRUSTED_URL ?? "http://127.0.0.1:8700";
var PLIST_LABEL = "com.zigmini.omo-check";
var BLOCKED = join(OMO_DIR, "blocked");
var TOKEN = process.env.ZGW_OMO_TOKEN_FILE ?? join(ZGW_HOME, "secrets", "omo-ws-token");
function guard(body) {
  return maintenanceRequest(GATEWAY, readFileSync(TOKEN, "utf8").trim(), body, AbortSignal.timeout(120000));
}
async function acquire(nightly) {
  for (;; ) {
    if (nightly && new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour12: false }) >= "06:30:00") {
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
      const retryable = error instanceof MaintenanceError && [
        "maintenance_gateway_work",
        "maintenance_admission_pending",
        "maintenance_decisions_pending",
        "maintenance_command_unknown",
        "maintenance_transport_pending"
      ].includes(error.code);
      if (!nightly || !retryable || new Date().toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul", hour12: false }) >= "06:30:00") {
        throw error;
      }
      await Bun.sleep(60000);
    }
  }
}
async function restartAndVerify(lease, version) {
  const restarted = await guard({ ...lease, operation: "restart", step: crypto.randomUUID() });
  await Bun.sleep(60000);
  const current = await guard({ operation: "status", id: lease.id });
  if (current.id !== lease.id || current.epoch !== lease.epoch || current.generation !== restarted.generation || current.generation === lease.generation || current.phase !== "mutating" || current.failure || current.binary !== realpathSync(binOf(version)) || pinnedVersion() !== version) {
    throw new MaintenanceError("maintenance_restart_unproved");
  }
  return current;
}
async function applyVersion(version, versions, previous, nightly) {
  if (nightly && previous === null)
    throw new MaintenanceError("maintenance_rollback_version_missing");
  const prevCompat = readFileSync(COMPAT, "utf8");
  let lease = await acquire(nightly);
  let pinAttempted = false;
  let restartAttempted = false;
  let releaseAttempted = false;
  try {
    lease = await guard({ ...lease, operation: "begin" });
    if (lease.phase !== "mutating")
      throw new MaintenanceError("maintenance_begin_unproved");
    pinAttempted = true;
    pin(version, versions);
    if (nightly) {
      restartAttempted = true;
      lease = await restartAndVerify(lease, version);
    }
    releaseAttempted = true;
    const released = await guard({ ...lease, operation: "release" });
    if (released.id !== lease.id || released.generation !== lease.generation || released.phase !== "released") {
      throw new MaintenanceError("maintenance_release_unproved");
    }
  } catch (error) {
    if (releaseAttempted)
      throw error;
    lease = await guard({ operation: "status", id: lease.id });
    if (lease.failure === "restart_unconfirmed") {
      throw new MaintenanceError("maintenance_restart_unconfirmed");
    }
    if (pinAttempted) {
      if (existsSync(CURRENT) || pinnedVersion())
        rmSync(CURRENT, { force: true });
      if (previous)
        symlinkSync(previous, CURRENT);
      writeFileSync(COMPAT, prevCompat);
      if (restartAttempted) {
        if (!previous)
          throw new MaintenanceError("maintenance_rollback_version_missing");
        lease = await restartAndVerify(lease, previous);
      }
    }
    const operation = lease.phase === "mutating" ? "release" : "cancel";
    const released = await guard({ ...lease, operation });
    if (released.phase !== "released")
      throw new MaintenanceError("maintenance_release_unproved");
    throw error;
  }
  log(`omo ${version} ${nightly ? "\uC801\uC6A9" : "\uACE0\uC815"} \uC644\uB8CC (maintenance ${lease.id})`);
}
function log(line) {
  const stamped = `[${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })}] ${line}`;
  console.log(stamped);
  mkdirSync(join(ZGW_HOME, "logs"), { recursive: true });
  appendFileSync(LOG, `${stamped}
`);
}
function run(cmd, env = {}, cwd = ROOT) {
  const p = Bun.spawnSync(cmd, { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode ?? 1, out: p.stdout.toString() + p.stderr.toString() };
}
function binOf(version) {
  return join(OMO_DIR, version, "node_modules", ".bin", "omo");
}
function pinnedVersion() {
  try {
    return lstatSync(CURRENT).isSymbolicLink() ? readlinkSync(CURRENT) : null;
  } catch {
    return null;
  }
}
function resolveVersion(spec) {
  const r = run(["npm", "view", `omo-ai@${spec}`, "version"]);
  const version = r.out.trim().split(`
`).pop()?.replace(/'/g, "").trim();
  if (r.code !== 0 || !version)
    throw new Error(`npm \uC5D0\uC11C omo-ai@${spec} \uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4: ${r.out.trim().slice(-300)}`);
  return version;
}
function install(version) {
  const dir = join(OMO_DIR, version);
  if (!existsSync(binOf(version))) {
    log(`omo ${version} \uC744 ${dir} \uC5D0 \uC124\uCE58\uD569\uB2C8\uB2E4`);
    mkdirSync(dir, { recursive: true });
    const r = run(["npm", "install", "--prefix", dir, "--no-audit", "--no-fund", "--loglevel=error", `omo-ai@${version}`]);
    if (r.code !== 0 || !existsSync(binOf(version)))
      throw new Error(`\uC124\uCE58 \uC2E4\uD328: ${r.out.trim().slice(-600)}`);
  }
  const out = run([binOf(version), "--version"]).out;
  const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
  if (!m)
    throw new Error(`omo --version \uACB0\uACFC\uB97C \uC77D\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4: ${out.trim().slice(-300)}`);
  return { omo: m[1], senpi: m[2] };
}
function suite(name, files, env) {
  const r = run(["bun", "test", ...files], env);
  const count = (label) => Number(new RegExp(`^\\s*(\\d+) ${label}$`, "m").exec(r.out)?.[1] ?? 0);
  const failures = [...new Set(r.out.split(`
`).filter((l) => l.startsWith("(fail)")).map((l) => l.replace(/\s*\[[\d.]+m?s\]$/, "")))];
  const fail = count("fail") || (r.code !== 0 && failures.length === 0 ? 1 : failures.length);
  if (r.code !== 0 && failures.length === 0)
    failures.push(r.out.trim().split(`
`).slice(-5).join(" / "));
  return { name, pass: count("pass"), fail, failures };
}
async function notifyPhone(title, note) {
  try {
    const res = await fetch(`${GATEWAY}/api/notify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, note }) });
    if (!res.ok)
      log(`\uD3F0 \uC54C\uB9BC \uC2E4\uD328: ${res.status}`);
  } catch (error) {
    log(`\uD3F0 \uC54C\uB9BC \uC2E4\uD328: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function pin(version, versions) {
  if (existsSync(CURRENT) || pinnedVersion())
    rmSync(CURRENT, { force: true });
  symlinkSync(version, CURRENT);
  writeFileSync(COMPAT, `${JSON.stringify({ omo: versions.omo, senpi: versions.senpi, verifiedAt: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }) }, null, 2)}
`);
  log(`\uAC8C\uC774\uD2B8\uC6E8\uC774 omo \uB97C ${version} \uC73C\uB85C \uACE0\uC815\uD588\uC2B5\uB2C8\uB2E4 (compat.json \uAC31\uC2E0, \uC2E4\uD589 \uC911 \uBC84\uC804 \uBCC0\uACBD\uC740 \uBCC4\uB3C4 guarded restart).`);
}
function installNightly() {
  const plist = join(HOME, "Library", "LaunchAgents", `${PLIST_LABEL}.plist`);
  const bun = run(["which", "bun"]).out.trim() || "/opt/homebrew/bin/bun";
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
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
`);
  const uid = run(["id", "-u"]).out.trim();
  run(["launchctl", "bootout", `gui/${uid}/${PLIST_LABEL}`]);
  const r = run(["launchctl", "bootstrap", `gui/${uid}`, plist]);
  if (r.code !== 0)
    throw new Error(`launchd \uB4F1\uB85D \uC2E4\uD328: ${r.out}`);
  log(`\uB9E4\uC77C 04:00 omo \uC810\uAC80\uC744 launchd \uC5D0 \uB4F1\uB85D\uD588\uC2B5\uB2C8\uB2E4 (${plist})`);
}
async function main() {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { accept: { type: "boolean" }, nightly: { type: "boolean" }, "install-nightly": { type: "boolean" } }
  });
  if (values["install-nightly"])
    return installNightly();
  mkdirSync(CHECKS, { recursive: true });
  const version = resolveVersion(positionals[0] ?? "latest");
  const pinned = pinnedVersion();
  if (values.nightly && version === pinned) {
    log(`\uCD5C\uC2E0 omo ${version} \uC744 \uC774\uBBF8 \uC4F0\uACE0 \uC788\uC2B5\uB2C8\uB2E4`);
    return;
  }
  if (values.nightly && existsSync(BLOCKED) && readFileSync(BLOCKED, "utf8").trim() === version) {
    log(`omo ${version} \uC740 \uC774\uC804\uC5D0 \uC2E4\uD328\uD574\uC11C \uAC74\uB108\uB701\uB2C8\uB2E4 (${BLOCKED} \uB97C \uC9C0\uC6B0\uBA74 \uB2E4\uC2DC \uC2DC\uB3C4)`);
    return;
  }
  log(`omo ${version} \uC2DC\uD5D8 \uC2DC\uC791 (\uAC8C\uC774\uD2B8\uC6E8\uC774\uAC00 \uC4F0\uB294 omo: ${pinned ?? "\uACE0\uC815 \uC5C6\uC74C, \uC804\uC5ED omo"})`);
  let versions;
  try {
    versions = install(version);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    log(msg);
    process.exitCode = 1;
    return;
  }
  const env = { ZGW_OMO_BIN: binOf(version) };
  const results = [
    suite("\uC5F0\uB3D9 \uD14C\uC2A4\uD2B8", ["test/contract/senpi-rpc.contract.test.ts", "test/contract/omo-plugin.contract.test.ts"], env),
    suite("\uB2E8\uC704 \uD14C\uC2A4\uD2B8", ["test/unit"], env)
  ];
  const passed = results.every((r) => r.fail === 0 && r.pass > 0);
  const report = { checkedAt: new Date().toISOString(), version, versions, pinned, passed, results };
  writeFileSync(join(CHECKS, `${report.checkedAt.replace(/[:.]/g, "-")}-${version}.json`), `${JSON.stringify(report, null, 2)}
`);
  for (const r of results)
    log(`  ${r.name}: \uD1B5\uACFC ${r.pass}, \uC2E4\uD328 ${r.fail}${r.failures.length ? ` \u2014 ${r.failures.join(" | ")}` : ""}`);
  log(`omo ${version} (senpi ${versions.senpi}): ${passed ? "\uD1B5\uACFC" : "\uC2E4\uD328"}`);
  if ((values.accept || values.nightly) && passed) {
    try {
      await applyVersion(version, versions, pinned, values.nightly === true);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log(`\uC801\uC6A9 \uBCF4\uB958/\uD655\uC778 \uD544\uC694: ${reason}. maintenance hold\uB294 \uD655\uC778 \uC5C6\uC774 \uD574\uC81C\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.`);
      writeFileSync(join(CHECKS, `${report.checkedAt.replace(/[:.]/g, "-")}-${version}-maintenance.json`), `${JSON.stringify({ version, outcome: "deferred_or_held", reason }, null, 2)}
`);
      process.exitCode = 2;
    }
  } else if (values.nightly) {
    writeFileSync(BLOCKED, `${version}
`);
    const failed = results.flatMap((r) => r.failures).slice(0, 2).join(" / ");
    await notifyPhone(`omo ${version} \uC2DC\uD5D8 \uC2E4\uD328`, `\uAC8C\uC774\uD2B8\uC6E8\uC774\uB294 ${pinned ?? "\uC804\uC5ED omo"} \uB97C \uADF8\uB300\uB85C \uC501\uB2C8\uB2E4. \uAC8C\uC774\uD2B8\uC6E8\uC774 \uCF54\uB4DC\uB97C \uB9DE\uCDB0\uC57C \uD569\uB2C8\uB2E4: ${failed}`.slice(0, 300));
  }
  if (!passed)
    process.exitCode = 1;
}
if (import.meta.main)
  await main();
export {
  main,
  pinnedVersion
};
