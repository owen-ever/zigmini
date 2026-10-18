# Improvement 77 rehearsal: isolated npm update A -> B with `generationHandoff`

Date: 2026-10-18 (UTC times below). Mac: Apple M4 Pro, macOS Darwin 27.0.0, Bun 1.4.2.
Driver: `/tmp/zgw77rh-driver/driver.ts`, a scratch script outside the repo, run as `sh /tmp/zgw77/heavy.sh bun driver.ts` with the inherited `ZGW_*`/`ZIGMINI_*` variables stripped.
Raw evidence in this folder: `run{1,2,3}-driver.log` (full driver logs) and `run{1,2,3}-logs/` (gateway, bridge, bridge-b, updater and update logs, with `$ROOT` substituted).

## Verdict

| Item | Result | Run |
| --- | --- | --- |
| 1. Running main turn not cut; answer reaches the web client | PASS | run 3 |
| 2. Registry `[b active]`, bridge-b from a snapshot, slot a booted out and its plist removed, health `runtime.active=b`, update result ok | PASS | run 3 |
| 3. Old OMO drained and exited; nothing of slot a still running | PASS for the slot-a bridge and OMO. **One open observation:** a detached OMO RPC daemon pair, started by slot a's OMO, was still alive after the drain (see "Open observation") | run 3 |
| Failure case: unhealthy new generation -> ok=false, rolledBack=true, gateway and old bridge not restarted, installed back to A, registry none | PASS | run 1 |

Runs 1 and 2 hit two product defects. Both defects were fixed on the branch between runs, and run 3 passed from HEAD `e057ba9`, which contains both fixes (`57adf07`, `8670483`).

## Setup (the same in every run)

- Temp root: `mktemp -d /tmp/zgw77-rh.XXXX`, realpath under `/private/tmp`. Run 1: `zgw77-rh.7YtJ3F`, run 2: `zgw77-rh.viVKVw`, run 3: `zgw77-rh.jA6Bec`.
- `BUN_INSTALL=$ROOT/bun`, `ZIGMINI_HOME=$ROOT/home`, `ZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa77`, `ZGW_PORT=28700`, `ZGW_OMO_PORT=28990` (slot b got 28991), `ZGW_STT_PORT=28787`, `ZGW_TTS_PORT=28245`, `OMO_MEMORY_HOME=$ROOT/omo-memory`. Voice was off (setup default). No LAN port was set.
- Packages: the worktree was rsynced to `$ROOT/src-{A,B,C}` (without node_modules, .git, .omo, android). The versions were set to `0.8.0-qa.1` (A), `0.8.0-qa.2` (B) and `0.8.0-qa.3` (C). Each package was built with `bun pm pack --filename $ROOT/pkg/<X>.tgz --ignore-scripts --quiet`.
  - C = B plus one injected line after `const paths = runtimePaths();` in `host/omo-bridge/bridge.ts`: `if ((process.env.ZGW_RUNTIME_SLOT ?? "") !== "") { console.error("QA77 injected failure: slot bridge exits 1"); process.exit(1); }`. With this line a slot bridge exits 1 at every start, and the legacy slot-a bridge is not affected.
- Engine: `cp -a ~/.zigmini/omo/5.1.30` and `5.1.30-zgw` into `$ROOT/home/omo/` (read-only copy). The copy had no absolute symlinks, so setup's `installStock` and `buildPatched` reused it (verify hashes, smoke).
- Agent dir `$ROOT/agent`: models.json, settings.json (`defaultProvider fake`, `disabledBuiltinExtensions: ["mcp"]`) and auth.json, all for the fake model `test/fixtures/fake-model.ts` on 28799. No real model calls and no real auth were used.
- `$ROOT/home/config.env`: the ports above, `OMO_MEMORY_HOME`, `ZGW_OMO_AGENT_DIR`, and `ZIGMINI_UPDATE_SOURCE=$ROOT/pkg/<target>.tgz`.
- Install and start:
  1. `bun add -g $ROOT/pkg/A.tgz`
  2. `printf '동의\n' | bun $PKG/src/cli/main.ts setup --non-interactive --accept-license --agent-dir $ROOT/agent` (consent read from stdin; setup started launchd and waited for health `omo=ready`).
- Trigger: `POST http://127.0.0.1:28700/api/update {"version":"<target>","origin":"cli"}`. Progress was followed in `$ROOT/home/update/state.json`, `/api/health` and `launchctl print`.
- Web client: WebSocket `ws://127.0.0.1:28700/ws` with `hello`, reconnecting 1 s after each close. It sent the input `input.text conv=main "ZGW_TEST_WRITE_HOLD qa77"`. The fake-model latch `/__control/hold|entered|release/qa77` held this turn inside the model call.

