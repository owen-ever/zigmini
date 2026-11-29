# Agent isolation wave 3 landing (work 8a5b5044)

Status: DONE (all gates pass; see Gates). Final HEAD before the evidence commit: `5badec69`. Integration branch `feat/agent-isolation-8a5b5044`, worktree
`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int`. Model: claude-opus-5-5. Not pushed.

## Merges

| Step | Source | Result | Commit |
| --- | --- | --- | --- |
| start | wave 2 landing | clean, hooks path `.githooks` | `47607f41` |
| (a) | `feat/agent-isolation-8a5b5044-w3-t18` `5a65e57e` (todos 13, 14, 16, 17, 18 + origin/dev `54101fd7` via `56046f7f`) | no conflict (docs/patch-notes-next.md auto-merged) | `39be905a` |
| (b) | `feat/agent-isolation-8a5b5044-w3-t15` `47deb119` (todo 15) | 4 conflicts, resolved below | `ea17d742` |
| (c) | `origin/dev` `54101fd7` (fetched again before the merge) | "Already up to date": already inside (a) | none |
| fix | bug 450 adaptation of the t15 tests | see below | `5badec69` |

Checks after (a): shipped manifest `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` and `src/engine/compat.json`
equal origin/dev byte for byte (dev wins, no change needed). docs/patch-notes-next.md: items 434-440 each once, no duplicate
`### N.` number in the file. CHANGELOG.md `## Unreleased`: no duplicate line.

### Conflicts of (b) and how they were resolved

- `test/fixtures/agent-isolation-candidate.manifest.json`: patch list in plan order t02, t03, t05, t07, t08, t09, t11, t10, t13,
  t12, t14, **t15**, t16, t17, t18; file rows = the t18 lane rows (78); only `omo-ai/plugin/extensions/omo-task.js` patchedSha256
  re-derived (`5a0aaf53...` -> `a1a4549b...`), because t14, t15 and t18 all patch it. Re-derive below.
- `.omo/evidence/agent-isolation/8a5b5044/qa-index.json`: same metadata both sides, same 414-entry base prefix; union = base 414 +
  t15 30 + t16/t17 45 = 489 entries, 0 key overlap (task, attempt, id).
