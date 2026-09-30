# Task7 independent delta gate

- recommendation: APPROVE
- blockers: []
- reviewer: omo-native-gate-reviewer / st_01a0f1d4
- date: 2026-09-30
- target: /Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration
- scope: corrections to B1/B2 only, using `.omo/evidence/work-routing-confirmation-inbox-task-7-gate-review.md` as the accepted baseline for unchanged implementation and validation.
- report location: the explicitly requested correction path. The SDK status call, executed in a Bun JavaScript cell, returned `ULW_LOOP_PLAN_MISSING` for this child; no `currentAttemptDir` exists.

## originalIntent

Provide a durable confirmation inbox independent of the current chat, shared authenticated HTTP/legacy WS answer ownership and CAS/idempotency, explicit recovery for expired ordinary questions, and fresh native permission approval with genuine receipts and explicit replacement. Preserve exact main-input provenance through transformation, retained queues and reopen without replay. This gate concerns the isolated Task7 backend/runtime increment, not deployment or later web/Android tasks.

## desiredOutcome

Resolve the previous gate's two concrete blockers without product/runtime changes: deterministic candidate identity verification and the required, accurate race/API evidence index. Independently execute the affected candidate command once, retain its output and fixture evidence, and issue a justified Task7 verdict.

## userOutcomeReview

Both blockers are resolved. The corrected identity test can no longer complete an iteration on a bootstrap/prior idle that preceded its identified user consumption. Retained input recovery uses the actual identity/epoch-guarded RPC, not payload replay. The independent command passed on its only execution: typecheck plus 7 tests, 0 failures, 147 assertions, 72.70 seconds. The required race artifact exists, and every indexed passing log line and every indexed real trace value matched the retained files. Together with the accepted unchanged baseline, this supports Task7 approval. No new criterion-linked blocker was found.

## B1 disposition: CLOSED

Criterion: `T7-VERIFY-DETERMINISTIC`, including the plan's verification strategy at `.omo/plans/work-routing-confirmation-inbox.md:198-201` and the native transformed-input acceptance row.

Direct code inspection:

- `test/runtime/task7-runtime.test.ts:42-81`: each iteration registers its exact session/clientInputId user `message_end` waiter before `prompt`. Its idle promise is chained from that consumption and requires an event index strictly greater than the consumed event's index. `Promise.all` also awaits submission/disposition handling before advancing.
- `test/contract/harness.ts:275-320`: events are retained before waiter delivery; `waitForEvent` first searches retained events, then registers a bounded waiter. Therefore the consumption-to-idle chain cannot miss an idle delivered before its microtask attaches, and it cannot reuse an idle before consumption. The timeout is a failure bound, not a success delay.
- `task7-runtime.test.ts:55-75`: prompt disposition must be `started` or `queued`. A queued disposition causes one state read. If the exact identity is still positively queued and streaming is active, the code waits for a same-session idle no earlier than the pre-state-request mark. If idle already happened during the request, the retained-event lookup finds it. If the snapshot is already idle, no additional idle is required. The real `resume_queued_input` receives that identity and snapshot queue epoch.
- The queue helper does not certify consumption: `scheduled`, `busy`, or `not_queued` still must be followed by the exact consumed event, its subsequent idle and one persisted user entry. If the state snapshot no longer contains the input, the same consumption/history obligations remain. No second prompt, sleep, polling loop or test retry is introduced.
- Bootstrap boundary: candidate `agent-session.js:1143-1200` suppresses stale settlement-epoch idle and idle while a run/session-work barrier is active. A bootstrap idle before this input cannot satisfy the corrected completion predicate. A prompt parked while bootstrap/input expansion finishes is handled through the positive retained-queue path. Candidate prompt routing at `:2893-2932` explicitly retains input accepted while a run was active even if that run finishes during expansion.
- Candidate `agent-session.js:3675-3685`, `:5740-5780` and `modes/rpc/connection-handler.js:986-987,1039-1040`: this is the real runtime state/resume path. It rejects stale epochs and missing identities, reports busy, schedules existing continuation machinery, and rechecks identity/epoch at consumption. The test does not substitute a fake resume implementation.
- Atomic-resume test: the held input is released only after the prior run's subscribed idle; it verifies an idle state with exactly the retained identity. Its new completion waiter is also chained to the exact resumed `message_end`. Competing resume, wrong identity/epoch, post-consumption no-op, one persisted user entry, one assistant result and one provider request assertions remain.
- Duplicate text, skill/template transformation, per-input history uniqueness, ordered identities after close/reopen, changed queue epoch and invalid empty identity assertions remain present. No case was skipped or removed.

