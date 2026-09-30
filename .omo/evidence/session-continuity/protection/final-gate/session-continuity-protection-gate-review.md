# Session continuity protection: focused delta pre-deploy gate

- recommendation: **APPROVE**
- safeToParentDeploy: **Yes, the hashes below, through official `deploy.sh` only.**
- blockers: **[]**
- Reviewer: `st_01a0f336`, 2026-09-30.
- Worktree: `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-protection`
- Base: `d4119508a76e76a4bb5d5d19e1262c4dc170e6be`
- Scope: fresh delta review of prior SC-4 rejection and N1/N2 corrections, with inspection of the complete current diff. No product/test/vendor edits, deployment, commit, image creation/retagging, live-parent compaction/close, production DB access, or additional reviewer was performed.

## originalIntent

The user authorized an emergency gateway-only policy that stops unattended replacement of the original active native parent and its work. It removes age, physical-size, synchronous-overflow and asynchronous-overflow replacement/replay paths rather than merely increasing thresholds. Explicit user rotation remains available. The parent owns production deployment and verification of the original work items.

## desiredOutcome

Keep the same native parent/path, do not duplicate accepted input or tool work through the changed paths, retain native session-scoped automatic compaction, report unsuccessful compaction truthfully, and reconnect a restarted gateway to an active installed-5.0.1 parent through successful completion. This is intentionally NOT the final idle-rotation policy or approval of other continuity/inbox worktrees.

## userOutcomeReview

**The corrected artifact satisfies the focused pre-deploy outcome.** The exact installed native failed-before-execution event that defeated the previous classifier now produces `failed`, not `completed`. Native cancellation/rejection and hook/fallback failure shapes also preserve the parent and emit truthful outcomes. A real gateway restart against isolated installed OMO 5.0.1 completed with the same native identity/path, one accepted input, one read call, one successful read result, a final assistant answer and restarted-client completion. A separate observation saw the final answer on the restarted WebSocket, not just in native entries. Owned descendant cleanup completed before root deletion.

Approval is for parent execution of the unchanged official deployment script, not a claim that production has already been deployed or that every original work item has survived it.

### Success criteria (same IDs as prior gate)

| Criterion | Result and evidence |
| --- | --- |
| SC-1: remove unattended age/size and both overflow replacements | PASS. Current diff removes config/sweep wiring, pre-send replacement, synchronous recovery and asynchronous retry state. `src/main.ts:160-166` remains the only caller of `Hub.rotateSession`, for explicit `conversation.rotate`. Focused hub tests pass. |
| SC-2: preserve parent; no silent replay from modified paths | PASS. Native outcome probes leave exactly `[open_session, prompt]`, same stored path, no close/replacement/replay. Both overflow regressions pass. Existing bounded restart recovery is unchanged and is not certified globally replay-free. |
| SC-3: installed-5.0.1 restart, same identity/path, one input/tool | PASS. Unmodified runtime test: 1 pass, 0 fail, 13 assertions. Instrumented real-surface observation also records reattachment, completed read output, final assistant text, no error and `turn.completed`. |
| SC-4: no false completed compaction; preserve parent/rejection cause | PASS; prior blocker closed. `src/hub.ts:561-589` requires positive acceptance/result evidence and treats error strings or explicit rejection as failure; abort remains separate. Native probes below exercise actual installed event producers. Unit covers cancelled, error, no-result, rejected, accepted-success and result-success classes. |
| SC-5: explicit manual actions/regressions unchanged | PASS. Focused 34-test hub run includes manual rotation/handoff, running-turn refusal, retained-session close, interrupt, approval/question, model and attachments. No new manual-action implementation. |
| SC-6: gateway-only; native/vendor/auth/model/pin unchanged; reproducible validation | PASS for focused delta. Independent strict typecheck, hub/runtime tests, diff/deploy syntax checks; inspected final parent sequential-run completion and prior build output. Release wiring/lock/manifest/bridge have no git diff. Current hashes below supersede stale manifest. A new Docker build is not claimed; official deployment performs it. |
| SC-7: isolated fixtures and owned cleanup; no live-parent mutation | PASS. Both reviewer runtime roots and both semantic-probe roots are gone; exact-cwd ownership scans show no owned PIDs. Cleanup helper is byte-identical to Task14 and waits for exit before removal. No peer/production target is selected by this cleanup. |

## Decisive independent evidence

Raw reviewer command bodies and outputs are in:

`/Users/janos/.omo/senpi-task/children/st_01a0f336/sessions/st_01a0f336/2026-09-30T16-46-49-489Z_01a0f336-2e91-7600-9c4d-c9d87013eb74.jsonl`

