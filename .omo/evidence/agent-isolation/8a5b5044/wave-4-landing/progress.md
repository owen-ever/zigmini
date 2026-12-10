# Wave-4 landing progress (8a5b5044)

Worker model (eval env): anthropic-subscription / claude-opus-5-5.
Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int, branch feat/agent-isolation-8a5b5044.

## Preflight (done)
- Branch feat/agent-isolation-8a5b5044, HEAD 39bcd9d2f6a9d9cec619a73af578b21aaf1819c8, clean tree, own node_modules present.
- Lane tip 2371e164 exists and contains 39bcd9d2.
- df -k ~ available 86419272 KiB (~82 GiB).

## Merges (done)
| Step | Source | Result | Commit |
| --- | --- | --- | --- |
| 1 | lane tip feat/agent-isolation-8a5b5044-w4-t24 2371e164 | no conflict, --no-ff | 6d237367 |
| 2 | origin/dev 0c277c16 (fetched 2026-12-04, = the expected SHA) | 5 conflicts, resolved below | 95d1eb0e |

Both commits: author and committer owen-ever, hooks not skipped, tsc --noEmit exit 0 before the commit.

## Conflicts of step 2 (merge base 54101fd7) and how they were resolved

| File | Wave side (HEAD 6d237367) intent | Dev side (0c277c16) intent | Resolution | Exercised by |
| --- | --- | --- | --- | --- |
| CHANGELOG.md | Unreleased keeps the wave 1 and wave 2 entries (on top of base entries) | moved base Unreleased entries into released sections 2.0.0-beta to 2.2.0-beta; new Unreleased entries bugs 518, 519, improvements 504, 517, 514 | dev's file as dev has it, plus the wave 1 and wave 2 entries under Unreleased after dev's five. The wave 1 line had dev's bug 384 entry glued to its end (missing newline from an older merge); that bug 384 text is byte-equal to the line already in dev's released section, so it is not repeated under Unreleased | diff vs origin/dev: exactly +2 lines under Unreleased |
| src/hub.ts | imports ownedStopReceipt (work-watch) and stopSession (engine/owned-execution) for todo 18/22 owned stop | imports takeGuardAllow, GuardAllow (security/git-guard) for bugs 518/519 | both import groups | tsc; hub.test.ts, git-guard*.test.ts, work-stop paths in agent-isolation-t22 |
| src/work-watch.ts | newLive() gains `lifecycle: null`; adds ownedQuiet, OwnedStopReceipt, ownedStopReceipt, storedStopReceipt (todo 18/22) | newLive() gains `compactionFailures: null` (bug 383) | one newLive() with both fields; the wave's helpers kept unchanged | tsc (Live requires both fields); work-watch.test.ts, work-watch-compaction-log.test.ts, agent-isolation-t22 |
| web/agents.js | todo 21: unavailable-lane check (`agentModelLaneError`, `agentUnavailable`) in modelSelection and modelSelectValue | 915d4c9e / 09fd9309 removed two checks no input can reach (null-pair guard before list.find; `typeof key` check: a non-string key never equals a string key, so it already yields the error) | the wave's unavailable checks on dev's simplified lookups | agent-web.test.ts, agent-model-lanes.test.ts, agent-isolation-t21.test.ts |
| test/unit/agent-tool-aside.guards.ts | todo 20: FakeProcess/FakeAside `lingers` (process ignores end()); next and openRedirect moved into AsideBrowserSim; T20 guards spread | bug 340 D5 case with the same idea named `holdExit`; adds list_tabs invalid-id case and "{" malformed reply | one switch named holdExit (dev's name; the wave's single use in T20-M renamed); dev's D5 case and `...T20_GUARDS()` both kept; next/openRedirect stay in the sim (dev's `openRedirect` field would clash with the wave's setter) | agent-tool-aside.test.ts (D5 and T20-M) |

Deploy manifest host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json and src/engine/compat.json: equal to origin/dev (git diff --stat empty), revision 10.

