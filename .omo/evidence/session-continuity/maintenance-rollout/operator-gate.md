# Current operational gate verdict - B1 bounded re-gate

- recommendation: **APPROVE the corrected operational artifact**
- confidence: **High**
- openBlockers: `[]`
- B1 / OC2: **CLOSED**
- reviewer: `st_01a0f47c`, same single reviewer
- date: 2026-10-01
- actualProductionExecution: **NOT DONE**. All prior live-execution prerequisites remain in force.

This is a B1-only re-review. It supersedes the rejection for the corrected artifact identities below, not the requirement for a fresh actual plan/digest, current live checks, backups and state verification. The original rejected review is preserved verbatim below as history; its B1 finding and old hashes describe the prior revision, not the approved current one.

## Exact delta and closure evidence

- `cutover.ts:261` adds exactly `requireFact(before.goalBytes.equals(after.goalBytes), "goal_bytes_changed")` to the existing preservation seam. The semantic Goal, todo, control and raw-history checks remain unchanged. Removing only this line in memory reproduces the previously reviewed controller SHA-256 `3a99b3ad7247d8c175fdfdc7a0517e9b80212f3243789b4629bca29d099936b8`.
- `cutover.test.ts:161-168` adds exactly one regression: identical parsed Goal with compact versus indented raw bytes must throw `goal_bytes_changed`. Removing only that test block in memory reproduces the previously reviewed test SHA-256 `86d46c1b969aecdfa57a0f8547cbf1741324fd15ea4e9378f2130636a48ad0fb`. Neither in-memory comparison wrote source files.
- Fresh reviewer command: `bun test ./.omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts -t '^holds changed Goal bytes even when parsed Goal data is identical$'` - **1 pass, 0 fail, 1 assertion**, 42 unrelated tests filtered out. The regression imports and invokes the actual `assertPreserved`; no mock replaces the preservation behavior.
- Fresh in-memory `Bun.build(..., write:false)` succeeded and exactly matched the rebuilt `cutover.build.js` hash below. The reviewer did not overwrite the bundle.
- Direct programming/remove-ai-slops delta check: the one boundary comparison implements the requested raw-byte invariant. The one deterministic regression distinguishes byte drift from semantic equality; it is not a prose pin, removal-only assertion, tautology, or unnecessary extraction. No new polling, timing dependency or production abstraction was added.

## Approved artifact identities

| Artifact in maintenance-rollout | SHA-256 |
| --- | --- |
| cutover.ts | `25d575853eb584b6bfc96bf1ec160dc8408e43c3b73c596a7d055eb35c575036` |
| cutover.test.ts | `a4b6ca558934a75a0857d99ab133972bceb44208e914a8c48574c4b0b58bb53d` |
| cutover.build.js | `2dff76f21c5f86de543391af647328d310a88ec30c41c29a4016f5e5db43cadf` |

Parent RED/GREEN evidence is recorded at `cutover-validation.md:42-53`: RED `mon_F7DBYTDBFG1XTBTM/bash241`, then compiler/static/build and **45 tests / 64 assertions** GREEN `mon_WVYJAFK2Y4K47YBF/bash244`. I did not rerun those suites; independent fresh evidence is the focused regression and build comparison above.

The current validation ledger clearly places the Parent drain revision/current 42-test history and new 45/64 result above the explicitly labeled original 40-test preparation record. The old review's stale-ledger note below is therefore historical, not an unresolved issue. `CUTOVER.md:90-109,263-269` now correctly describes the two excluded volatile hashes and gateway-WebSocket wire tests.

## Current execution boundary

All previously listed execution prerequisites remain unchanged. Root must generate and review a fresh actual plan/digest after committing the corrected artifacts and settling the final todo status; no previous digest authorizes this revision. Current process/socket/source/config/Goal/todo identity, controlled native drain, backups, exact post-bootstrap preservation, the ordinary-maintenance refusal, future-service ordering, and single observed gateway-owned resume remain required.

No controller plan/check/execute, live Goal command, service operation, native proof, old product suite, unrelated suite, notification, product edit or new reviewer was invoked in this re-gate. No memo work is authorized. Only this report was updated.

**Current disposition: APPROVE; B1 is closed. This is artifact acceptance, not a claim that live cutover has occurred or its preconditions have already passed.**