## Success case (run 3, HEAD e057ba9; both fixes included)

Before: gateway 30370, bridge (slot a) 30367, OMO a 30371. Health was `busy=true` (the turn was held in the fake model).

Timeline (driver log `run3-driver.log`, update log `run3-logs/success/update-umvdptjqj.log`, `updater.log`):

| UTC | Step |
| --- | --- |
| 11:01:31.581 | Held main turn entered the fake model (`turn.started` seen by the web client) |
| 11:01:31.837 | `POST /api/update 0.8.0-qa.2` -> 202 `umvdptjqj` (accepted although busy, because the target offers the handoff) |
| 11:01:32.808 / .946 | `bun pm pack` -> 0, `bun add -g B.tgz` -> 0; strategy `generationHandoff` |
| 11:01:33.0 | Registry `[a active, b starting]`; bridge-b pid 30468 started from `generations/0.8.0-qa.2-e87180d5df4f` |
| 11:01:36.051 | `새 세대 슬롯 b 준비됨 (0.8.0-qa.2-e87180d5df4f, 엔진 5.1.30-zgw)` (new generation healthy) |
| 11:01:36.09 | Gateway restarted: 30370 -> 30509. The web socket closed at 11:01:36.093 and reopened at 11:01:37.116 |
| 11:01:37.087 | `승격: 슬롯 b이 활성, 슬롯 a은 배수` (promoted); registry `[a draining, b active]`; health `runtime.active=b` |
| 11:01:37.092 | Update result `{"ok":true,"rolledBack":false,"omo":"ready","message":"0.8.0-qa.2으로 업데이트했습니다"}` |
| 11:01:37.202 | Check: slot a `omo=running draining=true`; no `turn.completed` for main yet (the turn was still held) |
| 11:01:37.248 | Fake-model latch released |
| 11:01:37.298 / .318 | Web client received `message.final "The note step finished. Done."` and `turn.completed {"status":"completed"}` for main |
| 11:01:37.635 | bridge.log: `omo rpc host exited with 0 after a generation drain; not restarting` (old OMO 30371 drained) |
| 11:02:37.222 | Next drain tick: slot a booted out and its plist removed, registry `[b]`, `rpc-host-gc stop -> 0`, `끝` |
| 11:02:37.223 | The web client received the notice `업데이트 0.8.0-qa.2 마무리: 모든 세션이 새 세대로 옮겨졌고 이전 세대를 종료했습니다.` |
| 11:02:41.574-.984 | A second main turn ("hello after the handoff") completed on slot b |

Held turn outcome: the turn was held for the whole update (request, new generation start, gateway restart, promotion). It finished normally after release with `turn.completed status=completed`. The answer `The note step finished. Done.` arrived through the restarted gateway on the reconnected web socket (opens=2, closes=1; the one close is the gateway restart).

Final snapshot (11:02:41.5):
- Registry: `{"schema":1,"slots":[{"slot":"b","state":"active","port":28991,"version":"0.8.0-qa.2","snapshot":"$ROOT/home/generations/0.8.0-qa.2-e87180d5df4f","engine":"5.1.30-zgw",...}]}`
- Plists (qa77): `bridge-b`, `gateway`, `updater` (the one-shot job, finished). The slot-a plist `com.zigmini.qa77.bridge.plist` was gone.
- `launchctl list`: gateway 30509, bridge-b 30468, updater `-` (exited 0). Slot a's label was gone.
- bridge-b ProgramArguments: `[bun, $ROOT/home/generations/0.8.0-qa.2-e87180d5df4f/host/omo-bridge/bridge.ts]`, i.e. run from the snapshot.
- `/internal/generation` on b: `slotMode:true, omoPid:30469, omo:running, engineRoot:$ROOT/home/omo/5.1.30-zgw`; on a: no answer.
- `/api/health`: `omo=ready busy=false runtime={"active":"b","slots":[{"slot":"b","active":true,"status":"ready","seeded":true,"sessions":0}]}`
- Update state: `phase done, result ok=true rolledBack=false`; installed version `0.8.0-qa.2`.
- PIDs before/after: gateway 30370 -> 30509 (restarted, expected at step 5); bridge a 30367 -> gone; OMO a 30371 -> gone; bridge b new 30468, OMO b new 30469.

### Open observation (item 3)

