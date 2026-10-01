# Task10 TRANSPORT + LIVE-CLIENT independent gate

recommendation: **APPROVE**

blockers: []

Scope: the frozen transport and live-client increment at acceptance base `ecff97c2cf735ec15421a3e9b4323dbf97130588`, not the later combined idle/rotation policy, release, APK, or deployment.
Reviewer task: `st_01a0f3b2`; date: 2026-09-30.
Worktree: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance`.

## originalIntent

The user wants to keep talking to the main assistant while independent OMO workers run, find unresolved decisions in the inbox, and answer each decision once from either client. Gateway replacement must not strand a surviving worker's private native permission request, replay accepted work, or label a socket write as delivery. OMO remains the executor; the gateway owns routing, durable intent, and presentation.

## desiredOutcome

A real pending native permission survives a gateway process restart through a surviving, explicitly identified bridge requester connection. The same private UI request is presented only after the owning main/work sessions have been reconciled. An explicit answer produces its matching native receipt and actual worker continuation once. Native-host loss instead remains unknown/review-only. Shipped Android GatewayApi/GatewaySocket must retain auth, inbox CAS, fresh-permission, restart, and revocation behavior.

## userOutcomeReview

**Satisfied for this increment.** I reproduced the transport contracts, the two Task10-specific E2E scenarios, Android live acceptance against the current transport tree, and an additional real-surface probe specifically covering an *already pending* worker permission across a real gateway process restart. The last probe retained the same decision, scope, worker, private UI ID and requester epoch, then observed one outgoing answer, one matching native user receipt, the owning report tool result, and completed work. The original accepted prompt was sent once.

No approval is inferred from system reject, HTTP 200 alone, bridge-local resume ACK, or successful socket write. The actual native-host SIGKILL case passed with unknown work/binding, a review-only saved selection, null answer route, zero native answers, and one original prompt.

## Report location and input gaps

I executed the supplied toolkit status JS through `bun -e`: import `${OMO_AGENT_TOOLKIT_SDK_ROOT}/sdk.js`, call `agentToolkit.status()`, print `s.result?.currentAttemptDir`. It returned `ULW_LOOP_PLAN_MISSING` and `undefined`. This report uses the task's more specific evidence-only fallback directory, `task-10/gate/`.

No separate Task10 code-review report was supplied or present in the inspected Task10 markdown artifacts. Consequently I cannot confirm that a prior review explicitly covered both skills and every overfit criterion. This report contains my direct code review and that explicit coverage below; it does not invent a preceding reviewer approval. This is a NOTE, not a failed Task10 product criterion or a claim that final plan F2 is complete.

The supplied executor `task_output35f` hash table was not available through this review's tools, and the inspected `transport-fix/result.md` has no frozen-hash table. The source hashes below were measured directly; the three production hashes and two main test hashes were identical before and after fresh execution. Do not substitute this observation for comparison against an unavailable executor hash artifact.

Notepad consulted: `transport-fix/journal.md`.

## Criteria and evidence

All relative evidence paths below are under `.omo/evidence/work-routing-confirmation-inbox/task-10/` unless stated otherwise.

| Criterion | Finding | Direct evidence |
|---|---|---|
| Task10 / IS-1 | Ten unique durable starts and request-key replay preserve original command IDs; a real admitted worker is held while main returns an actual response. Ten simultaneous inferences are not claimed. | Fresh `bun test --test-name-pattern '^Task10:' test/e2e/work-inbox.test.ts`, first case; `gate/zgw-inbox-server-nb3sdq/rpc-wire.jsonl`; source `test/e2e/work-inbox.test.ts:73-156`. |
| IS-2 | Same-work followup IDs are consumed in order; the first stale completion cannot complete command 3; final worker report completes the work. Accepted prompt IDs are not reissued. | Fresh E2E order: `12ba20eb-1071-480c-9cdc-916cb8fcf841`, then `ad5feee6-9464-4192-82b6-973d5c6cee31`; source `test/e2e/work-inbox.test.ts:158-254`; raw archive above. |
| IS-3 / transport goal | Already-pending private UI survives an actual gateway process restart with the same requester epoch and owner. Reconciliation ACKs precede replay. | `gate/pending-gateway-restart/zgw-inbox-server-JPQNnD/rpc-wire.jsonl:2,110,112,133-151,158,165,224`; details below. |
| IS-3 / loss boundary | Native-host SIGKILL does not fabricate a resumed permission or resend accepted input. | Fresh transport test 8; `gate/zgw-inbox-server-Pc3eMx/rpc-wire.jsonl:73,110,113-181`; work `93b35b07-ea95-48d6-a758-e0821b1d321e`. |
| IS-4, scoped Task10 coverage | Android and trusted HTTP see the same three seeded durable decisions, counters and distinct keyset pages. These initial records prove list behavior, not native creation. | Fresh Android JUnit scenario inbox-list; `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt:100-113`; prior manual matrix A10-02. Existing UI rendering remains earlier Task8/9 scope. |
| IS-5 | Expired permission requests a distinct native permission without an old answer; no false delivery on ACK/system reject. Actual pending permission reply resumes its original worker only with matching user receipt. | Fresh Android native transcript `gate/android-live/zgw-contract-sVBryP/sessions/zgw-main.jsonl:24-29`; pending-restart raw lines 158/165/224. Existing required-decision and fresh-permission closure cases remain in retained full 20-case run. |
| IS-6 | Actual two-WebAPI race produces 200/409 and the same native receipt. Actual Kotlin client accepts one submission, idempotently retries it, and trusted peer sees 409/latest. | Fresh E2E second case: decision `83f170b9-c853-4034-aeb4-d6ff06949206`, winning submission `a77a731e-d49a-4583-bf6d-7538b1e9e5c7`; fresh Android transcript answer at line 20 and native response line 21. Android tests stale conflict sequentially; simultaneous POST race is the WebAPI E2E, not falsely attributed to Android. |
| IS-7, scoped regression | Origin/bearer/identity isolation, legacy separate requester, Android pairing/chat/memo/reconnect/revocation pass. Typecheck, build, shell parser, whitespace checks pass. | Fresh eight transport tests; fresh Android seven scenarios; static command below. APK, deployment and the complete final policy suite are not approved here. |
| Locked answer routing / no duplicate execution | Bridge retention does not supply receipt authority; exact native user choice/request/session/correlation remains required. No outbound prompt replay is introduced. | `src/store.ts:1364-1427`, `src/decisions.ts:241-289,318-329`, `src/hub.ts:1156-1226`; fresh raw wire and native transcript. |

### Decisive pending-permission gateway restart

This extra probe did not rotate any source parent or alter product/test files. It used the real `startInboxServer`, HTTP `/internal/work`, HTTP decision API, WebSocket decision events, and the actual approved native runtime. It subscribed before each triggering action and used bounded failure timeouts, with no sleeps or poll-until-green loop.

- Work: `024edfb4-61ec-4b6d-9082-9bef3e0b1128`.
- Original command: `6a9f085a-8941-4b62-a723-51f056188692`.
- Decision: `c7d69b6a-42a3-4ec5-8554-3cf1dc87eb2a`.
- Worker: `rpc-2`; scope: `work:024edfb4-61ec-4b6d-9082-9bef3e0b1128`; owner conversation: `main`.
- Session path ends `zgw-work-4b359e5d399e2ee11aadaaeefe93ce49bfceaffdf339d53ce054141af7af2703.jsonl` under archived native fixture `zgw-contract-nneKoG`.
- Requester epoch before/after: `245dfadb-50e7-4a5c-9bf2-4fd54e510b93` (wire lines 2,112).
- Private UI ID before/after: `dc39bb9f-6029-4195-9290-f0b0006f0ab2` (lines 110,151).
- Native session: `01a0f3b7-46e7-7143-b471-3e04a21382c6`; durable request: `permission-1`; correlation: `883ecc0b-5fad-4c7f-9b19-11b6efc4476c`.
- Main open ACK line 135; worker open ACK line 145; worker history/state ACKs lines 148/149; resume line 150; replay line 151.
- One original prompt at line 73; one `Allow once` response at line 158 despite identical HTTP submission twice; one native `reply:once/source:user/choice:Allow once` receipt at line 165.
- Owning tool end line 224; HTTP work detail asserted `completed`; WebSocket decision asserted `delivered`.
- Probe exit 0. Cleanup completed and archives retained under `gate/pending-gateway-restart/`.

This closes the composition gap between the existing raw OmoClient replacement contract and the larger E2E whose two permissions are first emitted after restart.

## Direct code review

### Requester/native wire contract

The approved native implementation creates a new private dialog UUID and registers it in a per-binding `SessionExtensionUiRequests` map (`@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js:330-373`). `extension_ui_response` resolves this map, not the exported durable permission ID (`connection-handler.js:1544-1561`; `session-extension-ui-requests.js:12-18`). This independently confirms why the old reconstruction approach was wrong and why preserving the requester connection works without another native patch.

The native response handler does not issue a success receipt merely for resolving a dialog. The bridge also does not issue a fabricated successful native response. Actual receipt authority remains the correlated native event plus persisted explicit selection, checked by Store after the submission event. Question resolution has its separate complete-answer/identity checks. Clearing a retained bridge frame is not equivalent to delivery.

### State, authority, races and loss

- `host/omo-bridge/bridge.ts:191-211`: bearer and Origin checks precede UUID handling. An explicit UUID is opt-in, active duplicates are rejected, and capacity is refused rather than falling back to a legacy requester.
- `bridge.ts:214-256,307-313`: opted-in frontend close detaches only the frontend; the upstream/connecting flag stays with the link. A second open cannot steal the link or create a second active upstream. Legacy close terminates only its own upstream.
- `bridge.ts:119-158,260-284`: session/private-ID retention, duplicate dialog response suppression, native resolution/session close/permission receipt expiry, and readiness barrier are at the transport seam. Questions retain their frame until native resolution because invalid/incomplete answers can be rejected. Native question handling, not invented bridge delivery, remains authoritative.
- `src/omo/client.ts:34-138`: per-instance command namespace prevents a retained socket's old response satisfying a new process's command; current-socket guards discard old events/close callbacks; stop cancels a pending reconnect timer. The identified client first requests transport info; there is no legacy fallback on failure.
- `src/main.ts:69-92`: DB-owned UUID, Hub recovery, WorkRouter reconciliation, same-generation/current-ready check, then `resumeUi`. Input admission is not reused as native permission authority.
- `src/work.ts:388-419,480-512,568-608` and `src/hub.ts:1156-1170`: current generation and exact owner path/session/scope remain mandatory. Failed individual owner recovery does not authorize unknown UI; unmatched frames cannot select themselves as owners.
- `bridge.ts:88-116,163-185,231-246`: identified identities capped at 32; UI count 1,024 and original bytes 8 MiB; outbound Unix bytes, inbound frame buffer, and WebSocket backpressure bounded at 8 MiB. Parsed UI adds finite overhead to the byte bound. Failure clears buffers/UI, ends upstream, closes frontend and retains a bounded tombstone. No silent approval eviction or work-expiry TTL.
- `bridge.ts:318-331`: shutdown ends every tracked upstream, stops the server and signals its owned native host. Fresh fixture teardown and owned-process scans independently show no survivors, rather than inferring complete child exit from `kill()` alone.

### Adversarial coverage and honest limits

Freshly executed: frontend replacement before response, exact UI replay gated by resume, duplicate replies, duplicate request keys, stale command response, resolved/expired/closed UI, wrong bearer, Origin, invalid UUID, active duplicate requester, independent legacy observer, UI-count overflow, upstream socket drop, real native SIGKILL, unknown-binding selection, native exact receipt, stale completion, queued followup order, WebAPI CAS, Android stale revision/idempotence, revocation, and pending gateway restart.

Reviewed but not independently fault-injected in this gate: 32-identity saturation, every 8 MiB byte-limit edge, two upgrades before either open callback, an intentional protocol-version handshake failure, and native malformed JSON. Their code paths were inspected; they are not claimed as fresh test coverage. No criterion requires exhaustive fault injection of every bound, and no concrete failure of a named criterion was found.

## Skill-perspective / overfit and slop pass

Loaded and consulted:

- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `programming/references/typescript/README.md` under the same skill root.

Applied directly to the diff, new tests/fixtures, changed production code, and relevant owner/receipt callers. No cleanup edits were authorized or made.

| Check | Result |
|---|---|
| Excessive/useless tests | Eight new bridge cases distinguish different wire/real-native failure classes. The fake Unix peer is used only for transport behavior; actual native tests prove permission receipt and execution. No fake echo is credited as native success. |
| Deletion-only / requested-removal tests | No new test only pins a requested deletion. Root-removal assertions enforce the explicitly required fixture cleanup contract. |
| Tautologies / output-derived expectations | Expected session/private IDs come from the pre-restart input/frame; fresh command IDs are compared to previous IDs; native receipt is independent of outgoing reply. No desired receipt is manufactured by the wire fake. |
| Implementation-mirroring | Tests use real bridge/HTTP/WS/native surfaces, not retained-map internals. Assertions pin machine identifiers, delivery states, counts and receipts, not prose. |
| Prose/string pins | No new natural-language prompt/doc pin found. `Allow once` is the actual wire choice; `ZGW_DECISION_COMMAND` and test model sentinels are machine-consumed values. |
| Extraction/parsing/normalization | No new production module, scheduler, parser framework or normalization pipeline. Small record/key/expiry helpers serve the required transport boundary. Existing `open_session` context/path normalization remains intact. |
| Defensive code / typed boundaries | Bearer/UUID/frame checks protect actual boundaries. Types remain loose `Record<string, unknown>` around RPC frames, with casts inherited/continued in OmoClient; this is maintenance debt, not evidence of a failed requested behavior. No new type-error suppression directives. |
| Async discipline | New cases await exact events/barriers. No new fixed test sleeps or success polling. Android blocking queue waits await received state/events, not time-based retries. |
| Dead/speculative code | NOTE: `test/fixtures/android-inbox-live.ts:19-31` exposes a test-only `/audit` scan not used by the shipped Kotlin live test; small avoidable fixture surface, not a product blocker. |
| Complexity/size | Pure-line measurement: bridge 297, client 138, main 507, bridge test 341, E2E 267, Android fixture 57. Bridge crosses the skills' 250-line warning/defect rule and the test narratives are large (Android packs seven scenarios into one JUnit case). Record as maintenance notes; this gate is expressly forbidden from rejecting for architecture taste or expanding into unrelated refactoring. |
| Duplication/performance | Contract imports in E2E execute existing cases rather than copying assertions. Expiry scans are bounded by 1,024 UI records; no evidence of unbounded retained-client growth beyond the explicit 32-ID ceiling. |

The prior code-review artifact cannot be confirmed because it is absent from the provided Task10 inputs. The table above is this independent review's explicit coverage, not a claim about someone else's review.

## Fresh verification commands and exits

Common native environment:

```sh
cd /Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance
export ZGW_OMO_BIN=/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo
export ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/work-routing-confirmation-inbox/task-10/gate"
```

| Command/check | Fresh result |
|---|---|
| `bun test test/contract/bridge-continuity.contract.test.ts` | Exit 0; 8 pass, 0 fail, 58 assertions, 18.29 s. |
| `bun test --test-name-pattern '^Task10:' test/e2e/work-inbox.test.ts` | Exit 0; 2 pass, 0 fail, 39 assertions, 16.67 s; 18 imported cases deliberately filtered, not claimed rerun. No command retry. |
| `ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/work-routing-confirmation-inbox/task-10/gate/android-live" ./android/build.sh test-live` | Exit 0; Gradle BUILD SUCCESSFUL, one JUnit test, seven scenarios, zero skipped/failures/errors. Actual candidate env inherited as above. |
| Additional inline `bun -e` pending-gateway probe | Exit 0; exact procedure and assertions documented above; raw wire and native archive retained. No test file added. |
| `bun run typecheck && bash -n android/build.sh && git diff --check && bun build src/main.ts --target=bun --outfile=/dev/null` | Exit 0; `tsc --noEmit`; build bundled 17 modules. |
| LSP diagnostics on all three changed production TS files | Unavailable: tool could not find `typescript-language-server`. Not represented as passing. No installation/settings changes; actual compiler passed. |
| Candidate `omo --version` | Exit 0: `omo 5.0.1 (engine: senpi 2026.9.27)`. |
| `git merge-base --is-ancestor 33b5da8 HEAD` | Exit 1, confirming the separately approved client policy is not integrated here. |
| Owned-root/process scans | Exit 0 for all 18 exact test-root names enumerated below; every root absent, every `remaining` list empty. |

