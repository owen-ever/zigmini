# B1 engine correction - source handoff

## Result and boundary

Baseline: `745e1205878fe3a4e8476b34aa5e9af40b7b1381`.
Owned branch: `fix/compaction-idle-784504a7`.
Owned tree: `~/Developer/zigmini-gateway-compaction-784504a7-preservation`.

The new append-only `omo-5.1.35-compaction-idle.patch` carries the applying
caller's nonblocking choice from `armIdleApply` through
`applyGeneratedCompaction`, AgentSession start, execution, rejection and catch
terminal frames. It does not infer application origin from the speculative
summary's generation origin. Other callers retain the existing blocking
default. The existing gateway classifier, persistence and transmission run
unchanged.

This proves projected corrected source from the preserved actual
`/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6` dist bodies.
It is not an actual `.7` binary or a standalone `.7` runtime result.
The preserved `.6` producer bodies are evaluated unchanged for red; only the
new patch changes their in-memory source for green. No producer, event creator
or gateway classification is substituted with an ideal frame.

## Exact changed source paths

All paths below are relative to the owned tree.

| Path | Reason |
| --- | --- |
| `host/omo-check/patches/omo-5.1.35-compaction-idle.patch` | Only product change: three JS modules and their three declarations |
| `test/fixtures/engine-compaction-preservation.ts` | Reuse existing four-patch source reader, optional actual-candidate read-only overlay, actual idle completion subscription, bounded failure scenarios, source identity |
| `test/fixtures/engine/compaction-preservation/sources.json` | Register missing three-line declaration source window |
| `test/fixtures/engine/compaction-preservation/extensions--types.d.ts.297.txt` | Exact unchanged `ApplyCompactionOptions` header needed to apply the declaration hunk |
| `test/unit/engine-compaction-preservation-idle.guards.ts` | Six real producer-to-Hub regressions |
| `test/unit/engine-compaction-preservation.guards.ts` | Register six guards and actual patch mutation regions/operators |
| `test/unit/compaction-notices.guards.ts` | Export the existing real Hub/Store harness; no assertion or behavior removed |
| `test/unit/engine-compaction-preservation.test.ts` | Existing afterAll evidence writer also saves idle observations and source hashes |
| `test/mutation/engine-compaction-preservation.test.ts` | Necessary copy inputs for the real Hub/Store and existing intent source reader |

The adjacent new idle guard helper keeps the producer-to-Hub scenarios separate
from the existing preservation assertion table. The source reader is the
existing `test/fixtures/engine/compaction-intent/sources.ts`; it was not edited.
Reusing it is necessary because the new patch's positions are against the
actual four-patch `.6` chain, including intent, rather than a three-patch
approximation.

Evidence added under `.omo/evidence/gateway-provider-compaction/b1-command33/`:
`red-revision6.json`, `source-result.json`, `engine-journal.md`,
`engine-DoneClaim.md`, `red/idle-observations.json`,
`red/task-3-accepted.json`, `red/task-3-preserved.json`,
`green/idle-observations.json`, `green/idle-source-identity.json`,
`green/task-3-accepted.json`, `green/task-3-preserved.json`.
The pre-existing `phase.md` is preserved.

## Commands and observed exits

Commands ran from the owned tree. The exact scrubbed wrapper strings are
recorded in `red-revision6.json` and `source-result.json`. Before each wrapper,
`ZIGMINI_HOME`, `ZGW_HOME` and `ZGW_HEAVY_SLOT` were unset. Children inherited
only PATH, an owned HOME/TMPDIR, explicit .6 source root and evidence destination.
The existing shared `bun run heavy test` wrapper owned the test slot. Both
monitors were bounded to 600000 ms; no external execution hold was requested.

