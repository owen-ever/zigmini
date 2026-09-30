# Task7 interim gate review

- recommendation: REJECT
- reviewer: omo-native-gate-reviewer / st_01a0f1c0
- date: 2026-09-30
- target: /Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration
- branch: ulw/work-routing-confirmation-inbox
- HEAD: 13f45d76ef6792bf06fed1f32acf325e769a4881
- scope: current uncommitted Task7 diff and untracked implementation/tests only. Tasks8-11 and F1-F3 are excluded.
- report location: fallback. Executing the requested agentToolkit.status() JavaScript through Bun returned ULW_LOOP_PLAN_MISSING for this child session; no currentAttemptDir was available.

## originalIntent

Provide a durable confirmation inbox independently of the currently open conversation. Answers from HTTP and legacy WS cards must share ownership, revision/CAS and idempotency rules. Expired ordinary questions need an explicit follow-up/recheck path. Expired permissions require a fresh native request, an explicit replacement link and genuine receipt; they must never reuse an old approval or silently unblock required decisions. Preserve real main-input provenance through transformed input, queue consumption, completion and recovery without replay.

## desiredOutcome

A verified Task7 backend increment and reproducible isolated OMO 5.0.1 candidate, leaving the operational installation, current pin, permissions, authentication and global model settings alone. This is not a deployment or a claim that the web/Android inbox work is complete.

## userOutcomeReview

The substantive HTTP/WS and permission-closure paths worked in this review's real-surface execution. In particular, the worker's expired permission continued blocking completion until the new native receipt and explicit replacement, and two clients agreed. The runtime patch hashes and read-only application checks also matched. However, the claimed clean candidate validation did not reproduce: one identity test timed out. The specified race evidence artifact is also absent. Task7 is therefore not ready for this gate, even though the other exercised paths passed.

## blockers

### B1 - Candidate identity verification is timing-dependent and failed independently

- violatedCriterion: T7-VERIFY-DETERMINISTIC. Plan verification strategy at `.omo/plans/work-routing-confirmation-inbox.md:198-201`, the review brief's deterministic-test requirement, and the candidate transformed-input acceptance row in `task-7/isolated-final-qa.md`.
- evidencePointer: `test/runtime/task7-runtime.test.ts:42-60`, particularly `:51-54`; `test/contract/harness.ts:305-309`; independent command/output below.
- observation: The unchanged candidate run failed `candidate RPC preserves exact input identity through plain, duplicate, skill and template inputs and reopen` with `timeout waiting for identified native user`. Final result was **6 pass, 1 fail**, exit 1 (one contract plus six runtime tests). The failing runtime test ran for 36285.10ms.
- causal code finding: `consumed` is bound to clientInputId, but `idle` accepts any same-session agent_idle after the pre-prompt mark. Promise.all does not establish that this idle belongs to the run consuming this input. The prompt receipt/disposition is ignored. A bootstrap/prior idle can therefore let the loop submit the next input before the preceding native run has actually finished. The observed failure trace ends with a skill invocation and queue_update before settlement/idle, without the awaited identified user consumption. The exact internal interleaving was not captured sufficiently to assert a production identity-loss bug; this is a proven validation failure and a concrete uncorrelated lifecycle wait.
- action: Bind each test iteration's completion to the run that actually consumes its clientInputId, using collected event ordering/exact signals, and explicitly account for a queued disposition through the supported retained-queue path where needed. Do not add sleeps, retries, skip the skill case or weaken consumption/history assertions. Obtain a clean single-run candidate validation after that correction.

### B2 - Required Task7 race artifact is missing

- violatedCriterion: T7-EVIDENCE / IS-5. `.omo/plans/work-routing-confirmation-inbox.md:308` explicitly requires `task-7/api.log` and `task-7/races.json`; `:394` names `task-7/races.json` as IS-5 evidence.
- evidencePointer: missing `.omo/evidence/work-routing-confirmation-inbox/task-7/races.json`; directory listing and `test -e` returned absence (exit 1). Existing `task-7/api.log:1-3` explicitly says it is discovery/focused-correction evidence, not an implemented API pass.
- observation: The latest QA matrix references useful replacement logs, but it neither supplies the required races.json nor amends that required evidence row. Counts and scattered traces do not supply the exact artifact the plan requests.
- action: Add the required race evidence artifact mapping the actual submit/expiry orderings, crash/rollback boundaries, stale/CAS/deduplication outcomes and required-permission completion boundaries to concrete retained tests/logs/traces. Index the current API proof rather than presenting the old discovery log as acceptance. Existing valid evidence can be referenced; no fabricated outcomes or duplicate tests are needed.

