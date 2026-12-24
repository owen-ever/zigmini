# classify-2: engine starts in 26 contract files

Static reading only; nothing was run. `starts` and `tests` are counted from the source.

## Counts per shareable value
| value | rows | tests | engine starts |
|---|---|---|---|
| yes | 3 | 16 | 3 |
| unsure | 20 | 32 | 20 |
| no | 38 | 109 | 68 |

6 of the `no` rows (6 tests) start no engine (`starter: none`), so there is nothing to share.
`yes`: senpi-rpc, main-question-nonblocking.

## Settings that occur in more than one row (files)
- workUrl given at start: agent-maintenance, agent-subtask-inheritance, agent-tool-engine (isolated), attachment-engine, git-guard-work, guard-dialog-reopen, housekeeping, init-deep-run-claim, maintenance-native, send-modes, turn-stats-live-boundary, update-command-keeper
- omoBin = buildEngineClone engine: agent-authority-guard, agent-subtask-inheritance, agent-tool-engine (isolated), work-stop-evidence
- git-guard-model.ts + ZGW_SECURITY_BASELINE_FILE/ZGW_PORT/GIT_* env: git-guard-work, guard-dialog-reopen
- Only within one file: request-rules-model (agent-request-rules), sub-task-rules-model + omo.json (sub-task-rules), init-deep-model, hold-turn-start.ts (update-command-keeper), bridge extensions (agent-tool-engine), 5.1.51 attachment engine (attachment-engine)
- Default settings (empty object): senpi-rpc, main-question-nonblocking, security-baseline, housekeeping, maintenance-native, agent-maintenance

## Hardest obstacles to sharing
1. One model server per engine. Harness writes models.json with one fake-model URL before start (test/contract/harness.ts, `canonicalModels`); files with their own modelFixture need one routing model. This is why most rows are `unsure`.
2. Gateway address fixed at engine start (ZGW_WORK_URL, harness.ts `bridgeEnv`); every inbox test uses a new port (test/fixtures/inbox-server.ts:342). A stable proxy address would be needed.
3. A child gateway on a shared engine sees other files' sessions: test/contract/housekeeping.contract.test.ts:460, agent-maintenance.contract.test.ts:32 and :44, maintenance-native.contract.test.ts:58.
4. Host-wide state: accounts-attention.contract.test.ts:67, turn-stats-live-boundary.contract.test.ts:99-110, init-deep-run-claim.contract.test.ts:43-50.
5. Restart/update/link-loss subjects keep their own engine: update-command-keeper (update-background.harness.ts:121, :212), guard-dialog-reopen.contract.test.ts:84, housekeeping.contract.test.ts:210/:386, maintenance-native.contract.test.ts:67.
6. Whole-log lookups that would pass on another test's traffic unless scoped from a mark: main-question-nonblocking.contract.test.ts:82, security-baseline.contract.test.ts:206, work-card-models.contract.test.ts:92.
7. Engine clones / second engine version in process (bug 715): test/fixtures/isolated-contract.ts:11, test/fixtures/agent-tool-engine.ts:683.

## Undecided or inferred
- work-stop-evidence: contract-engine.ts:15-20 says the shipped manifest holds the isolation patches, so the clone may equal the engine under test. Hashes not compared; t18-failing-source.ts effect on other sessions not checked.
- attachment-engine: the three startHarness tests (inproc :395, :585) use the engine under test and sit in the isolated process only because of their file; moving them looks possible (inferred).
- update-command-keeper: SENPI_CODEMODE_FOREGROUND_SECONDS=20 (lines 26, 50, 62, 79) may force a 20 s wait; the fixture model's command was not traced, so longWait is null.
- housekeeping resources test waits for several daemon looks (ZGW_DAEMON_LOOK_MS=5000); it starts no engine, total wait not determined.
- agent-subtask-inheritance and isolated process-mode tests spawn child engine hosts themselves; `starts` counts only hosts the fixture starts.
- `starts` assumes each bridge (first and extra) starts exactly one engine.
- agent-authority-guard and startAgentToolEngine/withNativeEngine load engine modules in the test process rather than spawning the binary; each open or reopen counts as one start.