Candidate (test-only) manifest vs dev's newer patches (REPORT, not decided here): test/fixtures/agent-isolation-candidate.manifest.json
(revision 3) applies t02-t19 on the E2 baseline = shipped revision 3 (15 patches). Dev's revision 10 adds 6 patches the baseline does
not have: compile-cache-env, resume-release-barrier, account-hold-recheck, review-policy, git-guard-env, required-question-safe-point.
No git conflict. File-level overlap (same engine file patched by both): t02, t03, t05, t07, t09, t10, t13, t14, t17, t18 with
resume-release-barrier and account-hold-recheck on `@code-yeongyu/senpi/dist/core/agent-session.js`; t14, t15, t18, t19 with
review-policy on `omo-ai/plugin/extensions/omo-task.js`. Whether these hunks compose was not tested here; the candidate's own
about text leaves the shipping manifest to todo 30.

## Semantic merge fix found by the checks (commit 4c6e1464)

The first call-path unit sweep on 95d1eb0e (157 files): 3053 pass / 1 fail. The 1 = dev's new guard (915d4c9e) "agent tool aside
guard: list_tabs never asks the registry about an entry with an empty or non-string target id": registry.find was asked about ""
twice. Cause (code flow): todo 20 (5df2b5d9) removed the `tab.targetId === ""` clause of listTabs in host/omo-bridge/agent-aside.ts
as a repeat of designate()'s refusal (task-20/mutation.md, run 2 survivor), after making openOwned refuse an empty id. Dev's guard
pins that an invalid id never reaches the registry at all, so the clause is observable again. Fix: the clause is back; openOwned's
refusal stays. No git conflict marked this; both intents are kept.
- fail first: g-units (95d1eb0e) 1 fail = this guard; after: agent-tool-aside + agent-isolation-t18 82/0, tsc 0.
- mutation (fresh seed): test/mutation/agent-tool-aside.test.ts seed 187796751, 36 sampled of 284, 36 killed, 0 survivors; the
  clause's equality-flip mutant was sampled and killed. JSON: mutation-runs/2026-12-03T231327.059Z-agent-tool-aside-seed187796751.json.

## Check setup

Owned folder ~/Developer/zigmini-gateway-wt/.w4-land-root: scratch tree `tree/` (APFS copy of the worktree at 95d1eb0e, .git removed;
the fix file copied in, so its bytes equal 4c6e1464), `pristine-dev/` (git archive 0c277c16) and `pristine-lane/` (git archive
2371e164), each with an APFS clone of the worktree's node_modules (bun.lock equal on all three; package.json differs only in version).
Engines: `e2r3/` = APFS clone of the todo-22 lane's revision-3 E2 build (AGENT_TOOL_ENGINE_SOURCE default, as in the lanes);
`zgw-contract-engine/` own ZGW_CONTRACT_ENGINE_CACHE: revision 10 (`5.1.79-zgw.10`, key 3be88f96dda4a94a) built from the merged
tree's patches and revision 7 (`5.1.79-zgw.7`, key a08207ad32a97e5e) from the lane tip's patches, both from an APFS clone of the
read-only shared stock (no npm download); `zgw-attachment-engine/` = APFS clone of the todo-22 lane's attachment cache.
Every heavy command: scripts/heavy.sh (slot launcher run test|mutation, env -i clean env, perl alarm, df and fseventsd before and
after; logs in .w4-land-root/logs; the counts and failure names above are copied from them; the raw logs were removed with the folder
because their stack traces hold absolute paths).

Input errors of mine (not results): build-rev10 try 1 failed because the cache folder did not exist (ENOENT on the lock file);
the first build attempt stopped before start on an fseventsd CPU spike (169%) right after my own tree copy; it settled in 5 s.
private-strings in the scratch copy: 2 fails `not a git repository` (no .git in the copy); rerun in the worktree: 28/0.

## Gates (merged tree = 4c6e1464 bytes; scratch tree with its own shared clone at 4c6e1464 from the batch-2 rerun on)