## Independent validation

Commands ran from the dedicated integration worktree. No implementation fixes, commit, deployment, production-setting changes or removal of existing artifacts/worktrees were performed. Test runners created and cleaned their own disposable fixtures. This report is the only intentional repository write by this reviewer.

1. `bun run typecheck && bun run test`: exit 0; **271 pass, 0 fail, 1477 assertions**.
2. `ZGW_OMO_BIN="$PWD/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo" bun test test/runtime test/contract/decision-routing.contract.test.ts`: exit 1; **6 pass, 1 fail, 138 assertions**, 103.04s. This was one execution, not a retry-until-green run.
3. `ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo bun test test/contract/decision-routing.contract.test.ts`: exit 0; **1 pass, 0 fail, 54 assertions**, 35.74s. Ran in parallel with command 2 using independently namespaced fixture roots.
4. In-memory `Bun.build({entrypoints:["src/main.ts"],target:"bun"})`: `BUILD_PASS 1`, exit 0.
5. `git diff --check`: exit 0.
6. SHA-256 verification against the manifest: all **16 existing base files** and **17 candidate files** matched; the candidate-only launcher was absent from the base.
7. `git apply --unidiff-zero --reverse --check --directory=.omo/runtime/omo-5.0.1-task7 test/runtime/omo-5.0.1-task7.patch`: exit 0.
8. Forward read-only check with `--unsafe-paths --directory=/Users/janos/.zigmini-gateway/omo/5.0.1`: exit 0. No patch was applied.
9. Operational `current` symlink still points to `5.0.1`.
10. LSP attempt on `src/decisions.ts`: unavailable (`typescript-language-server` not found). No install attempted; this is not an LSP pass. Project typecheck was independently run instead.

### Failure output retained here

```text
Command: ZGW_OMO_BIN="$PWD/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo" bun test test/runtime test/contract/decision-routing.contract.test.ts
bun test v1.4.2 (744846f84)
error: timeout waiting for identified native user
  at test/contract/harness.ts:309:47
(fail) candidate RPC preserves exact input identity through plain, duplicate, skill and template inputs and reopen [36285.10ms]
Final relevant native event suffix:
command_invocation,agent_start,turn_start,message_start,message_end,entry_appended,
message_start,message_update,message_update,message_update,message_end,entry_appended,
turn_end,entry_appended,extension_ui_request,extension_ui_request,agent_end,
extension_ui_request,skill_invocation,queue_update,entry_appended,extension_event,
agent_settled,agent_idle
6 pass
1 fail
138 expect() calls
Ran 7 tests across 4 files. [103.04s]
Command exited with code 1
```

The prior passing candidate and worker logs remain valid records of those attempts, not proof of deterministic success on this attempt. The failing run was not repeated or hidden. Its stdout is retained in this gate report and the child tool transcript; no separate test log artifact was written.

## Representative end-to-end traces

### 1. Authenticated answer race, ordinary recheck, restart and legacy answers

Directly reran `test/contract/decision-routing.contract.test.ts` against both runtimes. Candidate competing submissions returned 200/409 with winner submission `cc3d02d3-e999-480e-a4de-1539fe88c8fe`; duplicate winner submission produced one main message. Legacy partial/comment-only answers were rejected; a complete grouped answer produced question_receipt. Recheck explicitly replaced old decision `9b7616e7-0577-4baf-b13d-93e0e4594c96` with `98d331de-c1d6-4fc0-a28e-4563f85d4f56`. Actual timed-out ordinary question survived restart and reached command_receipt on resume. Revoked device returned HTTP 401 / WS 4401.

Production seams inspected: `src/main.ts:316-360` authentication/routing; `src/decisions.ts` parseDecisionAnswer, answer, answerAction, questionResolved, refresh; `src/store.ts:1042-1173` transactional claim; `src/work.ts:166-203` scoped main reports; `host/omo-bridge/task-control.ts:44-73,109-139` exact received envelope and persisted report.

