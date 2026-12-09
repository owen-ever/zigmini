# Task 30 cleanup

## Owned resources

| Resource | Purpose | State |
| --- | --- | --- |
| `~/Developer/zigmini-gateway-wt/.t30-root/` | markers, own engines (`omo/5.1.79`, `5.1.79-zgw.10-dev`, `5.1.79-zgw.11`), own contract-engine cache `cec/`, run logs `runs/`, scratch scripts, fail-first copies (`ff3/`, `failfirst-p1/`), `wt-9a446aed` detached worktree | (final state below) |
| `node_modules/` in the worktree | `bun install --frozen-lockfile` for tsc/tests (untracked, never staged) | kept for the orchestrator's gates |
| `test/unit/.t30-scratch-t11-reverted.guards.ts` | t11 order fail-first copy | removed right after the run (own file, path checked) |
| isolated gateways, bridges, engines started by tests and drivers | F3 live driver (`F3FIX_LIVE_STOPPED gatewayStopped true`), contracts (fixtures stop their own) | stopped by their owners; process check below |
| Aside tabs | F3 live driver steps | each step closed its own tab (`F3FIX_LIVE_STOPPED tabs`) |

## Production home

- Only `GET http://127.0.0.1:8700/api/health` was called. No step of this task writes under `~/.zigmini` on purpose (see the
  final check below for one file written inside the test:all window).
- Marker checks after every heavy run showed `~/.zigmini/logs/gateway.log` and `bridge.log` changing. The production gateway was busy
  (health `busy: true`) and writes its own logs; the tests ran with isolated homes (estimated, not proven per line).
- One new file `~/.zigmini/git-guard/state/pass/<hash>` appeared at 18:23. The folder holds 792 such files written by the production
  git guard for guarded commits of any session; my runs use `env -i` with no guard variables (estimated cause: another session).
- `~/.zigmini/data` was never opened.

## Final checks

- Processes: no process of this task runs (`ps` for `w5-t30` / `.t30-root`: none). Invocation 5's finished child (pid 94730, a
  zombie of my kernel after my session ended) was reaped with exit 0. The duplicate invocation 5b (43610/43612) was stopped while
  still queued (progress.md). No gateway, bridge or engine of this task is left; no Aside tab was opened after the F3 driver.
- Worktrees `.t30-root/wt-9a446aed` (fail-first, detached 9a446aed) and `.t30-root/wt-dev693` (A/B timing, detached 693ebcbe):
  clean apart from their own `node_modules`; moved to the macOS Trash (`/usr/bin/trash`, exit 0) and `git worktree prune`.
- Removed with `rm` after an absolute-path check inside `.t30-root`: `mut-files`, `rebase`, `ff3`, `failfirst-p1`,
  `android-home`, `home`, `probe`, `omo` (own engine builds), scratch scripts. My `/tmp/zgw-t30-probe-*` folder was removed;
  test-split removed its own `/tmp/zgw-test-yfwspV`.
