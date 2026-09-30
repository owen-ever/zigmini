# Task10 combined-policy integration gate

recommendation: **APPROVE**

confidence: **HIGH for the bounded Task10 integration**

blockers: []

Reviewer: `st_01a0f41c` / `omo-native-gate-reviewer`
Date: 2026-09-30 UTC
Source of truth: `/Users/janos/Developer/zigmini-gateway-wt/task10-combined-review`
Reviewed HEAD: `10236fa9eabebad1532982370270a80f8d317cd9`
Diff: `d03e98b..10236fa`, with the retained-requester paths from `440db74` inspected in their final form.

The source tree remained clean, detached at that commit, and locked with reason `review:task10-combined-policy`. It was not unlocked or removed. Parent retains ownership.

## originalIntent

The user wants independent OMO work to continue while the main assistant answers, followups to reach the correct worker in order, and unresolved decisions to remain visible and actionable without duplicate execution or implicit approval. Gateway restart must preserve surviving native ownership and pending private requests; actual native-host loss must remain unknown rather than manufacture recovery.

The latest override is controlling: active, unfinished, or uncertain work must stay on its original parent, even after a manual rotation request. Only positively idle conversations may rotate. Native automatic compaction, not transcript-size replacement or gateway overflow replay, owns context continuity.

## desiredOutcome

Task10 demonstrates the integrated gateway through actual HTTP/WebSocket/native and shipped Kotlin API/socket paths. Ten durable starts do not block a real main response; an actually admitted worker is held by a provider latch. Ordered followups, explicit permission receipts, expiry/replacement, CAS, same-owner restart, and fail-closed retirement remain intact after the policy merge and large-frame fix.

This is not approval of Task11 release/maintenance, a live native-host cutover, APK delivery, deployment, the whole original 32-item branch, or the separately tracked +3 outcomes.

## userOutcomeReview

**Satisfied within this scope.** Fresh reviewer executions passed 313 unit tests, all 11 transport contracts, and both Task10-specific E2E scenarios. The latter used an actual gateway and approved isolated native candidate, held worker inference while main answered, refused active-source rotation, rotated an unrelated idle conversation, restarted the gateway, consumed followups in order, and completed through unique explicit native permission receipts. The HTTP CAS race returned 200/409 and one native answer command.

I also checked the parent's final-tree 20-case E2E / seven-scenario Android execution against stored command/results, current JUnit, and raw native/wire archives. The earlier pre-large-frame run is not used as final-tree proof.

No specific Task10 success criterion or stated constraint failed. Missing report artifacts and narrower-than-advertised evidence wording are recorded below, not promoted into invented product blockers.

## Artifact roots and provenance

Abbreviations used below:

- `R`: locked source tree above.
- `A`: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance` (evidence and existing compiler only; not implementation source).
- `E`: `A/.omo/evidence/work-routing-confirmation-inbox/task-10`.
- `F`: `E/combined-policy/final-runs` (parent final native run).
- `V`: `E/combined-policy/reviewer-runs` (fresh fixture-generated archives).
- `P`: `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl`.
- `C`: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-clients/.omo/evidence/session-continuity/final/native-installed`.

Toolkit status was called through Bun with the supplied SDK import and `agentToolkit.status()`. It returned `ULW_LOOP_PLAN_MISSING`; no plan was created. The task's explicit evidence-only report path controls the fallback location.

Inputs inspected: original plan Task10 and IS-1..7, latest override, actual Git diff, `E/combined-policy/acceptance.md`, transport prior gate, tracked C3 gate, `E/large-frame-fix/{verification,journal}.md`, and `E/transport-fix/journal.md`. These journals supply the notepad context; no separate combined-policy notepad was supplied.

## Requirement and QA matrix audit