---

# Prior rejected operational gate - preserved history

# Final operational-artifact gate

- recommendation: **REJECT the current controller pending B1**
- confidence: **High**. B1 is reproduced against the actual exported preservation check. The native-enforced drain approach itself is supported by installed source and the supplied real proofs.
- scope: `cutover.ts`, its tests/tsconfig/build/operator documentation, the startup delta, and the new drain proof artifacts; not another product panel
- reviewed HEAD: `cfbeda9670ea66857d6ebccdd18b111b5374be9a`
- reviewer: `st_01a0f47c`, same single reviewer, no children
- date: 2026-10-01
- actualProductionExecution: **NOT DONE / NOT APPROVED by this report**

## originalIntent

Deliver a one-time externally operated continuity-only cutover that preserves the SAME durable parent, Goal/todo, history and controls. Legacy termination must use the installed native's advertised drain contract, not inferred idle or force. Ordinary maintenance must still refuse the unfinished Goal. Approval must bind immutable reviewed inputs without requiring the current turn to stop appending history/accounting. Goal commands must go through the owning gateway; resume must be at most once. No memo work, candidate/inbox rollout, scheduler, automatic parent migration, or production action is included in this review.

## desiredOutcome / userOutcomeReview

The revision resolves the earlier unexecutable legacy-readiness prerequisite by using native-enforced generation drain. The controller does not treat public idle/veto as complete hidden-work authority. It captures state, checks identity and ownership, drains native before bridge teardown, opens the original canonical parent through the new gateway, verifies preservation and the ordinary-maintenance refusal, updates future services, then attempts one gateway-owned resume.

That sequence is substantially supported by the reviewed code and isolated evidence. **One explicit requested invariant is absent: exact paused Goal-file bytes are captured but never compared.** The controller currently compares parsed/canonical Goal JSON only. This is a narrow controller finding, not evidence that native drain loses Goal semantics, and it does not revoke the prior product/source acceptance.

## Success criteria used in this gate

These local IDs map directly to the latest request.

| ID | Required outcome | Review |
| --- | --- | --- |
| OC1 | Advertised, identity-bound native drain; no forced native termination fallback; timeout holds and bridge is continued | Supported by installed code, controller inspection, and idle/busy real proofs. |
| OC2 | Exact quiescent Goal bytes and full history captured and compared across teardown, with same UUID/path/Goal/todo/model/thinking/compaction | **Fails B1 for Goal bytes.** Parsed Goal and raw history checks otherwise exist. |
| OC3 | Immutable approval binds identity/source/config/services/Goal objective/todo; only volatile history/Goal accounting hashes excluded | Implemented; current-turn append does not inherently invalidate the digest. |
| OC4 | Owning-gateway pause/resume, observed native Goal application, exclusive pre-dispatch marker, no retry after response loss | Implemented by inspection; wire/marker boundaries pass. Full live Goal observation remains unexecuted. |
| OC5 | External-only execution, backups, exact Compose/PIDs, new readiness and ordinary-guard refusal before future services; safe HOLD boundaries | Present in the controller. Full Docker/launchd orchestration is not reproduced by isolated unit tests and remains a live prerequisite. |
| OC6 | Frozen product/source scope and no reviewer operational mutation | All 17 original hashes match before/after; startup delta independently checked. This review ran no controller plan/check/execute, native proof, Goal command, service write or notification. |

## blockers

### B1 - exact Goal-byte preservation is not enforced

- violatedCriterion: **OC2** - latest request: "Exact quiescent Goal bytes/full history are still captured and compared before/after teardown."
- evidencePointer: `.omo/evidence/session-continuity/maintenance-rollout/cutover.ts:242-243,257-267,531,611,651`; preservation tests in `cutover.test.ts:140-178`.
- Observation: `Snapshot` carries `goalBytes`, and the controller saves `goal-before.json`. But `assertPreserved` compares `canonical(before.goal)` with `canonical(after.goal)` and never compares `before.goalBytes` with `after.goalBytes`. Every pre/post-teardown preservation call therefore accepts byte changes that retain equivalent JSON.
- Reproduced without filesystem or runtime mutation: imported the actual `assertPreserved`, supplied the same parsed paused Goal and unchanged protected state/history, but encoded the before Goal compactly and the after Goal with indentation. Output:

```text
{"goalBytesEqual":false,"parsedGoalEqual":true}
REPRO: assertPreserved ACCEPTED different Goal file bytes
```

- Smallest fix: add byte equality for `goalBytes` in the existing `assertPreserved` seam, retaining its semantic and history checks. Add one behavioral regression with equivalent parsed Goal JSON but different Goal-file bytes, requiring HOLD. Re-run the bounded controller checks and rebuild its artifact; that changes the controller approval hash, so the operator must review a fresh plan.
- This is not a formatting preference or hypothetical architecture request. It is the explicit byte-preservation contract the current artifact claims. No claim is made that a semantically changed Goal passes the existing canonical comparison.

## Complete controller review

### Approval and preflight

- `cutover.ts:21-42` fixes the intended durable parent/Goal/canonical path, source revision and installed version. No arbitrary target or force switch is exposed.
- `:122-179,223-257,269-312` validates one exact gateway container and mounted database, one parent row and attachment count, native protocol/state, canonical session header, protected model controls, resolved tool results, Goal identity, public veto and process/socket identity. The native routing handle is not confused with the durable UUID.
- `:284-336,372-431` binds source/config/service/controller/PID/image identities and Goal objective/todo. `reviewDigest` excludes only the two volatile history/Goal-file hashes from the plan binding; exact quiescent snapshots are captured later. The tests use genuinely differing source/objective/todo inputs and detect changes.
- Source checks pin product bytes to `60451b4`, allow only the reviewed startup substitution, reject extra product files/Compose overlays, and verify bundle hashes. `imageSource` compares packaged source blobs rather than trusting an image tag. Approval still requires the operator to review the actual emitted identities/configuration, not just a digest supplied by another process.

### Pause, backup, ingress and drain ordering

- `:485-527` requires launchd ownership (`PPID=1`, exact service name), a fresh matching review digest and exclusive run directory before mutation. Public `/goal pause` is dispatched through gateway WS. It observes the Goal file and lets the current native turn settle rather than interrupting it.
- `:528-552` saves raw parent/Goal bytes, snapshot and service files; SQLite backup and integrity check occur inside the running container. It rechecks state/config/PIDs/container/service activity and unrelated-service availability before stopping ingress.
- `:553-584` stops only the scoped Compose gateway, observes its stopped state, requires zero gateway attachments and preserved parent state, and revalidates the legacy processes/source/capability. It subscribes to socket removal before signaling, SIGSTOPs only the bridge, sends native SIGUSR1, and waits for the native-owned shutdown path. Bridge SIGTERM follows the completion signal; SIGCONT is in finally. Both old PIDs must disappear before bootstrap. There is no controller-issued native SIGTERM/SIGKILL or timeout fallback that starts a replacement anyway.
- A timeout returns HOLD with no automatic retry. Continuing the old bridge in finally means an eventual native exit can invoke that legacy bridge's own respawn behavior; the operator must inspect actual PID/socket state before recovery. The controller appropriately treats the outcome as uncertain rather than claiming the old process still exists unchanged.

### Bootstrap, guard, future services and resume

- `:585-624` rechecks product bytes, stages the exact bridge bundle beside the two exact wrapper dependencies, and invokes reviewed `start.sh`/`deploy.sh` using the discovered project. The gateway opens the canonical parent via `/api/model` before a nonattaching observer reads it. Preservation, new image source, old PID absence and protected config are checked. New readiness must be identity-matched `unknown/unfinished_goal`; ordinary acquire must return **409 / native_unfinished_goal / held:false**.
- `:625-655` repoints only the existing service definitions after the new guard proof, retains environment/project/schedule, adds guarded nightly, and waits for gateway RunAtLoad's deployment to finish before final preservation/health checks. This avoids deploying concurrently with resumed work. It does not execute the checker as part of cutover.
- `:451-483,656-674` sends slash commands through `hello` + owning-gateway `input.text`, creates the exclusive resume marker before dispatch, and observes the same Goal file become active/complete. The user-message echo is transport acknowledgement only; it is not used as the final native-application proof. Lost response never triggers resend. After resume-attempted, catch/finally writes HOLD and closes only the observer; it does not kill, pause, redeploy, restore state/services or retry resume.
- Failure after partial service installation remains an operator recovery decision, not automatic rollback. `deploy.sh` has its own existing image rollback; the controller treats a nonzero invocation as uncertain and does not follow it with another deployment.

