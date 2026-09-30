# C3 delta gate: missing todo payload

- recommendation: **APPROVE for the local implementation**, closing B1 of the prior gate. This is not full production-readiness or deployment approval.
- blockers: []
- reviewer: `st_01a0f357`, `omo-native-gate-reviewer`
- scope: C3 only; reopen other criteria only on a concrete regression from this delta.
- tree: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-clients`
- HEAD: `ecff97c2cf735ec15421a3e9b4323dbf97130588`, plus the previously reviewed uncommitted continuity implementation and this two-file correction.
- date: 2026-09-30 UTC / 2026-10-01 KST
- prior gate: `.omo/evidence/session-continuity-gate-review.md`, reviewer `st_01a0f349`; its sole local blocker was C3/B1.
- report placement: SDK `agentToolkit.status()` returned `ULW_LOOP_PLAN_MISSING`, with `currentAttemptDir` undefined. No plan was created. The task's more-specific evidence-only `final/c3-gate/` restriction controls this fallback location; the prior full report is not overwritten.

## originalIntent

Keep ongoing, unfinished, and unknown work on its original native parent. Use native automatic compaction rather than age, transcript size, or overflow replay to replace active work. Only positively idle work may retire under the gateway-owned admission lock. No vendor patch, cross-parent migration, current-parent test, or unrelated feature rollout is authorized.

This delta must correct the prior false-idle certificate: a recognized todo carrier with absent data/details must not erase an unfinished canonical todo. Preserve malformed-data holds, explicit completion/clear, and genuinely no-todo idle behavior.

## desiredOutcome

A later missing custom-state payload, `todo` result details, or `todowrite` result details cannot certify unfinished work as ready for retirement. The gateway holds the original parent with unknown readiness. A subsequent valid completed/empty todo state remains eligible for normal idle checks; a parent with no todo carrier is not confused with a malformed carrier.

## userOutcomeReview

**Satisfied for the local implementation.** The actual readiness RPC now returns `unknown / todo_state_unknown` for all three missing-payload variants while the installed native reducer retains the original `in_progress` todo. Fresh checks also preserve `ready` for no todo, completed todo, and explicit empty phases, and preserve unknown readiness for malformed data.

The correction is at the shared readiness boundary, not a caller-specific workaround. Hub `rotateSession` rejects any readiness status other than `ready` before issuing `close_session` (`src/hub.ts:780-805`). Thus the corrected result defeats the exact false-idle admission identified by B1. No fresh destructive close or live parent interaction was needed or performed.

Other full-gate approvals remain inherited within their original limits, not re-certified by this narrow probe. Source equality confirms the delta did not alter their reviewed code paths or fixtures.

## Delta and source identity

Read the current production and test files, the Git production diff, and the actual correction patch recorded in the executor's native JSONL. Relative to the prior gate:

1. `host/omo-bridge/task-control.ts:67-80`: add `sawTodo`, set it on either recognized carrier, and run existing payload validation whenever a carrier was seen, even when its payload is undefined. No new parser, normalization, helper, exception handling, dependency, or native mutation.
2. `test/unit/continuity.test.ts:9-12,69-82`: extend the fixture entry type with optional `toolName` and `details`; add one three-row regression covering custom, todo, and todowrite. Each starts unfinished, encounters missing payload, and then explicitly clears with valid empty phases.

Current SHA-256:

```text
abbab9382aa32ddde5f2918894a0130f34d447d8ef0db012b31bd65150fdf00d host/omo-bridge/task-control.ts
7d33611e9512a9dddb841c3ba8185a223aeb68cc7f8fe1410973721c80eb5a7a test/unit/continuity.test.ts
4ca88ef7bfc3671e7ed1e3b5727e1f4d3aa956b5cb29b6717b9bbde840d1eba5 .omo/evidence/session-continuity/final/native-installed/ownership-normal.json
dc02b54a68fb8296bc282f3aa19405a6381a96ad9c6cc02246702500261e1803 /Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/todotools/todo-storage.js
```

In memory only, reversing the exact boolean correction restores the prior production hash `929528bb500f678e16859f0651c1f867162c94453f5c27c59bc8dd106428fb08`. Removing the added regression and its two fixture type fields restores the prior test hash `3191e8b6f95604e29a84fbd11ddfc7c923778a24bcd0cba9fc25e66daebff582`. Neither file was edited for this comparison.

All other 12 source/test/fixture hashes listed in the prior gate match current bytes: `src/{hub,config,main}.ts`, `test/contract/harness.ts`, `test/fixtures/inbox-server.ts`, `test/unit/{hub,work}.test.ts`, both continuity contract tests, the continuity gateway runtime test, and `test/fixtures/continuity-{model,probe}.ts`. The two changed hashes were checked again after execution and remained identical.

A reviewer hash-helper assertion initially failed because it removed the regression but not the newly needed fixture type fields: actual reconstructed hash `5c2f89e7ab062d706f565a595d0c5c253410055082e38b0431aeb8b82b643991` versus expected `3191e8b6...`. The helper stopped before invoking tests. Accounting for those inspected type fields restored the exact prior hash. This was a reviewer comparison omission, not a failing product test or an unexplained source delta.

## C3: real native semantics

Read installed `todo-storage.js:69-79,107-126`. The native reducer starts with empty phases and updates its state only when `readTodoPayload` succeeds. Missing custom data or tool-result details are ignored; they do **not** clear the previous valid state. Valid empty phases are successfully parsed and do clear it.

The gateway need not invent an empty todo when payloads are absent, nor reproduce every native migration rule. At this retirement boundary it may conservatively report unknown. The fix does exactly that. Earlier valid/malformed payload behavior is unchanged; the only newly rejected class is a seen carrier whose last payload is undefined. No formerly unknown result becomes ready through this delta.

### Fresh decisive adversarial probe (one run)

Executed a `bun --eval` boundary probe importing the actual gateway extension and the installed native `getLatestTodoStateFromBranchEntries` function. It reused the canonical unfinished custom entry from the hash-checked installed ownership trace, not a hand-written substitute for native successful ownership.

For each `custom`, `todo`, and `todowrite` carrier, the probe registered the real extension callbacks, supplied an idle context with initialized zero `senpi-task` wake ownership, and used a unique absent goal-store path. The same branch was given to both readiness and native reduction. Tool-result variants included a resolved call ID; the `todo` failure shape from the prior reproduction was retained. The `todowrite` row isolates its recognized result carrier, not a claim of a new live legacy-tool execution.

Observed and asserted for **each** variant:

| Branch state | Readiness status | Reason | Native reducer check |
|---|---|---|---|
| No todo carrier | ready | null | Initial no-todo control |
| Archived canonical unfinished todo | unknown | unfinished_todo | Original in-progress work |
| Then recognized carrier without data/details | unknown | todo_state_unknown | Phases still exactly equal to original canonical unfinished phases |
| Then malformed `{}` custom data | unknown | todo_state_unknown | Conservative hold |
| Then valid completed task | ready | null | Canonical task is completed |
| Then valid `{schema:"v2",phases:[]}` | ready | null | Canonical phases are empty |

Native unfinished value after the missing carrier:

```json
{"phases":[{"name":"Tasks","tasks":[{"content":"Preserve the fixture child until release","status":"in_progress"}]}]}
```

The source parent identity in the reused trace is `01a0f33a-24e4-7a5d-9742-b598e5c8d12f`; the probe never opened or contacted that parent. Assertions checked both status and reason, plus canonical phases. Result: `PASS`, 3 variants, exit 0. Zero native processes or goal files created. This closes the prior two counterexamples and checks the additional legacy result carrier without requiring missing details to mean empty todo.

### Fresh focused/static execution

```text
bun test test/unit/continuity.test.ts
9 pass
0 fail
21 expect() calls
Ran 9 tests across 1 file. [19.00ms]
exit 0