| Criterion | Status and observed outcome | Evidence |
|---|---|---|
| IS-1 / real native simultaneous work and main response | ACHIEVED. Ten unique durable work/command identities; retry keys return the original commands. An admitted worker stays latched while an actual main answer arrives. This does not claim ten simultaneous inferences. | Fresh `bun test --test-name-pattern '^Task10:' test/e2e/work-inbox.test.ts`; `R/test/e2e/work-inbox.test.ts:73-156`; `V/zgw-inbox-server-fGYuKF/rpc-wire.jsonl`; native archive `V/zgw-contract-UQL02g`. |
| IS-2 / ordered followups and real completion | ACHIEVED. Worker `rpc-2`, work `861d0cc9-28b6-4557-93ae-eac9ba5348a9`, consumes followups `588d955f-3d3b-46e0-a22c-1db0b5dabfc6` then `254f7ea1-ddc1-4767-b9f2-c1098c27fbc8`. First-command completion cannot complete command 3; final report does. | Same fresh run and archive; test lines 158-254. Wire prompt lines 716/726, native receipts 1016/1127. |
| Latest override / active and uncertain parent protection | ACHIEVED. Active main returns error and is not closed; only idle `rpc-12` is closed. Ambiguous legacy intent remains unconsumed, unreplayed and not implicitly interrupted, while template/skill inputs still run on `rpc-1`. | Fresh E2E; `V/zgw-inbox-server-fGYuKF/rpc-wire.jsonl:832-834` (only gateway close); `F/zgw-inbox-server-qcYsot/rpc-wire.jsonl` (three distinct prompts, same owner); `P:1401`; `R/test/runtime/task7-gateway.test.ts:72-135`; fresh Hub units. |
| IS-3 / restart, ownership and no replay | ACHIEVED. Same requester epoch before/after real gateway restart, same worker path/session, 15 prompt writes with 15 unique input IDs. UI replay waits for owner reconciliation. | `V/zgw-inbox-server-fGYuKF/rpc-wire.jsonl:2,838,843-936`; `F/zgw-inbox-server-SFZCHU/rpc-wire.jsonl:2,833`. |
| IS-3 / already-pending permission across restart | ACHIEVED by inspected prior real-surface archive plus final-tree transport and Android coverage. Prior pending worker request retains exact private ID/epoch through process restart and then receives a real user receipt. Final Android run likewise retains an already-pending private ID across gateway restart, without answering it. | Reparsed `E/gate/pending-gateway-restart/zgw-inbox-server-JPQNnD/rpc-wire.jsonl:2,73,110,112,135,145,148-151,158,165,224`; final Android wire below. Prior archive is not mislabeled a fresh final-tree run. |
| IS-3 / native-host loss | ACHIEVED. Fresh fixture-owned SIGKILL leaves work and permission unknown. A saved selection is review-only, answer route null, zero stale native answers, one original prompt write. | Fresh transport final case; `V/zgw-inbox-server-lx7H8R/rpc-wire.jsonl`; `V/zgw-contract-WjDhHi`; work `5a34cd1a-8e61-41cf-af87-d3e15ee6c30d`. |
| IS-4 / Task10 inbox protocol parity | ACHIEVED. Actual Kotlin and trusted web API read the same three seeded durable decisions and distinct keyset pages. These initial seeds prove list behavior, not native question creation. No UI layout change is claimed. | `A/android/core/build/test-results/test/TEST-dev.zigmini.core.GatewayLiveTest.xml`, timestamp `2026-09-30T20:50:32.822Z`; `R/android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt:100-113`. |
| IS-5 / expiry, replacement and explicit approval | ACHIEVED. Expired native write is rejected; required-decision completion returns 409. A new request obtains its own user receipt, performs the new write, is explicitly linked, and only then completes. Old approval is not reused. | `F/zgw-inbox-server-vOpld1/rpc-wire.jsonl:168,170,248,336,421,614,711`; `F/zgw-contract-6nWlOu`; `R/test/runtime/task7-gateway.test.ts:138-281`. Fresh units also cover timeout-before/after-submit, required guards, terminal work and contradictory receipts. |
| IS-6 / CAS single winner | ACHIEVED. Fresh simultaneous HTTP submissions return 200/409, both sockets see the same winning submission, and one native answer is executed. Kotlin separately proves accepted retry and stale conflict using shipped code; it is not described as a simultaneous Kotlin race. | Fresh Task10 CAS: decision `2b30a1f0-5592-4d82-a6cd-96cafed6bb1b`, winner `1d689e30-191d-4354-ab2d-4e351126aa29`; `V/zgw-inbox-server-KVU8qx/rpc-wire.jsonl:43`; parent final CAS `P:1403`, `F/zgw-inbox-server-Qg3pxn`. |
| IS-7 / bounded Task10 regressions | ACHIEVED for this increment. Auth, exclusive requester identity, legacy observer isolation, chat/memo, reconnect/revocation, unit suite, compiler and bundle checks pass. APK/maintenance/live rollout remain Task11 or separate scope. | Fresh transport and unit commands; final Android JUnit seven scenarios; static validation below. |
| Large-frame correction | ACHIEVED. A 12,606,321-byte history response, 5,700 entries and 1,539 partial Unix writes preserve requester epoch and pending UI. A single 9,437,184-byte command also passes. Later queued overload still explicitly fails. | Fresh transport cases 5-7; actual `R/host/omo-bridge/bridge.ts`, `R/src/omo/client.ts`, `R/test/fixtures/bridge-native.ts`. Exact result values below. |
| Uncertain retirement / native compaction ownership | ACHIEVED at the reviewed seams. Missing/malformed todo and noncanonical array statuses cannot certify idle; active/paused/blocked goals and unaccounted async tools hold. Failed/unconfirmed close keeps the old path and blocks replay. Native compaction outcomes do not initiate gateway replay. | Fresh `test/unit/{continuity,hub,work}.test.ts` within 313-test run; `R/host/omo-bridge/task-control.ts:50-100,149-176`; `R/src/hub.ts:771-859,1133-1159,1657-1672`; reparsed `C/ownership-{normal,fail,cancel}.json`. |