### 2. Expired native permission to explicit replacement and completion

Direct candidate runtime execution passed with work `9ffcda01-98f4-4133-9ecf-e2c00fb4162d`, old `a9c8de56-96c3-44d2-9023-e0eab2c6afc4`, new `3b3675e4-d709-4edc-b2ed-d3651c9cd384`, submission `5eff6c6d-9f49-4d62-8e6b-f8e5e986a25f`. Initial completed report was refused; request_permission carrying old Allow returned 400; fresh Allow yielded actual native delivery to both clients while the old decision remained unresolved; explicit report link closed the old decision; the final worker report completed and the newly authorized file existed.

Independently read archived raw native session, not merely the summary:
`task-7/final-candidate-2-runs/zgw-contract-pcKy2E/sessions/zgw-work-68769dac6260b53e476e8b3b93444a726e4742725dd07a8749ea50aa8d46ab2b.jsonl`:
- lines 13-21: native request, system reject on expiry, actual work_http_409 required_decisions_pending;
- lines 25-29: new instruction, new permission correlation, user/Allow once receipt, real write result;
- lines 30-35: scoped report tool returns durable decision IDs with old unresolved and new delivered;
- lines 36-44: model reports exact replacement ID, old becomes closed/replaced, actual completed report result.

Production seams inspected: `src/store.ts:905-957` receipt reconciliation and required guard in one transaction; `:1178-1258` explicit replacement validation; `:1393-1426` native source/correlation/actual-choice receipt matching. The fake provider learns the replacement ID from the shipping report response; it does not write a receipt or a replacement ID into the gateway database.

### 3. Retained input: repeat/stale resume and main provenance

Direct candidate atomic-resume test passed: input `fdd11d90-c4ba-47f6-93ec-329bf43b8fcd`, competing responses scheduled/scheduled, one consumed user entry and one model request; wrong epoch rejected and post-consumption repeat returned not_queued. Gateway contract carried late input seq 122 through the prior completion and automatically resumed only on the capable runtime. Original runtime carried seq 110 and needed explicit user continuation, with no payload replay. Gateway transformed-input/legacy-retirement runtime scenario passed: the old ambiguous input was not consumed/replayed and explicit confirmed rotation interrupted it; template and skill inputs each completed with their native identity. The separate native identity matrix failed as B1 states.

Production seams inspected: `src/hub.ts:666-739,910-950,1406-1432`; `src/store.ts:557-586`; `src/work.ts:462-472`; candidate `agent-session.js:3675-3690,5740-5780` and nested agent core `agent.js:274-289`. Admission reuse and the synchronous head-identity/core run claim avoid a second payload prompt.

## Adversarial/edge coverage checked

| Class | Evidence and result |
| --- | --- |
| Wrong owning session/request/correlation | Real native wrong-session response did not resolve either pending request; unit receipt tests reject foreign path/correlation. |
| Same-title ordinary dialogs vs permission | Real two concurrent selects have nativePermission:null, distinct UI IDs and no permission receipt effect. |
| Deny/cancel/cascade/contradictory receipt | Real once/always/Deny/feedback/cancel cases passed. Unit tests keep absent intent, old/cascade receipt and Allow+reject unresolved. |
| Competing CAS and submission replay | Real 200/409 race plus one durable main input; Store two-connection conflict and reopen dedupe passed. |
| Submit before/after timeout | Unit tests preserve the chosen live route, reject stale live answer after expiry, require explicit resume and never synthesize fallback delivery. |
| Crash/transaction boundaries | Store triggers prove answer/route/command/request key and replacement/completion rollback; both DB connections observe required guard. |
| Stale instruction/terminal owner/siblings | Tests reject changed options/context and terminal late commands; sibling decision commands do not invalidate each other. |
| Missing or late ACK/receipt/recheck | Unit receipt deadline returns badge to needs_review; positive command envelope/report reconciles lost ACK before completion; incomplete recheck stays required. |
| Native old/new required barriers | Real closure plus Store guard tests cover before fresh request, fresh unanswered and old-unlinked after fresh receipt. |
| Recovery/rotation/concurrent unsent input | Real restart/resume and legacy retirement passed; unit closure latch preserves newly accepted unsent intent. |
| Permission policy/auth/model | Patch changes correlation metadata and retained-input transport, not decision branches. Existing authenticated surfaces remain enforced; no pin/config/deployment change is in the diff. |
| Cleanup/preservation | Read actual macOS cwd/descendant ownership cleanup and archive-before-removal guard; retained final logs show empty owned-process sets and archive-failure preservation. Independent native runs completed teardown. Linux pidfd branch was not executed. |