Fresh Android XML read: repository path `android/core/build/test-results/test/TEST-dev.zigmini.core.GatewayLiveTest.xml`, timestamp `2026-09-30T19:06:19.114Z`, tests=1/skipped=0/failures=0/errors=0. It is a build artifact, not a newly authored test/report file.

### Retained executor evidence independently inspected, not rerun wholesale

- `transport-fix/acceptance.log`: 20 pass / 0 fail, 200.24 s, `EXIT_CODE=0`; no skip-only acceptance. Its raw wire has 1,204 records and the same epoch before/after. Both named private IDs have exactly one outbound Allow and one matching native receipt. Fourteen identified prompt writes have fourteen unique IDs.
- `transport-fix/contracts-final.log`: 49 pass / 0 fail, 201.74 s, `EXIT_CODE=0`; actual named test records inspected.
- `transport-fix/checks-final.log`: 289 pass / 0 fail, typecheck/build, `EXIT_CODE=0`.
- `android-live/android-live.log`, `junit-live.xml`, `core-regression.log`, `event-order.json`, and raw `zgw-contract-5qSh3e/sessions/zgw-main.jsonl`: original live 1/7/0-skips and core 37 pass plus one expected no-live-env skip. Parsed native transcript independently contains one ordinary answer command, one permission-request command, one new native asked event, and a later system reject. No user-approved permission receipt is claimed there.
- Current-tree Android rerun is stronger than simply combining those older client logs with newer transport prose: new native ordinary command at `gate/android-live/zgw-contract-sVBryP/sessions/zgw-main.jsonl:20`, response at 21, request_permission at 24, fresh native asked at 26, system reject at 29. Current wire retains the identical fresh pending private UI across restart at lines 154/171, without an approval response.
- `transport-fix/cleanup-audit.jsonl`: parsed all 105 records and checked all referenced roots are currently absent; no nonempty recorded remaining set. This does not substitute for the fresh owned-process scans.