### Parent final execution, independently checked

`P:1388-1389` records the exact command and maps `mon_V97JZBT54A9TBR7A` to `bash_121`:

```text
cd A && bun run typecheck && bun build --target bun src/main.ts --outfile .omo/evidence/work-routing-confirmation-inbox/task-10/combined-policy/gateway.js && ZGW_OMO_BIN=<approved Task7 candidate> ZGW_TEST_EVIDENCE_DIR=<F> bun test test/e2e/work-inbox.test.ts && ./android/build.sh test-live
```

`P:1392` records the 17-module bundle. `P:1401-1403` records ambiguous-input deferral, fixture removal, actual CAS 200/409, 20 pass and 0 fail. `P:1407` records seven Android scenarios, `SKIPPED=0`, `BUILD SUCCESSFUL in 16s`, and chained exit 0. The Gradle configuration-check task marked SKIPPED is not a skipped live test.

The current JUnit contains one passing JUnit method with seven assertion-bearing scenarios, tests=1/skipped=0/failures=0/errors=0. Raw final Android native session is `E/android-live/zgw-contract-FFgm5a/sessions/zgw-main.jsonl`: ordinary answer at line 20, permission re-request at 24, new native permission at 26, teardown system reject at 29. The latter is **not** user approval. `E/android-live/zgw-inbox-server-dP5qcO/rpc-wire.jsonl:156,158,172-174` preserves private ID `a187a7d9-c5cf-42e0-9253-705712dab4e2` and epoch `bee063bc-e7a3-4ae3-b870-e9ecb4e6ae6d` across restart.

The parent final archive contains 13 native fixture archives and six gateway wire archives. Counts alone were not accepted: the actual prompt identities, owner ACKs, permission receipts, expiry rejection, replacement report, cleanup records, timestamps and JUnit assertions were inspected.

## Direct behavioral and constraint review

