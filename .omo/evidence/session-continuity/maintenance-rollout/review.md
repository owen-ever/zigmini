# Maintenance-only continuity gate review

- recommendation: **APPROVE - frozen source bundle only**
- confidence: **High for source acceptance and the inspected isolated OP2/controlled OP1 experiments. Actual production readiness remains unverified.**
- op1DeltaRecommendation: **APPROVE the controlled quiescent cold-bootstrap experiment on the SAME durable parent, subject to the latest OP1 addendum. This is not automatic eligibility for unfinished Goals.**
- op2DeltaRecommendation: **APPROVE the minimal idle-policy gateway replacement plus same-wrapper non-forced reload path, under the prerequisites in the OP2 addendum.**
- liveCutover: **HOLD pending actual live prechecks, backup and state verification; experimental path acceptance is not a completed production cutover.**
- blockers: `[]` for source acceptance. Operational blockers are listed separately below.
- reviewer: `st_01a0f47c` (`omo-native-gate-reviewer`), one reviewer, no children
- worktree: `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`
- branch: `fix/session-continuity-maintenance`
- initial reviewed HEAD/base: `e71abd39a82d814ac1c1ce41bca11d762cf12afe`
- OP2 follow-up observed HEAD: `60451b41063d5665320b1b1d12da5e6ced13b2b5`; all 17 frozen hashes still match. The parent committed the bundle; the reviewer did not commit.
- date: 2026-09-30

## originalIntent

Gateway-only continuity: active or uncertain work retains the SAME durable parent; native automatic compaction owns context management; failed compaction cannot trigger parent replacement. Only positively idle parents may retire. Automatic cross-parent Goal/todo migration is removed, and the follow-up denominator remains two, not three.

This gate concerns the main-only operational backport: retained authenticated requester transport, gateway/bridge/checker maintenance fencing, and the single gateway-owned reload wrapper. It does not concern WorkRouter, DecisionStore, confirmation inbox/UI, a new scheduler/executor, a candidate native runtime, or deployment of the earlier full-feature branch.

## desiredOutcome

Accept or reject the frozen source on reproduced evidence, while preserving the live production parent and Goal. The user's scoped rollout authorization is conditional on verification and state preservation; it is not permission to infer first-install safety from tests of an already-upgraded bridge. This review performs no production cutover.

## userOutcomeReview

The inspected source satisfies the maintenance-only source scope. The new guard refuses admission before mutation, checks native ownership positively, binds restart/release to a bridge epoch and native generation, and preserves uncertainty rather than unlocking on elapsed time. Fresh installed-5.0.1 execution retained a seeded durable UUID/path across an isolated fenced native-child restart and recovered a generic question across a gateway restart with one native question result.

**No isolated proof establishes that the actual live production bridge is currently safe to replace.** The new transport/fence cannot retroactively protect the legacy process or requester. The original hot-reload proof preserves the connection; OP2 subsequently proves gateway-only replacement plus wrapper reload. The latest OP1 cold-bootstrap proof below additionally demonstrates stopping the quiescent fixture native host and reopening the SAME durable parent with the approved new bridge/gateway. That changes native process/requester identity, not durable parent identity, and does not preserve outstanding private requests or active child/wake owners.

Production parent `01a0f25b-cbd7-7f75-b3ba-f236d81bf905`, Goal `c21191e6-68c4-458f-9c17-fc5273bda440`, and production revision `54214ac` are supplied context, not freshly observed production verification. I issued no reload, restart, compaction, goal mutation, lease clearing, pin mutation, LaunchAgent mutation, commit, tag, or push against production.

## Criteria and source findings

The IDs below are local traceability labels for the supplied brief, not an invented external plan.