bun run typecheck
$ tsc --noEmit
exit 0

git diff --check
exit 0
```

The focused test command ran **once**. Existing tests in that file exercise initialized task ownership, positive wake ownership, active/paused/blocked goals, selected-branch completion/malformed state, and unresolved versus synchronous/unaccounted tools. The new three rows directly fail for the old undefined-payload guard and allow a later explicit clear. No unrelated full suite, native suite, build, or live-parent test was rerun by this reviewer.

Both changed-file LSP requests failed to discover `typescript-language-server`. No installation or configuration changes were made. The successful compiler run is the static validation, not mislabeled LSP success. Package scripts contain no separate build, lint, or security-scan command; none is claimed.

## Executor evidence independently inspected

The correction note was treated as a claim, then checked against the actual stored monitor command/results, not accepted on prose alone.

Native transcript: `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl`.

- Line 971, entry `00661daa`: monitor `mon_ZE0EX18ASAERFB34` maps to `bash_79`; exact command is `bun test test/unit/continuity.test.ts -t "todo payload"` in the reviewed tree.
- Line 973, entry `4eba1f2c`: stored monitor event reports three assertion failures, `0 pass`, `3 fail`, exit code 1. These are the intentional pre-fix failures, not current failures.
- Lines 974-975, entries `d238734d` / `0572a35e`: exact production correction patch and successful application; matches the in-memory prior-hash reconstruction.
- Line 977, entry `04573939`: monitor `mon_0XG2SKRZRRWJ2ABF` maps to `bash_80`; command chains focused tests, typecheck, full units, and the installed-runtime automatic-compaction contract with `&&`.
- Line 979, entry `5af43148`: stored monitor event records `9 pass`, `0 fail`, and `311 pass`; the filtered notification explicitly omits 12 additional lines.
- Line 980, entry `f228d97c`: `CONTINUITY_AUTO` records native session `01a0f356-1418-705d-bd70-eb408fa7ae5b`, path `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-ppMQEq/gateway/omo-agent/sessions/continuity-auto.jsonl`, 22 user entries, compaction start/end followed by native agent idle, `1 pass`, `0 fail`, and watcher exit code 0.

Read the hash-unchanged automatic-compaction test: it asserts the real extension readiness, native ID/path equality, compaction entry presence, all 22 user entries, and no session-close/replacement event. It awaits subscribed events with bounded timeouts and always awaits harness teardown in `finally`. The successful chained exit corroborates the full-unit/typecheck/native-run claims, including teardown. These are inspected executor executions, not freshly rerun reviewer native evidence.

The source transcript is larger than the grep tool's first-4-MiB coverage. The initial no-match result was not treated as proof of absence; structured JSONL parsing located the exact records, followed by a direct line-range read. Only the relevant machine-consumed command/result records are cited here.

## Direct remove-ai-slops / programming review

Loaded both installed skills and the TypeScript reference. Applied them directly to the bounded production delta, current readiness code, test delta, real native reducer, and related contract evidence. No fixes or new reviewer agents were authorized or used.

- **Excessive/useless tests:** three table rows cover the three actual carrier shapes. They use the existing readiness fixture and machine-consumed RPC outputs. No unrelated matrix, new harness, or unnecessary test helper was added.
- **Deletion-only / requested-removal tests:** none. These tests observe retirement readiness transitions, not absence of source text, deleted code, or a requested name.
- **Tautology / implementation mirroring:** expectations are explicit ownership outcomes, not computed from `sawTodo` or a copy of the reducer. Archived red output proves the old bug fails the regressions. The fresh probe independently compares the real native reducer and asserts both status and reason. Unit fakes alone are not mislabeled full integration proof.
- **Prose pins:** none in the delta. Todo content is fixture data; assertions do not pin user-facing prose or comments.
- **Parsing / normalization / extraction:** none added. One boolean preserves information that `unknown` payload alone cannot represent. This is a needed external-record boundary distinction, not defensive validation of a framework-guaranteed payload. The pre-existing `String(task.status)` normalization is unchanged and is not a new gate blocker.
- **Comments, dead code, duplication, complexity, performance:** no new commentary scaffolding, stale branch, helper, dependency, or extra scan. Two carrier branches set the same presence flag; factoring that trivial repetition would add indirection without reducing risk. Existing validation and complexity are unchanged.
- **Types, errors, async, resources:** inferred boolean is sound; added optional test fields model the external carrier correctly. No new `any`, cast, suppression, catch, I/O, asynchronous action, or timing dependency. The tests use unique temporary roots with `afterEach` teardown; no sleeps or polling are introduced.
- **Size / maintenance:** production file measures 238 pure nonblank/non-`//` LOC (warning band, below 250); the test is 90. This small shared-seam correction adds no new responsibility. Broad extension extraction/refactoring would be outside the requested delta. No criterion-linked maintenance or scope-drift blocker found.
- **Test shape:** the added case is a short state-transition regression: unfinished -> missing -> explicit clear. Those assertions are causally related and distinguish holding uncertain work from permanently preventing legitimate idle retirement. No new state machine or unrelated multi-purpose test is introduced.

