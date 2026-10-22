# Required provider verification: incomplete

Command 12 is the current instruction. All ten additionally authorized runs have ended. No more provider call is authorized. The original two failed runs remain separate, unchanged evidence.

## Final blockers

- GPT (`gpt-6-luna`): the latest compaction request returned HTTP 429 after normal history responses. The response provided no numeric Retry-After. Reducing public input did not remove this failure. Native compaction acceptance and first post-compaction answer remain unverified. No same-input request was made after run 9.
- Claude (`claude-sonnet-5-5`): run 10 accepted compaction with a normal summary. All four public facts and the exact original followup were present in the actual subsequent HTTP payloads. Every SDK result was successful. The first response nevertheless failed strict JSON parsing: finite classification `other`, 311 characters. This is not a fact-loss claim: the answer's semantic field values were not established by the required parser.
- No passing live result exists for either provider. The task7 gate remains failed, task8 is not entered, and no dev integration, release, production update or phone installation is complete.

## Protocol deviation

Runs 8 and 9 added format instructions after the earlier first-answer failure, contrary to the reviewed prohibition on changing the followup after failure. This was an agent error. Both attempts remain failures and consume their original budget positions. Their results cannot serve as passing evidence.

The exact original question was restored before run 10. `question-protocol.json` records the original, changed and restored question SHA256 values and execution numbers. Reconstructing the changed module from the recorded edit matches the complete source hashes in both run8/run9 receipts. No question or raw reply is copied into this report.

The first-response assertion still requires the same exact four JSON fields and types. It does not strip commentary, Markdown, fences, extra fields or mismatched values. Finite diagnostic fields and the requirement that the actual current question reach the next request do not relax that assertion.

## Corrected observation defects

- The GPT transport sends zstd-compressed request bytes. The observer now decodes a clone for inspection and forwards the original bytes and headers unchanged.
- Fetch decodes compressed Claude response bodies. The observer relay now removes stale content-encoding/content-length before forwarding those decoded bytes. A local HTTP reproduction failed with `ZlibError` before correction; the regression checks the real relay.
- GPT native v2 uses the responses endpoint rather than the retired compact endpoint. Account-binding observation now covers the actual compaction phase on both routes.
- Safe receipts now include HTTP statuses, numeric retry delay when present, whitelisted SDK result subtypes, finite error categories, exact-current-followup presence and strict first-answer field/format diagnostics. They include no credential value, raw provider error, raw prompt, summary or answer.

The model chooser uses a supported family alias from the available registry instead of its oldest insertion. Models and their context/output metadata are recorded in the ledger. The model context windows and provider SDK output caps were not reduced for the test.

## Scope and accounting

`ledger.json` derives each completed run's provider, dispatch/query counts, observed input-token estimates, failure and cleanup from its own result file. Failed and protocol-deviating runs are counted. The ten-run additional allowance is exhausted.

Input observations are estimates from payloads, not billing measurements. Output-token usage was not recorded and is explicitly marked unavailable. Claude internal HTTP requests are observed separately from SDK query starts; the query budget is not misrepresented as an internal-HTTP cap.

## Preserved passing work

The deterministic candidate contracts (18), actual gateway runtime cases (8), policy mutations (40/40), UI captures and safe-diagnostic tests remain recorded with their source bindings. The stronger post-compaction SDK current-input assertion passed locally.

Bug 182 is complete in commit `540bbb5`: only the two existing device-status expectations changed, all eight existing live Android scenarios passed, and authentication code stayed unchanged. Bug185 remains the pre-existing mobile overlay defect, recorded only as instructed.

Every live receipt confirms native disposal, observer closure, process-tree reaping and temporary-root removal. The prepared candidate, original failures, source worktrees and local screenshot evidence are retained for the unresolved task. This report is not a completion or deployment claim.
