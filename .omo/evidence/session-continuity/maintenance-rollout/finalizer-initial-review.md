# Finalizer gate review: 3d931f4

recommendation: REJECT

Scope: local finalizer implementation at `3d931f480a6a0dfd6b25b8e38be75abdb4527487`, not approval or completion of live finalization. No finalizer execution occurred in this review. The parent's subsequent repair in MAIN is outside this frozen review.

## originalIntent

Finish the already-authorized continuity rollout after run `20261001-d` started the approved replacement runtime and then HOLDed at `start-attempted / bootstrap_ownership_unproved / native_wake_ownership`. Preserve the real parent and paused Goal, complete the two reviewed future service definitions, and resume the same Goal once, without another gateway/native restart, replay, rollback, or unrelated service launch. Keep the simple independent monitoring arrangement; do not substitute a human terminal/SSH requirement.

## desiredOutcome

A locally correct one-time finalizer that admits the actual held run, recognizes genuinely preserved state, requires positive exact unfinished-Goal ownership evidence, proves the existing runtime/cache/service conditions, and performs only the authorized service-definition completion and one public Goal resume. Live completion and cleanup remain a separate operational outcome.

## userOutcomeReview

The frozen implementation cannot deliver that outcome. Its saved RPC-history baseline includes the raw session header, while the actual captured RPC entries do not. The real preserved baseline therefore fails its first preservation comparison before service installation or resume. This is a fail-closed availability/completion defect, not evidence that any history was lost. The parent identified this during review; I reproduced it independently from the frozen module and real saved artifacts. No additional concrete blocker was established in the remaining scoped review.

## Paths and criterion IDs

- `R` = `/Users/janos/Developer/zigmini-gateway-wt/continuity-finalization-review-20261001`
- `M` = `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`
- `A` = `.omo/evidence/session-continuity/maintenance-rollout`
- `D` = `M/A/cutover-run-20261001-d`

The following IDs label the user's stated contracts; they are not additional requirements:

| ID | Stated contract |
| --- | --- |
| CF-01 | Finish the already-authorized held rollout without another gateway/native restart. |
| CF-02 | Admit only the exact run-d journal/HOLD, no prior resume marker, an exclusive evidence directory, and the exact external launchd operator. |
| CF-03 | Do not weaken idle/wake/readiness proof; require the exact unfinished_goal result and ordinary-maintenance refusal. |
| CF-04 | Correctly verify exact Goal/todo/history/model/explicit HIGH/compaction preservation. |
| CF-05 | Preserve approved source/config/binary/process/socket/container identities; reject source/service mismatches. |
| CF-06 | Install only the two original reviewed futureServices, with start.sh's cached deployment path and no unrelated service launch or container replacement. |
| CF-07 | Resume once, marker first, using the public Goal command; no replay/retry/teardown/rollback path. |
| CF-08 | No new native/vendor/product changes; reviewer must not execute finalization, access host live SQLite, change jobs/Goals, deploy, or create children. |

## blockers

### B1: savedSnapshot confuses raw JSONL records with RPC entries

- **violatedCriterion:** CF-01; related CF-04.
- **observation:** `savedSnapshot()` reconstructs `entries` from every line of `parent-before.jsonl`, including its first `type: "session"` header. `snapshot()` obtains `get_entries` instead. The captured original `protected-before.json.entries` has 869 entries beginning with `model_change`; the reconstruction has 870 beginning with `session`.
- **evidencePointer:** `R/A/finalize-bootstrap.ts:243-275`, especially `:260-261`; `:304` obtains RPC entries and `:521` calls the first preservation comparison. `R/A/cutover.ts:264-274` implements that comparison, with `history_prefix_changed` at `:271`. Actual inputs: `D/protected-before.json.entries` and `D/parent-before.jsonl` first line. Independent reproduction output is below.
- **impact:** Even an otherwise unchanged, valid captured state throws `HOLD: history_prefix_changed`. Service installation at `finalize-bootstrap.ts:560` and Goal resume at `:590` are unreachable for the intended preserved history. The raw 8,110,985-byte history itself remains identical; removing or weakening its byte-prefix check is not an appropriate fix.
- **required correction:** Reconstruct the native entry sequence without treating the session header as an entry, while retaining the entire raw session buffer for exact byte-prefix preservation. Verify against the original captured RPC entry sequence and keep a regression that exercises this boundary, not only parsing/counting records. The parent's fix was reported in progress but was not reviewed here.