- Kept for the verifier (rule B reuse): `.t30-root/runs/` (all gate logs and records), `.t30-root/cec` with the
  `zgw-contract-engine` link (the gates' engine cache), `scan.sh`, `doneclaim.py`, the markers; `node_modules` and Android build
  outputs in the worktree (untracked/ignored, never staged). Remove `.t30-root` after verification.
- `~/.zigmini` files newer than the test:all marker (00:41): `heavy-slots/*` (allowed); `data/gateway.sqlite*`,
  `data/transcripts/main/2026-12-07.jsonl` (the production gateway's own writes; not opened); node compile cache files at
  00:50 and 00:57 (no node process of mine ran at 00:57; estimated: production engine or another session);
  `cache/security-scan/clean-objects` at 00:44:35, inside my test:all window (00:42-00:54): estimated that a test:all scan
  writes the production clean-object record (improvement 472 path `src/security/scan-cache.ts:19`). Not proven; reported as a
  bug candidate.
- Disk: 72.6-72.8 GiB free before and after every heavy command; fseventsd RSS 13-39 MB.

## Second session (2026-12-07, T12 investigation and final gates)

- Scratch removed with `rm` after a path check inside `.t30-root`: the trace/probe/closure scripts, the two mutant clones
  (`mut325`, `t06diff`), `android-home`. The detached 693ebcbe worktree `.t30-root/wt-dev3` (clean apart from a node_modules link)
  went to the macOS Trash and `git worktree prune` ran. My `/tmp/zgw-test-*` repro folders were removed by their scripts.
- Found and stopped: 12 processes left by my 4 alone init-deep contract reruns (04:20-04:42; on this tree and on 693ebcbe): per
  run `test/fixtures/init-deep-model.ts`, `host/omo-bridge/bridge.ts` and its engine (pids 23342-23344, 27725-27728,
  35332-35335, 39728-39731), re-parented to launchd, which kept writing into 4 `/tmp/zgw-test-*` folders. Stopped with TERM
  by exact pid (all gone, none needed KILL) and the 4 folders removed after a path and owner check. Cause (estimated): the
  init-deep contract fixtures do not stop these when the test fails under a plain `bun test`; the gate runs under test-split
  left none.
- Processes at the end: none of this task (`ps` for `w5-t30` / `.t30-root`).
- `~/.zigmini` newer than the gate-3 marker: `heavy-slots/*` (allowed), production `data/` and `logs/` (the gateway's own);
  35 `cache/node-compile-cache` files: 32 at 02:50-03:00 (only other works' heavy jobs ran then; mine were queued) and 3 at
  04:40 (during my dev-tree init-deep reruns and their leftover engines: estimated mine, not proven).
- Kept for the verifier: `.t30-root/runs/` (all logs and gate records), `.t30-root/cec` + `zgw-contract-engine` link,
  `scan.sh`, `doneclaim.py`, markers. Remove `.t30-root` after verification.


## Third session (2026-12-07 10:00-17:05)

- Stopped by exact pid (rule D): gate 5 tree (70111.., 10:20:04), gate 6 launcher 97090 (14:26:30), gate 7 tree (34869, 22689-22778,
  swift fixture compile 30901/30904; 15:30:43), Android launcher 11436 (16:07:19, Docker off). All gone afterwards.
- Mutant clone `.t30-root/mut-t04` removed after a path check. The heavy-slot unit runs used own `/tmp/zgw-test-*` folders removed by
  their scripts. `/tmp/zgw-test-*` present at the end (7) are none of mine (no run log of mine names them).
- `~/.zigmini` new files during gate 8: node compile-cache entries (1631; some under Bun 1.4.4, which none of my runs use) and 2
  `git-guard/state/pass/*` files at 15:41:23 and 15:45:50 (bug 563 pattern). Attribution corrected (attempt 2): ESTIMATED, likely
  this lane, not confirmed. In that window two runs of mine loaded git-guard code (gate 8's unit stage with `test/unit/git-guard*.test.ts`,
  and mutation invocation 14 with the `git-guard-allow` spec); other works' heavy runs were active too, and nothing records which process
  wrote each file. I did not remove them (production home, not my own temp). No other new files.
- Android outputs `android/{app,core}/build/{test-results,reports}` (ignored, regenerated) removed before the forced run.
- Processes of this task at the end: none.
- After the final scan (not scanned, outside the repo): scan copy/index removed; clean-dev worktree `.t30-root/wt-devF` moved to the Trash and `git worktree prune` run.

## Attempt 2

- Three stray mutation-evidence files outside task-30, written into this worktree by specs run in my mutation invocations (only my
  processes run here; untracked, not in any commit): `.omo/evidence/bug304-a96ee2a1/mutation-seed3832502568.json` (12-06 20:10), `.omo/evidence/bug324-cd96dec9/mutation-seed2024981659.json` (12-06 20:20), `.omo/evidence/mutation/2026-12-06T111936.508Z-device-list-refresh-seed1095672683.json` (12-06 20:19). Deleted after an absolute-path and
  untracked check (their empty folders removed too); their seeds and results are in the runner logs `.t30-root/runs/mutation-inv*.log`.
- git-guard state, second look (attempt 2): 19 more `~/.zigmini/git-guard/state/pass/*` files appeared 17:02-18:07, mostly while no test of
  mine ran but my session ran git commands (scan clone/stage ~17:0x, status checks 17:35 and 17:46, 17:59-18:07 during slot waits and
  between runs); none inside chain run 4 (18:12-18:16). The production git guard records each guarded git call of an agent session, so
  the likeliest writer of these files, and possibly of the two at 15:41/15:45, is the production guard serving this session's and other
  sessions' git commands, not a test. Attribution stays ESTIMATED; not confirmed for any single file. Left in place (production home).
- Chain runs 1-4: no process left (`ps` for `.t30-root`, `w5-t30`, `t30h-`); their temp roots were removed by the driver's afterAll.
  Production update files (`generations/2.3.0-beta-*`, `update/*`, `run/*`) are the operator's update, not this task.