## Historical failures and integration limits

1. `native/task-10-manual-qa.md` is the old 19-pass/1-fail matrix, not current acceptance. Its restart defect is superseded by the fresh direct proof.
2. `restart-fix/blocker.md` correctly identifies the private-ID issue but incorrectly concludes another upstream change is the only solution. Retaining the original authenticated requester is now demonstrated without another native/vendor edit.
3. `transport-fix/red.log` has a pre-restart rotation failure plus a cleanup timeout and malformed wrapper exit. `completion.log` again contains `inbox_event_timeout`, a gateway cleanup timeout, and exit 1. The later successful E2E run does **not** establish that legacy rotation scenario is deterministic or fixed. The fresh Task10-specific run passed once; no retries were used to obtain this review's result. The independent pending-permission restart probe deliberately avoids rotation and proves the transport goal without relying on that known flaky path.
4. Commit `33b5da8` is not merged. It forbids ACTIVE source-parent rotation. The legacy manual-rotation portion of `test/e2e/work-inbox.test.ts:184-205` must be reconciled when integrating that newer policy: assert deferral, rotate an unrelated positively idle conversation, or use a controlled native-loss fault. Preserve ownership, no-replay, real native receipt and final-completion assertions. This report does **not** approve ACTIVE-parent rotation as final policy.
5. Integrate bridge/client/main together. Preserve `await Hub recovery -> await WorkRouter reconciliation -> same-generation/current-ready check -> resumeUi`. Do not move UI replay to transport-ready or main input-admission-ready.
6. Bridge/native-host restart cannot recover in-memory private request maps. The surviving-bridge promise is explicitly narrower; host loss remains conservative unknown/review-only.
7. No real production model, production database, deployment, phone installation, final APK, or final combined-policy release was exercised. Those are outside this increment.