### Independent B1 reproduction

Imported the frozen finalizer without calling `main` or `execute`. Called `savedSnapshot()`. Separately parsed the real `D/protected-before.json` and reconstructed its serialized `sessionBytes` and `goalBytes` as Buffers. Passed that independently captured snapshot to the unchanged `assertPreserved` helper. No live session, readiness endpoint, or database was accessed.

```json
{
  "originalEntries": 869,
  "reconstructedEntries": 870,
  "originalFirstType": "model_change",
  "reconstructedFirstType": "session",
  "dropHeaderMatchesAllOriginalEntries": true,
  "sameState": true,
  "sameTodo": true,
  "sameGoal": true,
  "sameRawGoalBytes": true,
  "sameRawHistoryBytes": true,
  "historyBytes": 8110985,
  "goalBytes": 2069,
  "actualPreservationFailure": "history_prefix_changed",
  "originalToOriginalPreservation": "PASS",
  "protectedControls": {
    "thinkingLevel": "high",
    "thinkingSelection": { "level": "high", "source": "explicit" },
    "autoCompactionEnabled": true,
    "model": "gpt-6-astra"
  }
}
```

`sameState` compares every protected key used by `assertPreserved`: model, thinkingLevel, thinkingSelection, autoCompactionEnabled, sessionFile. Dropping the header was only an in-memory diagnostic comparison, not a source or artifact edit. The original-to-original control passes; the frozen reconstruction-to-original comparison fails specifically at history entries.

## Intended changes and adversarial review

| Contract | Direct review / evidence | Result and limit |
| --- | --- | --- |
| Exact held phase | Imported `assertPriorRunAdmission` accepts the actual journal/HOLD with the actual prior marker absent. Unit tests reject an existing marker, later phase, different HOLD stage, and substituted ownership reason. Journal comparison preserves exact stage/data ordering; only timestamps are excluded from equality. | Local PASS. No cutover phase replay is invoked. |
| External operator / exclusive run | Source checks PPID 1, exact XPC service name, effective LaunchAgent label/type/state/PID/argv, AbandonProcessGroup, no KeepAlive; mkdir is exclusive. Tests exercise valid operator, wrong PID, KeepAlive and duplicate run directory. | Local tests/source inspected. No live finalizer job was installed or queried. |
| Readiness | `waitGatewayQuiescent` subscribes to gateway state/turn events. `snapshot` requires idle controls, resolved tools, correct parent identity, veto=false, then bounded exact `assertOwnership`. That helper accepts only version/path/UUID plus unknown/unfinished_goal. `continuity-control.ts:159-174` checks native run, queue, compaction, initialized task registry and positive wakes before durable unfinished-Goal refusal. | No weaker HTTP-ready-only or generic-idle substitute found. Current live idle/readiness deliberately unprobed. |
| Ordinary guard refusal | Finalizer requires HTTP 409, native_unfinished_goal and held=false, then health and preservation checks again. | Source inspected; request deliberately not sent. |
| Exact preservation | Goal parsed value and raw bytes, durable todo, protected controls, complete native-entry prefix and raw history prefix are checked before services, after guard, and before resume. | FAIL B1: incompatible reconstructed entry baseline. Other captured fields independently match. |
| Config/source/runtime | Protected pin and original config/executable hashes are checked initially, before service changes and before resume. Product fingerprint must equal reviewed plan; overlay/untracked source rejection and container file/blob equality are present. Fixed new bridge/native PIDs, PPID, child count, process incarnation strings, group, socket/executable owner, old-PID absence and retired owner absence are checked; runtime/container identities are compared after service startup. | Source checks present. Frozen product fingerprint independently equals reviewed plan. No live identity/config/container claim reproduced in this review. |
| Two future services | Real XML backups are decoded through actual `plutil`; regenerated gateway/checker objects equal both reviewed futureServices. Current plist hashes and inactive job state are prerequisites and repeated before changes. Only the two named labels are booted out/rebootstrapped; checker remains scheduled, not RunAtLoad. | Real-input PASS; installation not executed. |
| Cached startup / no replacement | `assertDeployNoop` uses the same source hash pipeline as `deploy.sh`, requires deployed cache equality and preexisting ancillary listener ports. Source review of start.sh/deploy.sh confirms the health/cache/Compose fast path and existing-listener skips. New service definitions pin project and node runtime. Post-start checks require unchanged bridge/native/container identities. | Static review only; no start.sh/deploy.sh invocation. The cache fast path and real runtime preservation remain execution-time obligations. |
| One resume | Call site follows all service/preservation checks; journal then exclusive resume marker precede the one public dispatch. A local helper probe simulated response loss, observed the marker before dispatch, and proved a second invocation in the same directory refuses without dispatching again. Catch/finally write HOLD and stop the observer; no kill, rollback or automatic resume retry. | Local marker proof PASS, not live delivery proof. The marker is per directory; after service installation, changed original plist hashes also prevent a fresh-name run from reaching resume against installed future definitions. No global replay protection is falsely attributed to mkdir alone. |
| Scope | Commit changes only the finalizer, its tests/config and two evidence JSON files. `cutover.ts` is unchanged. Frozen product paths match 60451b4; start.sh matches only the already-reviewed deploy.sh substitution. | PASS. No product/native/vendor edits or prohibited runtime operations by reviewer. |