1. **Recovery barrier:** `src/main.ts:79-90` captures generation, awaits `Hub.onOmoStatus -> recover`, rechecks readiness/generation, awaits `WorkRouter.onStatus -> reconcile`, and checks generation/readiness again before `resumeUi`. `WorkRouter` binds only acknowledged current handles and checks them after history/state reads (`src/work.ts:388-419,480-512,568-603`). `Hub.handleScopedUiRequest` rejects noncurrent owners (`src/hub.ts:1200-1203`). Fresh wire lines 845, 870, 904-905 and 934 precede resume at 935. Input can proceed before all work recovery; that is not UI replay authority.
2. **No false delivery:** clearing a bridge UI record, ACK, socket write, or system rejection does not mark a decision delivered. Store requires matching scope/path/request/session/correlation, a persisted explicit choice, and a later matching native user receipt (`src/store.ts:1364-1427`). DecisionService preserves the distinction (`src/decisions.ts:241-329`).
3. **Idle admission:** `rotateSession` sets its rotating guard before asynchronous readiness; checks version/path and exact native idle fields; rechecks generation, source and gateway admissions before close. Concurrent input during readiness invalidates rotation; input after close admission waits for confirmed successor. Work requests and model changes reserve admission. Voice transcription holds its conversation. Failed close or malformed/still-retained registry emits durable `session.close.unknown`, and `ensureSession`/wake/recovery stay closed to replay.
4. **Retirement evidence:** native task initialization is mandatory. Positive wake ownership, goals, selected-branch todo and unresolved/unaccounted tools all hold. Literal `completed`/`abandoned` comparisons avoid coercing arrays into a false idle state. C3's missing-carrier correction remains present. Reparsed native normal/failure/cancellation archives have the same child ID and parent ID before/after, running resident child, unknown readiness, and zero close/replacement events. This is inherited native continuity evidence, not a new full continuity certification.
5. **Transport:** one accepted client frame drains separately from later queued bytes. Trusted native frame chunks are joined at a newline without a history-size threshold. Bun `send=-1` means accepted/backpressured; later frontend frames are queued until `drain`, bounded to 8 MiB. `send=0`, actual backlog overflow and private-UI overflow remain explicit loss. Private UI stays independently bounded to 1,024 records / 8 MiB; retained identities to 32. Reconnect resets frontend queue state, not surviving requester identity/private UI. Per-client command namespaces prevent stale responses resolving new commands.
6. **Security and boundaries:** bearer/Origin validation precedes requester-ID admission; duplicate active IDs and invalid UUIDs are refused. No new production seed endpoint, dependency, auth setting, model/preset setting, pin, UI layout, or native/vendor edit appears in the integration diff. Tests use isolated data, explicit fixture approvals, and the already-existing Task7 native candidate. Native loss targets only the fixture's direct owned child PID. This is not authority to replace an active production host.

Representative scenarios covered directly: held worker/main response and ordered completion; active refusal plus idle positive rotation; large-history transport; native loss; HTTP CAS; actual Android restart/permission flow. Edges include missing todo payload, malformed array status, unknown ownership, concurrent admission, unconfirmed close, expired/resolved UI, wrong auth/Origin/identity, duplicate response, stale command response, bounded overload and native-host death.

## Direct remove-ai-slops / programming pass

