# Maintenance-only continuity gate review

- recommendation: **APPROVE - frozen source bundle only**
- confidence: **High for source acceptance and freshly exercised maintenance behavior. No positive confidence claim for first production installation.**
- liveCutover: **HOLD / NOT APPROVED by this report**
- blockers: `[]` for source acceptance. Operational blockers are listed separately below.
- reviewer: `st_01a0f47c` (`omo-native-gate-reviewer`), one reviewer, no children
- worktree: `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`
- branch: `fix/session-continuity-maintenance`
- HEAD/base: `e71abd39a82d814ac1c1ce41bca11d762cf12afe`
- date: 2026-09-30

## originalIntent

Gateway-only continuity: active or uncertain work retains the SAME durable parent; native automatic compaction owns context management; failed compaction cannot trigger parent replacement. Only positively idle parents may retire. Automatic cross-parent Goal/todo migration is removed, and the follow-up denominator remains two, not three.

This gate concerns the main-only operational backport: retained authenticated requester transport, gateway/bridge/checker maintenance fencing, and the single gateway-owned reload wrapper. It does not concern WorkRouter, DecisionStore, confirmation inbox/UI, a new scheduler/executor, a candidate native runtime, or deployment of the earlier full-feature branch.

## desiredOutcome

Accept or reject the frozen source on reproduced evidence, while preserving the live production parent and Goal. The user's scoped rollout authorization is conditional on verification and state preservation; it is not permission to infer first-install safety from tests of an already-upgraded bridge. This review performs no production cutover.

## userOutcomeReview

The inspected source satisfies the maintenance-only source scope. The new guard refuses admission before mutation, checks native ownership positively, binds restart/release to a bridge epoch and native generation, and preserves uncertainty rather than unlocking on elapsed time. Fresh installed-5.0.1 execution retained a seeded durable UUID/path across an isolated fenced native-child restart and recovered a generic question across a gateway restart with one native question result.

**That is not proof that the existing legacy production bridge or its gateway connection can be replaced safely.** The new transport/fence exists only after the new bridge is running. It cannot retroactively retain the old bridge's Unix requester or protect the old process from its shutdown path. The legacy hot-reload proof preserves the existing gateway connection; it does not replace that connection and then prove its original private requester authority survived.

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
| C10 First-install/live state preservation | **NOT ESTABLISHED; operational HOLD, not a source-acceptance claim.** See the operational blockers and supported-path limits below. |

### Important conservative behavior

The wrapper's legacy absent-role allowance does **not** rewrite native registry context. The maintenance registry checker still requires explicit `zgw_role === "main"` (`src/maintenance.ts:167-173`). A read-only boundary probe reproduced `native_owner_unverified` for a legacy no-role row. Therefore adding readiness by supported reload is not by itself proof that the complete maintenance acquisition can operate on that legacy parent. Do not force-clear, mutate its context, or replace it to make the check green.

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

### OP1 - C10: old running bridge is not protected by the new fence

- Observation: no supplied or reproduced artifact proves installing the new bridge around the currently live legacy native parent without killing/replacing that parent or severing its original private requester. Starting the new bridge spawns native (`host/omo-bridge/bridge.ts:34-80`); its shutdown kills native (`:518-527`). New retained maps/fence begin at `:111-127`, after startup.
- evidencePointer: `host/omo-bridge/bridge.ts:34-80,111-127,518-527`; `S/gateway-surface/gateway-hot-reload-proof.ts:509-545`; `parent-handoff.json:noProductionReload/noDeployment`.
- Smallest resolution: retain the existing production processes/connections until an existing supported state-preserving installation path is demonstrated for that actual launch/ownership configuration. This report does not prescribe forced restart, forced reload, manual Goal/todo edits, or lease clearing.

### OP2 - C10: legacy gateway-connection replacement is not proven

- Observation: fresh gateway-restart proof uses the **new retained bridge**. Reused hot-reload proof keeps the **old gateway connection**. Neither proves replacing the legacy gateway connection while preserving its original private requester and pending authority.
- evidencePointer: maintenance manual proof `:347-421`; `S/gateway-surface/gateway-hot-reload-proof.ts:509-606`; `src/main.ts:68-94`.
- Smallest resolution: evidence must distinguish native parent identity from requester identity and show a fresh private request/explicit answer/one native effect after the proposed legacy-connection transition, without importing candidate/inbox behavior. Until then, do not infer safety from generic question history or from a false public reload veto.

### OP3 - C10: complete live inventory and operational guard remain unverified

- Observation: no production parent/child/worker/wake inventory, complete queue/private-authority inventory, current canonical extension path, or live before/after preservation snapshot was gathered by this reviewer. Legacy absent role still fails maintenance ownership checking even after wrapper readiness becomes available.
- evidencePointer: `src/maintenance.ts:167-185`; `S/verification.md:Rollout requirements/Limitations`; fresh `legacy-no-role` boundary result above.
- Smallest resolution: the root must establish the actual supported ownership path and complete positive state evidence before any conditional cutover. Active worker/child/wake or unknown inventory means HOLD. Nightly restoration is permitted only after the complete guard is operational, not merely present on disk. This is not a recommendation for permanent nightly disablement.

### Existing supported same-parent path, narrowly stated

Installed 5.0.1 exposes session-scoped public `check_reload_veto` and `reload` (`@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js:983-988`). The sibling proof demonstrates changing the **already-loaded gateway-owned `model-control.ts` module at the same path** into the reviewed wrapper, then public non-forced reload while preserving the legacy bridge, native host, and original gateway connection. Raw authority and private effect are cited above.

This is a supported way to add continuity readiness in place under the proof's prerequisites. **It is not a supported bridge replacement/handoff established by these artifacts, and not complete maintenance installation authority.** A false veto alone is insufficient; unknown wake ownership still holds. No such operation was performed against the live parent here.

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

## Final disposition

**Source acceptance: APPROVE. First production installation/cutover: HOLD, unproved. Actual production verification: NOT DONE.** No source fix is required by a demonstrated in-scope failure. The operational evidence gaps must not be converted into an assumed safe restart/reload or into permission for live inbox/candidate deployment.

Only this report was written as a repository artifact. Isolated runtime fixtures were cleaned; evidence was preserved; frozen source hashes were unchanged at the final audit.