Independent retained proof:

- `delta-review.log:1-37`: exact invocation/environment, typecheck, all seven passing tests, summary and `INDEPENDENT_DELTA_EXIT=0`.
- `delta-review-runs/zgw-contract-EN4ka0/sessions/identity.jsonl:15,20,24,28`: four distinct identities, two identical plain texts, expanded template text and expanded skill text. Parsed directly and compared against `INPUT_IDENTITY_TRACE` in the independent log.
- `delta-review-runs/zgw-contract-WlVHUR/sessions/resume.jsonl:24`: one actual user message for `108e1419-458c-4e5e-904e-da5d13696f59`. The independent trace reports `scheduled/scheduled`, one consumption, one model request, stale rejection and post-consumption no-op.
- Also directly parsed the corrected executor identity histories at `gate-correction-in-process-runs/zgw-contract-9nSXMw/sessions/identity.jsonl:15,20,24,28` and `gate-correction-worker-runs/zgw-contract-hRXhDJ/sessions/identity.jsonl:15,20,24,28`. All IDs and transformations matched their logs.
- Corrected atomic histories match their logged input IDs at `gate-correction-in-process-runs/zgw-contract-jh1wqX/sessions/resume.jsonl:24` and `gate-correction-worker-runs/zgw-contract-kQKpED/sessions/resume.jsonl:24`. Worker trace legitimately records `scheduled/busy`, not a fabricated identical outcome across modes.

## B2 disposition: CLOSED

Criterion: `T7-EVIDENCE / IS-5`, `.omo/plans/work-routing-confirmation-inbox.md:308,394`.

Read `races.json` completely. A read-only validator loaded every referenced artifact, required each cited unit line to start with `(pass)` and contain the mapped test name, and parsed each cited real trace line and deep-compared its entire JSON value with `observed`.

Result: **18 scenario mappings / 28 passing unit log lines / 12 exact real trace groups; all matched**. Source locations were checked against the actual test definitions, and the mapped transaction, timeout, replacement and required-decision assertions were inspected, not inferred from counts.

All unit references below are to `final-unit-build.log`:

| Mapped scenario | Verified lines |
| --- | --- |
| submit_before_expiry | 36 |
| expiry_before_submit | 42 |
| concurrent_cas | 190 |
| post_commit_reopen_dedupe | 191, 230 |
| submission_precommit_fault | 203 |
| route_command_precommit_fault | 231, 232 |
| completion_transaction_fault | 225-228 |
| replacement_transaction_fault | 238 |
| answer_command_cas | 234 |
| stale_options | 43 |
| required_expiry_reopen | 208-210 |
| permission_before_fresh_receipt | 219 |
| cancel_partial_guard | 220, 200 |
| required_from_other_connection | 221 |
| recheck_without_replacement | 44 |
| explicit_ordinary_replacement | 237 |
| sibling_and_terminal_context | 236, 240 |
| native_receipt_adversaries | 34, 35 |

In **each** of `gate-correction-in-process.log` and `gate-correction-worker.log`, exact deep equality passed for:

| Marker | Line |
| --- | --- |
| TASK7_REAL_SURFACE_TRACE | 5 |
| INPUT_IDENTITY_TRACE | 10 |
| ATOMIC_RESUME_TRACE | 12 |
| GATEWAY_INPUT_IDENTITY_TRACE | 18 |
| NATIVE_PERMISSION_CLOSURE_TRACE | 20 |
| NATIVE_PERMISSION_IDENTITY_TRACE | 24 |