Loaded the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md`. Applied their perspectives to the actual integration diff, changed production paths, test/fixture code, and evidence; no cleanup edits or child reviewers were authorized.

| Criterion | Finding |
|---|---|
| Excessive/useless tests | New wire cases separate legitimate frame size from actual backlog and then test adjacent UI/epoch invariants. Readiness cases distinguish real missing/malformed/unfinished classes. Native tests exercise real ownership and receipts; the wire peer is not credited as native execution. No criterion-linked excessive-test blocker. |
| Deletion-only / requested-removal tests | No new test merely greps removed names/code. No-size-rotation/no-overflow-replay cases assert actual prompt counts, original owner, error outcomes and later explicit input; they test a positive continuity contract, not deletion text. |
| Tautologies | NOTE: `expect(server.mainPath).toBe(sourceSessionPath)` in E2E/runtime is redundant because the fixture's `mainPath` is immutable, not a live Store lookup. It is not proof of unchanged current ownership. Approval instead uses actual error/no-rotation events, same native registry owner, and inspected wire showing no main close and only idle `rpc-12` close. No entire test relies on that equality. |
| Implementation-mirroring / over-mocking | Unit boundary fakes are supplemented by real gateway/bridge/native executions. Expected IDs derive from pre-action inputs, not internal maps. No tests mirror the new queue accounting to calculate their own expected result. |
| Prose pins | None introduced in the integration delta. Native choice values, command envelopes and deterministic model sentinels are machine-consumed. No new prompt/doc wording test. |
| Production extraction/parsing/normalization | No new parser framework or speculative production module. Durable native record parsing is necessary at the idle-certificate boundary; strict status comparison removes unsafe coercion. Frame chunk accumulation fixes the shared transport seam rather than individual history callers. |
| Async/resource discipline | New behavioral tests subscribe to exact events/latches with bounded failure timeouts, not sleep-to-pass polling. Expiry timeouts are the behavior being tested. Existing fixture finally/cleanup paths run all teardown phases and report failures. Fresh owned-root/process audit is below. |
| Error/type discipline | No type-error suppression added. Native records remain loosely typed and production/test casts continue existing patterns; plain-string domain errors and broad boundary conversions remain maintenance debt. Compiler validation passed. Unknown readiness/close failures do not silently become idle. |
| Complexity/size/duplication | NOTE: pure nonblank/non-`//` counts are bridge 343, Hub 1652, main 507, transport test 429, task-control 238, OmoClient 138. Oversized existing modules and the large scenario narratives create maintenance burden. No refactor is authorized by this gate, and size alone is not a stated Task10 failure. |
| Scope and performance | No scope drift into deployment/vendor/Task11. Chunk arrays avoid repeatedly copying the whole growing native frame. Trusted native frame memory remains physically unbounded by design; application backlog/private UI retain explicit bounds. No speculative history threshold was substituted. |

### Upstream review coverage confirmation

Both inspected prior gate reports explicitly include direct skill-perspective and overfit-category coverage. However, **no separate Task10 combined-policy code-review report was supplied or found in the scoped evidence**. The C3 and transport gates themselves also record that absence. I cannot confirm a nonexistent separate report's checklist; this direct pass does not relabel those gates as a separate code-review artifact. This is an inherited evidence NOTE, not a failed Task10 behavior or a claim that final-plan F2 has been completed.

## Fresh verification, exact commands and results

All fresh execution used `R`, Bun 1.4.2 on darwin/arm64, and the isolated candidate:

```text
/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo
```

Native test environment: `ZGW_OMO_BIN=<path above>`, `ZGW_TEST_EVIDENCE_DIR=<V>`.

| Command | Result |
|---|---|
| `bun test test/unit` | Exit 0; 313 pass, 0 fail, 1691 assertions; 1.119 s. Single run. |
| `bun test test/contract/bridge-continuity.contract.test.ts` | Exit 0; 11 pass, 0 fail, 72 assertions; 20.47 s. Single run, including both actual-native cases. |
| `bun test --test-name-pattern '^Task10:' test/e2e/work-inbox.test.ts` | Exit 0; 2 pass, 0 fail, 44 assertions; 17.07 s. Eighteen imported cases deliberately filtered, not claimed freshly rerun. |
| Initial `bun run typecheck` | Exit 127: `/bin/bash: tsc: command not found`. Reviewtree has no local compiler installation. Build in that initial chained command did not run. |
| `A/node_modules/.bin/tsc --noEmit --project tsconfig.json --typeRoots A/node_modules/@types` | Exit 0 against the frozen source/config, using existing dependencies read-only. No installation, symlink, dependency or config change. |
| `bun build src/main.ts --target=bun --outfile=/dev/null` | Exit 0; bundled 17 modules in 4 ms, 0.27 MB. Executed after successful compiler validation. |
| `git diff --check d03e98b..10236fa` | Exit 0. |
| LSP diagnostic request on bridge | Unavailable: `typescript-language-server` executable not discoverable. Not called a pass; project compiler covers all included changed TypeScript files. |
| Exact fixture-root process audit | All 17 native/gateway/wire roots absent; read-only `owned-processes.py <root>` returned `remaining:[]`, exit 0 for each. |