| Criterion | Finding and evidence |
| --- | --- |
| C1 Frozen scope/provenance | PASS. All 16 source/test/fixture hashes plus the manual-proof hash match `parent-handoff.json` before and after review. HEAD and branch match; required base ancestry verified. No WorkRouter/DecisionStore/inbox imports were introduced. |
| C2 Same-parent continuity | PASS within this delta. `src/hub.ts:610-641,772-801` sends one prompt and reports overflow/compaction failure without replacing or replaying it. `src/hub.ts:414-526` requires positive retirement evidence and retains uncertain closes. Installed compaction/Goal/todo/child contracts passed. `AUTO_CONTINUE_LIMIT` remains 2 at `src/hub.ts:135`. No Goal/todo migration code was introduced. |
| C3 Requester ownership/replay/frame boundaries | PASS. `src/main.ts:68-94` persists the gateway requester identity and sequences resume after recovery. `src/omo/client.ts:37,70,94-134` supplies per-instance command IDs, explicit identity opt-in, stale-socket filtering, and loss detail. `host/omo-bridge/bridge.ts:82-289,311-512` authenticates and exclusively retains identified requesters, bounds later-frame queues independently from one accepted large frame, retains private UI, suppresses repeated non-question responses, and reports requester-loss tombstones without replaying accepted commands. Generic questions remain native-resolution-owned, allowing rejected/incomplete answers to be corrected. |
| C4 Complete main-only admission fence | PASS by caller inspection and exercised surfaces. `src/main.ts:141-199,287-343` gates text, actions, interruption, rotation, voice, model/commands, and speech-summary native routes. `src/hub.ts:211-265` uses existing dialogs/questions/askWatches/runtime and Store settings, not absent work APIs. Recovery/sweep/ensureSession and direct Hub mutation methods honor the hold. Bridge admission independently rejects mutating RPCs, including other bridge clients: `host/omo-bridge/maintenance.ts:30-37`, `bridge.ts:419-429`. |
| C5 Positive native ownership/idle proof | PASS. `src/maintenance.ts:134-205` requires capabilities, valid registry identities/paths/lifecycle, matching gateway owners, exact readiness identity, and explicit idle state. Installed `session-command-router.js:194-206` returns the registry with workers when requested; `include_all` is not required for that installed registry listing. `continuity-control.ts:54-125,142-171` checks durable Goal/todo, tool-result ownership, native idle/compaction/queue, and initialized task/wake evidence. Unknown workers, owners, state, readiness, or wake evidence hold. |
| C6 Uncertainty/epoch/replay behavior | PASS. `src/maintenance.ts:245-292` releases acquisition only for the definite pre-fence transport refusal or an acknowledged cancellation/release. `host/omo-bridge/maintenance.ts:17-28,40-121` retains malformed/failed state, rejects stale epochs/generations, records restart uncertainty before mutation, and deduplicates the completed restart step. No lease expiry unlock exists. |
| C7 Actual checker ordering | PASS. `host/omo-check/check.ts:104-154` acquires and begins before pin mutation; nightly restarts the fenced native child; rollback stays inside the original hold. Once release is attempted, rollback is forbidden because admission may already have reopened. `:83-100` checks epoch, generation, failure, binary realpath, and pin after the soak. The 60-second wait is not an unlock. Copied actual CLI tests exercised old/malformed/wrong-owner/unauthorized/active refusals, accept, nightly, pre-mutation failure, rollback, and lost release reply. |
| C8 Single wrapper and installed compatibility | PASS. `model-control.ts:1-18` loads continuity once; `bridge.ts:42-51` loads only the model wrapper. Both wrapper files are byte-identical to `99fa5e8`. `continuity-control.ts:129-138` accepts absent role only for interactive gateway context; explicit work/unknown/empty role and non-gateway/worker context do not register readiness. No vendor patch or candidate runtime was needed in fresh checks. |
| C9 Verification/isolation | PASS with explicitly recorded limits below. One test invocation passed, three in-memory builds matched supplied bundles exactly, installed manual proof passed once, and owned fixture/process scans were empty. |
| C10 First-install/live state preservation | **Controlled OP1 and OP2 experimental paths accepted; actual production readiness remains HOLD.** The latest cold-bootstrap addendum closes the isolated first-install feasibility gap, not live prechecks or automatic restart eligibility. |

### Important conservative behavior

The wrapper's legacy absent-role allowance does **not** rewrite native registry context. The maintenance registry checker still requires explicit `zgw_role === "main"` (`src/maintenance.ts:167-173`). A read-only boundary probe reproduced `native_owner_unverified` for a legacy no-role row. Therefore adding readiness by supported reload is not by itself proof that the complete maintenance acquisition can operate on that legacy parent. Do not force-clear or mutate its context to make the check green. The controlled cold-bootstrap experiment below gets explicit main context through native reopen, but still correctly reports `unfinished_goal`; it does not turn that unfinished parent into an automatically eligible maintenance target.

## Fresh checks reproduced by this reviewer

All runtime checks used isolated fixture homes/sockets/ports and a sanitized environment with installed `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo`; no candidate was used.

1. `bun run typecheck` - exit 0.
2. `git diff --check` - exit 0.
3. **One invocation:** `bun test test/unit test/contract` - **172 pass, 0 fail, 620 assertions**, 26 files, 69.82 seconds. This equals the supplied 137 unit + 35 contract and 485 + 135 assertion totals, but approval rests on inspected behaviors, not those totals.
4. Three `Bun.build({entrypoints:[...], target:"bun", write:false})` builds - successful, byte-identical to archived outputs:
   - gateway: 123279 bytes, SHA-256 `6a3705dd7482a730f5da051914c393551b3c355b9f635883c8b704a0778d625e`
   - bridge: 24999 bytes, SHA-256 `f2037e9e83e32d46920c85c965f37a212d8f16cdf66336f26567887559d14688`
   - checker: 15326 bytes, SHA-256 `be1d7851b9317de5d1bb278a749bcc5c23f7b135c48928caaee34117a1cf1e54`
5. `ZGW_OMO_BIN=.../omo/5.0.1/node_modules/.bin/omo bun .omo/evidence/session-continuity/maintenance-rollout/manual-installed-5.0.1-proof.ts` - exit 0, first reviewer run. Actual output:

```json
{"version":"omo 5.0.1 (engine: senpi 2026.9.27)","sessionPath":"/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-OouK4z/gateway/omo-agent/sessions/zgw-main.jsonl","durableSessionId":"01a0f47f-fd69-77a5-96a4-db7250bd9089","idleAcquireCancelled":true,"restartGeneration":true,"oldNativePid":98312,"oldNativePidGone":true,"refusedBeforeAdmission":true,"freshPostReleaseInputs":1,"requesterConnectionId":true,"privateQuestionId":"6ed2dd25-cca1-45fd-8d06-6f14e70233e4","explicitQuestionEffects":1,"gatewayReconnect":true}
```

6. Standalone strict compiler for that manual proof and its imported code - exit 0 (`tsc --ignoreConfig --noEmit --strict --skipLibCheck --target ESNext --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --types bun <proof>`).
7. Additional in-memory boundary execution, without adding test files:
   - valid idle accepted; worker, closing lifecycle, missing owner, duplicate registry, wrong durable identity, positive wake ownership, compaction, pending question, missing idle fields rejected;
   - legacy absent-role registry row held;
   - nontrusted endpoint 404, absent credential 401, even empty Origin header 403, authenticated local request accepted;
   - malformed acquire reply retained gateway hold; definite `maintenance_transport_pending` released the pre-fence gateway hold.