The unique `DELTA_*`/`FINAL_CLEANUP` labels below identify the exact tool results. The probes were executed via `bun -` in memory; no script or product file was written.

### R1 - native failed-before-execution and rejection

Called actual installed `AgentSession.prototype._runAutoCompaction` with an isolated receiver and rejecting auth boundary, reproducing the previous gate's failure. The installed producer returned false and emitted:

```json
{"continued":false,"events":[{"type":"compaction_start","reason":"overflow","requestId":"e2c9ab44-69ce-4b5f-814a-6bb0d8a17850"},{"type":"compaction_end","reason":"overflow","aborted":false,"willRetry":false,"requestId":"e2c9ab44-69ce-4b5f-814a-6bb0d8a17850"}]}
```

Fed these actual events through real `Hub` and a temporary real `Store`: statuses `running, failed`. Also called installed `_rejectCompaction` using a real native lifecycle coordinator and the real `would-overflow` rejection: `accepted:false`, `aborted:false`, native error text and rejection cause were emitted; Hub reported `failed` and retained `rejectionCause: would-overflow`.

Assertions passed: classifications `running, failed, failed`; same stored path; commands exactly `open_session, prompt`. `DELTA_CLASSIFICATION_EXIT=0`. This directly closes SC-4 without relying on executor prose or fabricated missing-result events.

### R2 - actual installed hook behavior, not invented `hook_error` fields

Executed installed `ExtensionRunner.prototype.emit`, `_runAutoCompaction`, `_executeCompaction`, `_rejectCompaction` and `CompactionLifecycleCoordinator`, using isolated branch entries and hook/auth boundaries. Event generation and classification were not replaced.

1. A hook returns `{cancel:true, reason:"isolated hook refused"}`. Actual native terminal event:

```json
{"type":"compaction_end","reason":"overflow","aborted":true,"willRetry":false,"requestId":"8d62b9b6-3c5b-4d4d-894a-df0365457355","accepted":false,"rejectionCause":"cancelled-by-extension","errorMessage":"Compaction rejected: isolated hook refused"}
```

Hub reports `cancelled`, preserves `accepted:false` and `cancelled-by-extension`, and does not replay/close.

2. A hook throws `isolated hook failed`. The installed runner reports an extension error and continues to the fallback; a separately rejecting compaction-auth boundary then yields the actual terminal event:

```json
{"type":"compaction_end","reason":"overflow","aborted":false,"willRetry":false,"requestId":"6b68bfd3-5a69-4c90-9c2e-db56ccff5b3b","errorMessage":"Context overflow recovery failed: isolated compaction auth unavailable"}
```

Hub reports `failed`. Assertions passed for actual hook error emission, classifications `running, cancelled, running, failed`, rejection-cause retention, unchanged path and exactly one prompt. `DELTA_HOOK_EXIT=0`.

**Important evidence distinction:** installed 5.0.1's native runner does not establish the unit fixture's literal `rejectionCause:"hook_error", aborted:false` as its ordinary thrown-hook payload. `runner.js:1105-1145` catches handler errors; `_executeCompaction:5018-5019` marks a cancelling hook as aborted. The synthetic unit row is useful generic explicit-rejection coverage, not proof of that exact native hook shape. The direct probes above establish the real shapes and show the correction handles them. This corrects the parent's broader hook-error narrative; it is not a product blocker.

Native accepted/result success emission was inspected at `agent-session.js:5115-5132` and covered through Hub unit events. A paid/live provider compaction or end-to-end successful native summarization was not run or claimed in this delta gate.

### R3 - unmodified installed-runtime test

```bash
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo bun test test/runtime/session-continuity-protection.test.ts
```

Single execution: **exit 0; 1 pass, 0 fail, 13 expect calls**, 4.73 seconds.

```json
{"nativeSessionId":"01a0f339-5657-7c04-8738-43336e7be49b","sessionPath":"/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-1Mjxug/gateway/omo-agent/sessions/zgw-main.jsonl","originalInputs":1,"reads":1,"successfulReadResults":1,"finalAnswer":true,"restartedClientCompleted":true}
```

### R4 - separate real-surface observation / N1

Bun transpiled an in-memory copy of the same runtime test with direct awaited test registration, absolute imports and additional observations only. All original assertions remained; no repository file was modified. `DELTA_RUNTIME_EXIT=0`.

```json
{"nativeSessionId":"01a0f337-ead6-79e7-9af5-eb5eebd264b1","sessionPath":"/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-4jIh05/gateway/omo-agent/sessions/zgw-main.jsonl","originalInputs":1,"reads":1,"successfulReadResults":1,"finalAnswer":true,"restartedClientCompleted":true}
```