Fresh transport output values:

```text
TRANSPORT_LARGE_HISTORY bytes=12606321 writeCalls=1539 entries=5700
  epoch=e8ee0df5-72ee-4be9-89cc-1059479349d5
  uiId=large-history-private-ui replies=1
TRANSPORT_LARGE_COMMAND bytes=9437184
  epoch=450de27a-9d75-42aa-81ad-22638a85a9ab
TRANSPORT_BACKLOG_BOUND laterFrames=9 payloadBytes=1048576
  reason=gateway_upstream_backpressure
TRANSPORT_NATIVE_REPLAY epoch=24e80619-0aad-43d9-902a-a6aac936f664
  privateId=c9d36e16-5409-4af7-896a-70bf7a434a18
  nativeSession=01a0f41d-ea04-7bfb-9870-efda65b1b4a3
  correlation=5cbea8a3-531c-4f70-ab24-4780266f339f
  duplicateResponses=2 nativeReceipts=1 reply=once source=user
TRANSPORT_HOST_LOSS nativeResponses=0 originalPromptWrites=1
  workStatus=unknown binding=unknown answerStatus=needs_review answerRoute=null
```

Important evidence distinction: the large-history fixture's `replies=1` is **one received response command at the deterministic Unix peer**, not an actual native permission receipt. Some executor prose calls it a native receipt too broadly. The separate actual-native replay test above supplies the genuine receipt and real file effect. The gate does not conflate those proofs.

## Cleanup and unchanged-source evidence

Fresh generated archives remain under `V`; no evidence was deleted. Existing harness teardown preserved native sessions/process logs and gateway wire logs before removing disposable roots. Fresh transport-only fixtures reported bridge exit 0 and `removed:true`.

Checked absent roots, all under `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/`:

- Native: `zgw-contract-I5itsD`, `zgw-contract-UQL02g`, `zgw-contract-UhTsn5`, `zgw-contract-WjDhHi`, `zgw-contract-sp9Tlb`.
- Gateway: `zgw-inbox-server-KVU8qx`, `zgw-inbox-server-fGYuKF`, `zgw-inbox-server-lx7H8R`.
- Wire: `zgw-contract-transport-A3ypjh`, `-vVk00y`, `-CEXLWV`, `-d7kXGt`, `-WIGkTH`, `-WcSsRz`, `-riircU`, `-qj3F4v`, `-QYzmwM` (each suffix has the same full prefix).

Final source SHA-256 values, identical to the measured pre/fresh-run values where measured twice:

```text
a1c7caf66ba198f43c00d3d437a5a02bd6d392cffa8e66c2ec863930b6ca340c  host/omo-bridge/bridge.ts
da4cacf0c0a4252884bb2675ecc7e8faf46232f74734f9899050e6da25ea9a12  host/omo-bridge/task-control.ts
aa3a8f294255154ecb7c0c1629500225b0dd988cb9d4a8502ff05bf1ce77c6f1  src/omo/client.ts
af061f072a4bb00a9cb7d122be2ee78ec1e77530e95044f830e1bf330bb7bf27  src/hub.ts
bdd7fb1d4a987181966211b126d9f37f12d4db48335ecb22c7a1f24af1e5446d  src/main.ts
1006cb2d6aff744e80adf9fb0a57a6ab3bd70d9930c7acffaba7cbdec40c40c1  test/e2e/work-inbox.test.ts
d3e03a10aa4db91dbd30bd3b8d27b42c44dfa4bfc51b82aee33d2da0a36631f5  test/contract/bridge-continuity.contract.test.ts
26a63db139ea5c0fed2500d2ea5f08bb9162da07d450f0cc37b7051de4e7f6c6  test/fixtures/bridge-native.ts
```