8. Final hash audit: all 17 manifest entries match, with `manualProof` resolved to its actual evidence script path. Final temp-root scan was empty for owned contract/maintenance/continuity/Hub/model fixtures. Process scan found no matching reviewer fixture runtime. The installed manual fixture root was removed.

LSP diagnostics could not run: the tool reported `typescript-language-server` unavailable in its execution PATH. No installation was made. Project and standalone compilers are the fresh static evidence; this is not a claimed LSP pass. No repository lint/security command is configured in `package.json`; those gates are N/A, not silently passed.

## Reused proof: what was independently checked

Evidence base `S` below means:
`/Users/janos/Developer/zigmini-gateway-wt/session-continuity-idle/.omo/evidence/session-continuity/idle-backport/hot-reload/`.

- Read `S/gateway-surface/hot-reload-manual-qa.md`, runner, deterministic provider hash, result, browser transcript, native owner frames, HTTP transcript, process log, and cleanup verification. The runner/provider hashes match the result. This was **not rerun**, to avoid modifying the sibling worktree/evidence.
- Parsed raw native frames, not just PASS prose:
  - `gateway-owner-native.jsonl:305-308,335-338`: identical pre/post native state, same durable UUID/path/model/high thinking/auto-compaction, one attachment, empty queues, and accepted public veto/reload results.
  - `:307,337`: the first **36 history entries** are exactly equal; latest todo payload is exactly equal before/after reload.
  - `:629`: one setup input, one continuation input, one private-write input; exact tool counts `todo=2, create_goal=1, update_goal=1, write=1`; final todo completed.
  - `:606`: actual successful native write result and patch, not merely a gateway card.
  - `gateway-hot-reload-transcript.jsonl:105-108`: one gateway permission request, explicit browser answer, resolution, and completed write.
  - `:119` and process log: cleanup helper `remaining:[]`, removed root.
- Same PID and exact Goal-file comparison are enforced by `gateway-hot-reload-proof.ts`'s pre/post comparison and recorded successful run. Complete pre/post Goal JSON files and independent PID snapshots were not separately archived; do not overstate them as independently reconstructed raw snapshots.
- `S/verification.md` and sibling `test/contract/continuity-ownership.contract.test.ts:139-169` support the prior real resident-child veto: public veto and reload cancel, parent state and child ownership remain unchanged. This is reused evidence; the maintenance worktree's fresh child/compaction contract does not itself repeat those reload-veto assertions.
- The reused gateway entrypoint hash is `5d34690...`, not the frozen maintenance `src/main.ts` hash `8fbf54a...`. Its bridge is a disposable legacy bridge with role-stripping and frame-mirroring instrumentation, not the new maintenance bridge. It proves the wrapper's same-connection reload path, not this bundle's first installation.
- Earlier hot-reload attempts 1-11 and earlier maintenance fixture attempts are not counted as passing. The executor's older failed maintenance attempts have a ledger here, not individual raw outputs in this evidence directory. Fresh success does not relabel those failures.
- The earlier full-feature 420-installed/22-candidate results and CI success are supplied provenance only; they were not substituted for main-only caller verification.

## Operational blockers / first-install prerequisites

These are blockers to **live cutover**, not failures of the frozen source acceptance criteria.

### OP1 - C10: controlled quiescent cold-bootstrap experiment gap CLOSED

- Updated observation: `S/gateway-surface/gateway-cold-bootstrap-proof.ts` stops only its owned quiescent legacy gateway/bridge/native, starts the exact approved bridge bundle and main-only gateway, then reopens the same canonical session path. Durable UUID, paused Goal/todo, model/high thinking/automatic compaction and history survive; a continuation and fresh private write complete once.
- evidencePointer: runner `:479-593,643-664`; `S/gateway-surface/gateway-cold-bootstrap/gateway-hot-reload-transcript.jsonl:67-82,119-129`; result source hashes.
- Disposition: **APPROVE this controlled first-install experiment.** The old blanket absence of any OP1 feasibility evidence is superseded. This is not a live native-process handoff: old native PID exits and a new native process reopens the SAME durable parent. The new fence still does not protect the old process retroactively. Actual live inventory, admission quiescence, backup and post-start verification remain prerequisites; unknown/active child/wake/private ownership holds. No automatic restart authority for unfinished Goals follows.

### OP2 - C10: isolated idle-case experiment gap CLOSED; production prerequisites remain

- Updated observation: `S/gateway-surface/gateway-reconnect-proof.ts` replaces only the actual gateway process/connection on the preserved legacy bridge/native, reattaches the same parent through `/api/model`, checks positive state/inventory and public veto again, then reloads the same wrapper path without force. A new explicitly answered permission request produces one native write afterward.
- evidencePointer: runner `:515-574,582-642`; `S/gateway-surface/gateway-reconnect/gateway-hot-reload-transcript.jsonl:67-80,113-127`; corresponding `gateway-owner-native.jsonl:312,315-317,344-348,615,638`.
- Disposition: **APPROVE this experimental path for the minimal idle-policy gateway plus wrapper scope.** Original OP2 uncertainty about whether a replacement gateway can regain usable fresh private UI is resolved for the exercised conditions. Outstanding private-request transfer, active-child/wake safety, and actual live preflight are not established by this idle experiment. The separate controlled OP1 experiment below now addresses first-install feasibility; its live prerequisites still apply.