### Upstream review coverage confirmation

The prior full gate explicitly records the same direct skills and overfit categories. However, it also documents that **no separate continuity code-review report was supplied**. The correction note and continuity markdown do not supply a new separate report or explicit upstream skill-coverage checklist. Therefore the requested separate code-review-report confirmation remains unavailable; this report does not fabricate it or treat the prior gate as a distinct code review. This is an inherited evidence NOTE, not a new C3 product blocker. No reviewer was spawned to fill it.

## Cleanup and boundaries

Fresh focused test wrapper recorded zero `zgw-continuity-*` roots before execution and zero afterward. The adversarial probe created no native/gateway process, socket, port, or goal file. All synchronous reviewer subprocesses completed.

Separately checked the executor's exact post-correction native root `zgw-contract-ppMQEq`: absent. Process inventory contained no non-reviewer process whose command referenced that root. No deletion or termination of unrelated resources was attempted.

Reviewer writes: **this report only**. Test-owned temporary fixture writes were made and removed by the existing focused test. No product/test edit, vendor patch, commit, deployment, current-parent test, manual compaction, close, restart, or replacement occurred.

## Exact evidence gaps / limits

1. LSP executable discovery failed for both files; compiler validation passed instead.
2. No separate upstream continuity code-review report was available; explicit upstream remove-ai-slops/programming coverage cannot be confirmed beyond the prior gate's own pass. This remains a NOTE, as in the prior gate.
3. No dedicated delta notepad path was supplied. Consulted the historical implementation journal and the investigation report's explicitly labeled durable-notepad section; neither is relabeled fresh QA.
4. The post-correction native run was invoked without an evidence directory, so no separate preserved native JSONL/process-log archive for `zgw-contract-ppMQEq` was supplied. The stored monitor result, unchanged assertion-bearing test, successful teardown exit, absent root, and process check corroborate the reported run. They are not represented as a newly archived full native trace.
5. The C3 failure class was freshly exercised at the actual extension boundary with the actual installed native reducer, not through a new failed native tool call followed by destructive gateway retirement. That exact boundary was the prior blocker; no broader fresh E2E claim is made.
6. C1/C2/C4-C7 approvals and their prior raw proof are inherited, not re-executed here. The 12 unchanged fingerprints and exact two-file delta give no concrete regression reason to reopen them.
7. No live production image, DB, original 32-item checkpoint, or active-parent extension load was inspected or certified.

