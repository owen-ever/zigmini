# Independent B1/B2 delta gate review

- recommendation: **APPROVE - LOCAL corrected inputs only**
- confidence: **High** for closing B1/C5 and B2/C6 at the reviewed commit; actual launchd/native QA was audited, not repeated.
- blockers: `[]`
- reviewer: `omo-native-gate-reviewer`, task `st_01a0f62e`; fresh independent delta review, no children.
- reviewed commit: `c0064462613494db18204ff036d3362adf7dcb73` (detached, clean before and after verification).
- production disposition: **NOT DEPLOYED. Live operation remains HOLD pending a fresh applicable plan and a proven independent recovery channel.**
- report artifact: `/Users/janos/.omo/evidence/cfdf3ef3-gate-delta-review.md`; no previous report overwritten.
- SDK status consultation: `ULW_LOOP_PLAN_MISSING`; `currentAttemptDir` was undefined. No plan was created or modified. Used the task's explicitly required report path.

## Scope and path aliases

- `R`: `/Users/janos/Developer/zigmini-gateway-wt/continuity-cutover-gate-delta-20261001` (locked review worktree; cleanup belongs to parent).
- `M`: `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance` (read-only evidence tree).
- `A`: `.omo/evidence/session-continuity/maintenance-rollout`.
- `H`: `test/runtime/continuity-cutover`.
- `Q`: `M/A/reusable-node-gate-delta`.
- `O`: `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai`.

Reviewed only the initial gate's two blockers, their caller/runtime interactions, and evidence applicability. The prior full gate was not repeated. Criterion identifiers below retain the initial report's meanings: C5 runtime parity/only verified changes reach production; C6 reusable execution with bounded stop and cleanup; C8 meaningful QA and separation from deployment. Other initial-gate findings are historical context, not freshly re-certified wholesale.

## originalIntent

Verified gateway-only, work-aware continuity that keeps CURRENT parent `01a0f554-3f54-7e0d-a5b6-6acbad6ce47d` and Goal `cfdf3ef3-163f-4b80-ac40-81615089e8cf`, the original todo/history/model/high thinking/automatic compaction, and no cross-parent rebinding, replay, vendor edit, forced drain, or blind rollback. The user requires reusable isolated tests and only verified changes to reach production after the failed cutover.

The supplied ledger remains **32/32 + 1/2**. This review changes neither that ledger nor live completion status.

## desiredOutcome

A decision on whether the local corrections resolve the two concrete reasons the prior frozen inputs were rejected, with applicable isolated evidence. Local approval is not approval of an old live-plan digest, establishment of recovery independence, or a claim that production was changed.

## userOutcomeReview

The corrected controller selects the verified Node executable rather than relying on the old Homebrew-first PATH, and carries that selection into immediate and future launches. The reusable helper now owns its filesystem watchers through timeout/cancellation and joins failed readiness observers. Fresh bounded execution reproduced the named failure-path cleanup behavior without forced successful exit.

No remaining failure of the scoped local criteria was found. The final actual matrix remains applicable to the corrected local inputs within the evidence limits recorded below. Approval therefore closes the **local B1/B2 gate**, not live rollout. The fresh live plan and independent recovery terminal remain explicitly open operational gates; they are not recast as local-code defects.

## B1 disposition - RESOLVED

- violatedCriterion in initial rejection: **C5**, also affecting C8 applicability.
- current disposition: **PASS locally**.
- evidencePointer: `R/A/cutover.ts:21-37,81-85,284-297,325-335,341-365,393-424,618-629,700-737,763-765`; `R/A/cutover.test.ts:240-258`; `R/H/fixture_config.test.ts:47-59`; `M/A/runtime-selection-verification.json`.

Direct findings:

1. `TARGET` binds `/Users/janos/.hermes/node/bin/node`, `v26.9.0`, and bridge Bun `1.4.2`. The controller environment explicitly sets `OMO_RUNTIME=node` and prepends that Node directory. The actual replacement `Bun.spawn` uses that environment.
2. The same environment fields are emitted for both future gateway and checker plists, preserving the supplied PATH suffix. Planning checks Node and Bun version output. `protectedConfig` includes both executable hashes and is compared before teardown, before start, after replacement, and before resume.
3. `nativeChild` requires the sole direct child, expected Unix socket, and the expected executable from `lsof -d txt`; the replacement is checked before the `preserved` journal stage. These are real external-process checks, not package-version assertions alone.
4. The fixture regression compares its independently loaded default manifest with the controller and actually runs `/usr/bin/env node` to inspect executable/version. The checker regression asserts machine-consumed service environment values, not prose or removed source text. Both passed in this review.
5. I separately executed the actual Node resolver under six environment combinations: immediate, generated future gateway, and generated future checker, each before and after the bridge's package-bin PATH prefixing. Every result was:

```json
{"executable":"/Users/janos/.hermes/node/bin/node","version":"v26.9.0","runtime":"node","decision":{"reexec":false}}
```

The decision came from the installed `O/bin/lib/bun-runtime.js:183-191`, not a mock. `O/bin/lib/launcher.js:123-136` preserves `process.execPath` for engine execution. The probe did not launch a native host.

6. Current executable hashes equal the captured readonly plan's binary hashes:
   - Node: `8bebc3d846767864093af8619b1a6dc2ff01dea4f643b8bdb5e8cbd51bf6756d`.
   - Bun: `35d20dd0263e5c950194434b925454fdfa9ba6e4467da960410fa05b08a7a5b5`; fresh `--version` returned `1.4.2`.

The archived B1 RED demonstrates the missing environment fields before correction; the GREEN and readonly plan are inspected historical receipts. That plan records checkout `d88833d` with the corrected controller hash; it is **not a current execution approval** after commits or changing live state. I did not run live `plan`, `check`, or `execute`.

## B2 disposition - RESOLVED

- violatedCriterion in initial rejection: **C6**.
- current disposition: **PASS for the named timeout and early-failure cleanup paths**.
- evidencePointer: `R/H/actual_events.ts:47-94,96-174,176-234`; `R/H/actual_events.test.ts:7-82`; `R/H/actual_operator_fixture.ts:76-88`; `R/H/actual_failure.ts:54-65,152-155`; `M/A/gate-delta-verification.json:watcherRed`.

Direct findings:

1. `waitForPath` closes its real `FSWatcher` in an owned `finally` after match, error, timeout, or cancellation and removes its abort listener. The timer remains bounded and is cleared by `within`.
2. `startExitWatcher` arms readiness before spawn, observes possible early rejection immediately, cancels readiness on spawn failure and all readiness-race outcomes, and terminates/joins a failed observer before propagating failure. Successful ownership transfers to the returned watcher.
3. Operator bootstrap cancels its receipt waiter in `finally`, including synchronous bootstrap failure. The EADDRINUSE scenario owns its socket waiter and aborts it in `finally` on earlier observer/operator failure. Original scenario failure is not converted into success.
4. `waitForLog` closes every successfully acquired watcher even when a later acquisition throws. `startLogWatcher` joins the process and drains its output on readiness failure.
5. Fresh execution of both checked-in real-Bun-child regressions passed: exact timeout callback with a real filesystem watcher, and actual Python wrong-incarnation refusal before readiness. Both require **natural Bun process exit**, not `process.exit`, unref, a success sleep, or parent termination. The early-failure test also inventories marker-owned observers.
6. I additionally ran one independent real-Bun child against the shipped helpers for match, explicit cancellation, partial log-watcher acquisition error, log timeout, and log-readiness timeout/child join. Only the exact deadline callback was controlled; filesystem watching and the Python subprocess remained real. It exited naturally with code 0 and empty stderr:

```json
{"outcomes":["path-match","path-cancellation","log-partial-acquisition-error","log-timeout","log-ready-timeout-joined"],"naturalExitRequired":true}
```

The parent subscribed to `child.exited` and drained both output streams, with a bounded 4-second failure deadline and kill/join/remove in `finally`. Its root `/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/gate-delta-liveness-rfTXgk` was removed. No failure cleanup kill was needed.

The archived pre-fix RED is specifically `watcher child natural exit timed out after 2000ms`, exit 1; it is not reclassified as passing. This review independently reproduced GREEN, not the old broken implementation.

## Evidence applicability and interactions

### Frozen-source audit