### OP3 - C10: complete live inventory and operational guard remain unverified

- Observation: no production parent/child/worker/wake inventory, complete queue/private-authority inventory, current canonical extension path, or live before/after preservation snapshot was gathered by this reviewer. Legacy absent role still fails maintenance ownership checking after wrapper-only reload. The cold-bootstrap fixture gains explicit main context on reopen, but production status and full guard operation have not been checked.
- evidencePointer: `src/maintenance.ts:167-185`; `S/verification.md:Rollout requirements/Limitations`; fresh `legacy-no-role` boundary result above.
- Smallest resolution: the root must establish the actual supported ownership path and complete positive state evidence before any conditional cutover. Active worker/child/wake or unknown inventory means HOLD. Nightly restoration is permitted only after the complete guard is operational, not merely present on disk. This is not a recommendation for permanent nightly disablement.

### Existing supported same-parent path, narrowly stated

Installed 5.0.1 exposes session-scoped public `check_reload_veto` and `reload` (`@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js:983-988`). The sibling proof demonstrates changing the **already-loaded gateway-owned `model-control.ts` module at the same path** into the reviewed wrapper, then public non-forced reload while preserving the legacy bridge, native host, and original gateway connection. Raw authority and private effect are cited above.

This is a supported way to add continuity readiness in place under the proof's prerequisites. The OP2 follow-up below additionally supports replacing the gateway process first, reattaching the same paused/quiescent parent, then reloading that same wrapper path. **Neither hot-reload variant establishes bridge/native replacement.** The separate cold-bootstrap experiment below provides that narrower controlled first-install evidence, not complete live maintenance authority. A false veto alone is insufficient; unknown wake ownership still holds. No such operation was performed against the live parent here.

## Direct code review: programming and remove-ai-slops perspectives

Loaded and applied both installed skills and `programming/references/typescript/README.md`. Their editing/refactoring workflow was not executed: the task permits only this report, no fixes or children.

| Check | Direct finding |
| --- | --- |
| Excessive/useless tests | New coverage targets distinct ownership, wire, native-surface, and checker-transaction failures. No new test solely pins prose or a requested deletion. |
| Deletion-only/removal-verification tests | None in the changed tests. No source-text grep asserts that a removed API/string is absent. |
| Tautological/implementation-mirroring tests | No blocker found. Checker operation-order assertions concern the safety transaction, not private implementation calls; actual checker code is copied and executed. Fake passing suites intentionally isolate guard behavior and are not represented as native compatibility proof. |
| Mock fidelity / false confidence | Real bridge/HTTP/native tests complement wire fakes. Caveat: manual output `freshPostReleaseInputs:1`, `requesterConnectionId:true`, and `restartGeneration:true` at proof `:428-433` are literals, not individually derived counters/comparisons. Actual generation/refusal/input-count behavior is asserted by the fresh maintenance contract; actual generic question tool-result count is derived at proof `:411-421`. Do not treat each printed boolean as a separate independent assertion. |
| Unnecessary extraction/parsing/normalization | No scope-drifting framework or work API was introduced. Lease/registry parsing protects disk/HTTP/native boundaries; the fence/controller seams have actual separate callers/tests. Legacy role allowance is narrow and does not patch native/vendor code. |
| Comments / complexity / duplication | The port drops some useful WHY comments from `fb395f8`, including release-loss ordering and memory-first hold persistence. This increases maintenance burden but is not a failed requested behavior. Small duplicated record guards are not a reason for an unrequested abstraction. |
| Module size / type discipline | Skill size warnings are real: bridge 498 pure LOC, checker 306, Hub 1086, main 491, maintenance 283; large new tests also exceed 250. Existing assertions and broad error-boundary patterns remain, including the inherited Bun WebSocket type escape. These are recorded maintenance notes, not architecture-taste blockers under this gate's stated approval rule. Compiler is green. |
| Async determinism / cleanup | Added tests use bounded event/state waits; checker soak is intercepted by the fixture, not slept through. No new fixed-sleep success condition was found. Inherited `test/unit/hub.test.ts:460` uses a zero-delay timer for cancellation coverage, and inherited Hub tests pin prose; these are pre-existing discipline findings, not quietly fixed or counted as new guard proof. Manual cleanup has swallowed catches at `:77,443`; final independent cleanup scan was empty. |
| Boundary failures / uncertain holds | Parsed malformed replies, generation mismatch, active ownership, failed restart, and lost release preserve safety. Fresh negative boundary checks are recorded above. No maintenance timeout unlock or automatic parent/Goal migration was found. |

No separate current-bundle code-review report or notepad path was supplied. `verification.md` reports a no-excuse audit but does not explicitly cover the full overfit/slop checklist. **This section is the direct single-reviewer code-review report and explicitly supplies that coverage; an executor checklist or broader-feature approval was not treated as its substitute.** Missing separate reports are an evidence provenance note, not an invented source success criterion.

## Checked artifact paths

Relative paths below are within the reviewed maintenance worktree unless prefixed with `S`.