In the final snapshot, two processes started by slot a's OMO were still alive: `30425 host-lifecycle.js --socket $ROOT/agent/rpc/shards/p-cd9a4e632e153ac8.sock` (ppid 30371 while slot a ran, ppid 1 after) and its child `30430 cli-main.js --mode rpc --multi-session`. `rpc-host-gc stop` did not stop them: `현재 5.1.30-zgw, 현재 버전 데몬 1개는 건드리지 않음`. They run the same engine version as slot b, and `host/omo-bridge/rpc-host-gc.ts` `decide()` keeps every current-version unit. The rehearsal did not check whether slot b's OMO 30469 uses this daemon. The socket is under the shared agent dir, which suggests one daemon per agent dir, but that is not verified. If slot b uses it, the daemon is shared and correct to keep. If not, it is a leftover of slot a. My cleanup stopped both processes with SIGTERM.

Other notes (not failures):
- Between the old OMO exit (11:01:37.6) and the removal (11:02:37.2), gateway.log has `runtime: slot a OMO has exited; releasing its sessions` 10 times. The removal waits for the next `DRAIN_TICK_MS` (60 s) in `src/update/handoff.ts`.
- Slot a's registry record says `version: "unknown"` (the legacy record that `runHandoff` builds when no registry exists).

## Failure case (run 1, HEAD a9daba4; still valid for the rollback path)

Update A -> C (`0.8.0-qa.3`, slot bridge exits 1), with no registry before the update. Evidence: `run1-driver.log`, `run1-logs/failure/`.