## Source fingerprints

SHA-256 measured from this reviewed tree:

| File | SHA-256 |
|---|---|
| `host/omo-bridge/bridge.ts` | `1e207da9b3b3909233a5b3d721d343294b6d871631d1036f3f0f8292900b1105` |
| `src/omo/client.ts` | `aa3a8f294255154ecb7c0c1629500225b0dd988cb9d4a8502ff05bf1ce77c6f1` |
| `src/main.ts` | `ba32257dee48c3a26c3012c05eaadcb4527e032401c95cb267dcee814525b3a5` |
| `test/fixtures/inbox-server.ts` | `8bbd471c1878f998798d78ea5093db3bd0120ccf1965c1eecd2e92253638421a` |
| `test/contract/bridge-continuity.contract.test.ts` | `a3b23b870ee4e36770a758d674493d68d80432552f403de539bb07c05008dc1a` |
| `test/e2e/work-inbox.test.ts` | `da0f82e3c43b72538b6a511fda4820fe1b767c07ccf9ac5c160fb32ac033256a` |
| `test/fixtures/bridge-native.ts` | `db96d7eec7cb94fe21defd4e4176f45e8c835d1798a3e0b04c546f401b198a79` |
| `test/fixtures/android-inbox-live.ts` | `9358beed1d739ce8e66bb720cbe1389ad93d78cdad9be3a32ef784ec55a0bab5` |
| `android/build.sh` | `afbbc57f50587919c4e8487e048e12c2fccaa7987438dc3da04a0b3e89f23e8f` |
| `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt` | `8e5f418887d0561eb1e371f8df9ccf93cf4b5992618fcd81543903cca68f8051` |