- All 16 source/test/fixture paths in `parent-handoff.json:sourceHashes`, and the complete tracked diff against `e71abd3`; added files read directly.
- `.omo/evidence/session-continuity/maintenance-rollout/parent-handoff.json`
- `.omo/evidence/session-continuity/maintenance-rollout/provenance.md`
- `.omo/evidence/session-continuity/maintenance-rollout/verification.md`
- `.omo/evidence/session-continuity/maintenance-rollout/manual-installed-5.0.1-proof.ts`
- `.omo/evidence/session-continuity/maintenance-rollout/manual-result.json`
- `.omo/evidence/session-continuity/maintenance-rollout/{gateway,bridge,checker}.build.js` (hash/byte comparison to fresh builds)
- `package.json`, `tsconfig.json`, existing `src/store.ts` settings infrastructure, `test/unit/hub.test.ts`, `test/contract/{harness,continuity-ownership.contract.test,session-continuity.contract.test,senpi-rpc.contract.test,omo-plugin.contract.test}.ts`, `test/fixtures/owned-processes.py`
- Git source objects named by provenance: `440db74`, `10236fa`, `fb395f8`, `99fa5e8`; recorded original object hashes reproduced, wrapper files identical, adaptations diffed.
- `S/verification.md`
- `S/gateway-surface/{hot-reload-manual-qa.md,gateway-hot-reload-proof.ts,gateway-hot-reload-result.json,gateway-hot-reload-transcript.jsonl,gateway-owner-native.jsonl,gateway-http-api-model.txt,gateway-hot-reload-process.log,post-run-verification.txt}`
- `S/gateway-surface/gateway-hot-reload-model.ts` (hash verification)
- Sibling `test/contract/continuity-ownership.contract.test.ts:139-169` (reused resident-child veto implementation)
- Installed native RPC `connection-handler.js`, `session-command-router.js`, `rpc-mode.js` relevant authority/registry definitions; installed skill files named above.

## OP2 bounded follow-up: gateway reconnect on preserved legacy bridge/native

### Recommendation and exact scope

**APPROVE the isolated OP2 delta, high confidence.** It establishes a supported minimal path: replace only the idle-policy gateway process/connection, reattach through its real `/api/model` route, recheck the same parent and exclusive attachment, and use public non-forced reload at the already-loaded wrapper path. The legacy bridge and native process remain running. This does not install the new retained transport, maintenance bridge, checker transaction, or full bundle, and does not restore nightly authority.

This OP2 addendum supersedes the original OP2 experimental-gap finding. It did not itself close OP1; the later cold-bootstrap addendum below does so for the controlled experiment. The live-inventory part of OP3 remains. Actual production verification remains NOT DONE. Existing conditional user authorization is not enlarged.

### Artifacts inspected and observations reproduced from raw data

`R` = `S/gateway-surface/gateway-reconnect/`. I read the complete new `S/gateway-surface/gateway-reconnect-proof.ts`, its delta against the original runner, `reconnect-investigation.md`, and all five files in `R`. I did not rerun either runner or overwrite sibling artifacts.

- Runner SHA-256 `e79d3005812d1026293cb32d3b653cece82414b4c336e195fa70269fd5bcbf60` matches the result. Original runner still matches its earlier `403fbdad...` hash. Both final wrapper hashes match the original proof and frozen maintenance bundle. Provider hash also matches.
- The actually exercised gateway is sibling `src/main.ts`, hash `5d34690aa175800d172c4d140f0f722cd3c6757655055349b81fb122392110d4`, verified against the result. Inspection of that entrypoint (`:67-76`) shows the legacy OmoClient flow, not the new requester/fence handshake. Both gateway processes use that same entrypoint. The experiment proves a real process/connection transition; it does not itself swap different gateway source versions during the run.
- `R/gateway-hot-reload-transcript.jsonl:68` records old gateway PID **1722** exiting 0; process log records `gateway-replaced` startup; `:124` records replacement gateway PID **1772**. Bridge PID **1715** is stopped only during final cleanup (`:125`). Runner `:515-527` performs the actual stop/start and successful `/api/model` reopen, not merely browser reconnection.
- `R/gateway-owner-native.jsonl:312` is an acknowledged `open_session` with `attached:true`. Registry/state/veto follow at `:315-317`. I parsed and compared the complete raw state and inventories recorded at transcript `:67,75,76`: **exactly equal before replacement, after replacement, and after reload**. Registry contains one open interactive gateway parent, one attachment, no workers, and legacy `zgw_conv` without role. Questions and steering/follow-up/ordered queues are empty; stream, compaction, bash are false; retries and pending count are zero. Both pre-replacement and pre-reload public veto are false; reload is accepted (`native :344`).
- Native identity: PID **1716**, durable UUID **01a0f489-bcad-798e-af55-28e2563b41c9**, path `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-gateway-reconnect-hZLS9F/gateway-home/omo-agent/sessions/zgw-main.jsonl`. UUID/path/model/high thinking/automatic compaction are independently visible in the equal raw snapshots. PID preservation and exact paused Goal-file preservation are checked by runner `:495-510,550-568` and its successful result; separate PID snapshots and before/after Goal files are not archived.
- I compared native history responses `:307` and `:346`: **36-entry prefix exactly preserved**, after history length 38. Latest todo data is exactly equal across the transition/reload. Post-reload readiness is `unknown/unfinished_goal`, not an unsafe ready claim.
- Runner `:633-637` checks the same Goal **5f2e22d9-3e83-4ea5-92cb-9bb3d22932c6** completes after gateway `/goal resume` and one continuation. Raw final history `:638` independently yields input counts setup=1, continuation=1, privateWrite=1; tool counts todo=2, create_goal=1, update_goal=1, write=1; final todo completed.
- Transcript `:113-116` records new permission **amuophf3mx**, one explicit `input.action` Allow once, user resolution, and successful native write. Native `:615` records the real successful write result and patch containing `gateway-private-ui-effect-once`. Runner additionally reads and compares the exact file bytes. This directly distinguishes regained fresh private authority from mere successful reattachment/query access.
- Cleanup transcript `:127` and process log record code 0, `remaining:[]`, and `rootRemoved:true`. I independently checked the exact fixture root is absent. This follow-up reviewer created no runtime fixtures or processes.
- Parent reports strict compiler and execution handle `mon_PPT6Y5XJ9T0WYR3W/bash177` exit 0. That handle/compiler output is not a file among these five artifacts and was not rerun. The archived process log independently records scenario PASS and cleanup success; raw behavior was independently inspected as above. No fresh test/compile run is claimed for this bounded follow-up.