## Installed native drain semantics inspected

Installed base: `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/@code-yeongyu/senpi/dist/`.

- `modes/rpc/host-handoff.js`: documents the capability and proven-process requirements; SIGUSR1 without advertised support would terminate and must not be guessed safe.
- `modes/rpc/host-stop.js`: drain is distinct from hard stop; capability and ownership gate the signal.
- `modes/rpc/session-command-router.js:73-122,145-164`: draining stops new opens, tracks accepted requests, waits for active request counts plus runtime activity/worker handoff state, parks sessions and exits only once registry/parks/finalizations are empty.
- `core/session-activity.js` plus `modes/rpc/handoff-activity.js`: handoff waits for stream/bash/compaction/session-work; durable wake sources are deliberately excluded from the busy predicate because they resume on reopen. This is native lifecycle behavior, not proof that those wake sources were absent.
- `modes/rpc/session-command-router.js:309-346`: handoff parking uses the retained canonical path, finishes teardown and then releases owning connections.
- `modes/rpc/multi-session-host.js:237-242,296-335,343-379`: refuses new socket admissions while draining, announces `host_superseded`, invokes router drain, and removes owned sockets through normal shutdown. Router disposal and writer flush precede socket removal.

The new strategy is therefore materially different from terminating native after observing a few idle fields. The controller retains stricter visible-idle/registry/veto checks as well. It must still verify the actual process is this advertised runtime immediately before signaling.

## New raw drain proofs reviewed, not rerun

Sibling evidence base `S`:
`/Users/janos/Developer/zigmini-gateway-wt/session-continuity-idle/.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/`.

Both new runners were diffed from the already-inspected cold-bootstrap proof; their drain changes and complete result/control flow were inspected. Runner hashes match their results. The process logs show installed 5.0.1 both before and after and native's actual drain announcement, not a candidate or patched native.

### Idle drain

- `S/gateway-drain-bootstrap-proof.ts` SHA-256 `e63c5b7392226346ef71c1da034f4e6ef5b604a59d8751fbc1145f4d281d3499`.
- Its transcript `:69,71` records advertised drain request and native socket removal, followed by same-parent reopen.
- Native pre-history `gateway-owner-native.jsonl:307` exactly matches the first 36 entries of actual final native history at transcript `:131` (57 entries total).
- Old/new PID **25861 -> 25917**; same durable UUID **01a0f4e5-6c66-74bc-a439-07153290a203**. Post-bootstrap readiness is `unknown/unfinished_goal`.

### Busy drain

- `S/gateway-drain-busy-bootstrap-proof.ts` SHA-256 `6ff2b08d1a71d7189dc88825a2d92320e88588ea480684cd3379af01764ecce2`.
- Transcript `:69-72`: capability-bearing request, actual `host_superseded`, native `isBashRunning:true` with socket present/effect absent while the HTTP latch is held, then socket removal after release. `:76` records native bash exit 0, `cancelled:false`.
- Runner requires the owned file to contain exactly `done\n` before accepting drain completion. This is a real native bash command held by an event latch, not a sleep-based idle inference. The bash request is excluded from model context but produces an additional durable bash entry; full post-state therefore is not incorrectly claimed identical in message/context counts.
- Old/new PID **26246 -> 26303**; same durable UUID **01a0f4e9-3e8c-7a30-b4d7-f3606d3c71fe** and canonical path, Goal **20b4c2e3-88bb-4c58-9431-d6f75b2acab9**, high thinking/model/automatic compaction, one attachment and explicit main context after reopen. Native pre-history `:307` equals the first 36 entries of final actual `get_entries` at transcript `:139` (58 total).
- In both proofs, independently counted actual final native history: setup=1, continuation=1, privateWrite=1; tool counts todo=2, create_goal=1, update_goal=1, write=1. Native successful write tool-result includes the actual patch, not only a browser approval card. Exact immediate paused Goal/todo comparisons are enforced by each runner; separate pre/post Goal files are not archived.
- Both cleanup audits report code 0 and `remaining:[]`; both exact fixture roots are absent on reviewer inspection.