| Gate | Command | Tree | Result |
| --- | --- | --- | --- |
| tsc | `./node_modules/.bin/tsc --noEmit` (clean env) | 95d1eb0e worktree, again 4c6e1464 | exit 0, exit 0 |
| call-path units, first | `bun test` 157 files (units.txt: every unit test whose name or imports reach the 5 conflicted files and the overlaps, plus t19-t24 units and guards) | 95d1eb0e | 3053 / 1: dev's list_tabs guard, fixed in 4c6e1464 (see above) |
| call-path units, final | same 157 files | 4c6e1464 | 3054 / 0 |
| timing file decision-reconcile | alone | 4c6e1464 | 9 / 0 |
| timing file private-strings | alone, in the worktree (needs git) | 4c6e1464 | 28 / 0 |
| aside fix | agent-tool-aside + agent-isolation-t18 units | 4c6e1464 | 82 / 0 |
| mutation (changed line) | test/mutation/agent-tool-aside.test.ts | 4c6e1464 | seed 187796751, 36/36 killed, 0 survivors |
| collaboration batch 1 | 9 contracts (t23 collab-1 list) | 4c6e1464 | 20 / 4, the 4 = known Q-10 SIGKILL restart cases (gates/g-collab-1.fails.txt) |
| collaboration batch 2 | 8 contracts (t23 collab-2 list) | 4c6e1464 | first run 17 / 3: agent-collaboration-fixture T1 x3 `fixture_source_sha_unavailable` (my scratch copy had no .git); rerun with a shared clone: 20 / 0 |
| todo 17-19 and 22 contracts | skill-workspace, skill-registry, goal-wake, goal-wake-hub, agent-stop-evidence, work-stop-evidence, agent-collaboration-api, agent-collaboration-results | 4c6e1464 | 76 / 0 |
| plan QA 19, 20, 24 | agent-control unit, agent-control-native, agent-research; agent-tool-aside unit, agent-tool-aside-hold; agent-collaboration-cleanup unit, housekeeping | 4c6e1464 | 141 / 0 |
| plan QA 21 | attachment-engine (attachment-flow is in the known group) | 4c6e1464 | 27 / 0 |
| plan QA 22, 23 | agent-collaboration-api, -results (22); -tool-permission, -read-engine, -stop (23) | 4c6e1464 | inside the todos row and batches 1 and 2, all pass |
| affected and overlap contracts | gateway-host, agent-compaction, agent-media-tools, git-guard, git-guard-work, git-guard-subagent, git-guard-recommit, work-retitle, schema-update-handoff, agent-authority-guard, agent-authority-guard-bridge, work-card-models, session-waiting-human-background | 4c6e1464 | 36 / 0, 1 skip (schema-update-handoff packaged beta7 case, skipped by its own condition) |
| policy-gate + registry | agent-tool-policy-gate, agent-tool-registry with AGENT_TOOL_ENGINE_SOURCE = own revision-10 build (they verify against the shipped manifest, now revision 10) | 4c6e1464 | 2 / 0 |
| ownership x3 | `bun test --rerun-each 3 agent-thread-ownership.contract` | 4c6e1464 | 48 / 0 |
| known-failure group | agent-api unit+contract, agent-collaboration-gaps-restart, agent-maintenance unit+contract, agent-session-resume, attachment-flow | 4c6e1464 | 56 / 19 |
| known-failure group | same files | pristine 2371e164 (lane tip, own revision-7 engine) | 56 / 19 |
| known-failure group | same files | pristine origin/dev 0c277c16 | 74 / 0 |
| known names | compare | - | merged 19 = lane 19 = task-24 reference 19, by name; new 0, gone 0. Dev passes all of its own tests in these files. gates/g-known*.fails.txt |

Not run at this stage (by order): test:all, full mutation, Android build. Not run: agent-code-tools contract (needs the pinned
ast-grep `T10_AST_GREP_SG`, also left out by the lanes), task-16 verify-5 probes.

fseventsd: before every heavy command CPU < 50% (waited up to 5 s after real-engine runs); max RSS seen 12864 KiB; no STOP.
Disk: `df -k ~` free 82.9-86.4 GiB across all runs.

## Scan
`~/.bun/bin/zigmini scan <int worktree> --scope tracked` on a temp copy of the worktree index plus `git add -N` of this evidence folder
(untracked left 0; real index unchanged), ZGW_PORT, ZGW_SECURITY_BASELINE_FILE and ZIGMINI_PRIVATE_STRINGS unset: exit 0,
`SECURITY_SCAN_SUMMARY status complete, didScan true, source baseline, revision 6, freshness verified, counts.total 0`. Run again after
this section was written: same result.

## Cleanup
~/Developer/zigmini-gateway-wt/.w4-land-root (scratch tree, its shared clone, pristine trees, engine clones and builds, logs, scripts)
removed with rm after an absolute-path check; no process of this work running. The shared engine and the lane roots were only read.

## Resume point
DONE. Report sent to the orchestrator. Not pushed, not merged to dev.
