# classify-3: engine starts of 26 contract test files (d31dee9e5, read only, nothing was run)

Rows: 53 (47 engine rows, 6 rows with starter none). Engine starts per run over all rows: 66.
Shareable, engine rows: no 31, unsure 15, yes 1. The 6 none rows are marked no (nothing to share).

## Settings that occur more than once
- Empty (default) startHarness: scheduled-runs, work-question-handoff, reopened-question, required-question-handoff, harness-cleanup (3), usage-leak-bounds. Only usage-leak-bounds is yes; scheduled-runs is unsure; the rest are lifecycle tests.
- compaction-deadlock x3: geometry 131072/4096, compaction-deadlock-model.ts, compaction-runtime-probe.ts (one file only).
- diagrams x3: ZGW_OMO_BIN pinned + diagram-model.ts.
- attachment-flow x6 (Q06, J01 x4, T21): buildEngineClone + attachments/runtime/model.ts; x4 (Q01, Q02, Q07, Q08-swap): 5.1.51 attachment candidate + the same model.
- provider-retry-resume-native x7: in-process registry; empty-session-model-restore x3 (bug 412) and x2 (bug 631): in-process registry on a clone.

## Engine copies
- The buildEngineClone result (base + candidate manifest) has the same patched hashes as host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json: 127 of 127 candidate files equal, no candidate patch missing (compared, not run). See test/fixtures/contract-engine.ts:15-40. So memory and terminal-world tests may not need a copy for the bytes.
- Copies still matter for: category-models (replaces the claude binary, category-models.contract.test.ts:114-117), empty-session (second module graph in one process, test/fixtures/isolated-contract.ts:7-9).

## Hardest obstacles
1. The gateway address is fixed at engine start (test/contract/harness.ts ZGW_WORK_URL in bridgeEnv); used by host/omo-bridge agent-control.ts:684,714,1217, agent-collaboration.ts:96, attachment-read.ts:57, task-control.ts, git-guard.ts and src/profile-prompt.ts:15,64. Sharing needs one stable address that forwards to the current test gateway.
2. Without a work URL those extensions fall back to 127.0.0.1:${ZGW_PORT ?? 8700} (agent-collaboration.ts:96). git-master sets ZGW_PORT to a free port (git-master-attribution.contract.test.ts:35). A shared engine should always get a test address. Whether any listed test actually reaches 8700 was not checked.
3. One fake model and one log per engine: scheduled-runs.contract.test.ts:125-127,353,364; compaction-deadlock.contract.test.ts:118,197,257; diagrams.contract.test.ts:182; attachments scenarios.ts:43. The model fixture itself differs per file (modelFixture).
4. Settings read once at start: omo.json (git-master-attribution.contract.test.ts:36-37, agent-memory-background.contract.test.ts:45-48, detached-child-answer.contract.test.ts:98), askUser timeout (required-question-restart.contract.test.ts:21), fakeAuth (accounts-relogin.contract.test.ts:74-76).
5. Engine-wide listings: decision-routing.contract.test.ts:323-333 picks the first work session of list_sessions.
6. Lifecycle tests keep their own engine: required-question-restart, both handoff tests, reopened-question, harness-cleanup, category-models.

## Not decided (unsure)
- decision-routing, scheduled-runs: can the gateway address be made stable (proxy), and are rotation holds (scheduled-runs.contract.test.ts:407-409) free of other sessions of a shared engine?
- compaction-deadlock, diagrams: can their fake models be merged or switched per test without changing what is asserted?
- git-master (default omo.json case), detached-child-answer, agent-memory-facts, attachment agent cases: sharing is possible only between tests that agree on omo.json, scripted model and engine copy; other files outside this list were not read.
- Long waits: required-question-restart 60 s (askUser minimum). decision-routing 30 s only if the engine sends no permission receipt (decision-routing.contract.test.ts:480); which branch runs was not observed.

## Limits
- Counts of starts are from reading the code, not from a run. diagrams and attachment tests also need a preset engine or a macOS build.
- workUrl is true for provider-retry (the test sets process.env.ZGW_WORK_URL to its model server, line 104) and for git-master (closed ZGW_PORT).
