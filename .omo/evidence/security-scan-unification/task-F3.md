# F3 isolated end-to-end QA

Status: PASS. Executed on 2026-10-31. Driver and heavy-slot wrapper exit 0.

Scope: work 1cedcbe3, improvement 232. Assigned branch
`feat/security-scan-unification-v2`, source HEAD `1c830fd3`.
No delivery commit is made; the orchestrator owns the final evidence commit.

## Results

CONFIRMED by the actual driver output from execution
`mon_YREY9FVTR7VH0317`, completed exit 0. The sequence ran once.
Five scanner invocations passed their expected-exit assertions; zero failures.
No unit tests or mutation runs were added or run by this manual-QA node.

| Step | Actual result | Exit |
| --- | --- | --- |
| Initial owned-process inventory | `remaining: []` | 0 |
| Disposable synthetic repository | Initialized, staged and committed fixture input | 0 |
| Contract harness | Fake model 18657; isolated OMO bridge 18658 | 0 |
| Real gateway readiness | Web 18655; app 18656; PID 52355 | 0 |
| Add baseline through HTTP | HTTP 200; exported revision 1 | 0 |
| Export verification | File mode 600; directory mode 700; synthetic account in `user` and `terms` | 0 |
| Transport-only scan | `complete`, `didScan: true`, `verified`, total 2, `allowedRepo: 0` | 1 |
| Enable repository allow through HTTP | HTTP 200; revision 2 | 0 |
| Repository-allowed scan | `complete`, `verified`, total 0, `allowedRepo: 2` | 0 |
| Move baseline file away and scan | `not_scanned`, `didScan: false`, counts null | 3 |
| Restore baseline and stop gateway | SIGTERM followed by actual process exit and pipe drain | 0 |
| Gateway-off file-only scan | `complete`, `unchecked_offline`, total 0, `allowedRepo: 2` | 0 |
| Restart real gateway | Same isolated home; PID 52647 | 0 |
| Bump revision through HTTP | HTTP 200; saved file revision 2, gateway revision 3 | 0 |
| Scan saved stale file | `not_scanned`, `didScan: false`, `stale`, counts null | 3 |
| Stop final gateway | Actual process exit and pipe drain | 0 |
| Owned-process stop and final inventory | `remaining: []`, `stopped: []` after graceful gateway exit | 0 |
| Harness teardown | Owned-process cleanup completed; harness root absent | 0 |
| Harness final inventory | `remaining: []` | 0 |
| Isolated root removal | Root absent | 0 |
| Full driver | `success: true`, `cleanupErrors: []` | 0 |

The all-scope scan reports two findings for the disposable input. Repository
allowance removes both. Missing/stale scans do not claim zero findings:
`counts` is null and `didScan` is false.

### Owned-process comparison and cleanup proof

Every inventory command was
`python3 test/fixtures/owned-processes.py <isolated-root>` and exited 0.

| Scan | Before `remaining` | After `remaining` | Equal |
| --- | --- | --- | --- |
| Transport-only | `[52355]` | `[52355]` | Yes |
| Repository allowed | `[52355]` | `[52355]` | Yes |
| Missing file | `[52355]` | `[52355]` | Yes |
| Gateway off | `[]` | `[]` | Yes |
| Stale file | `[52647]` | `[52647]` | Yes |

CONFIRMED: the scanner left no additional owned process. In particular, the
gateway-off invocation had an empty inventory both before and after it.
The final command
`python3 test/fixtures/owned-processes.py <isolated-root> --stop` exited 0.
The explicit gateway exits were already 0, so its `stopped` list was empty.
The next inventory was empty. `harness.stop()` also invokes that cleanup tool
with the harness root before removing the harness root
(`test/contract/harness.ts:251-277`). A subsequent inventory for that root was
empty. Both roots were absent after cleanup.

Final raw summary, with no fixture paths or values:

```json
{"step":"final-gateway-stop","exitCode":0}
{"step":"final-owned-stop","exitCode":0,"remaining":[],"stopped":[]}
{"step":"final-owned-after","exitCode":0,"remaining":[],"stopped":[]}
{"step":"harness-stop","exitCode":0,"rootRemoved":true}
{"step":"harness-owned-after","exitCode":0,"remaining":[],"stopped":[]}
{"step":"isolated-root-removal","exitCode":0,"exists":false}
{"step":"F3_RESULT","exitCode":0,"success":true,"cleanupErrors":[]}
```

### Boundaries and source references

