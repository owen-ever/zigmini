# Task 30 mutation

Runner: `bun run test:mutation` (`scripts/mutation-run.ts`), fresh random seed per file, through the dev heavy slot
(`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- ...`, clean `env -i`), own contract-engine cache
(`ZGW_CONTRACT_ENGINE_CACHE=~/Developer/zigmini-gateway-wt/.t30-root/cec`, deploy 5.1.79-zgw.11 + base 5.1.79-zgw.10), evidence JSON in
`task-30/mutation-runs/` (`ZGW_MUTATION_EVIDENCE_DIR`). Logs: `~/Developer/zigmini-gateway-wt/.t30-root/runs/mutation-*.log`.

## Phase 2 items

| Item | Change | Proof |
| --- | --- | --- |
| (a) bug 554 | `test/unit/agent-collaboration-f3.guards.ts` `hook-not-registered` anchors and removes the current Hub hook line (`store.onCollaborationEvents = () => store.finalRepliesQueued() ? ... : ...`) | full run, seed 1173136492: 15 candidates, 15/15 killed, 0 survivors; `hook-not-registered` killed at `src/hub.ts:715` by the D1 guard |
| (b) B-t26-3 | new guard `model-selection-offers-no-agent-unavailable-or-unsupported-lane-option-and-marks-only-the-exact-saved-pair-unavailable` in `test/unit/agent-web.guards.ts` (excluded agentUnavailable and cursor-lane options; exact saved unavailable pair; unavailable neighbours with the same id or the same provider never mark a listed pair) | (final run below) |
| (c) V3-1 | new `test/unit/agent-tool-blocked-web.guards.ts` + `.test.ts` + `test/mutation/agent-tool-blocked-web.test.ts`: regions over `web/app.js` 7172 (empty-list hint) and 7235-7240 (revoked row inbox line), actual app.js text of the mutant tree, plus the hand mutants `if (true)`/`if (false)` | (final run below) |
| (d) t11 order | the turn guard opens its own main session and resets onboarding through the engine's `omo.onboarding.state.reset` RPC (checks `completed: false`) before the agent turn | order facts, background, turn: old guard FAIL (`false == true` at the main-tour check), new guard PASS (`runs/t11-order-*.log`) |

## Stale regions found by the full run (this work's own regressions, fixed)

| File | Cause (confirmed by code) | Fix |
| --- | --- | --- |
| `test/mutation/agent-api.test.ts`, `agent-collaboration-artifacts.test.ts` (shared regions) | todo 9 (16530952) made `AgentApi.preview` async; region anchor `private preview(` no longer matches | `test/unit/agent-api.guards.ts` anchor `private async preview(` |
| `test/mutation/agent-collaboration-extension.test.ts` | the isolation work split `isPeer()` over two lines; target `isPeer(): boolean` with 1 line finds no `this.retiredPeer ||` | target `lines: 2` |
| `test/mutation/agent-collaboration-f4.test.ts` | `host/omo-bridge/agent-control.ts` loads its sandbox profile `agent-execution.sb` (todo 7); the mutant copy lacked it, so the control failed with ENOENT | copy list adds `host/omo-bridge/agent-execution.sb` |

## Runs

The runner's total limit (3600 s) cannot cover all 329 specs in one invocation, so the gate is five invocations. A spec counts
only by its last run; every spec whose loaded files changed after it passed was run again (staleness check over each spec's
imports and copies at 23:55; no source or test file changed after 23:55:29). Seeds are fresh random per file (printed as
`MUTATION_SEED seed=...`, collected per spec in `mutation-runs/final-coverage.json`).

| Invocation | Files | Result | Log |
| --- | --- | --- | --- |
| 1 (18:5x-19:4x, stopped by me after the importClosure bug) | full list | 59 pass, 36 fail, 1 interrupted | `mutation-full.log`, `mutation-inv1-results.json` |
| 2 (19:3x-20:41) | the 270 not passed in 1 | 246 pass, 24 fail | `mutation-inv2.log` |
| 3 (22:01-22:34) | 92: failures of 2, passes of 1 (older bytes), importers of modules edited during 2 | 85 pass, 7 fail | `mutation-inv3.log` |
| 4 (23:18-23:23) | 8 failures of 3 | 6 pass, 2 fail (control time only) | `mutation-inv4.log` |
| 5 (00:36-00:38) | 15: the 2 of 4 + specs loading files changed after 4 | 15 pass, exit 0 | `mutation-inv5.log` |
| 6 (01:35-02:08, after the T12 fix) | 84: every spec whose import closure contains `test/fixtures/owned-temp.ts` or the t05/t08/t09/t12/owned-temp guards (`mutation-inv6-files.json`) | 82 pass, 2 fail: survivors `host/omo-bridge/agent-tool-adapters.ts:325` (logical flip `owned_session \|\| owned_thread`) and `test/fixtures/owned-temp.ts` `atExit.size === 0` flip | `mutation-inv6.log` |
| 7 (02:57-02:59) | the 2 specs whose closure contains the two guard files fixed after 6 (`agent-isolation-t08`, `owned-temp`) | 2 pass, exit 0 | `mutation-inv7.log` |
| 8 (05:30-05:31) | the 10 specs whose closure contains `test/fixtures/agent-tool-engine.ts` (T06-A restore fix) | 10 pass, exit 0 | `mutation-inv8.log` |