- All **45** `sourceSha256` entries in `M/A/gate-delta-verification.json` match both R and M. Rechecked R after execution: zero mismatches.
- Compared with the initial gate manifest to separate the delta from the full `d88833d..c006446` history. In addition to B1/B2 and documentation, five changed hashes reconstruct exactly by restoring only prior EOF whitespace: `actual_client.ts`, `suite_cleanup.ts`, `suite_types.ts`, `suite_cli.ts`, `actual_process.ts`.
- `suite_report.ts` reconstructs the initial digest by restoring the extra `summary.md` newline plus prior EOF whitespace. It does not change authoritative JSON report data or lifecycle behavior.
- All six current actual-runtime provenance hashes match the referenced launcher, legacy source, approved bridge bundle, and replacement wrappers.
- The final machine report and all copied logs match between M and R. Inspected all **30** `.log` files, including six empty operator logs. The uncommitted old `summary.md` is not needed as authoritative evidence.
- `git diff --check d88833d..c006446` passed. `git diff --exit-code 60451b4 -- src host web Dockerfile compose.yaml deploy.sh package.json bun.lock` was empty. No product/native/vendor edit is introduced by this delta.

### Final actual QA audit (not rerun)

`Q/report.json` reports the real CLI run from `2026-10-01T06:26:41.824Z` to `06:27:20.606Z`, all three selected cases passed, no interruption, and no cleanup errors. `M/A/gate-delta-verification.json:actualSuite` retains exit 0 and the output path. Runtime provenance is Bun 1.4.2 bridge / Node v26.9.0 native / OMO 5.0.1.

| Case | Evidence inspected and relevance |
| --- | --- |
| Retirement | Bridge/native 94509/94511, descendant 94524, native exit before owner retirement, no required SIGKILL. Actual logs show Node native startup and generation drain. No B2 waiter change alters the controller exit barrier. |
| EADDRINUSE recovery | Actual port 51580 conflict and stack in `logs/zgw-actual-launchd-eaddrinuse-lsqakC/replacement.stderr.log`; native orphan 95315/PPID 1, normal orphan drain, same durable recovery UUID `d256d911-b077-449e-b082-f4c131202181`. Reviewed changed `actual_failure.ts` ordering and its new socket cancellation. |
| Same-parent replacement | Durable UUID `8b18cf7b-9de8-4487-b86c-28db0831312b`, replacement bridge/native 95957/95966, original state preservation asserted before continuation. One user input, one reply, one successful native todo effect; those counts and two provider requests unchanged after reconnect. Reviewed `actual_replacement.ts:25-145` and `actual_survival.ts:34-161` assertion paths; the provider does not replace native persistence. Same replacement identities/endpoints survive one-shot operator exit and job removal. |

The logs contain expected Node child-reaper warnings, event-loop stall diagnostics, optional-model warnings, and a scheduled bridge restart message during shutdown. These are not hidden; a scheduled callback is not evidence that a new generation actually survived. Current exact-resource audits below support the cleanup result.

### Fresh cleanup applicability audit

Read-only verification of every recorded final-Q cleanup root and label found:

- Six runtime roots absent; `ownedProcesses(marker)` returned `[]` for each.
- Six exact registered fixture jobs absent: `launchctl print` returned code 113 with `Could not find service`, not an arbitrary failure treated as absence.
- No `continuity-watcher-`, `continuity-config-`, `zgw-cutover-boundary-`, or reviewer `gate-delta-liveness-` roots remained in the test temp directory.
- No actual exit/log-observer Python processes remained in the read-only process audit.

No launchd job was created, removed, or signalled by this review. Parent owns review-worktree cleanup.

## Fresh bounded verification

Commands ran in R; the relevant Bun test command ran **once**:

```text
/opt/homebrew/bin/bun test test/runtime/continuity-cutover/actual_events.test.ts test/runtime/continuity-cutover/fixture_config.test.ts ./.omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts
53 pass, 0 fail, 86 expect() calls, 3 files; exit 0

./node_modules/.bin/tsc -p test/runtime/continuity-cutover/tsconfig.json --noEmit
exit 0

./node_modules/.bin/tsc -p .omo/evidence/session-continuity/maintenance-rollout/cutover.tsconfig.json --noEmit
exit 0
```

In-memory `Bun.build({target:"bun",write:false})` reproduced both final receipts exactly:

| Entry | Bytes | SHA-256 |
| --- | ---: | --- |
| `A/cutover.ts` | 55529 | `26f254f28ef124ac8bef0b20b52e6c76679dae75857aa6e836dc0f9e46f166b1` |
| `H/run.ts` | 90647 | `26748e300827f99a98292acd2ab62ee536ee79ca9e800f9b14bbbab091df79ce` |

LSP diagnostics were attempted for all seven B1/B2 TypeScript source/test files, but `typescript-language-server` was unavailable to the tool. No install was attempted. The two successful direct compilers supply static verification; there is no claimed LSP pass. No repository lint/security script is configured in `package.json`, so no such pass is claimed. The broader 76-test/132-assertion result and Python type/lint evidence are parent/prior-gate receipts, not fresh broad checks by this reviewer. The actual launchd/native suite was deliberately not repeated.

## Direct programming and remove-ai-slops review

Consulted installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and the TypeScript/Python reference READMEs. Applied their review criteria directly to the delta, tests, controller code and relevant callers. Did not invoke editing/refactoring or delegation workflows, which this task forbids.

| Criterion | Direct finding |
| --- | --- |
| Excessive/useless tests | B1 adds one effective runtime-selection test and updates service behavior coverage; B2 adds two narrow real-child failure/liveness tests. Each targets a demonstrated failure. No redundant count-only success argument. |
| Deletion-only / requested-removal tests | None in this delta. Tests do not grep source for removal or assert an obsolete string disappeared. |
| Tautological tests | The manifest/controller check alone would be insufficient, but actual `env node` execution checks independent effective executable/version. B2 requires real event-loop termination and inventories observers; its sentinel alone cannot make a hanging process pass. |
| Implementation-mirroring / overfit | Deadline callback capture expects a single timer and is somewhat coupled to the bounded helper, but isolates only time. It does not fake watcher close or process exit. Prior RED establishes the named failure; real watcher/child behavior can still fail GREEN. No prose pin. |
| Mock fidelity / false confidence | Real Node lookup, real Bun filesystem watching, actual Python wrong-incarnation rejection and natural exits preserve the behavior under test. Actual lifecycle claims rely on parent real-runtime matrix plus source assertions, not the focused fakes. |
| Unnecessary production extraction/parsing/normalization | No new framework, normalization layer, parser, dependency or vendor change. Runtime fields extend existing plan/config boundaries. Watcher ownership is fixed at the shared helper, with cancellation at callers that own concurrent readiness work. |
| Async ownership / determinism | No new fixed sleep or success polling in tests. Watchers are armed before file/process action; cancellation is observed; started failed observers are joined. `allSettled` prevents unhandled cancelled readiness promises while original scenario errors still propagate. |
| Obvious comments / defensive checks | No new comment bloat or redundant trusted-domain validation found. Executable and plan/hash checks guard real external drift. Cleanup/inventory checks are relevant to asynchronous process/job contracts, not assertions that a plain setter worked. |
| Complexity / module size | Maintenance note: measured pure LOC is controller 797, controller tests 299, `actual_events.ts` 258. The helper just exceeds the skill threshold and mixes several observer concerns. Not a failed scoped success criterion; no unauthorized refactor performed. |
| Types / boundary errors | No new type suppression or broad catch-and-success behavior found. Errors from bootstrap/readiness propagate after cleanup. Root config is strict with indexed access checks, but lacks `exactOptionalPropertyTypes` and keeps `skipLibCheck:true`; controller overrides skipLibCheck false. Compiler success is not described as full optional skill-config conformance. |
| Dead code / hidden cost / duplication | Existing unused `waitForLog`/`monitorProcessOutput` exports remain a prior maintenance note. The cancellation pattern is small, and extracting a new abstraction is not needed for this scoped fix. Runtime probes add bounded process calls at real operation boundaries. |
| Scope drift / interactions | B1 does not change parent/Goal or no-replay decisions; B2 does not replace native exit/owner-retirement proof with socket readiness. No new scheduler, migration, rollback, native patch or deployment is introduced. |

### Code-review report coverage