Observed restarted WebSocket sequence (`DELTA_CLIENT`):

- `progress.update`: read inProgress;
- `notice`: `kind: reattached`;
- `progress.update`: read completed, output `same-parent restart probe\n`;
- `message.final`: nonempty final assistant text;
- `turn.completed`: `status: completed`;
- no `error` event.

Native entries (`DELTA_ENTRIES`): one original marker-bearing user input; one `read` toolCall; one matching `toolResult` with `isError:false`; final assistant `stopReason:stop` with text. Provider request counts were 4, 7, 9. The final round no longer returns `409 unknown_gate`. This establishes completion, not merely idle or a tool-call count.

### R5 - focused validators

- `bun run typecheck`: exit 0, `tsc --noEmit`.
- `bun test test/unit/hub.test.ts`: one run, exit 0, 34 pass / 0 fail / 111 assertions.
- `git diff --check && bash -n deploy.sh`: exit 0.
- Installed binary `--version`: `omo 5.0.1 (engine: senpi 2026.9.27)`.
- `git diff --exit-code -- package.json bun.lock Dockerfile compose.yaml deploy.sh host/omo-bridge/bridge.ts`: exit 0.
- Python helper parsed with `ast.parse`, no bytecode output: PASS.
- LSP diagnostic attempt could not launch `typescript-language-server`; **unavailable, not passed**. No dependency/config installation was made. Strict project typecheck above passed.

## Executor evidence independently consulted

Parent raw archive P:

`/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl`

Read-only archive inspection only; no RPC or live-parent mutation.

- P:793 identifies red monitor `mon_T8SQ2GP70MYGKQC3` as `bash_66`; P:796 contains the exact compaction status assertion failure, 0 pass / 1 fail and **exit 1**.
- P:842-843 records the final sequential command and maps `mon_HEWXVYY4BYD46V0Z` to `bash_67`.
- P:846: **101 pass / 0 fail**.
- P:847: corrected restart receipt for `01a0f334-2333-72d8-b38b-ffb9fbea5731`, **1 pass / 0 fail**, successful read/result/answer/client-completion fields.
- P:855: **25 pass / 0 fail; watcher completed (exit code 0)**. This is a completed monitor, not a pending-start claim. The `&&` command includes typecheck before those suites.

Prior executor raw archive A:

`/Users/janos/.omo/senpi-task/children/st_01a0f303/sessions/st_01a0f303/2026-09-30T15-51-46.407Z_85eefb2f-82fe-40dc-9411-29d58b0fdca5.jsonl`

A:232 was read: prior full unit/typecheck success and Docker build FINISHED, image `sha256:ea630e9741527dec186102b9a167874da4de89b25b35d5ad167312b541912bc9`. **That image predates SC-4 and is not asserted to contain the corrected hash.** Per the requested focused delta, no unaffected broad suite/build was rerun here; official `deploy.sh` validates/builds the current source before replacement.

## Cleanup / N2

`test/fixtures/owned-processes.py` SHA-256 equals the Task14 acceptance-worktree helper exactly. Inspection confirms:

- roots are resolved paths restricted to fixture-root basename prefixes;
- process ownership starts from same-user `lsof` cwd equal to the exact root or `root + '/'`, not arbitrary command text or broad process names;
- only children of those owners are added; reviewer/self parent PIDs are discarded;
- macOS kqueue NOTE_EXIT subscriptions precede SIGTERM/SIGKILL; Linux uses pidfds;
- rescanning occurs after actual exit events, not sleeps;
- harness propagates nonzero cleanup exit and calls `rmSync(root)` only after cleanup success;
- bridge/fake direct subprocess handles are stopped separately. Gateway subprocesses are stopped by their own handles.

Instrumented run's actual cleanup receipt:

```json
{"root":"/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-4jIh05","remaining":[],"stopped":[16680]}
```

Final `FINAL_CLEANUP` scan, exit 0, used the helper's read-only ownership function. Each root below had `exists:false` and `ownedPids:[]`:

- `.../T/zgw-contract-4jIh05` (observed restart);
- `.../T/zgw-contract-1Mjxug` (unmodified runtime test);
- `.../T/zgw-gate-classification-Xz9ASU` (native no-result/rejection probe);
- `.../T/zgw-gate-hook-outcome-38bqHP` (native hook probe).

No browser/profile, container or image was created. Probe DBs closed in finally. Evidence was emitted to the review archive before fixture cleanup; the required receipts are preserved here. No peer roots/processes or source code were removed. Reviewer owns no pending monitor.

## Direct remove-ai-slops / programming review