The distinctions are accurate: precommit failures are injected SQLite trigger aborts; postcommit deduplication is close/reopen proof. Neither the artifact nor this review claims a physical power-kill at a transaction instruction. Native required barriers distinguish initial refusal, a fresh unanswered request, a received but unlinked replacement, and completion after explicit linkage.

`api.log:1-18` now indexes current acceptance and clearly separates the old discovery below it. `isolated-final-qa.md` includes the previous independent failure and identifies both corrected runtime-suite executions, rather than erasing or reclassifying the failed run. The historical full gate remains unchanged and available.

## Independent execution and scope controls

Executed exactly once from the integration worktree, with combined stdout/stderr streamed through `tee` to `delta-review.log` and pipeline failure propagation enabled:

```sh
export ZGW_OMO_BIN="$PWD/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo"
export ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/work-routing-confirmation-inbox/task-7/delta-review-runs"
bun run typecheck && bun test test/runtime test/contract/decision-routing.contract.test.ts
```

`ZGW_TEST_SESSION_RUNTIME` was unset. Exit 0; **7 pass / 0 fail / 147 expect() calls / 72.70s**. No retry. This exercised the actual candidate RPC and authenticated gateway HTTP/WS surfaces, including native permissions, transformed input and atomic resume.

Read both retained corrected executor logs in full: each includes typecheck and one completed seven-test summary, 147 assertions, 0 failures; in-process 73.26s and worker 76.01s. Worker mode is recorded by the actual native permission transport trace. This reviewer did not rerun the worker suite.

Additional read-only checks:

- `git diff --check`: exit 0.
- Current candidate files match all 17 manifest patched hashes; all 16 existing operational base files match base hashes; candidate-only launcher is absent from the base. Operational `current` still points to `5.0.1`.
- Read all seven retained harness `process.log` cleanup records in each of the two corrected executor roots and the independent root: every recorded `remaining` set is empty. This checks the retained records, not a new system-wide process scan.
- TypeScript LSP diagnostics were attempted for the corrected test but unavailable: `typescript-language-server` is not installed. Nothing was installed; the independent project typecheck passed.
- No implementation, runtime, patch, manifest, global configuration, commit or deployment change was made. The only authored artifact is this report; the expressly requested tee log and test-runner-owned evidence were generated by validation. No existing worktree or evidence artifact was removed.

The prior unit271, original41/candidate41 contracts, build, declaration smoke, native permission closure and 94-root cleanup acceptance remain the requested baseline, not newly rerun claims.

## Direct remove-ai-slops / programming pass