- `test/fixtures/agent-terminal-engine.ts`: option type keeps `definition` (t15) and `threadHost`, `relocation` (t16).
- `test/contract/agent-process-children.contract.test.ts`: both sides added the same final-state hash check for files several
  candidate patches change; kept one (HEAD's form). Same assertion.

### Bug 450 adaptation (`5badec69`)

The t15 lane branched from `fb53d08f`, before the bug 450 test-trash rule reached the lanes, so
`test/unit/agent-isolation-t15.test.ts` and `test/contract/agent-subtask-inheritance.contract.test.ts` still renamed temp folders
into `~/.Trash`; `test/unit/no-real-trash.test.ts` refuses that on the merged tree. Same mechanical change the other lanes took in
their dev merge `75667a77`: `trash(dir)` -> `removeOwnedTemp(dir)` (test/fixtures/owned-temp.ts). No assertion changed.

## Candidate manifest re-derive

Base = the E2 engine the tests use: `test/fixtures/agent-isolation-baseline.manifest.json` = shipped revision 3 (sha256
`4bd5aba1...`, equal to the shipped manifest at `47607f41`). Built in an owned folder
`~/Developer/zigmini-gateway-wt/w3-landing-8a5b5044-engine`: stock tree cloned (`cp -cR`) from the read-only shared
`agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79`, patches of `47607f41` (`git archive`), then
`buildPatched` (src/engine/install.ts) -> `5.1.79-zgw.3`. Then on a fresh clone every candidate patch applied with
`src/engine/apply-patch.ts` in plan order: t02 5 files, t03 2, t05 5, t07 8, t08 7, t09 22, t11 1, t10 7, t13 14, t12 9, t14 5,
t15 1, t16 5, t17 8, t18 10; **every hunk applies**, 78 files, 78/78 rows equal (original and patched), 0 unlisted, 0 missing.
Candidate manifest sha256: `78f9895e34e1112bb3ac12de9d2b9745a5c3d4c86adbf95e3f2cec7fb8897d7c`.

Shared engine (read only), before and after all runs: 91/91 stock original hashes, `ZIGMINI-MODIFIED.md` `e2d894921e308d76...`,
tree stat digest `10c685e46c325c2e...`: **unchanged**. Owned revision-3 build `5.1.79-zgw.3` tree stat digest `4f383443...` before
the gates and after them (unchanged). Owned revision-7 contract engine: built by `bun test/fixtures/contract-engine.ts`
(`ZGW_CONTRACT_ENGINE_CACHE` = the owned folder) -> `5.1.79-zgw.7`, key `5.1.79-a08207ad32a97e5e`.

## Gates

| Gate | Command | Exit | Count |
| --- | --- | --- | --- |
| tsc | `bunx tsc --noEmit -p .` (clean env) | 0 | - |
| trash grep | `grep -rn "\.Trash\|/usr/bin/trash\|owned-trash" test/` | - | 11 hits in 3 files, all dev-listed exceptions (no-real-trash, housekeeping-trash, agent-collaboration-web-qa); this work's files 0 |

| unit call-path sweep | `bun test` 153 files (every test/unit file whose name matches web, i18n, gc, work, work-watch, work-model, reconcile-work, isolated-home, store, hub, agent-tool-, agent-isolation-t, no-real-trash, decision-reconcile, plus every unit this work changed or that imports a src/host/web file this work changed) | 0 | 2772 pass / 0 fail |
| contracts batch aa | 17 files (agent-thread-ownership, work-stop-evidence, session-waiting-human-background, agent-terminal-handles, agent-process-children, ...) | 0 | 71 / 0 |
| contracts batch ab | 17 files (incl. agent-authority-guard, agent-authority-guard-bridge, agent-subtask-inheritance, agent-goal-wake-hub, work-card-models, ...) | 1 | 55 / 1: the 1 = agent-tool-policy-gate on the wrong engine input, see rev-7 row |
| contracts batch ac | 16 files (incl. agent-collaboration-stop, agent-collaboration-gaps-race, agent-native-children, agent-goal-wake, ...) | 1 | 62 / 1: the 1 = agent-tool-registry on the wrong engine input, see rev-7 row |
| rev-7 policy-gate + registry | `AGENT_TOOL_ENGINE_SOURCE=<owned rev-7 build> bun test agent-tool-policy-gate agent-tool-registry` | 0 | 2 / 0 |
| t18 stop/strand, candidate | `bun test agent-stop-evidence work-stop-evidence` (candidate on E2 rev 3) | 0 | 11 / 0 |
| t18 stop, default rev-7 harness engine | `bun test work-stop-evidence agent-collaboration-stop` | 0 | 9 / 0 |
| abort on candidate engine | `ZGW_OMO_BIN=<candidate clone> bun test agent-collaboration-gaps-race agent-collaboration-stop` | 0 | 6 / 0 |
| ownership x3 | `bun test --rerun-each 3 agent-thread-ownership` | 0 | 48 / 0 |
| task-16 probes | task-16/verify-attempt-5 `agent-thread-verify5.contract` + `t16z-hub` (copied into the scratch copy only) | 0 | 16 / 0 |
| task-17 Hub contracts | agent-goal-wake-hub (batch ab) + agent-goal-wake (batch ac, plan QA) | 0 | in the batches above |
| agent-authority-guard + bridge contract | in batch ab (improvement 474 order: authority guard first in bridge.ts) | 0 | all pass, refusal codes as asserted |
| work-card-models, session-waiting-human-background | batches ab, aa | 0 | all pass |
| bug-fix-schedule removal paths | not touched by this work (0 files in `origin/dev...HEAD`) | - | not run |
| plan QA todos 13-18 | qa-index qaCommands of tasks 13-18: t13-t18 units, agent-terminal-handles, agent-tool-adapters, agent-tool-engine, harness-cleanup, process/native children, subtask-inheritance, goal-wake(-hub), work-watch, work, agent-collaboration-stop | 0 | 379 / 0 |
| known-failure group | 6 files (agent-api, agent-collaboration-gaps-restart, agent-control-native, agent-maintenance, agent-session-resume, attachment-flow) | 1 | 11 pass / 19 fail, **the same 19 names** as task-16/verify-attempt-5/known-names.txt (`wave-3/known-names.txt`) |
| mutation t13 | `ZGW_MUTATION_COUNT=1000 bun test test/mutation/agent-isolation-t13.test.ts` | 0 | seed 1146181166, 55/55 killed |
| mutation t14 | `bun test test/mutation/agent-isolation-t14.test.ts` (suite sample 6 + 24) | 0 | seed 1820975318, 30/30 killed |
| mutation t15 | as t13 | 0 | seed 1109587461, 16/16 killed |
| mutation t16 | as t13 | 0 | seed 791763330, 180/180 killed |
| mutation t17 | as t13 | 0 | seed 1755846457, 30/30 killed |
| mutation t18 | as t13 | 0 | seed 975912562, 188/188 killed |
| candidate manifest re-derive | see above | - | 78/78 rows match, all 15 patches apply |

| zigmini scan | temp index (copy of the worktree index + `git add -N` of every untracked file, this evidence included; untracked left 0) `~/.bun/bin/zigmini scan <int worktree> --scope tracked`, ZGW_PORT unset; real index unchanged | 0 | `SECURITY_SCAN_SUMMARY {"status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0}}`; run again after this line was written: same result |

Test file lists: `wave-3/units.txt`, `wave-3/contracts-{aa,ab,ac}.txt`.

Mutation: 0 survivors in every set. JSON results in `wave-3/mutation-runs/` (6 files).

How the heavy gates ran: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <s> <cmd>`
under `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`, one at a time, from an APFS copy of the integration worktree
in the owned folder; `AGENT_TOOL_ENGINE_SOURCE` = the owned revision-3 build, `ZGW_CONTRACT_ENGINE_CACHE` = the owned folder.
`df -k ~` before each: 84-88 GiB free. fseventsd sampled before, every 60 s during and after each run: 144 samples, max RSS
16192 KiB, max CPU 72.4%, 0 samples above 90%.

### Runs that failed for an input of mine, and their reruns

Recorded so the counts above can be checked; none is a product failure.

1. First sweep: the revision-7 contract engine was not built in my own `ZGW_CONTRACT_ENGINE_CACHE` (it is built by
   `test/fixtures/contract-engine.ts`, which `test:all` calls first). Every test on the default engine failed at setup with
   `omo_under_test_missing` (contracts aa 62/8, ab 36/18, ac 23/29, known 17/13, plan QA 378/1 with the T06-A cleanup env check).
   After the build, all of them reran: aa 71/0, ab 55/1, ac 62/1, known 11/19 same names, plan QA 379/0.
2. Mutation t14 with `ZGW_MUTATION_COUNT=1000` sampled all 167 candidates, past the suite's fixed 270 s budget:
   `mutation_budget_exceeded after 139 mutants (seed 358005169)`, 139 killed, 0 survived. Rerun at the suite's own sample size:
   30/30. The budget was not changed.
3. agent-tool-policy-gate and agent-tool-registry verify their engine against the shipped (revision-7) manifest of compat.json, so
   on the revision-3 candidate source they fail with `engine_hash_mismatch` (the t18 lane recorded the same wrong input,
   task-18/progress.md). With `AGENT_TOOL_ENGINE_SOURCE` emptied they refuse (`..._engine_missing`); with the owned revision-7 build
   given explicitly: 2/0. A t18 rev-7 run that emptied the source also broke work-stop-evidence's candidate clone; rerun with the
   source kept: 9/0.

Not run at this stage (by order): `test:all`, Android build. Not run: agent-code-tools contract (needs `T10_AST_GREP_SG`, the
pinned ast-grep; the t18 lane also left it out).