Read-only artifact digests:

| Artifact under R | SHA-256 |
| --- | --- |
| gateway-hot-reload-result.json | `128621769eec62367e95a1253b16954ab2befe7c673fb19367609a731cfda4fc` |
| gateway-hot-reload-transcript.jsonl | `26a0ad201aca57996955daa47db8a92f98c230ee0dc7accd4ee9d97c30441d19` |
| gateway-owner-native.jsonl | `510a4d7e90c467a47b25421968f78da79032f8572966ec7330686a19eec5e82f` |
| gateway-hot-reload-process.log | `295a419b8db670b1134694fec8430a0b64f8430fa9356804763696ff331a0398` |
| gateway-http-api-model.txt | `6dfd02fd5c5c14bcfab6182eb9ca419b65980b0625fe02895ec3d1757410c87f` |

### Supported-path prerequisites and remaining real-production checks

1. Match the minimal gateway/idle-policy artifact and exact wrapper files to the reviewed versions. Keep the current legacy bridge/native launch, socket, pin, canonical session path, native PID/UUID, and persisted gateway conversation/store. Do not substitute maintenance `src/main.ts` or a new bridge merely because the full source bundle passed its separate gate.
2. Establish actual production quiescence before gateway replacement and again immediately before reload: no stream/compaction/bash/retry, queues, in-flight admissions, unresolved private requests, active workers/children/tools/wakes, or unknown inventory. Paused unfinished Goal/todo are preserved work, not permission for parent retirement. Use supported Goal pause only if required and authorized; no force-clear or store edits. A false public veto is necessary but not sufficient. The experiment's known fixture ownership is not a complete production wake catalog.
3. Keep input/admission quiescent throughout this narrow operation without assuming the not-yet-installed maintenance fence exists. Replace only the gateway process. Reattach through the actual gateway route; require the same live parent and one owning attachment, with no observer attachment stealing authority. Inspect stored model policy too: this fixture had no conflicting saved gateway model selection, whereas the real `/api/model` path can apply saved session settings when opening.
4. Use only the already-loaded canonical gateway wrapper path and supported public non-forced reload after positive checks. This idle-case proof establishes **fresh private UI after replacement plus reload**; it does not show preservation of a pending private request, nor fresh private behavior between reconnect and reload. Any pending/uncertain authority means HOLD, not a broader interpretation of this result.
5. Compare real pre/post PID, durable UUID/path, Goal/todo, model/thinking/automatic compaction, ownership and complete history prefix before normal admission resumes. Require readiness to continue protecting unfinished work. Resume the same Goal only through its supported interface; confirm one intended continuation and fresh explicitly answered private behavior without automatic replay.
6. Do not invoke full bridge/native restart or install new transport/fence under the OP2 approval alone. The separate controlled OP1 path has its own prerequisites below. Legacy absent-role maintenance acquisition remains held for wrapper-only reload. Nightly restoration still requires the complete operational guard; the minimal idle-policy path does not establish it. No inbox/candidate deployment is included.

None of these real-production observations was performed in this review. The live parent/Goal from the original brief were not queried, modified, paused, resumed, reloaded, or restarted by this reviewer.

### Direct programming / overfit-slop delta check

Applied the previously loaded programming and remove-ai-slops criteria directly to the runner delta and its evidence. The new scenario fills the concrete gateway-process replacement gap rather than asserting a removed feature or pinning prose. It uses the real entrypoint, legacy bridge and installed native runtime; deterministic provider only supplies model behavior. Native history and filesystem write checks prevent a copied-card or HTTP-only false positive. There is no new production extraction, parser, normalization, dependency, or scheduler.

New waits subscribe before the action or consume buffered exact events with bounded failure timeouts; no fixed sleep/polling success condition was added. The new private-signal handler preserves failure by rethrowing at `:620-621`, rather than swallowing it. Existing large-runner duplication/type assertions and the runner-enforced-but-not-separately-archived PID/Goal snapshots remain maintenance/evidence notes, not blockers for this specific experimental criterion. This report's direct delta review is not replaced by the investigation hypotheses or the PASS summary.

## OP1 bounded follow-up: controlled cold bootstrap of the SAME durable parent

### Recommendation and distinction

**APPROVE the isolated controlled cold-bootstrap delta, high confidence.** It closes the concrete experiment gap: installed OMO 5.0.1 can persist and reopen this quiescent paused parent under the exact approved main-only bridge/gateway, preserving its durable identity and work, then execute one continuation and one newly answered private write.

This is **not** cross-parent Goal/todo migration, an uninterrupted native host/requester handoff, or automatic retirement/restart eligibility for unfinished Goals. Old native PID **13814** is stopped; new PID **13876** loads the SAME durable UUID **01a0f4b3-789c-719c-b337-fae92ffc65f6** and canonical path. The post-start readiness result is still **unknown / unfinished_goal**. No scheduler, native/candidate version change, inbox rollout, or memo work is included. The user's instruction not to resume memo work remains unchanged.

### Source/provenance and actual transition