Consulted installed `omo-ai/plugin/skills/remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and programming TypeScript/Python README references before approval. Applied their perspectives directly to the complete diff, changed production seams, all new/changed fixture/runtime code and changed unit coverage. Review-only authority overrides skill implementation/refactor recipes.

| Required perspective | Direct finding |
| --- | --- |
| Excessive/useless tests | No new broad suite explosion. One restart narrative and one expanded outcome regression target the user-visible failures. Multi-outcome unit assertions bundle cases, so failures are less localized, but exercise real event handling. |
| Deletion-only / requested-removal tests | No source-text/symbol-absence tests. Age/size/overflow tests assert retained identity, commands and delivered input. The no-op sweep test remains weak compatibility coverage because production no longer schedules it; not a delta blocker. |
| Tautological tests | Runtime sentinel constants follow independent native-entry and client-event assertions. They do not prove anything alone. Direct observations additionally confirm a successful result/final delivery. |
| Implementation-mirroring tests | RPC command ordering/count assertions serve the enable-before-prompt and no-close/replay contract. Synthetic events alone cannot establish native shape; R1/R2 deliberately close that gap. |
| Prose pins | No newly added prose-wording test. Input equality asserts shipped input preservation; final text test checks nonempty content, not phrasing. Existing manual-handoff prose assertions predate the correction. |
| Unnecessary extraction/parsing/normalization | Classifier is local; no new production parser/normalizer or abstraction. Shared `continuityError` has two real uses. Cleanup helper is reused byte-for-byte, not reinvented. Fixture regex parses a machine sentinel. |
| Root-cause scope | Four unattended replacement routes removed at their actual source; manual-only reason type limits accidental typed reinstatement. Correction tests positive acceptance/result evidence rather than absence of error text. |
| Async/determinism | New waits subscribe to state/event before gate release; bounded timers fail rather than wait-to-pass. Cleanup exit watches precede signals. The existing zero-delay missing-card unit test and bridge startup polling were not added by this delta. |
| Errors/resources | Native errors remain visible; cleanup failures propagate. Runtime stream-reader/release cancellation catches and gateway-startup failure cleanup remain maintenance notes, not a demonstrated release failure. |
| Boundaries/types/size | Existing open-record OmoEvent boundary is narrowed locally. No type suppression or dependency change. Approximate nonblank/non-line-comment LOC: hub 877, main 432, hub unit 621 (oversized existing modules); harness 245 and runtime 204 (warning band); config 75, fake model 122, Python helper 107. Broad modularization would be scope drift here. |

### Prior code-review coverage check

The supplied prior gate report explicitly includes the same skill-perspective pass: excessive/useless, deletion-only, tautology, implementation-mirroring, prose, unnecessary extraction/parsing/normalization, missing behavior classes and programming maintenance criteria. I checked that coverage rather than inferring it from test counts. It does not replace the fresh direct review above.

No separate updated code-review report or standalone manual-QA matrix was supplied/found in the protection evidence directory. The prior gate and this report carry the review/matrix. As in the previous gate, that packaging gap is a NOTE, not a newly invented success criterion or a basis to reject the corrected artifact.

## Notes and exact evidence gaps

1. **Stale evidence manifest:** `protection/HASHES.sha256` and portions of RESULT/COMMANDS refer to pre-correction source. Do not use that manifest or prior image as the approved artifact. Use the hashes below. No evidence/source files were silently rewritten by this reviewer.
2. **Hook-shape narrative:** the literal synthetic `hook_error` row is not established as the installed native thrown-hook wire shape. Actual native cancellation and hook/fallback-error outcomes were reproduced and pass; details in R2.
3. **Scope limits:** no actual production deployment, original-work-item inventory, browser UI, full idle policy, paid provider, or successful provider-backed summarization was exercised. These are not claimed. Existing bounded restart recovery and unconditional settle-completion behavior remain unchanged; the strengthened fixture separately excludes error completion.
4. **Build boundary:** prior Docker build is verified only for prior source; this focused approval is for official deployment, which rebuilds/checks the corrected source. No current-image approval is implied.
5. **LSP:** launcher unavailable; strict TypeScript passed. No configured dedicated lint/security command exists in the inspected package scripts; those gates are not claimed.
6. `RESULT.md` says compaction is enabled only when false; actual condition is `!== true`, also enabling an absent field. Installed setter is session-local (`agent-session.js:5973-5976`), not a global settings/auth/model rewrite.

None of these notes proves a stated success criterion fails. **No blockers remain.**

## Exact reviewed hashes

Measured before and after probes; changed source/test hashes remained identical. Deployment input digest uses the exact file-list hashing recipe in `deploy.sh`:

`0d4664ce6f432804244cc8b44bd0673481216b6722e39cde055329ec000546b7`

```text
50b49bc2a35156fe9b5a10f89871df7ea7b4ed56fb52d06b08667dccb001742f  src/hub.ts
aec585aaa4074ef98d7bc4e64f40a05b664822720a01084219e571c0e4fb0239  src/config.ts
412dc13336f0380e2ea08c874915db3f7905b210b31ca6c6c44d6e6ad485da0e  src/main.ts
e6ab25eedd735658bf68e5ecb60d0a9983b4dc9aa5eb78e744021cd0a01f873e  test/unit/hub.test.ts
3216bf4e63fac85213a2dc03eae78113f52e64a15e05bba1e0ef82c4f492e591  test/contract/harness.ts
68bc1b43124ed26673f156a9c73258ef06a4c1c84bbabbd10f67718ce124dd3f  test/fixtures/fake-model.ts
6a5933f05c57061f793048d5526b7b5dc0ce11b1e5d72999ee46b3d19d0ac082  test/fixtures/owned-processes.py
6672afdd3b0cf2018f8f781c1ca356d091728510dc29aab921c80c49c216951a  test/runtime/session-continuity-protection.test.ts
ccfc4280ed480b8e993753a0989289f13b514c728c470d8b8c192be99ed37836  package.json
ac3d22c72b848a8d84e025f900446fe326f4e0bd70d050d1616d68116389d10b  bun.lock
4e0e23d86c08fc54dd677ccfc3bd1f093beb4e0bb4e7ed8ed5408a6b7fd745b6  Dockerfile
0cf415ecfc0cea2cffa3957164966d23f7ef70a8241a37fed5a724f92468c660  compose.yaml
d2b8f14689055b097ad4227c92ced6d3e2141e66d19adb669a50a5d2009fd02f  deploy.sh
fe006ba853e81b51711fdafc879b64f143a0d469d98024a8ac251b21d7697993  host/omo-bridge/bridge.ts
3377c9a4592cc2d5dfc251600c67022b300d097963d46522174fb478039bff5f  /Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/@code-yeongyu/senpi/dist/core/agent-session.js
```

## Checked artifact paths

Repository-relative paths below resolve under the worktree at the top:

- `AGENTS.md`, `package.json`, `deploy.sh`, `host/omo-bridge/bridge.ts`;
- complete current `git diff` for `src/{hub,config,main}.ts`, `test/{unit/hub.test,contract/harness,fixtures/fake-model}.ts` and relevant surrounding production code;
- untracked `test/runtime/session-continuity-protection.test.ts`, `test/fixtures/owned-processes.py`;
- `.omo/evidence/session-continuity/protection/{SC4-correction.md,RESULT.md,COMMANDS.md,HASHES.sha256,journal.md}`; journal is the supplied notepad;
- `.omo/evidence/session-continuity/protection/gate/session-continuity-protection-gate-review.md`;
- Task14 helper at `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance/test/fixtures/owned-processes.py` (hash comparison);
- installed native `core/agent-session.js`, `core/extensions/runner.js`, `core/compaction/{lifecycle,compaction}.js` under the installed path above;
- installed skill paths listed in the direct-review section;
- raw reviewer archive and raw parent/executor archives P/A cited above;
- parent terminal-state artifact `/Users/janos/.zigmini-gateway/omo-agent/sessions/extensions/terminal/01a0f25b-cbd7-7f75-b3ba-f236d81bf905.json` (read-only; its unrelated age-threshold monitor was not stopped or treated as completed).

## Report placement and deployment disposition

Executed the requested JS toolkit status lookup through `bun -e`: importing `${OMO_AGENT_TOOLKIT_SDK_ROOT}/sdk.js` and calling `agentToolkit.status()` returned `ULW_LOOP_PLAN_MISSING`, `currentAttemptDir: undefined`. No plan was created. The task's specific evidence-only location therefore determines the fallback report path:

`.omo/evidence/session-continuity/protection/final-gate/session-continuity-protection-gate-review.md`

**APPROVE for safe parent deployment through:**

```bash
cd /Users/janos/Developer/zigmini-gateway-wt/session-continuity-protection
COMPOSE_PROJECT_NAME=zigmini-gateway ./deploy.sh
```

This command is the parent-owned handoff, not an executed reviewer command. The unchanged script validates, builds, backs up the DB inside the container, replaces the gateway and checks health/rollback. Do not substitute direct compose replacement or `stop.sh`. Post-deploy preservation of the original parent/work inventory remains the parent's verification responsibility.