## Skill-perspective and overfit/slop review

Loaded from the installed package: `plugin/skills/remove-ai-slops/SKILL.md`, `plugin/skills/programming/SKILL.md`, and the TypeScript/Python reference READMEs. Applied them as a read-only review, not permission to refactor.

- Excessive/useless tests: Store parameterized cases exercise distinct state, mismatch or rollback classes. Native cases test real downstream behavior rather than duplicating unit checks. The long decision-routing contract couples many phases and hides later phases on an early failure (maintenance NOTE), but is not useless.
- Deletion-only/removal tests: none added in the inspected delta. The old automatic-continuation assertion was replaced with a no-replay behavioral outcome and explicit retirement coverage, not a deleted-symbol/text assertion.
- Tautological/implementation-mirroring tests: Store receipt fixtures deliberately test reconciliation, separately from atomic producer tests. Native tests require actual events, tool responses/history and file effects. Candidate permission traces are not mock echoes. B1 is the concrete false-confidence problem: an uncorrelated idle can satisfy the wrong iteration.
- Prose pins: no newly introduced natural-language prompt contract was found. Machine-consumed ZGW markers, RPC methods, payload fields and exact user-input preservation are legitimate assertions. Some touched legacy assertions already pin descriptive attachment text; no new test was justified on that basis.
- Unnecessary production extraction/parsing/normalization: DecisionService is a real shared HTTP/legacy boundary; existing Store transactions and main/work dispatch paths are reused. Native IDs replace title inference only on capable runtime. JSON envelope parsing is part of ownership/receipt verification, not a speculative prose parser. The shortened fake-provider call IDs accommodate observed transport normalization and do not weaken the permission assertions.
- Programming/maintenance notes: sizable existing Hub/Store files grew further (approximately 1552/1475 nonblank noncomment lines under a simple count); dynamic Record payloads, casts/non-null assertions and catch-and-log paths limit static proof. They are review debt, not a reason to demand unrequested architecture changes at this Task7 gate. No type/lint failure was suppressed to achieve the recorded pass.
- Public runtime declarations: clientInputId, queueEpoch, resume command/response and receipt metadata have matching declaration changes. NOTE: `ExtensionUIDialogOptions.required` is shared, but the patch forwards it only for input (`test/runtime/omo-5.0.1-task7.patch:249-275`); select/confirm do not forward it. Current optional denial feedback works. Narrow that declared option or forward it consistently before promising optionality for those other native dialog methods. This broader scenario is not promoted to a Task7 blocker.

### Supplied code-review report coverage

Read `.omo/evidence/work-routing-confirmation-inbox-task-7-provenance-code-review.md` in full. It explicitly identifies both skill perspectives and says it checked deletion-only, tautological and constant-mirroring tests, but it is explicitly a **partial correction review** and excludes DecisionService/Store claim/replacement re-review. It does not explicitly cover all current excessive/useless-test and extraction/parsing/normalization criteria. No updated whole-increment code-review artifact was supplied. Thus that report does not fulfill the requested same-current-scope coverage confirmation; this direct gate pass supplies the inspection, and the coverage gap is recorded rather than treating stale success/failure prose as authoritative.

Prior findings checked against current code: transformed native input identity now has a capable-runtime path; explicit legacy retirement exists; missed work-notification receipt reconciliation follows user completion; archive failure prevents harness root deletion; sessionTitlePrompt carries the plain body. Prior H1 is not simply carried forward as an unchanged blocker.

## Checked artifact paths

All relative paths below are within the integration worktree unless stated otherwise.