`C` = `S/gateway-surface/gateway-cold-bootstrap/`. Inspected the complete `S/gateway-surface/gateway-cold-bootstrap-proof.ts`, its diff from the previously reviewed reconnect runner, `cold-bootstrap-investigation.md`, deterministic provider source, and all five artifacts in `C`. No runner was rerun and no sibling artifact was written.

- Runner SHA-256 **54a946669e71e1c0770f869279bbd763771824dc124070670e49247d007859f6** matches the result. The actual replacement bridge bundle hashes to **f2037e9e83e32d46920c85c965f37a212d8f16cdf66336f26567887559d14688**, exactly the bundle rebuilt and accepted in the initial gate. Replacement gateway `src/main.ts` hashes to **8fbf54a49293df2830869b4b366ca63356b68feb4d2bddbf143ca36998c71775** at observed maintenance HEAD **60451b41063d5665320b1b1d12da5e6ced13b2b5**. All 17 frozen source/proof hashes still match the handoff. Legacy gateway, final wrappers, and deterministic provider also match their recorded hashes.
- Unlike OP2, the new runner actually changes from the legacy launch to the approved bridge bundle and new main-only gateway (`:524-535`). It copies only executable/wrapper files at the transition; it does not copy, synthesize, edit, or restore the session JSONL, Goal store, todo, or gateway database. The same existing fixture directories remain in place. Goal/todo creation and completion occur through real native tools selected by the deterministic model, not through fixture store writes.
- Runner `:479-514` reads quiescent state/inventory, paused Goal and in-progress todo, then false public veto before shutdown. `C/gateway-hot-reload-transcript.jsonl:67` archives this authority; it includes empty pending questions and steering/follow-up/ordered queues, no stream/compaction/bash/retry, one attachment and no worker rows. This known fixture inventory is not a complete proof of arbitrary production wake ownership.
- Runner `:517-535` awaits old gateway/bridge termination, checks old native PID absence, identifies exactly one new bridge child, then starts the approved gateway. Transcript `:68,70` records old gateway PID **13818** and bridge **13813** exits; process log records both launches on the same installed 5.0.1 executable. Transcript `:81` records old/new native PIDs. Old-PID absence is enforced by the runner's `ps` check at `:521-523`; its individual command result is not separately archived.
- Runner `:543-550` reopens via the actual gateway `/api/model`, then discovers the current routing handle by canonical path from the new native registry. The handle string happens to be **rpc-1** in both epochs: this is a newly discovered process-local handle, not proof that handle strings must differ or survive restart.

### Independent raw-artifact reconstruction

- Parsed `C/gateway-hot-reload-transcript.jsonl:67,80,82`: pre-stop, replacement, and post-bootstrap protected state are equal for durable UUID/path, model, high thinking, automatic compaction, questions, all three queues, streaming/compaction/bash, pending-message count and retry. The old registry has `context:{zgw_conv:"main"}`; new registry has `context:{zgw_conv:"main",zgw_role:"main"}` through normal native reopen. Both contain one open interactive parent with one attachment and no workers.
- Compared the actual legacy native `get_entries` response at `C/gateway-owner-native.jsonl:307` with the final actual `get_entries` archived at transcript **:129**: the **36-entry prefix is byte-structure-equivalent as parsed JSON**, with 57 final entries. The original in-progress todo payload survives in that exact prefix; the final native todo is completed. The runner additionally compares exact latest todo and exact paused Goal JSON immediately after reopen, before continuation (`:568-584`). Those immediate post-reopen entry/Goal snapshots are not separately archived; raw final-prefix preservation is independently reproducible.
- The same paused Goal ID **fbd95045-694d-4392-9868-b0bdd3c53c6e** is checked against the reopened Goal file, then checked complete at runner `:645-660`. Raw native tool results in transcript `:129` independently show Goal creation and completion for the same durable thread; the Goal UUID and exact file equality rely on the runner comparison/result because the tool-result schema omits that UUID.
- Independently counted final native history at transcript `:129`: **setup=1, continuation=1, privateWrite=1**, and tool calls **todo=2, create_goal=1, update_goal=1, write=1**. The native `update_goal` result is successful and complete. This is actual native history, not a counter printed by the fixture.
- Transcript `:119-122` shows fresh permission **amuor3yqex**, explicit browser `input.action` Allow once, a user resolution, and successful tool completion. Transcript `:129` contains the matching successful native write result with the exact patch `gateway-private-ui-effect-once`; runner `:652-660` also reads and compares the file bytes. This proves usable new requester authority after cold reopen, not survival of an old pending private request.
- Transcript `:82` records `zgw.continuity_readiness` returning **unknown/unfinished_goal** for the same durable UUID/path. The new main role therefore does not incorrectly convert preserved unfinished work into an idle maintenance target.
- Cleanup transcript `:134` and process log show code 0, `remaining:[]`, root removed. I independently checked `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-gateway-cold-bootstrap-2wK6d6` is absent. No runtime fixture or production process was started by this bounded review.

The legacy `gateway-owner-native.jsonl` trace ends with the old bridge; it is not represented as a new-bridge trace. Post-bootstrap raw authority and final native entries come from the transcript's actual observer RPC results. Parent reports strict compiler/run handle `mon_E558YVJYC7BNYDAF/bash214` exit 0; the handle and compiler stdout are not files in this artifact set. Archived process log records PASS and cleanup success. No fresh compiler/test/runtime run is claimed by this follow-up reviewer.

### Remaining live prechecks, backup and verification requirements