| Command | Exit and evidence |
| --- | --- |
| `bun test test/unit/engine-compaction-preservation.test.ts -t "real producer idle success"` | **1**, 0 pass/1 fail, before product patch; actual .6 source |
| `bun test test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-intent.test.ts test/unit/hub.test.ts test/unit/work-watch.test.ts` | **0**, 266 pass/0 fail, 568 expect calls, reported 1259 ms |
| `bun run typecheck` | **0**, actual tsc execution |
| `git diff --check` | **0** |
| Existing `load` patch preflight on sparse fixtures and full actual .6 source | Both succeeded after the documented hunk-header correction |
| Existing `enumerateMutants` on the final regions/operators | 45 total candidates; six new-patch candidates; no mutation executions |
| `test -L node_modules && test "$(readlink node_modules)" = "$HOME/Developer/zigmini-gateway/node_modules" && unlink node_modules && rm -rf /tmp/zgw-b1-command33-engine` | **0**, owned runtime cleanup only |

There was one planned affected-test run and one typecheck run, not a
success-seeking retry. After those runs, only new mutation-region span metadata
was narrowed to exclude an unrelated `willRetry:false` line. Guard behavior,
source implementation and test inputs did not change.

## Actual observations

Each scenario used a separate actual Hub and Store. Each actual start/end pair
was delivered twice to test deduplication. Every pair used the real generated
request ID `public-request-0`. The real producer dispatched one fake-provider
summary per scenario.

| Scenario | Producer frames | Store records | Transmissions | Stored compactions |
| --- | ---: | ---: | ---: | ---: |
| Red actual .6 idle success | 2 | 4 | 4 | 1 |
| Corrected idle success | 2 | 0 | 0 | 1 |
| Corrected idle stale | 2 | 0 | 0 | 0 |
| Corrected idle abort | 2 | 0 | 0 | 0 |
| Corrected idle exception | 2 | 0 | 0 | 0 |
| Manual success | 2 | 4 | 4 | 1 |
| Blocking consumes warm speculative summary | 2 | 4 | 4 | 1 |

Red has no `blocking` field on either frame and fails
`idle producer must not transmit waiting notices`. Corrected idle frames both
carry `blocking:false`. Stale retains `failure.kind:stale`; abort retains
`aborted:true`; exception retains structured provider failure.
The blocking warm consumer retains notices even though its summary metadata
still says `origin:speculative`. Existing preservation, manual failure,
blocking failure, watcher recovery and dedup assertions remain intact.

## Complete engine-source hashes

SHA-256 of complete actual .6 input and projected output, not of sparse windows:

| Dist core path | Actual .6 input | Projected output |
| --- | --- | --- |
| `extensions/builtin/compaction/index.js` | `5e574d513240e137a0bccb3f5f2b6994de37d3b9dc8a5664619877b14332937a` | `aadd59a28f75ecd99b375ba2e2ca180b73dc3b6553f35508aec6590304f4e487` |
| `extensions/builtin/compaction/speculative.js` | `52c8b1ca7df2b8a267d4d89127435cdc94adbc51504d85be4c9f6fc4bfe70edc` | `a41786f41d838c679f8be6e14d8831458c7acb9d43e5aa44d7030e22470b47e3` |
| `agent-session.js` | `facd274b8f92e1caff0ea6498ca7d046e4bf66573e587154f715b46e824cc645` | `60e22e74fb4b607f3a2fc07fbbe4fd773973414e58cf9fb54dec06c0fd1456cb` |
| `extensions/types.d.ts` | `5de4fa4f8e236a4cf6f06866dc17d85a5b32c8dc77fe31c0eae1ffc7656aefe9` | `4c914b28970084777b31da70f1199c1a744226c6e7beba516bcfa7cb9d3f011a` |
| `agent-session.d.ts` | `7e8e254b9c03929b306156fde5b91216df78a9da4f59c94ab184a6669362d6a7` | `b2457c6da97d27285671cf38de1c2eb48f61a50cbcae6b79b42b0604d9f98bd5` |
| `extensions/builtin/compaction/speculative.d.ts` | `b06418c8a6a51bc3af99017bdb04e818e1a37cf396cf6963948b5fafb9803f4d` | `99d2702cf752b45c1d46ffbbf231a9bc1007cdeb919571f7d497b01cada7f931` |

The sparse index/speculative sources also match these full producer hashes
before and after the patch. Sparse AgentSession and extension declarations
are intentionally not described as complete-file matches.

