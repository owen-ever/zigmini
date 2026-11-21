# Task 7, attempt 2: final home-marker diff (owed step 2)

- Marker: `$TMPDIR/zgw-t07a2d-c1QQgi/marker`, made 2026-11-21T08:05:36.810Z (17:05:36 KST), before any mutation command of this continuation was queued.
- Diff taken 2026-11-21T08:48:22.663Z (17:48:22 KST), after the last run ended (17:48:13 KST):
  `find ~/.senpi ~/.zigmini -path ~/.zigmini/data -prune -o -path ~/.zigmini/heavy-slots -prune -o -newer <marker> -print` (names and stat only; ~/.zigmini/data was pruned, not opened).
- The baseline taken right after the marker was set showed 0 entries.

## Windows in which this work ran something
| run | window (KST) | what ran |
|---|---|---|
| 1 | 17:05:37-17:45:53 | only `host/heavy-slot.ts` waiting for the mutation slot (holder pid 79658, the engine-5179-383c012a work's full `test:mutation` suite). The perl alarm (2400 s) ended the wait, exit 142. No test code of this work ran. |
| 2 | 17:46:20-17:46:40 | the slot was taken, and `scripts/mutation-run.ts` exited at once: `MUTATION_RUN no test files ... match test/mutation/agent-isolation-t07.test.ts` (the runner matches file names by substring). No test code ran. |
| 3 | 17:46:53-17:48:13 | the fresh-seed mutation run (test code ran about 17:47:31-17:48:04) |

## Entries newer than the marker: 4, none from this work
| entry | mtime (KST) | attribution and evidence |
|---|---|---|
| ~/.zigmini/logs/bridge.log | 17:08:10 | production bridge (launchd com.zigmini.bridge, pid 66052, running since 15:32). Written in run 1's queue window, when only the slot wait of this work existed. |
| ~/.zigmini/logs/gateway.log | 17:38:37 | production gateway (launchd com.zigmini.gateway, pid 66146). Last lines are gateway history reads (`omo history read {"conv":"main",...}`). Same queue-only window. |
| ~/.senpi/agent (directory) | 17:32:22 | the directory entry of the log below |
| ~/.senpi/agent/logs/config-reload.log | 17:32:23 | last 4 lines are `watcher_started` at 08:32:19.471Z, 22.864Z, 22.973Z and 23.035Z. At that moment the engine-5179-383c012a full mutation suite (pid 79660, cwd ~/Developer/zigmini-gateway-wt/engine-5179-383c012a) was running its engine-compaction-original(-payload) mutants. Its mutation-child processes started at 17:32:09, 17:32:13, 17:32:18 and 17:32:29 (logs/home-diff-ps-excerpt.txt). Writer attributed to that concurrent work by timing. Not proven per process, but no process of this work other than the slot wait existed then. |

Verdict: PASS for this work. 0 entries were written during the window in which this work's test code ran (run 3, 17:46:53-17:48:13). Every new entry is older than run 2's start (the newest is 17:38:37). It falls in run 1's window, which only waited for a slot, and it is attributed to the production gateway or bridge or to the concurrent engine-5179 mutation suite. The provisional sweep-window check in sweep.md is superseded by this diff.


## Re-check for continuation 3 (guard, fail-first, unit, mutation run 4)
- Marker: `$TMPDIR/zgw-t07a2e-*/marker`, made 2026-11-21T08:52:16.484Z (17:52:16 KST), before the fail-first runs. Baseline right after: 0 entries.
- Window: fail-first 17:52:16-17:52:40, unit + tsc 17:52:42-17:52:45, mutation run 4 17:52:54-17:53:38 KST.
- Diff at 2026-11-21T08:53:47.010Z (17:53:47 KST), same find command: 0 entries newer than the marker. Nothing to attribute. Verdict: PASS.