The busy proof sends drain and awaits its announcement before freezing the bridge, so its observer can receive that announcement. The idle proof uses bridge freeze before drain, matching the controller's shutdown sequence. Together they support the native barrier and actual sequencing, but neither executes the complete Docker/launchd controller.

Raw artifact digest anchors:

| Artifact | SHA-256 |
| --- | --- |
| idle result | `6bae3120ab3d1001334919ac99bbe144d19c72ac783b1c19a6f19779790f11c3` |
| idle transcript | `4e657efa7a94d045164d6d421a14fa59ddab7856166dd9710fa6c0ee6038d2e9` |
| idle native trace | `18404f91aae56cf5a314599fbac3a83777b51f1ed4513f45d35111577c9b399b` |
| busy result | `6fa92a751b1e1c708de4d93ed356e2472651e1377839a066ff262505ec051174` |
| busy transcript | `d453edececebebc83e0150be5a93a5262e646ec7e1194e64911ba255db242764` |
| busy native trace | `676710263f2c936f74089a4284c918722e65e79b723452f01cbbc1e1f6db79ff` |

## Fresh bounded verification

Executed only non-operational checks:

1. `./node_modules/.bin/tsc -p .omo/evidence/session-continuity/maintenance-rollout/cutover.tsconfig.json` - exit 0.
2. One sanitized test invocation covering `cutover.test.ts` and `test/unit/startup-deploy.test.ts` - **44 pass, 0 fail, 63 assertions**. This is 42 controller tests/59 assertions plus 2 startup tests/4 assertions. No suite retry, native fixture, Docker replacement or service invocation occurred. The execute-boundary test rejects before reaching any plan/runtime command.
3. Installed programming `check-no-excuse-rules.ts` over controller/tests - **No violations in 2 files**.
4. In-memory `Bun.build(..., write:false)` - successful and byte-identical to current `cutover.build.js`, SHA-256 **98c345bfe98ef42cdf2bd71f5ccee1d75648d1f42ec17bc135f10757297bc20d**.
5. Direct in-memory B1 reproduction above - actual preservation function accepts different Goal bytes.
6. Startup source inspected completely with `deploy.sh`, `compose.yaml`, `Dockerfile`, tests and verification ledger. Startup uses `./deploy.sh`, propagates its failure in the direct-entry test, and has mode **0755**. This closes the previously unreviewed startup delta for this gate; it does not claim a deployment ran.
7. Frozen original 17 hashes match before and after inspection. Test-owned `zgw-cutover-boundary-*` and `zgw-startup-deploy-*` roots are absent after the run.

No old 172-test suite, native proof runner, production history probe, controller plan/check/execute, Goal command, service write, notification, or product edit was performed. Existing LSP-tool unavailability remains; the explicit strict compiler is the static diagnostic evidence, not a claimed LSP pass.

## Direct programming / remove-ai-slops perspective

Applied the previously loaded skills directly to the complete current controller, tests, startup delta and proof changes.

- Tests cover meaningful parsed state/identity/approval/transport outcomes; there are no new deletion-only tests, requested-removal checks, tautological source-text tests or prose pins. Startup tests execute the actual script and use a Docker adapter that refuses direct Compose mutation, so they can fail for the intended bypass regression.
- Missing behavioral class: Goal raw-byte preservation (B1). The existing `bytes` case mutates `sessionBytes`, not `goalBytes`. Passing counts and suppression scans do not cover it.
- Resume wire fixtures preserve the owning gateway protocol and real file marker behavior, but do not test actual Goal application; the controller's subsequent Goal-file observation and reused native proofs are distinct evidence.
- No new fixed-sleep success condition exists in the isolated tests. Controller operational `observe` uses bounded polling explicitly; native proof completion uses event latches/socket-removal observation rather than timing luck.
- Parsing is at actual JSON/file/HTTP/native boundaries; canonicalization has concrete digest/semantic-comparison purposes. It must not substitute for the separate requested byte equality. No unnecessary production extraction, normalization, new scheduler or cross-parent state synthesizer was added.
- The large operator file and duplicated long proof runners are maintenance burden, not architecture-taste blockers here. No refactoring or helper extraction is requested by this gate.
- Current `cutover-validation.md` is stale preparation evidence: it reports 40 tests/50 assertions, old hashes, real OmoClient wire tests, and the superseded legacy-readiness blocker. Current tests use gateway WS and total 42/59. `CUTOVER.md` describes the revised drain path. Treat the old ledger as historical; do not present its digests/counts as this revision's validation. This report supplies direct current skill coverage; no separate current code-review report was supplied.