- CONFIRMED: baseline creation/export and repository allowance used the real
  implementation (`src/security-baseline.ts:47-110`) and HTTP handlers
  (`src/security-check.ts:560-609`).
- CONFIRMED: missing input and stale-revision results reached the actual CLI
  failure paths (`src/cli/scan.ts:168-188`, `src/cli/scan.ts:388-390`).
- CONFIRMED: the inventory tool resolves the supplied fixture root and tracks
  its actual cwd owners/descendants (`test/fixtures/owned-processes.py:25-49`,
  `test/fixtures/owned-processes.py:107-121`).
- Fixture adaptation: constructor dependency injection keeps automatic values
  synthetic. The existing contract harness is reused unchanged. Its port-0
  probes are intercepted only to satisfy the explicit 18655-18660 restriction.
  This does not substitute a fake gateway, scanner, revision API or export.
- Scope: API/CLI F3 only. Browser QA, full-suite/security gate and mutation
  verification belong to other nodes. No product source changed.
- Final worktree inspection: `git status --short --branch` and
  `git rev-parse --short HEAD` exited 0; branch and HEAD remained unchanged.
  This node's only untracked repository file is this evidence file.
  Parallel mutation evidence and the pre-existing `node_modules` symlink
  were left untouched. `git diff --no-index --check /dev/null
  .omo/evidence/security-scan-unification/task-F3.md` returned 1 for the
  added file and emitted no whitespace diagnostics.
- Bugs found outside this scope: none.

## Execution contract

- The shared brief and plan F3, guardrails, verification strategy and API
  appendix were read. Upstream `int-3.md`, `s3-t22.md`, `s3-t23.md` and
  `s3-t27.md` existed; each first line was `DONE`. Each file-existence wait
  returned exit 0.
- Run from `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3`.
- The driver below runs through `bun run heavy test -- bun -e "$DRIVER"`,
  where `DRIVER` is exactly the JavaScript block below. Outer environment:
  `env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR"
  PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  LANG=en_US.UTF-8
  ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo"
  perl -e 'alarm shift; exec @ARGV' 300`.
  `$BUN_DIR` is `dirname "$(command -v bun)"`.
- The gateway is the real `src/main.ts`; the scanner is the real
  `src/cli/main.ts scan`. The real contract harness supplies the fake-model
  service and isolated OMO bridge. Its two ephemeral port probes are restricted
  to 18657 and 18658; the web/app ports are 18655 and 18656.
- Only the gateway's automatic-value constructor dependencies are injected:
  a synthetic home and synthetic account. No HTTP handler, export, revision,
  scanner, allow filter or process-ownership result is mocked.
- As in `test/contract/security-baseline.contract.test.ts:67-81`, a legacy
  transport-only allow row is seeded before the gateway opens its isolated DB.
  Baseline additions and repository-scope changes then use real HTTP APIs.
- The synthetic repository is disposable. Its fixture commit is not a commit
  in the assigned worktree. No production service, private list or DB is used.
- Readiness uses the harness output event. Exit waits are bounded. There are
  no fixed test sleeps. `owned-processes.py` observes actual OS processes.

## Reproducible driver

