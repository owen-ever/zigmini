# Task 6 - QA-T06-F (failure paths)

Same command, HEAD, diff and engine as H.md (logs/qa-iter5.log, exit 0). Every case below passed on the final tree.

## Failing first (unchanged fixture, the final tests)
Command: the QA command of H.md on HEAD cf3f5ded with only the new tests in place (fixture unchanged) -> exit 1 (logs/failfirst-qa.log): agent-tool-engine.contract.inproc.ts 1 pass / 19 fail. The old fixture ignored `registered`, `source`, `patchDir` and `candidateManifest` (every startup case answered `"started"` instead of a refusal), had no initial_authority / provider_send / resume_admission / before_release / before_cleanup barrier (the cleanup case timed out at `barrier:before_cleanup`), no receipt and no registered agent (TypeError).

## Startup refusals before any session (QA-T06-F/H-R08)
Each case starts the fixture with one bad input and checks the refusal, that no `zgw-contract-<prefix>*` temp root is left, and that env, cwd and fetch are restored.
| Case | Input | Refusal | Temp left |
| --- | --- | --- | --- |
| baseline hash | an APFS clone of E1 in the test's scratch folder with one revision-8 file changed (real file, checked inside the scratch folder) | `engine_hash_mismatch:node_modules/@code-yeongyu/senpi/dist/core/agent-session.d.ts`, before the clone | 0 |
| missing patch | an empty patch folder | `candidate_patch_missing:omo-5.1.51-agent-isolation-t02.patch`, before the clone (was ENOENT after the copy) | 0 |
| unsupported capability | a candidate manifest with no patch (plain E1, no `agent_tool_authority_binding`) | `fixture_engine_capability_missing:agent_tool_authority_binding` after the first open, in its own process (test/fixtures/agent-tool-engine-refusal.child.ts) | 0 |
| second engine in one process | the same manifest in the test process after the shared fixture | `fixture_engine_process_reused` before any import | 0 |
| copy failure | a scratch clone with one unreadable file outside the manifest | `engine_clone_failed:...Permission denied`; the partial copy goes with the temp root | 0 |

## Registered-path failure barriers (agent session with agent-control)
| Case | Barrier | Observed |
| --- | --- | --- |
| initial authority | crash at `initial_authority` (first policy of the open, before it reaches the engine) | bindOpen rejected `crash:initial_authority`; the model's write -> `agent_authority_pending`, write I/O 0, no exposure push; the next open's push `applied`, the next write held (`permission_pending`) |
| resume admission | crash at `resume_admission` (engine admitted the continuation) | deliver rejected `crash:resume_admission`; the admitted continuation still ended; invocation `succeeded`; a new generation's redelivery -> `duplicate`; started 1, result 1, resume 1, FINAL 1, executions 1 |
| provider send | crash at `provider_send` on the continuation's request (HTTP 500) | executions 1, invocation `succeeded`, provider requests +1 only (no retry, no fallback), FINAL 0, redelivery `duplicate`, external 0. Delivery outcome was `resumed` (see risks: misleading success) |
| release | crash at `before_release` (restartEngine, before the handler dispose) | restartEngine rejected; the old session stays current and keeps its knowledge lock; the next release ran session_shutdown, the lock moved to the new session |

## Root cause fixed during the run (process-wide engine importer)
Observed: after QA runs, four temp roots of my runs (`zgw-contract-agent-tool-engine-*` x3 and the old fixture's `agent-tool-engine-iWtMju`) were recreated after their teardown, holding only `agent/cache/extension-modules/*.json`, with the birth time of a later fixture's engine open in the same process. Cause (confirmed by code and by the clean re-run): the engine's Bun extension importer takes its prepared-module cache directory from `getAgentDir()` at the first engine load (installed engine core/extensions/loader.js:745-750, bun-extension-importer.js:216-224) and serves `.ts` extension loads process-wide, so a second clone opened in the same process wrote into the first fixture's folder. Fix: the fixture refuses a second engine clone per process (`fixture_engine_process_reused`), and the only case that opens a second engine runs in a child process. Re-run after the fix: 0 recreated roots (marker check after logs/qa-iter5.log and the final regression).