## Reviewed operator artifact identities

| Artifact in maintenance-rollout | SHA-256 |
| --- | --- |
| cutover.ts | `3a99b3ad7247d8c175fdfdc7a0517e9b80212f3243789b4629bca29d099936b8` |
| cutover.test.ts | `86d46c1b969aecdfa57a0f8547cbf1741324fd15ea4e9378f2130636a48ad0fb` |
| cutover.tsconfig.json | `7ca8706a6c3dec47dfdb66dfdbc9d8b96b5b67100dc945b259e43af63b52f0f3` |
| CUTOVER.md | `a53cbb818fc97b84410034fcf4e0996c4c29e595afa7af865a485c1697caf2bf` |
| cutover.build.js | `98c345bfe98ef42cdf2bd71f5ccee1d75648d1f42ec17bc135f10757297bc20d` |

Additional checked paths: `cutover-validation.md`, `legacy-history-probe.ts` (read only, not run), `startup-deploy-verification.md`, existing `parent-handoff.json`, `start.sh`, `deploy.sh`, `compose.yaml`, `Dockerfile`, `test/unit/startup-deploy.test.ts`; installed native files and sibling new runners/journal/results/transcripts/native traces/process logs listed above.

The parent-reported 20 MB / 2258-entry live history probe was not repeated and no separate raw result file was supplied here. Its read-only implementation was inspected; no new live-data result is claimed by this reviewer.

## Live-execution prerequisites after B1 is fixed and re-gated

- Review a fresh immutable plan hash for the corrected controller/build and actual target/process/image/source/config/services/Goal-objective/todo. Do not reuse a digest from this rejected revision or the stale validation ledger.
- Use only the external one-shot launchd operator under the exact user/domain; preserve an independent terminal and retained evidence/recovery channel. No tool-owned execution, force option, resumed old run directory, or concurrent operator.
- Verify current target UUID/path/Goal, canonical files, one owning gateway attachment, no extra parent/worker/unresolved tool/private request/queue, public visible idle/veto, and the advertised exact native drain capability and PID/socket identities. Wait for the current turn to settle after supported owning-gateway pause. Do not infer hidden-work absence from silence; native drain owns its full barrier.
- Keep user/device/deployment/checker ingress quiescent, both service jobs idle, correct Compose project/database mount, required unrelated services already available, and pin/global protected configuration unchanged throughout the window. The old runtime has no general new admission fence.
- Require complete quiescent raw-history/Goal backups and in-container SQLite backup/integrity before teardown; verify exact bytes and semantic protected state afterward. On any HOLD inspect the recorded stage/PIDs/socket/container/Goal before recovery; never fabricate state, clear fences, force-kill an undrained native or automatically redeploy/restore/retry resume.
- Verify new gateway-first canonical reopen, new readiness, exact ordinary-maintenance refusal **409 native_unfinished_goal / held:false**, image/config ownership and completed future gateway boot before the sole resume attempt. Nightly restoration only follows operational guard proof, never paused-Goal automatic eligibility.
- Observe actual native Goal application after the one marked gateway resume. No memo work, ordinary replay prompt, inbox/candidate deployment, native version change or automatic parent migration is authorized by this controller gate.

**Final: REJECT current controller for B1 only. Drain strategy and startup boundary are supported; actual production prechecks/cutover remain unperformed.** Only this report was written by the reviewer in this turn.

## B1 bounded re-review decision

Recorded by the parent from the completed `st_01a0f47c` run epoch 4. The delivered
re-review said it had updated this file, but parent inspection still found the
original rejection above; this addendum preserves the actual delivered verdict
without rewriting that history.

> APPROVE, high confidence. B1/OC2 is closed. The focused regression passed
> against actual `assertPreserved`; the rebuilt bundle matches byte-for-byte.
> All live-execution prerequisites remain, including a fresh reviewed
> plan/digest. No live operations, native-proof reruns, unrelated suites,
> or memo work occurred.