```javascript
import { strictEqual, deepStrictEqual, ok } from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, stat, rename, copyFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";

const source = process.cwd();
const { Store } = await import(join(source, "src/store.ts"));
const { startHarness, waitForLine, within } = await import(join(source, "test/contract/harness.ts"));
const root = await mkdtemp(join(tmpdir(), "zgw-contract-security-"));
const home = join(root, "home");
const repo = join(root, "repo");
const data = join(home, "data");
const baseline = join(home, "secrets/security-baseline.json");
const saved = join(root, "saved-baseline.json");
const term = ["f3", "synthetic", "marker", "8841"].join("-");
const account = ["zor", "blax"].join("");
const allowedId = crypto.randomUUID();
const basePath = "/api/settings/security-check/baseline";
const allowedPath = "/api/settings/security-check/allowed-values";
const api = "http://127.0.0.1:18655";
let harness, gateway, gatewayDrain;
let success = false;
const records = [];
const record = (step, result) => {
  records.push({ step, ...result });
  console.log(JSON.stringify({ step, ...result }));
};
const childEnv = {
  ...process.env, HOME: home, USER: account, LOGNAME: account,
  ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: "18655",
  ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: "18656",
  ZGW_DATA_DIR: data, ZGW_TRANSCRIPT_DIR: join(root, "transcripts"),
  ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
  ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
  ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"),
  ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
  GIT_MASTER: "1", GIT_AUTHOR_NAME: "fixture", GIT_COMMITTER_NAME: "fixture",
  GIT_AUTHOR_EMAIL: ["fixture", "example.invalid"].join("@"),
  GIT_COMMITTER_EMAIL: ["fixture", "example.invalid"].join("@"),
};
async function run(args, env = childEnv) {
  const p = Bun.spawn(args, { cwd: source, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await within(Promise.all([
    p.exited, new Response(p.stdout).text(), new Response(p.stderr).text(),
  ]), "command exit", 30000);
  return { code, stdout, stderr };
}
async function owned(label, target = root, stop = false) {
  const r = await run(["python3", join(source, "test/fixtures/owned-processes.py"),
    target, ...(stop ? ["--stop"] : [])]);
  strictEqual(r.code, 0, label);
  const { remaining, stopped } = JSON.parse(r.stdout);
  record(label, { exitCode: r.code, remaining, stopped });
  return remaining;
}
async function http(path, method = "GET", body) {
  const response = await fetch(api + path, {
    method, ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }), signal: AbortSignal.timeout(10000),
  });
  strictEqual(response.status, 200, `${method} ${path}`);
  return response.json();
}
async function startGateway() {
  const boot = `
    import { mock } from "bun:test";
    const path = ${JSON.stringify(join(source, "src/security-baseline.ts"))};
    const actual = await import(path);
    class SyntheticAutomaticBaseline extends actual.SecurityBaseline {
      constructor(store, options) {
        super(store, options, { home: process.env.HOME, user: process.env.USER });
      }
    }
    mock.module(path, () => ({ ...actual, SecurityBaseline: SyntheticAutomaticBaseline }));
    await import(${JSON.stringify(join(source, "src/main.ts"))});
  `;
  gateway = Bun.spawn([process.execPath, "-e", boot], {
    cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe",
    env: { ...childEnv, ZGW_OMO_URL: harness.url,
      ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets/omo-ws-token"),
      ZGW_OMO_CWD: harness.workDir, ZGW_OMO_SESSION_DIR: harness.sessionDir,
      ZGW_OMO_PERMISSION_PRESET: "read-only" },
  });
  const monitor = waitForLine(gateway, /zigmini-gateway listening/, "F3 gateway", 30000, () => {});
  gatewayDrain = monitor.drained;
  await monitor.ready;
  record("gateway-ready", { exitCode: 0, pid: gateway.pid, webPort: 18655, appPort: 18656 });
}
async function stopGateway(label) {
  if (!gateway) return;
  if (gateway.exitCode === null) gateway.kill("SIGTERM");
  const code = await within(gateway.exited, "gateway exit", 30000);
  await within(gatewayDrain, "gateway output drain", 10000);
  record(label, { exitCode: code });
  strictEqual(code, 0, label);
  gateway = undefined;
}
async function scan(label, expected, freshness, file = baseline) {
  const before = await owned(`${label}-before`);
  const r = await run([process.execPath, join(source, "src/cli/main.ts"), "scan", repo,
    "--baseline", file, "--scope", "all", "--json"]);
  const after = await owned(`${label}-after`);
  deepStrictEqual(after, before, `${label}: scanner created an owned process`);
  const rows = r.stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  const summary = rows.find(row => row.type === "summary");
  record(label, { exitCode: r.code, expected, summary, processInventoryUnchanged: true });
  strictEqual(r.code, expected, label);
  ok(summary, label);
  if (freshness) strictEqual(summary.freshness, freshness, label);
  if (expected === 3) strictEqual(summary.didScan, false, label);
  if (expected === 0) strictEqual(summary.counts.total, 0, label);
  return summary;
}
try {
  for (const port of [18655, 18656, 18657, 18658]) {
    const probe = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() });
    probe.stop(true);
  }
  await mkdir(repo, { recursive: true });
  await mkdir(home, { recursive: true });
  deepStrictEqual(await owned("initial-owned"), []);
  for (const args of [["init", "-q", "-b", "fixture"], ["config", "commit.gpgsign", "false"]]) {
    strictEqual((await run(["git", "-C", repo, ...args])).code, 0);
  }
  await writeFile(join(repo, "fixture.txt"), term + "\n");
  strictEqual((await run(["git", "-C", repo, "add", "fixture.txt"])).code, 0);
  strictEqual((await run(["git", "-C", repo, "commit", "-q", "-m", "synthetic fixture"])).code, 0);
  record("synthetic-repository", { exitCode: 0 });
  const store = new Store(data);
  store.close();
  const db = new Database(join(data, "gateway.sqlite"));
  try {
    db.query("INSERT INTO security_allowed_values VALUES (?, ?, ?)").run(allowedId, term, JSON.stringify({
      id: allowedId, value: term, kind: "fixture", label: "fixture",
      approvedAt: "2026-01-02T03:04:05.000Z",
      approvedBy: { client: "web", deviceId: null }, heldId: "fixture-hold",
    }));
  } finally { db.close(); }
  const serve = Bun.serve;
  let nextHarnessPort = 18657;
  Bun.serve = function(options) {
    if (options.port === 0) {
      ok(nextHarnessPort <= 18658, "unexpected harness port request");
      return serve.call(Bun, { ...options, port: nextHarnessPort++ });
    }
    return serve.call(Bun, options);
  };
  try { harness = await startHarness(); }
  finally { Bun.serve = serve; }
  record("harness-ready", { exitCode: 0, modelPort: 18657, bridgePort: 18658 });
  await startGateway();
  const initial = await http(basePath);
  strictEqual(initial.auto.user, account);
  strictEqual(initial.auto.home, home);
  const added = await http(basePath, "POST", { value: term, expectedRevision: initial.revision });
  const exported = JSON.parse(await readFile(baseline, "utf8"));
  strictEqual((await stat(baseline)).mode & 0o777, 0o600);
  strictEqual((await stat(join(home, "secrets"))).mode & 0o777, 0o700);
  strictEqual(exported.revision, added.revision);
  ok(exported.terms.includes(term));
  ok(exported.terms.includes(account));
  strictEqual(exported.user, account);
  record("baseline-add-export", { exitCode: 0, httpStatus: 200,
    revision: exported.revision, fileMode: "600", directoryMode: "700", syntheticAutomaticValues: true });
  await scan("transport-only-scan", 1, "verified");
  const allowed = await http(allowedPath);
  const item = allowed.values.find(item => item.id === allowedId);
  deepStrictEqual(item.scopes, ["transport"]);
  const patched = await http(`${allowedPath}/${allowedId}`, "PATCH",
    { expectedRevision: allowed.revision, scopes: ["transport", "repo"] });
  record("repo-allow", { exitCode: 0, httpStatus: 200, revision: patched.revision });
  const permitted = await scan("repo-allowed-scan", 0, "verified");
  ok(permitted.allowedRepo >= 1);
  await rename(baseline, saved);
  await scan("missing-baseline-scan", 3);
  await rename(saved, baseline);
  await stopGateway("gateway-off");
  deepStrictEqual(await owned("offline-owned-before"), []);
  await scan("offline-file-only-scan", 0, "unchecked_offline");
  deepStrictEqual(await owned("offline-owned-after"), []);
  await copyFile(baseline, saved);
  const old = JSON.parse(await readFile(saved, "utf8"));
  await startGateway();
  const current = await http(basePath + "/revision");
  const bumped = await http(basePath, "POST",
    { value: ["f3", "next", "revision", "9912"].join("-"), expectedRevision: current.revision });
  ok(bumped.revision > old.revision);
  record("revision-bump", { exitCode: 0, httpStatus: 200,
    staleFileRevision: old.revision, gatewayRevision: bumped.revision });
  await scan("stale-baseline-scan", 3, undefined, saved);
  success = true;
} catch (error) {
  record("failure", { exitCode: 1, message: String(error.message)
    .replaceAll(source, "<worktree>").replaceAll(root, "<isolated-root>")
    .replaceAll(process.env.HOME, "~") });
} finally {
  const errors = [];
  try { await stopGateway("final-gateway-stop"); } catch { errors.push("gateway-stop"); }
  try {
    await owned("final-owned-stop", root, true);
    deepStrictEqual(await owned("final-owned-after"), []);
  } catch { errors.push("owned-cleanup"); }
  if (harness) {
    const harnessRoot = dirname(harness.home);
    try {
      await harness.stop();
      record("harness-stop", { exitCode: 0, rootRemoved: !existsSync(harnessRoot) });
      deepStrictEqual(await owned("harness-owned-after", harnessRoot), []);
      ok(!existsSync(harnessRoot));
    } catch { errors.push("harness-cleanup"); }
  }
  if (errors.length === 0) {
    await rm(root, { recursive: true, force: true });
    record("isolated-root-removal", { exitCode: 0, exists: existsSync(root) });
    ok(!existsSync(root));
  }
  record("F3_RESULT", { exitCode: success && errors.length === 0 ? 0 : 1, success, cleanupErrors: errors });
  if (!success || errors.length) process.exitCode = 1;
}
```