Approved candidate inspected, not modified:

- `.bin/omo`: `c3e26b5154fe283cf7d7e6d6e03a1ff7112467f3ef0094f89ea7a371523277fb`.
- Native `connection-handler.js`: `b78c548b7e6c1449d0f3fec903264d830a6f50cad3e146809e560feb82ea5f59`.
- Native `session-extension-ui-requests.js`: `915f7eddd0a5cc7f3d9a0dd5f1a5fd4bd2fbf5d892db7b7f6d1d22666fe800bd`.

These native hashes identify inspected artifacts, not a claimed full vendor-tree integrity audit.

## Checked artifacts and cleanup

Read `AGENTS.md`, plan `.omo/plans/work-routing-confirmation-inbox.md` including Task10 and IS-1..7, `phase-start.md`, native manual QA/coverage, old restart blocker, transport result/design/run ledger/journal/event-order/cleanup audit, Android done claim/manual QA/event-order/live and regression logs. Inspected actual diff against base, all newly added transport/E2E/Android fixture sources, native wire implementation, Hub/WorkRouter owner recovery, DecisionService and Store receipt authority. Parsed the named raw native/wire archives instead of trusting only result prose.

Fresh fixture roots, all checked absent with read-only `python3 test/fixtures/owned-processes.py <exact-root>` returning `remaining:[]` and exit 0:

- Native: `zgw-contract-4GjmdX`, `zgw-contract-kpjRRU`, `zgw-contract-XLK1tK`, `zgw-contract-Binl0d`, `zgw-contract-fgvY4E`, `zgw-contract-sVBryP`, `zgw-contract-nneKoG`.
- Gateway: `zgw-inbox-server-Pc3eMx`, `zgw-inbox-server-nb3sdq`, `zgw-inbox-server-wmluNc`, `zgw-inbox-server-taAZ5g`, `zgw-inbox-server-JPQNnD`.
- Wire fixtures: `zgw-contract-transport-1buWPS`, `zgw-contract-transport-aMoF5Y`, `zgw-contract-transport-kmSuS6`, `zgw-contract-transport-5y53I6`, `zgw-contract-transport-pN9XYZ`, `zgw-contract-transport-vuxXuF`.

All are under the real macOS temporary directory `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/`. Native/session/wire archives were produced by existing fixture teardown before root removal. The wire-only fixtures printed their bridge PID/exit 0/root removal. Android shell returned after fixture cleanup acknowledgement; final `docker ps` showed no Android toolchain test container. Existing unrelated containers were preserved. No remaining monitor or reviewer child was created.

Only this report was authored. No product/test source fix, commit, deployment, global setting, auth/preset change, pin change, or vendor edit was performed.

## Final disposition

APPROVE the frozen TRANSPORT + LIVE-CLIENT increment. There is no evidenced failure of a stated criterion within that scope. Missing prior-review/hash artifacts, unexercised byte-limit corners and maintenance observations are recorded as exact evidence gaps/notes, not invented blockers. Parent integration must retain the replay barrier and reconcile/re-run the affected tests after the separately approved idle-only policy is merged; this approval is not final combined-policy or production approval.