## Independent validation and executor evidence audit

Commands executed in R, with a unique temporary build/test root and EXIT cleanup:

```text
/opt/homebrew/bin/bun test ./A/finalize-bootstrap.test.ts
./node_modules/.bin/tsc -p A/finalize-bootstrap.tsconfig.json
/opt/homebrew/bin/bun build ./A/finalize-bootstrap.ts --target=bun --outfile=<owned-temp>/finalize-bootstrap.build.js
```

Here `A` expands to the path alias above, not a literal command argument.

Results:

- Bun 1.4.2: **8 pass, 0 fail, 12 expect() calls**, one test run. Fixtures remove themselves in finally; real plutil subprocess awaited.
- Strict TypeScript project: **exit 0**; inherited strict/noUncheckedIndexedAccess/verbatimModuleSyntax, with skipLibCheck=false in the cutover config.
- Build: **45,233 bytes**, SHA-256 `08354c707b47d1a0357f70261d475a37ee83d405f52a5ac59079bf5af91bc26c`, matching the frozen executor receipt.
- Real journal/HOLD admitted; both real XML backups parsed by `readPlistFile`; both regenerated future service definitions equal reviewed plan.
- Marker probe: `markerBeforeDispatch=true`, `dispatches=1`, `lostResponseRethrown=true`, `repeatRefused=true`. The dispatch was an owned local callback, not any Goal or network command.
- Frozen product source fingerprint: `1087517aa2a70d8c7715728b3b898d6e1b521b5b3d59ef7a17939d802a84576d`, matching the reviewed plan.
- Frozen source hashes match receipt:
  - finalizer: `98d33a628e4ae3ac989032f5a5fede04c0dfdd487bf4a58277e82084db128e9c`
  - test: `7f37049f9b00ad5686316454b1df3c3c446a7e91d00c04139867deb9bff4a107`
  - tsconfig: `61b72e41827eb76cc6e4f3f60bb833be885e6b9d2bb45511c2a56ade85b99909`
- Unchanged cutover helper SHA-256: `07a04a990b86c58c1cf9cd331d21880dc9cea57622836bd750642042d8276d67`, also matching the run's reviewed controller hash.
- Worktree status remained clean. Both owned scratch prefixes were confirmed absent after cleanup; all subprocess calls were foreground/awaited. No watcher, server, native process, job or child agent was started.