`M/A/review.md` explicitly names programming/remove-ai-slops and the required useless/deletion-only/tautological/implementation-mirroring/parsing/async/scope checks, but concerns older product/OP1/OP2 work, not this delta. `M/A/gate-review-initial-reject.md` also explicitly covers those perspectives for the immediately preceding frozen overlay and identifies B1/B2. Neither report is treated as approval of the corrections. This section supplies the current independent direct delta code review and explicitly covers the same criteria. No separate delta code-review report or notepad path was supplied; that is a provenance note, not an invented blocker.

## Exact evidence gaps and operational limits

1. No fresh live plan, live controller operation, production preservation/resume, Docker replacement, or current-parent continuation was performed. Those are intentionally outside this local delta gate.
2. Independent recovery is **not established**. `M/A/gate-delta-verification.json:externalRecovery` records `independentRecoveryConfirmed:false` and tool-kernel ancestry 42595 -> native40959 -> bridge36602. I did not query or mutate that live ancestry. Do not treat the current tools as an independent recovery terminal after native drain.
3. Complete raw before/after Goal files, native history, executable lsof output, loaded operator plist output, and observer ready/result JSON are not retained in Q; `actual_cleanup.ts` preserves logs, not all snapshots. Several PASS booleans are emitted after source assertions rather than being separately reconstructible raw receipts. Source assertions, derived counts, matching sources, logs and cleanup checks support the matrix, but do not manufacture those missing raw artifacts. No stated delta criterion mandates each as a separate archived file.
4. The final receipt records hashes after EOF/summary formatting. I independently verified the final hashes/builds and reconstructed the initial hashes for formatting-only changes, but there is no independent per-file capture-time snapshot of the final actual run. The recorded post-capture-only-formatting statement is not elevated into a new raw snapshot claim.
5. Existing reports explicitly preserve the initial REJECT and pre-fix RED rather than erasing them. The current 76-test parent receipt is inspected, not independently rerun in full. Fresh local proof is the 53-test scoped run and additional bounded probes above.
6. LSP is unavailable; direct compiler success is the replacement evidence, not a silent diagnostic pass. Separate current notepad and separate delta code-review artifacts were not supplied.

None of these gaps proves a failure of the scoped local B1/B2 criteria. They constrain what this approval means.

## Checked artifact paths

Content-read or directly inspected:

- `M/A/gate-review-initial-reject.md` and R's committed evidence copies.
- `R/A/{gate-delta-qa.md,gate-delta-verification.json,runtime-selection-correction.md,runtime-selection-verification.json,review.md,CUTOVER.md}`.
- `R/A/{cutover.ts,cutover.test.ts,cutover.tsconfig.json}` and controller diff `d88833d..c006446`.
- `R/H/{actual_events.ts,actual_events.test.ts,actual_operator_fixture.ts,actual_failure.ts,fixture_config.test.ts,fixture.json,actual_process.ts,actual_wait_exit.py,actual_cleanup.ts,suite_report.ts,tsconfig.json}`.
- Relevant caller sections of `R/H/{actual_environment.ts,actual_survival.ts,actual_replacement.ts}`; caller inventory from scoped content search.
- `R/host/omo-bridge/bridge.ts:25-84`, `R/{package.json,tsconfig.json}`.
- `Q/report.json` and every file under `Q/logs/`, with byte comparisons to R's copies.
- Relevant installed `O/bin/{omo.js,lib/bun-runtime.js,lib/launcher.js}` runtime-selection paths and skill documents listed above.

Hash/build/metadata checked (not claimed as a fresh full content review):

- All 45 source paths in `M/A/gate-delta-verification.json:sourceSha256`, against R and M, plus comparison with `R/A/verification-receipts.json:sourceSha256`.
- All six files in `Q/report.json:provenance.actual.hashes`.
- Node/Bun executables and their captured plan hashes.
- Recorded Q roots/labels/process ownership, exact reviewed Git HEAD, clean status, product-source diff and whitespace check.

## Terminal disposition

**APPROVE, high confidence, the local B1/B2 corrections at c006446. B1/C5 runtime parity is resolved; B2/C6 timeout/early-failure watcher cleanup is resolved. No concrete scoped blocker remains.**

Production remains unchanged by this reviewer and is not approved as deployed. Fresh applicable live planning and independently survivable recovery remain prerequisites before any operational execution. Only this new gate report was written as a persistent review artifact; temporary probe/test resources were joined and removed, evidence was preserved, and the locked worktree was left intact for parent cleanup.