The corrected preservation seam compares `before.goalBytes.equals(after.goalBytes)`.
Parent independently reproduced RED before that line and GREEN afterward:
strict compiler, 45 tests / 64 assertions, static audit and rebuilt bundle,
`mon_WVYJAFK2Y4K47YBF` / `bash_244`, exit 0. This closes B1 only. The current
operator-artifact verdict is **APPROVE**; the live prechecks and actual cutover
remain separate, unperformed work.


## Gateway settlement race - bounded operational-failure delta gate

- recommendation: **APPROVE this bounded controller delta**
- confidence: **High**
- openBlockers: `[]`; B1 remains closed
- reviewer: `st_01a0f47c`, same reviewer, no children
- date: 2026-10-01
- baseline: committed `71c8ab75b748d651e4677de1f67979cc89c2cfe1`
- scope: only `waitGatewayQuiescent`, its HTTP test seam/call site, the new event-ordering regression, and the recorded first-operator HOLD

This addendum preserves all prior rejection/closure history and supersedes only the earlier artifact hashes for the newly reviewed controller delta. It does not declare a completed cutover or reopen the product/native review.

### Observed safe-stop evidence and race

Read `cutover-run-20261001-a/journal.jsonl` and `HOLD.json`. The journal contains only `pause-attempted`; HOLD records `gateway_not_quiescent` and `automaticRetry:false`. The run directory contains only those files and `reviewed-plan.json`. The failing call in the reviewed baseline precedes snapshot/backup, gateway stop, native drain, deployment, service replacement and resume. Thus the recorded failure is a pre-teardown stop, not a completed or partially deployed cutover. The paused Goal and unchanged production PID/container observations remain parent-supplied facts; this reviewer performed no live query or operation.

The causal ordering is grounded in the installed native `core/agent-session.js:1141-1157`: `_isAgentRunActive = false` precedes awaiting extension `agent_settled` hooks and emitting that event. The deployed **Git blob** `54214ac:src/hub.ts:586-591` clears `rt.running` only upon that later event and then publishes `turn.completed`. Mutable working-root source was not used as deployed-code evidence. A native-idle result followed immediately by one gateway health sample can therefore legitimately see `busy:true`.

### Delta assessment

- `cutover.ts:438-476` opens the gateway WebSocket and sends `hello`; the initial health probe is triggered by `state.snapshot`, after subscription. A settlement that already happened is caught by that initial HTTP sample; a later main-conversation `turn.completed` triggers another sample.
- `checking`/`checkAgain` coalesce settlement arriving during an in-flight HTTP probe, avoiding a lost event when the older response still says busy. Completion requires a fresh HTTP 200 result with `ok:true`, `omo:"ready"`, a boolean busy field, and **busy:false**. An event alone never grants quiescence.
- Invalid health/JSON and WebSocket errors/disconnect reject. The overall wait is bounded at 120 seconds, HTTP remains bounded at 20 seconds, and the socket closes in finally. There is no busy reset, force flag, guessed idle, deployment retry or native patch.
- The only execute-path substitution is at `cutover.ts:563`: wait after native idle, **before** full snapshot and backups. The diff against `71c8ab7` leaves all identity/veto/byte/drain/guard/service/resume checks unchanged. The read-only `check` command's immediate health check remains unchanged; this approval concerns the operational execute-path race.
- `http` only gains an optional base URL for the owned ephemeral HTTP/WS fixture; existing callers retain the same target and behavior.
- The new test (`cutover.test.ts:254-285`) uses the real exported waiter with an ephemeral HTTP/WebSocket server. Its first health response captures busy=true before resolving the event latch; it then publishes `turn.completed` and requires a second health sample with busy=false. There are no sleeps or polling-to-pass conditions.
- Direct programming/remove-ai-slops delta check: this is one real asynchronous boundary fix and one behavioral regression, not a prose pin, deletion-only test, or implementation-text assertion. Event coalescing has a concrete purpose; no unrelated parsing, normalization or abstraction was introduced.

### Fresh bounded verification