The executor receipt's `beforeEntries:870` is reproducible but is **not preservation proof**. It counts raw JSONL records including the header. Its real-input QA did not establish equality with the original 869 RPC entries; B1 passes all eight shipped tests. Counts and matching build bytes do not approve the behavior.

LSP diagnostics were attempted on all three in-scope files. The tool could not locate typescript-language-server or biome. No installation was attempted under the read-only restriction. Direct compiler success is recorded instead; no LSP pass is claimed. No configured lint/security command appears in package.json, and no such pass is claimed.

## Direct programming / remove-ai-slops review

Consulted the installed skills at:

- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Applied their review criteria to the full three-file diff, finalizer production code, tests, and relevant unchanged helpers. No editing/refactoring/delegation workflow was invoked.

| Perspective | Direct finding |
| --- | --- |
| Excessive/useless tests | Eight small tests cover real admission, filesystem exclusivity, effective operator and actual XML parsing boundaries. They are not excessive, but omit savedSnapshot-to-native-entry equivalence; B1 demonstrates the missing behavior. |
| Deletion-only / requested-removal tests | None. No source grep, obsolete-name absence check or removal-only assertion. |
| Tautological tests | No output-derived expected value falsely certifies the new tests. Actual plist conversion is used. A parsing/count-only manual receipt was nevertheless inadequate for preservation, as independently demonstrated. |
| Implementation-mirroring / overfit | Literal journal and launchctl samples reflect machine-consumed external admission contracts, not private call sequences. The hard-coded journal fixture is independently cross-checked against real run-d. Reusing recovery() does not independently test its prose, but recovery is unchanged and that prose is not represented as a new regression seam. |
| Unnecessary extraction/parsing/normalization | No new framework, dependency, vendor layer or speculative production module. The partial protected-file reader avoids parsing a 94,110,382-byte serialized snapshot, but its reconstruction crosses a real semantic boundary incorrectly: raw session records are not RPC entries. That concrete consequence is B1; wholesale parser refactoring is not requested. |
| Type/error discipline | No new any annotation, unsafe assertion, type suppression or catch-and-success path found. Hold is reused; command failures/timeouts and other errors propagate. Existing unknown-record boundary style and config lacking exactOptionalPropertyTypes are noted, not promoted to requested-contract failures. |
| Async determinism / resources | Shipped tests contain no sleep/polling or timing-luck success condition. Real temporary filesystem/plutil work is awaited and cleaned. Operational polling in finalizer is bounded and not presented as isolated deterministic test evidence. Saved fd closes in finally and observer stops on exit. |
| Complexity / module size / duplication | Finalizer is 642 lines (627 by the skill's simple nonblank/non-// counting rule), test 98/92. Some inherited wrappers/check structure is duplicated; dirname import is unused. These are maintenance notes only. The user explicitly excluded a refactor/architecture gate for this one-time script. |
| Defensive checks / comments / hidden cost | Identity, bytes, hashes and service checks guard named external mutation boundaries and are load-bearing here. No swallowed failure, prose test, new unbounded history rewrite, or unrelated feature was found. |
| Scope drift | No native/vendor/product changes, scheduler expansion, alternative monitor architecture, rollback or live teardown introduced by this commit. |

### Prior code-review coverage

`R/A/review.md:129-145` explicitly covers programming/remove-ai-slops, excessive/useless, deletion-only/removal, tautological/implementation-mirroring tests, extraction/parsing, async cleanup and scope. `R/A/gate-delta-review-approved.md:146-176` also explicitly covers these criteria. Both concern earlier product/bootstrap work, **not this finalizer**. No separate finalizer-specific code-review report or notepad path was supplied. This report supplies the direct current code review; earlier approvals and executor prose do not substitute for it. Missing separate provenance is a NOTE, not an invented blocker.

## Exact evidence gaps / operational limits

1. No live finalizer execution, launchd installation, start.sh/deploy.sh execution, container operation, Goal dispatch, health/readiness probe or host live SQLite access occurred. An affected execute entrypoint exercise would violate this task; import-level real-input QA is the permitted local exercise, not end-to-end proof.
2. The continuation artifact records current parent execution, old PID absence, raw preservation and paused Goal as booleans plus identities. It does not contain fresh raw post-finalization snapshots; I did not re-probe that live runtime. These remain parent-reported observations, not independent live approval.
3. Protected current config/pin drift, deployed cache equality, effective live operator/owned service states and runtime identities were reviewed as enforced checks, not reproduced on the host. No claim of idle was inferred while parent/child work is active.
4. No finalizer-specific live/manual execution matrix or separate finalizer code-review/notepad artifact was provided. The frozen finalizer-verification receipt documents local parsing, tests/build and nonexecution. Existing full launchd/native matrix was intentionally not rerun.
5. The updated MAIN repair announced during review is not part of commit 3d931f4 and is not approved by this report. The reproducible frozen blocker must be corrected and verified at the actual entry-sequence comparison boundary; green prior tests alone are insufficient.

## Checked artifact paths

- Full diff and content: `R/A/finalize-bootstrap.ts`, `R/A/finalize-bootstrap.test.ts`, `R/A/finalize-bootstrap.tsconfig.json`.
- Executor/continuation evidence: `M/A/finalizer-verification.json`, `M/A/run-d-live-continuation-observed.json` as initially supplied; immutable frozen copies `R/A/finalizer-verification.json`, `R/A/run-d-live-continuation-observed.json` also read.
- Actual run inputs: `D/journal.jsonl`, `D/HOLD.json`, `D/reviewed-plan.json`, full parsed `D/protected-before.json`, full parsed `D/parent-before.jsonl`, `D/goal-before.json`, `D/com.zigmini.gateway.before.plist`, `D/com.zigmini.omo-check.before.plist`. Prior `D/resume-attempt.json` absence checked by imported admission QA.
- Relevant unchanged helper/call-path code: `R/A/cutover.ts`, relevant preservation/readiness/resume test sections in `R/A/cutover.test.ts`, `R/A/cutover.tsconfig.json`, `R/src/omo/client.ts`, `R/host/omo-bridge/continuity-control.ts`, relevant readiness section in `R/src/maintenance.ts`, `R/start.sh`, `R/deploy.sh`, `R/package.json`, `R/tsconfig.json`.
- Prior perspective reports: `R/A/review.md:129-145`, `R/A/gate-delta-review-approved.md:146-176`; corresponding MAIN reports and earlier `/Users/janos/.omo/evidence/cfdf3ef3-163f-4b80-ac40-81615089e8cf-gate-review.md` and `cfdf3ef3-gate-delta-review.md` searched for provenance/coverage only, not treated as current approval.
- Skills listed above.

Run input SHA-256 anchors:

| D artifact | SHA-256 |
| --- | --- |
| journal.jsonl | 8d58b349f332e9914e7427093ac7f6a7d2c13bb53004d1aa5c203066cd1e34c7 |
| HOLD.json | 341150e958d28dd2fc8b6e224a4767e0a541b7ba3832e56deea934eb78ac5f54 |
| reviewed-plan.json | 74afdeb3e2f693f3590691141404ffb7ec9de9100741337ed959a6a88c5ff180 |
| protected-before.json | bdc8566e81977a736cabed0ac1644e1ac73b71ad834295fff5937400dbe774a0 |
| parent-before.jsonl | 77a607d378af9c5f082ab6dd141a047b60c397f244ce17493b27136cbfbf66d2 |
| goal-before.json | e5b5e7121beaa070a8b7470abb8e2a96b359e70b7a774619de997dccc0f37d7c |
| com.zigmini.gateway.before.plist | 86e795eeb5280a092fbe7a7f04b721a8d02fcbb2145d9937cdf1cf722607a1c2 |
| com.zigmini.omo-check.before.plist | 9c74655ad3038ce9436536021aaa7bf007f2357a4b7e5408d0a1963ffeb3756f |

Terminal decision: **REJECT frozen local finalizer 3d931f4 for B1. Live finalization remains not executed and not approved by this report.**