1. **Controlled operation only.** Establish positive ownership and quiescence of the actual native host and every parent/worker/child/tool/wake it owns, including unresolved private authority and all input queues. A paused Goal alone and `check_reload_veto:false` alone are insufficient. Any active/unknown inventory, pending approval, uncertain admission, or unaccounted process means HOLD. Keep external admissions quiescent for the complete stop/start/reopen interval; the new fence does not protect the old host.
2. **Preserve and back up authoritative state before stopping anything.** Record canonical native PID/host/socket, durable UUID/path, exact paused Goal/todo, model/thinking/automatic compaction, full history prefix and gateway ownership/store mappings. Require a consistent backup of the session plus its native extension/Goal state and gateway database, and a defined recovery disposition. Do not synthesize a replacement Goal/todo, force-clear leases, or open a new parent on mismatch. This fixture proves native persistence, not a backup restore or rollback procedure.
3. **Match the actual deployment surface.** Confirm approved bridge/gateway/wrapper hashes, single-wrapper layout, native 5.0.1 executable/pin, canonical directories and saved model policy. Preserve configuration/auth/model defaults. Identify the actual gateway/bridge process boundary so stopping it does not unintentionally stop unrelated owners. Test evidence uses isolated Bun processes, not the production supervisor/container/restart script; do not infer supervisor behavior from it.
4. **Positive exit and canonical reopen.** Stop only the scoped, positively quiescent owned processes; positively verify the old native host exited before starting a uniquely identified replacement. Reopen the original canonical session through the real gateway, rediscover the routing handle in the new epoch, and verify the SAME durable UUID/path. Do not require the routing-handle text to change and do not confuse new PID with new durable parent.
5. **Verify before resume/admission.** Compare exact Goal/todo, history prefix, model/high thinking/automatic compaction, one gateway attachment, native context and readiness. Preserve `unfinished_goal`/unknown protection where appropriate. The fixture's explicit resume, continuation and write prove behavior; they are not permission to automatically resume any real work, and specifically not memo work. Any live continuation/private-effect check must be explicitly intended within the continuity-only authorization and must occur once, without replay.
6. **Keep the normal maintenance policy intact.** This manually controlled first installation is not authorization to bypass the new guard for unfinished Goals later. The cold-bootstrap runner never acquires/releases a maintenance lease or executes the checker after installation; those behaviors retain their separately reviewed evidence, and their actual live operation remains unverified. Nightly restoration still requires the complete guard to be operational and fail closed. No native version/pin change, candidate/inbox deployment, or automatic parent migration follows from this PASS.

These requirements remain production checks, not newly invented failures of the successful isolated experiment. No production preflight, backup, stop/start, state comparison, or operational guard verification was performed by this reviewer. The original32/beta.2 status is user-supplied context and is not reviewed or used as continuity evidence.

### Direct programming / remove-ai-slops delta review

The added experiment addresses the concrete first-install gap with the actual approved entrypoints and native persistence. It is not deletion-only coverage, a requested-removal assertion, or an implementation-text/prose pin. The same input-owned baseline is compared after a real process replacement; actual native final history and a filesystem effect prevent a tautological PASS. Inspection found no production extraction, normalization, state-restoration helper, native patch, or new scheduler. No fixed sleep/polling success condition was introduced; the old/new process lifecycle is awaited and new native ownership is checked.

Notes, not failed scoped criteria: the copied runner remains large and retains misleading hot-reload labels in some errors; several PID/Goal comparisons are source-enforced rather than independently archived snapshots. `ps` old-PID absence is inferred from empty stdout without preserving exit/stderr, so live verification must distinguish absence from command failure. As with OP2, complete production wake ownership is not provided by a generic idle snapshot. This section explicitly records the direct skill/overfit check rather than treating the hypothesis journal or result booleans as its substitute.

### Checked cold-bootstrap artifact digests

| Artifact under C | SHA-256 |
| --- | --- |
| gateway-hot-reload-result.json | `7c59a95665d130979df9cefbfaa585b5f10be1024cbe6c65ec3d6e9b8b4a6704` |
| gateway-hot-reload-transcript.jsonl | `16d28078aeff586ccfb46b1eda13b9243467890c2b25efc9903b90c02b0be75a` |
| gateway-owner-native.jsonl | `37c684c78e658609f62184dd34dec90c50367c90fa4d0cd5ec8249e7fcfc9fbe` |
| gateway-hot-reload-process.log | `27e5a2e3f844d608cc12e53e2d67617022f565ce0b4082bdc4fe5edd59f6e687` |
| gateway-http-api-model.txt | `3604413f19051446a1a8635ee270dc2221991bb46420354ecc7f2ab45eedd536` |

## Final disposition

**Source acceptance: APPROVE. OP2 minimal reconnect/reload experiment: APPROVE. OP1 controlled quiescent cold-bootstrap experiment on the SAME durable parent: APPROVE. Actual live cutover: HOLD pending prechecks, backup and state verification; production verification remains NOT DONE.** OP1's isolated feasibility gap is closed, not the live-inventory/guard requirements in OP3. Unfinished Goals remain ineligible for automatic maintenance restart, and no memo work, inbox/candidate deployment, or automatic parent migration is authorized.

Only this report was written as a repository artifact. Isolated runtime fixtures were cleaned; evidence was preserved; frozen source hashes were unchanged at the final audit.

Final scope note: the last worktree status also showed an uncommitted `start.sh` modification, outside the 17 frozen hashes and this bounded OP1 review. It was not authored, inspected, or approved by this reviewer. Source acceptance remains tied to `60451b4` / the frozen manifest, not that additional operational-script delta.