## Production boundary (unchanged)

The separately deployed safe subset is **`54214ac`**, as established by the parent/prior release evidence; this review did not independently certify or modify the running deployment. Keep that boundary intact.

The new gateway-owned readiness extension requires explicit native host/session lifecycle planning. A gateway Docker restart does not inject it into already active native parents. **Do not restart, close, rotate, or compact the active parent to load it.** Existing sessions without readiness capability must remain fail-closed for retirement.

APPROVE here means the clients-tree local implementation's sole prior C3 blocker is resolved. It does not authorize a full production-readiness claim, feature-tree rollout, baseline backport, or deployment. No additional work follows this verdict from this reviewer.

## Checked artifact paths

Relative to the reviewed tree unless absolute:

- `AGENTS.md`, `package.json`
- `.omo/evidence/session-continuity-gate-review.md`
- `.omo/evidence/session-continuity/implementation-scope.md`
- `.omo/evidence/session-continuity/final/{todo-readiness-correction.md,session-continuity-manual-qa.md}`
- `.omo/evidence/session-continuity/implementation/journal.md`
- `.omo/evidence/session-continuity/handoff-investigation.md:269-296` (durable-notepad section)
- `host/omo-bridge/task-control.ts`, `test/unit/continuity.test.ts`
- `src/hub.ts:760-827` (readiness admission and close boundary)
- `test/contract/session-continuity.contract.test.ts`
- `test/contract/harness.ts:187-234` (inspected teardown/evidence path excerpts)
- `.omo/evidence/session-continuity/final/native-installed/ownership-normal.json` (parsed initial canonical entry and source identity; hash checked)
- The 12 other source/test paths enumerated under source identity (hash comparison only; not a claim of fresh full-code review).
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/todotools/todo-storage.js`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/{SKILL.md,references/typescript/README.md}`
- `/Users/janos/.zigmini-gateway/omo-agent/sessions/extensions/terminal/01a0f25b-cbd7-7f75-b3ba-f236d81bf905.json` (read-only monitor-location investigation; no active monitor changed)
- `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl:971,973-977,979-980` (stored executor commands, correction, red/green/native results)