Consulted installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md` and `programming/references/typescript/README.md`. Applied them read-only to the correction, affected test behavior, relevant unchanged runtime wait/resume seams, and evidence mappings.

- **Excessive/useless tests:** no new test case or redundant suite was added. Existing end-to-end identity and atomic-resume tests exercise distinct observable contracts; the correction fixes their causal synchronization rather than adding a test of test syntax.
- **Deletion-only/removal tests:** none. No symbol-removal, deleted-string or diff-shape assertion was added.
- **Tautological/implementation-mirroring tests:** native consumption/history and provider request count remain independent oracles. Accepting several legitimate resume dispositions does not bypass these oracles. Trace summaries are evidence indexes backed by passing assertions and checked persisted histories, not standalone proof from constant booleans.
- **Prose pins:** none introduced. Exact duplicate input preservation and fixture sentinel values are machine-consumed contracts; the test does not pin generated skill prose.
- **Unnecessary extraction/parsing/normalization:** none introduced in production. The test reuses the harness event collector and real RPC state/resume APIs, without a polling helper, payload transformation, speculative parser or new abstraction.
- **Programming/async correctness:** failures propagate through the awaited combined promise; exact consumption precedes completion; historical-event lookup closes registration races; waits are bounded and no timing success delay or retry-until-green exists. Existing assertions/casts and the broad RPC event shape remain baseline debt, not a new criterion failure.
- **Scope/maintenance:** the inline queued-disposition branch is necessary to distinguish already-consumed, actively queued and stranded input. It does not broaden product behavior. Existing large modules and multiphase contract-test notes are unchanged and remain notes.

### Supplied review coverage confirmation

Read `.omo/evidence/work-routing-confirmation-inbox-task-7-provenance-code-review.md` in full. It explicitly names both skill perspectives and deletion-only, tautological and constant-mirroring test checks, but is an older partial review, not a review of this correction. It does not explicitly supply all excessive/useless-test and extraction/parsing/normalization categories. The prior complete gate explicitly covers those categories and records this same limitation. No newer separate correction code-review report was supplied. This direct delta check supplies current scrutiny; the historical coverage gap is retained as a NOTE, not promoted into a new blocker.

## Checked artifact paths

Paths are repository-relative unless stated otherwise. `task-7/` abbreviates `.omo/evidence/work-routing-confirmation-inbox/task-7/`.

- `.omo/evidence/work-routing-confirmation-inbox-task-7-gate-review.md` (complete baseline).
- `.omo/evidence/work-routing-confirmation-inbox-task-7-provenance-code-review.md` (complete supplied code review).
- `.omo/plans/work-routing-confirmation-inbox.md:190-204,295-314,380-397`.
- `test/runtime/task7-runtime.test.ts`; `test/contract/harness.ts:1-360`.
- `test/unit/decisions.test.ts:129-321`; `test/unit/decision-store.test.ts:112-298,389-638,646-803` for race-index assertions, not a reopened full implementation audit.
- `test/runtime/omo-5.0.1-task7.json`, `.patch` (hash), and manifest-listed base/candidate files (hash comparison).
- Candidate `node_modules/@code-yeongyu/senpi/dist/core/agent-session.js:1100-1224,2850-2996,3675-3685,5708-5810` and relevant `modes/rpc/connection-handler.js` state/resume sections.
- `task-7/races.json`, `api.log`, `isolated-final-qa.md`, `final-artifact-check.log`.
- `task-7/final-unit-build.log` (all 28 cited lines); `gate-correction-in-process.log`, `gate-correction-worker.log`, `delta-review.log` (complete outputs).
- Identity/resume session paths listed in B1; all seven `process.log` cleanup records under each of `task-7/gate-correction-in-process-runs/`, `gate-correction-worker-runs/`, `delta-review-runs/`.
- Installed skill files under `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/` named above.

## Exact evidence gaps / limits

1. Only the affected in-process candidate command was independently rerun, once. Worker corrected evidence was inspected; unchanged old suites/build/declarations/cleanup were not rerun, as requested.
2. Session archives preserve history, not every live RPC event/receipt. Per-iteration prompt dispositions and idle ordering are established by code and the passing awaited assertions, not by a retained complete wire-event timeline. No claim that every optional queue branch fired in every identity run is made; the atomic test explicitly forces the stranded-queue boundary.
3. The corrected runtime test is untracked in Git, so ordinary `git diff -- test/runtime/task7-runtime.test.ts` has no pre-correction comparison. The current complete test and prior gate's concrete old-wait finding were inspected; no independent pre-correction full-file snapshot was supplied. Unchanged product implementation uses the expressly accepted prior gate baseline.
4. No separate current correction code-review report or notepad path was supplied. This was already nonblocking in the baseline; the plan, prior gate and current QA matrix supplied context.
5. LSP unavailable; no claim of LSP success. No fresh power-kill test, Linux cleanup execution, browser/Android acceptance, deployment or activation is claimed.

## Reviewed artifact fingerprints

| Artifact | SHA-256 |
| --- | --- |
| `test/runtime/task7-runtime.test.ts` | `2205ae02fc26f2ea846182cddc42d96acfdb69731fd92600c1300c923b781007` |
| `test/runtime/omo-5.0.1-task7.patch` | `6ffc8aa7affff3c9367a58233fd7a788ceb7b3afd92f3a7a6fc12e3fb614043a` |
| `test/runtime/omo-5.0.1-task7.json` | `2794bae17267ebf092810390efcdcd27f14c379e845b695e518601fed8ef7786` |
| `task-7/races.json` | `44e62e0d43da0fa23694722ad2b5c397951a0df3853c81cb6384b1e06155db59` |

Final recommendation: **APPROVE Task7 after B1/B2 corrections**, bounded to this delta plus the prior accepted unchanged baseline. Existing nonblocking notes remain notes.