- Before: gateway 79168, bridge 79165, OMO 79169, installed `0.8.0-qa.1`, registry none.
- 10:23:52.406 `POST /api/update 0.8.0-qa.3` -> 202; 10:23:52.921 strategy `generationHandoff`; registry `[a active, b starting]`; bridge-b.log: `QA77 injected failure: slot bridge exits 1` on every launchd restart.
- 10:25:23.178 updater.log: `실패: 새 세대(슬롯 b) 확인 실패: 90초 안에 OMO가 뜨지 않았습니다` (slot b's OMO did not come up within 90 s).
- Result: `{"ok":false,"rolledBack":true,"omo":"ready","message":"업데이트에 실패했습니다: 새 세대(슬롯 b) 확인 실패: 90초 안에 OMO가 뜨지 않았습니다. 실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고, 설치를 0.8.0-qa.1으로 되돌렸습니다."}`
- After: gateway 79168, bridge 79165, OMO 79169 (`same=true`). Installed `0.8.0-qa.1`, registry none (file removed), bridge-b plist removed, health `omo=ready runtime.active=a`.

## Defects found on the way (both fixed on the branch before run 3)

### Defect 1 (run 1 success attempt): slot bridge launched OMO through the `node` shebang

- Symptom: the update to the healthy B was rolled back with the same message as the failure case (`90초 안에 OMO가 뜨지 않았습니다`). `run1-logs/success-early/bridge-b.log`:
  ```
  omo bridge: using /private/tmp/zgw77-rh.7YtJ3F/home/omo/5.1.30-zgw/node_modules/.bin/omo
  env: node: No such file or directory
  2026-10-18T10:25:28.636Z omo rpc host exited with 127; restarting in 1000ms
  error: omo rpc host exited with 127
        at waitForSocket (/private/tmp/zgw77-rh.7YtJ3F/home/generations/0.8.0-qa.2-473c917f5ca3/host/omo-bridge/bridge.ts:108:42)
  ```
- Cause (confirmed): the slot bridge runs from `<home>/generations/<snapshot>/`. `installKind()` (src/runtime/install-kind.ts:27-30 at a9daba4) judged that a checkout, so `launchCommand` (src/engine/omo-ai.ts:49-52) returned `[<engine>/node_modules/.bin/omo, ...]` (shebang `#!/usr/bin/env node`) instead of `[bun, omo.js]`. The launchd PATH has no node. The contract test did not catch it because the harness always sets `ZGW_OMO_BIN`.
- Fix: commit `57adf07` (a module inside `<home>/generations/` counts as npm).
- The rollback in this attempt kept the held turn alive. Nothing was restarted (gateway 79934, bridge 79928 and OMO 79932 the same). After release the web client got `message.final "The note step finished. Done."` and `turn.completed {"status":"completed"}`, with ws opens=1 and closes=0.

### Defect 2 (run 2, HEAD with 57adf07): generation snapshot lacked `assets/`

- Symptom: the same rollback message. `run2-logs/success-early/bridge-b.log`:
  ```
  ENOENT: no such file or directory, open '/private/tmp/zgw77-rh.viVKVw/home/generations/0.8.0-qa.2-be600e59708b/assets/permission-notice.json'
        at loadNotice (.../generations/0.8.0-qa.2-be600e59708b/src/consent/consent.ts:50:32)
        at startRefusal (.../generations/0.8.0-qa.2-be600e59708b/src/consent/consent.ts:161:18)
        at .../generations/0.8.0-qa.2-be600e59708b/host/omo-bridge/bridge.ts:17:24
  ```
- Cause (confirmed): with defect 1 fixed, the slot bridge counts as npm and runs the consent gate (`host/omo-bridge/bridge.ts:17`). `NOTICE_FILE` (src/consent/consent.ts:17) resolves to `<snapshot>/assets/permission-notice.json`, but `SNAPSHOT_ENTRIES` (src/runtime/generations.ts:12) copied only `package.json`, `bin`, `src`, `host`.
- Fix: commit `8670483` (snapshot copies `assets/`).
- This rollback also kept the held turn alive (gateway 96976 and bridge 96973 not restarted; `turn.completed status=completed`, ws closes=0).

## Measurement conditions (production load during the runs)

Samples taken by the driver (`RES` lines):

| Moment | swap used / total | pressure level | production OMO 25645 RSS | my processes (count, sum, max) | fseventsd |
| --- | --- | --- | --- | --- | --- |
| Before run 1 (manual check) | 4466M / 6144M | 1 | 1329 MB | 0 | 7.75 MB |
| Run 1 start | 4466M / 6144M | 1 | 1525 MB | 0 | 7.8 MB |
| Run 2 promoted-check | 4219M / 5120M | 1 | 3540 MB | 6, 454 MB, 200 MB | 7.5 MB |
| Run 2 after cleanup | 7214M / 8192M | 1 | 3886 MB | 0 | 7.6 MB |
| Run 3 start | 6044M / 7168M | 1 | 2521 MB | 0 | 7.1 MB |
| Run 3 overlap (both generations, 11:01:37) | 6036M / 7168M | 1 | 2317 MB | 10, 1567 MB, 528 MB | 7.5 MB |
| Run 3 end | 6020M / 7168M | 1 | 2950 MB | 6, 779 MB, 353 MB | 7.5 MB |
| Run 3 after cleanup | 6020M / 7168M | 1 | 2951 MB | 0 | 9.1 MB |

The handoff's own samples (updater.log, run 3): `압박 1, 여유 7687356416, 스왑 6329466880, 이전 세대 981581824, 새 세대 null`; deadline `자원 충분: 최대 6시간`; during the overlap `이전 세대 921812992, 새 세대 585482240`. No limit was hit: fseventsd stayed below 10 MB and the largest of my processes was 605 MB. The swap growth between runs came from production load; my processes were at 0 at those moments. Disk: 62 GiB free before the runs.

Heavy lock: every run held `/tmp/zgw-heavy.lock` for its full duration. Runs 2 and 3 first waited for another task's `/tmp/zgw17/ci-local.sh`.

## Cleanup proof

Each run's `finally` block did the following:
1. Ran `zigmini stop --uninstall` from the installed package.
2. Booted out any remaining `com.zigmini.qa77.*` label.
3. Removed `~/Library/LaunchAgents/com.zigmini.qa77.*`.
4. Sent SIGTERM, then SIGKILL, only to processes whose command line contains `$ROOT`.
5. Removed `$ROOT`.

Run 3 output:
```
중지됨: com.zigmini.qa77.gateway / 삭제됨: .../com.zigmini.qa77.gateway.plist
중지됨: com.zigmini.qa77.bridge-b / 삭제됨: .../com.zigmini.qa77.bridge-b.plist
중지됨: com.zigmini.qa77.updater / 삭제됨: .../com.zigmini.qa77.updater.plist
SIGTERM to own processes 30425,30430
CLEANUP CHECK launchctl qa77: []
CLEANUP CHECK plists qa77: []
CLEANUP CHECK pgrep ROOT: ""
CLEANUP CHECK root exists: false
```
Runs 1 and 2 have the same empty checks (run 1 was checked by hand after a cwd crash in the driver's check step, which was then fixed; run 2 is in `run2-driver.log`). A final manual check after run 2 found no qa77 label, no qa77 plist and no `/tmp/zgw77-rh.*`.

Not touched: production labels `com.zigmini.{gateway,bridge,omo-check}`, ports 8700/8701/18990/18991, `~/.zigmini` (only read for the engine copy), `~/.zigmini-gateway`, `~/.omo/agent`, production bridge 25641 and OMO 25645, Docker, the production DB. No code in the worktree was changed; only this evidence folder was written.