## Changed source hashes

| Relative path | SHA-256 |
| --- | --- |
| `host/omo-check/patches/omo-5.1.35-compaction-idle.patch` | `26ffafeae6e81a0e51382c96ba532efd9f7b90cb1f2b4b9135d44b2285e1afa8` |
| `test/fixtures/engine-compaction-preservation.ts` | `28fc7614d56836206dbaed5edfbdfc2f521c89f616e40b161acffa77d9a2b681` |
| `test/unit/engine-compaction-preservation-idle.guards.ts` | `0f6ac88229feb17a385bf668e54d17b941296dd2984d7bd0b88e7fec25e97704` |
| `test/unit/engine-compaction-preservation.guards.ts` | `625d92f4a9f291e81d7c927d4e8f9be511f527e8f2985180b6df330317373cd0` |
| `test/unit/compaction-notices.guards.ts` | `f44dfb0685cd81bb6d8dc8b8e9554ef6986e54dbe0d86d2fd75cd0940a9a532c` |
| `test/unit/engine-compaction-preservation.test.ts` | `7e45fb662193ea5303e90c3df678dae03b6664b5edb051a7d3c0c64ec575dceb` |
| `test/mutation/engine-compaction-preservation.test.ts` | `3c143ea83aa00884a941cd9dd6c50df36077e41359696d67d4c079fc83004c4f` |
| `test/fixtures/engine/compaction-preservation/sources.json` | `cfe3daf223bcb2afc6d11c9750a7c2afd32fdb70e3962e05fceeee53ebde0e80` |
| `test/fixtures/engine/compaction-preservation/extensions--types.d.ts.297.txt` | `a80e5417c24caccd6e434f7c13d38fd4ec6707b0e04ab51a41706c35e748f26e` |

## Review, mutation and limits

All six new tests are executable members of existing `GUARDS`; the existing
mutation runner invokes that same array. Their guard ratio is 100%, above 20%.
The copy list includes the actual gateway source/scripts/assets and all four
patch inputs needed by the source reader. New patch candidates mutate the
actual idle caller, default, option forwarding, start and terminal propagation.
The runner deduplicates identical mutation lines across regions as before.
No fresh mutation result is claimed.

The new helper owns idle notice regressions (52 pure LOC). The main guard file
is in the warning band (224 pure LOC).
The pre-existing integration fixture remains oversized (453 measured pure
LOC), and the notice guard file remains oversized (267; export-only edit).
The explicit minimal-diff/no-broad-refactor scope takes precedence over a
structural split. This is not a new size exemption in product code.

Self-review: one application-origin responsibility; no new untrusted boundary
or revalidation; no new tagged-variant dispatch or type escape; no defensive
layer or single-use product helper; real red/green proof; existing five-argument
API extended compatibly with one optional boolean rather than changing callers;
no setter/getter verification, negative flag name or logging change.
The fixture's apply completion wrapper invokes and awaits the actual
AgentSession method; it only supplies a completion signal. Failure/race hooks
do not replace the actual producer or event creation.

LSP remains unavailable (installed TypeScript has no tsserver.js); no server or
dependency was installed. The repository's real `bun run typecheck` passed.
No independent review approval is claimed.

## Cleanup and parent ownership

Both monitors completed, the heavy wrapper exited, and real temporary Hub
stores closed and removed their roots in finally blocks. The task-owned
`node_modules` symlink and `/tmp/zgw-b1-command33-engine` were removed with
exit0. The shared dependency target and actual .6 candidate were not modified.
No engine process, observer, port, browser, live provider, operational service
or DB was opened. Source and evidence remain in the owned worktree.

No commit, merge or push was made. The existing four compaction patches,
manifest, packaging revision/hash fixture, CHANGELOG, docs, gateway runtime
files and renderers were not edited. All prior receipts and the rejected
review remain preserved.

Parent owns actual .7 packaging/runtime, full repository checks, fresh complete
mutation, the fixed repository security check before any commit, and final
independent review. These are not represented as completed here.