Read-only installed native fingerprints still match the executor's stated fingerprints: connection-handler `16bd3efe288f48e163f13b8692029287b23275067af4b20a111414c3f35e95cc`, session-manager `8e1395c5364e7750d2013a22da4a17fc7a494d01848625657b586dcf5f1e7c9f`; candidate launcher `c3e26b5154fe283cf7d7e6d6e03a1ff7112467f3ef0094f89ea7a371523277fb`. This is a two-file/launcher identity check, not a full vendor-tree integrity audit.

Only this report was authored. Test-owned temporary/generated evidence writes used existing fixtures. No implementation/test fix, vendor edit, deployment, commit, push, auth/model/pin change, production-parent operation, or child reviewer occurred.

## Exact evidence gaps and limits

1. Separate combined-policy code-review artifact and its upstream skill checklist are absent; direct review is recorded above. No separate combined-policy notepad path was supplied; both executor journals were consulted.
2. LSP executable unavailable; initial local typecheck failed for missing dependency installation. Read-only external compiler validation then passed on the exact frozen project. No diagnostic suppression or dependency mutation.
3. Fresh reviewer E2E deliberately covers only the two Task10 cases; the parent's final stored chain/raw archives/JUnit provide the full 20-case and actual Android results. Android was not freshly rerun by this reviewer.
4. Large-frame RED and the live parent's 11,610,312-byte observation were read as executor evidence, not re-created by touching production or reverting source. The current large-frame, queue-overload and native receipt behaviors were freshly reproduced. Synthetic large-history response counting is not native receipt authority.
5. No fresh single test combines a 12.6 MB history response, already-pending worker UI, gateway process restart and subsequent approval in one narrative. The final-tree frame test, final-tree native frontend replacement, final-tree gateway restart, final Android pending replay, and inspected prior pending-worker-restart archive cover the component/composition boundaries; the unchanged ordering/authority code was traced. No observed Task10 failure arises from this coverage limit.
6. Full byte-boundary exhaustion in the frontend direction, 32-identity saturation and arbitrary external native writers were not newly fault-injected. Gateway admission is not a native-wide maintenance lease; Task11/live host mutation remains outside this approval.
7. No current live production DB/model/image, APK, phone installation, complete original 32-item acceptance, or separate +3 completion is certified here.

## Checked paths

Source/config/plan: `R/AGENTS.md`, `package.json`, `tsconfig.json`, `.omo/plans/work-routing-confirmation-inbox.md`; full integration diff; `host/omo-bridge/{bridge,task-control}.ts`; changed/relevant sections of `src/{hub,main,config,work,decisions,store}.ts`; `src/omo/client.ts`.

Tests/fixtures: `test/contract/{bridge-continuity,continuity-ownership,session-continuity}.contract.test.ts`, relevant `decision-routing.contract.test.ts` assertions, `test/contract/harness.ts`; `test/e2e/work-inbox.test.ts`; `test/runtime/{session-continuity-gateway,task7-gateway,task7-permission}.test.ts`; `test/fixtures/{bridge-native,inbox-server,continuity-model,continuity-probe}.ts`; diffs/current relevant `test/unit/{continuity,hub,work}.test.ts`; `android/build.sh`; `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt`.

Reports/raw artifacts: all paths explicitly cited above; `E/gate/work-routing-confirmation-inbox-task-10-gate-review.md`; `R/.omo/evidence/session-continuity/final/c3-gate/session-continuity-gate-review.md`; `C/ownership-{normal,fail,cancel}.json`; final/fresh native `process.log` cleanup records and gateway `rpc-wire.jsonl` archives; current final Android JUnit and native session. Skills loaded from `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/`.

## Final disposition

**APPROVE Task10 integration at `10236fa`.** No blockers. Parent may mark this Task10 integration complete without treating the verdict as release, deployment, Task11, whole-branch, or live-cutover approval. Preserve the locked reviewtree until parent cleanup and keep the original 32 and +3 ledgers separate.