1. Strict compiler with `cutover.tsconfig.json`: exit 0.
2. One focused test invocation matching `^waits for gateway settlement after native idle instead of rejecting busy$`: **1 pass, 0 fail, 1 assertion**, 43 unrelated controller cases filtered out. The full review, native proofs, full controller suite and unrelated suites were not rerun.
3. In-memory `Bun.build(..., write:false)`: successful and byte-identical to the supplied rebuilt controller bundle.

Approved delta identities:

| Artifact | SHA-256 |
| --- | --- |
| cutover.ts | `d355e6a432351984642c9e640113ccc044796947a9ad4ce20a4d7c24cdef0617` |
| cutover.test.ts | `f5eb2d7b114ddabcc4ee11ad6c19e9e76a069dbad659fbe752ef3ca6fe0b4e08` |
| cutover.build.js | `5a56e4713ea755e32d0331239103111ca9c4af1462552c9b923a69ef8d48e3a6` |

The parent-reported `mon_VVW4RQZ5YYMQG1QC/bash278` compiler/full focused-suite/static/build result, 46 tests/65 assertions, was not rerun or represented as a fresh reviewer result. Fresh reviewer evidence is the compiler, single regression and bundle comparison above.

### Unchanged execution boundary

The consumed run `20261001-a` and its journal/HOLD must remain preserved. Any next attempt needs a new exclusive run name and a freshly reviewed actual plan/digest for these bytes and current state; this is not permission to replay an old run or reuse its review hash. All prior identity, admission-quiescence, backup, native-drain, post-preservation, ordinary-guard, future-service and exactly-once resume prerequisites remain.

The independently controlled Mac recovery terminal/window 7048 and removed one-shot registration are parent-reported operational context, not facts newly verified here. No long-lived reviewer/parent monitor was started; this review does not authorize creating wake ownership across bootstrap. The external operator's single public Goal resume remains the intended continuation channel. Memo and inbox work remain excluded.

**Current verdict: APPROVE the bounded settlement-wait delta. Actual operational completion still requires the separate live checks and successful cutover evidence.** This reviewer performed no controller plan/check/execute, Goal command, signal, deployment, service mutation, notification or production operation.

Report-write note: `apply_patch` is not installed in this environment; the available `/usr/bin/patch` applied this append-only unified patch to this file. The appended verdict was then read back from the actual file; no success claim relies only on delivered prose.


### Settlement-gate qualification: paused Goal backstop and run-a limits

**Verdict remains APPROVE for the same bounded correction; no scope change.** Read `live-attempt-a.md` and the installed native `dist/core/extensions/builtin/goal/todo-owed-backstop.js`. `firstTodoOwedSuppression` suppresses on an **active** Goal, not merely a paused Goal. Subject to its other suppression conditions, `TodoOwedBackstop` can deliver up to **two** hidden follow-up nudges per chain (`TODO_OWED_CHAIN_LIMIT = 2`, `display:false`, `triggerTurn:true`); direct-user input/session lifecycle can reset the chain. A paused Goal therefore does not establish that its current turn, queues or owed todo work have finished. This behavior is consistent with the parent-reported reminder; this reviewer did not inspect or trigger a live reminder.

The initial `20261001-a` HOLD did **not** archive the health response body. It proves the combined `gateway_not_quiescent` check failed at `pause-attempted`, not which HTTP/ok/omo/busy conjunct failed. The installed/deployed event ordering and focused regression establish a real race addressed by this fix; they do not reconstruct the missing sample. A later busy health observation is parent-reported context, not the original failed response.

Native idle/pending-queue checks and the new gateway settlement wait must allow legitimate native turns to settle without interference. A paused Goal, a reminder, or `turn.completed` alone cannot authorize teardown. The full control snapshot remains after the wait, preservation/zero-attachment rechecks remain after gateway stop, and native-enforced drain remains mandatory. If further legitimate work or uncertainty is observed, retain HOLD rather than reset busy, alter native/settings/todo, interrupt work, or bypass those checks. No long-lived monitor is introduced across bootstrap; terminal-monitor wake ownership is not something this gate authorizes creating or clearing.

No tests or runtime proofs were rerun for this qualification, and no live commands were issued. The controller/test/build hashes remain the approved settlement-delta hashes above. Existing fresh-plan/new-run, recovery-terminal, backup, post-state and exactly-once resume prerequisites remain unchanged; memo/inbox work remains excluded.