Survivors of 6, fixed by new guard cases (each verified: fails on a clone carrying only that mutant, passes on the real bytes):
- `agent-isolation-t08.guards.ts` "a thread control grant naming no resource covers its session resource" (thread_list with a
  grant naming no resource -> allowed `session:thread_list`; the `&&` mutant refuses it). Coverage gap exposed by a fresh seed.
- `owned-temp.guards.ts` exit-removal guard now also runs a child registering a single folder (the `!== 0` mutant installs the
  exit handler only on a second registration).

Final: 329/329 specs pass on their last run on the final bytes (invocations 6-8 reran every spec whose import closure contains a
file changed after its last pass); 0 survivors; no new EQUIVALENT entries.

Causes fixed after invocation 1 (all by meaning, no limit raised, no guard weakened): see progress.md. Highlights:
- environment: cache folder name must contain `zgw-contract-engine` (engine-5151/5179 guards); contract-engine spec copies the
  fixture and deploy manifests.
- this branch: hub-collaboration-closed wake-guard offset 4 -> 6 (todo 23 lines); agent-session region anchor nesting (gfix's
  owner-Stop `if (agent) {`); engine-5179-failover replay of revision 11 (stock reads for targets outside the fixture);
  catalog guard now asks for a real Aside operation (`click`), killing the tool-catalog.ts:447 logical flip.
- origin/dev regressions (dev's own spec broken, fixed here): reconcile-stall anchor (bugs 421/412 added
  `&& this.providerRetries.at(workId) === null`), private-strings allow-* operators (7c393cac: `hit.occurrences!.every`, account
  check on `entry.value`).
- dev coverage gaps exposed by fresh seeds (files identical to origin/dev): new guards
  `scan-reveal-alone-marks-findings-allowable` (scan.ts:330) and
  `an-open-session-answer-without-a-session-id-fails-the-check-and-closes-nothing` (handoff-system.ts:100).
- control-time failures (`mutation_control_slow`) under machine load were rerun, not raised. A/B under the same load: this tree's
  held/session controls are ~30-50% slower than origin/dev's (agent isolation code growth); restart-contract's control ran 3003 ms
  against its 3000 ms bound once. Reported as a risk.

Share of watched tests: every new test case of this todo is a guard in a module a mutation spec runs (packaging, contract-engine,
agent-api/control/files/web/tool-* guards, handoff, scan, blocked-web, t07, t11), so the watched share of the new tests is above 20%.


## Invocations after merge 4 (2026-12-07)

| Inv | Specs | Seed(s) | Result |
|---|---|---|---|
| 9a/9b/10 | 131 specs loading files changed since 329/329 | per spec (logs) | all pass on last run; survivor work.ts:1480 killed by new reconcile-stall guard |
| 11 | heavy-slot | 1489813571 | control failed: bug-558 guard expected no harness key under the mutation child (no preload); guard fixed |
| 11b | heavy-slot | 720515168 | 16/16 killed, pass |
| 12 | 61 specs loading hub.ts | per spec | 59 pass; t04 survivor file-core.ts:473 (new guard); provider-retry anchor missing (my rewrite of dev's line) |
| 13 | 61 specs (hub.ts + t04 guards) | per spec | 60 pass; provider-retry leaf syntax error: dev's stop-mark-dropped deletion left `if (...) }` (hub.ts restructured) |
| 14 | same 61 specs on the final bytes | per spec | 62 files passed, 0 failed (`runs/mutation-inv14.log`) |

Every spec loading a file changed after its last green run was rerun on the final bytes (heavy-slot in 11b; hub.ts/t04 closure in 14).
Survivors: none open. EQUIVALENT: no entry added.