- `.omo/plans/work-routing-confirmation-inbox.md`, especially Task7, locked decision/routing contracts and isolated-runtime amendment.
- `src/decisions.ts`, diffs and relevant surrounding code in `src/store.ts`, `src/hub.ts`, `src/work.ts`, `src/main.ts`, `src/omo/client.ts`, `host/omo-bridge/task-control.ts`.
- New/changed tests: `test/unit/decisions.test.ts`, `decision-store.test.ts`, `hub.test.ts`, `work.test.ts`; `test/contract/decision-routing.contract.test.ts`, `work-routing.contract.test.ts`, `harness-cleanup.contract.test.ts`, `harness.ts`; all three `test/runtime/task7-*.test.ts`.
- Fixtures: `test/fixtures/inbox-server.ts`, `seed-inbox.ts`, `owned-processes.py`, `fake-model.ts`, `rpc-probe.ts`.
- `test/runtime/README.md`, `omo-5.0.1-task7.patch`, `omo-5.0.1-task7.json`; candidate runtime files referenced above and all manifest file hashes.
- `.omo/evidence/work-routing-confirmation-inbox-task-7-provenance-code-review.md`.
- `.omo/evidence/work-routing-confirmation-inbox/task-7/isolated-final-qa.md`, `isolated-runtime-authorization.md`, `parent-handoff.md`, `api.log`.
- Same evidence directory: `final-unit-build.log`, `final-original.log`, `final-candidate-2.log`, `final-worker.log`, `final-build.log` and the raw native closure session path quoted above.
- Installed skill files under `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/`.

## Exact evidence gaps / limits

1. Candidate identity matrix is not independently green (B1); no retry was made.
2. Required `task-7/races.json` is absent (B2); api.log is explicitly old discovery, while newer API proof lives elsewhere.
3. No current full-increment code-review report with all requested slop/overfit categories was supplied; prior report is partial, as documented above.
4. No notepad path was supplied; searching the target .omo tree for a notepad-named artifact returned none. Plan, authorization and handoffs were used for context.
5. Full 41-test original/candidate contract suite and worker-mode six-test success were inspected in retained logs, not independently rerun in full. The current real-surface contract was independently rerun against both runtimes; all candidate runtime tests were executed once.
6. Native raw closure session was inspected, but this review did not reopen every archived session or separately verify every prior failed attempt. No blanket claim that all archives were validated is made.
7. Patch hashes and forward/reverse checks passed; a new copy was not created/applied, and the whole operational installation was not recursively audited outside the manifest-listed files.
8. LSP unavailable, Linux cleanup unexecuted, no browser/Android UI acceptance attempted (later tasks).

No additional blockers are asserted for design taste, test counts, unrequested hardening, or Tasks8-11/F1-F3.


## Supplemental artifact evidence reviewed before final verdict

The parent supplied additional completed evidence during review. Read `task-7/final-artifact-check.log`, `task-7/native-types.smoke.ts`, `task-7/final-cleanup.json` and the updated `task-7/isolated-final-qa.md` directly.

- Independently compiled the actual copied public declaration consumer:
  `bunx --no-install tsc --ignoreConfig --noEmit --strict --skipLibCheck --target esnext --module nodenext --moduleResolution nodenext --types bun .omo/evidence/work-routing-confirmation-inbox/task-7/native-types.smoke.ts`.
  Exit 0, `PUBLIC_RUNTIME_TYPES_OK`. This checks the consumer against the declarations; skipLibCheck does not typecheck the entire upstream dependency graph. The smoke covers UserMessage/QueuedInput identity, queue_update and queued_input_resume, RPC state/response, core continueQueuedInput, and dialog options. It is a machine-consumed compile contract, not a prose/slop test.
- Repeated read-only manifest checks after the supplemental evidence: base 16 and candidate 17 hashes match. Forward/reverse `git apply --unidiff-zero --check` and `git diff --check` still exit 0. No patch application or runtime behavior rerun was performed.
- Independently checked all 94 distinct original roots listed in final-cleanup.json. Every basename has an archived fixture directory under task-7, no original temporary path exists, and a single read-only lsof cwd scan plus ps descendant expansion found zero owners/descendants for those exact roots. Candidate directory exists and operational current remains 5.0.1. This validates archive presence and the recorded cleanup scope, not the content of every archive or unrelated processes.
- No runtime implementation fix was supplied for the failing identity test. The type-only evidence cannot resolve B1. The updated matrix still does not supply the plan-required races.json (B2).

Final recommendation remains **REJECT**, with B1 and B2 unchanged. Public-type compilation, exact-base reproducibility checks and the 94-root cleanup/preservation check are positive findings, not outstanding blockers.
