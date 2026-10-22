confirmed

# Task 4 independent unit verification

Inspection date: 2026-10-21. Task4 meets its durable-intent criteria at the actual-module unit boundary. No needs-fix finding remains at this boundary. This is not the final gate review, a packaging approval, or evidence of live-model recall.

`R/` means `~/Developer/zigmini-gateway-compaction-784504a7-preservation/`. `V/` means `R/.omo/evidence/gateway-provider-compaction/attempt-01/`. `C/` means the reconstructed `@code-yeongyu/senpi/dist/core/`; `K/` means `C/extensions/builtin/compaction/`. Engine line references below are after model -> refusal -> preservation -> intent patch application. Repository references are relative to `R/`.

## Source binding and prerequisite

- Read the full approved plan at `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md`. Its independently computed SHA-256 is `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`, matching task4 provenance.
- Read `V/task-3-DoneClaim.md`, the complete canonical `V/task-3-independent-verification.md`, and `V/task-4-DoneClaim.md`. The canonical task3 verdict is `confirmed`; its inspected correction commit is `343d045ad430a0b3ac3c60ff1d577dc807596dad`. It closes pending-input fit, physical-model identity and busy-Cursor concerns. Its original archived needs-fix disposition is superseded, not silently ignored.
- Independently inspected Git history: task4 HEAD is `d469fc69be40eda53d9c00ab80a2ccdf811b8985`; its direct parent is exactly that confirmed task3 commit. Task3 is committed, not merely a working-tree claim. HEAD tree is `2f0e546d437efafa9e4aa068ce1ac544d7a8ae66`.
- Task4 has 31 changed files: the new intent patch, actual-module fixtures and tests, execution evidence and `CHANGELOG.md:7`. No earlier product patch, manifest, compat, gateway renderer or version file changed. Before this report, only the pre-existing task3 verification and task4 DoneClaim were untracked; tracked files were clean.
- Independently ran `git -c core.pager=cat -c pager.diff=false --no-pager diff --no-ext-diff --check HEAD^ HEAD`: exit 0, no diagnostic output. This is the requested `git diff --check HEAD^ HEAD` with pager/external-diff disabling options.

## Criterion verdicts

| Criterion | Verdict and defensible evidence |
| --- | --- |
| Full source body separate from 4096-byte metadata | **Confirmed.** `K/task-intent.js:8-28,33-55,95-106` retains the complete parsed block, prefers the stored full-body anchor over capped metadata and applies the cap only in `taskIntentMetadata`. `K/speculative.js:267-298` stores the assembled body, sizes that body and writes capped display metadata separately. `test/unit/engine-compaction-intent.guards.ts:29-42` asserts exact full-anchor presence in stored summary and actual `convertToLlm` output. The public Unicode anchor is 9942 bytes; the independently observed normal summary is 10427 bytes and its metadata is 4094 bytes. `PUBLIC_END_72` reaches the next input. |
| Whole, split, update and multiple keep boundaries | **Confirmed.** `K/speculative.js:154-166` submits `messagesToSummarize` plus `turnPrefixMessages` without deleting their older source text. `K/prompts.js:205-217` routes turn-prefix prompting to the full default/update contract. Actual preparation, not a hand-written geometry result, supplies the boundary. `V/task-4-intent.json`, rows 1-10, records whole keep 20270 with split=false, six summarized messages and no prefix; keep 2048/8192 with six summarized messages and one prefix; keep 22000 with four summarized messages and one prefix. All three prompt variants pass at each split keep boundary. Row 13 exercises an actual previous checkpoint/update. These are unit geometry checks, not production-sized automatic RPC evidence. |
| Latest direction and answer-local restrictions | **Confirmed at the transport/control-contract boundary.** `K/prompts.js:22,86,179,205-217` explicitly makes newer steering control the current goal and keeps answer-local restrictions local. `K/task-intent.js:95-102,128-151` labels retained original data as quoted provenance rather than a renewed instruction. `test/unit/engine-compaction-intent.guards.ts:44-71` checks both original input and the new direction in actual submitted messages/stored handoff/next payload, and checks exact inherited anchor data in the repeat control prompt. The fake provider supplies the handoff; these assertions do not prove that a real model followed the direction. That semantic live-answer gate remains task7. |
| Repeat deduplication and model-altered anchor rejection | **Confirmed.** The parser removes well-formed returned task-intent blocks from the body before one canonical block is assembled. `K/speculative.js:268-272` rejects a changed inherited block and otherwise selects the inherited block first. `test/unit/engine-compaction-intent.guards.ts:54-84` covers repeat/restart, equal duplicate blocks and a changed inherited block. Accepted rows 12-15 and rejected row 1 record these paths. The rejected observation retains its one pre-existing compaction; that is not a newly accepted compaction. |
| Actual final payload, not details alone | **Confirmed.** `test/fixtures/engine/compaction-intent/session.ts:17-75` invokes extracted real `_executeCompaction`, `_rejectCompaction` and `_wouldCompactionOverflow` bodies with synthetic persistence boundaries. `test/fixtures/engine-compaction-intent.ts:124-140` builds actual session context, calls actual `convertToLlm`, uses the real Responses converter/provenance marking and invokes the final remote rewrite. Guards inspect that resulting payload, not just `details.taskIntent`. The independent compound probe below also inspected the post-rewrite payload directly. |
| Native opaque envelope and protected retained user block | **Confirmed.** `K/openai-remote.js:341-361,756-810` keeps native replacement items and adds protection outside the opaque envelope after provenance-checked rewrite. `K/openai-remote-convert.js:143-147,193` carries local source-ID receipts and protected input; `K/openai-remote-schema.js:52` retains protection across reopen. `K/task-intent.js:107-151` collects complete user text by source ID, preserves stored order, consolidates only exact proven text/canonical blocks, and emits one valid retained user message. Endpoint, v2 and WebSocket guards at `test/unit/engine-compaction-intent.guards.ts:93-157,193-206` inspect unchanged encrypted items, exact source records, restart/recompression, changed text under the same ID and foreign equal text without proven identity. Accepted rows 16-36 supply matching observations. A foreign equal-text item is intentionally preserved in addition to the protected record; that is not duplicate insertion of the protected block. |
| Final active-model budget rejection | **Confirmed.** `K/rejected-recovery.js:11-41` sizes the full stored text projection or native replacement/protection plus pending input against the physical model budget. The existing common apply fit/stale/pending barrier is retained. `K/openai-remote.js:342-348,440-443` rejects protection/request overflow before dispatch; response overflow is rejected at common apply, not trimmed. Rejected rows 5-6 and 10-12 cover large body, physical window 17000, protection preflight, oversized opaque envelope and large pending input. The last case preserves the old prefix/source records plus exactly one pending message. |
| Empty, incomplete and post-dispatch native failure evidence | **Confirmed.** Rejected rows 1-4 cover changed anchor, empty parsed body, length and error output. Rows 7-9 record quota/malformed/timeout with remote dispatch=1, text dispatch=0, accepted=false, success=0 and invalidation=0. `test/unit/engine-compaction-intent.guards.ts:7-14,75-92,156-191` independently compares old working projection and source records. The task3 accepted/failed/ineligible contract remains in `K/openai-remote.js:363-384`; there is no new after-dispatch text recovery. |
| Existing .5 request rules and patch provenance | **Confirmed for this unit; candidate packaging remains open.** The source/hash checks below bind the .5 fixture, all eight task4 module inputs/outputs and unchanged request-rule bytes. Text and native runtime summary requests retain auxiliary purpose; the WebSocket addition is `streamKind: "auxiliary"`. Existing asynchronous Claude payload-hook/request metadata rules were not edited. |
| Deterministic reproduction and actual code mutation | **Confirmed.** The baseline failing target, final 40-test pass, original mutation survivor, same-seed replay and fresh-seed assertion kills are retained and explained below. Tests mutate executable patch code, apply that patch to source, and evaluate the resulting real function bodies. They do not merely randomize fixture inputs. |

## Provenance checks

Independently imported the existing `test/fixtures/engine/compaction-intent/sources.ts` loader. It verified the 71 prerequisite fixture windows with their declared whitespace restoration, verified nine extra converter/provenance fixtures, and applied the exact repository patch applier. Running its baseline mode reconstructed the input through task3; normal mode added task4. All eight task4 input SHA-256 values and all eight output values match `V/task-4-provenance.json`.

| Task4 module | Independently matched output SHA-256 |
| --- | --- |
| `K/speculative.js` | `52c8b1ca7df2b8a267d4d89127435cdc94adbc51504d85be4c9f6fc4bfe70edc` |
| `K/openai-remote.js` | `657c9132ab806490c8a07fdc09639621ba7e63a2c1cf93b6bdf0484d896e02f7` |
| `K/openai-remote-responses-v2.js` | `7cc4498b874e94457c15affae32026db219a066a449c7175075a1ae2e23f654e` |
| `K/rejected-recovery.js` | `d6fa0fd69d6532647a3f7db7a35cde499a10fc833e593c5dca96e5e49a4476f5` |
| `K/openai-remote-convert.js` | `cbe0df338fcb246e96c840bf006d6c1ad74bade810850018c9eba2e843997d5c` |
| `K/prompts.js` | `2178bdcd1f9acfadc07815309c44a8b35741f1243543333795b5e9e64403a197` |
| `K/task-intent.js` | `85a396201b2b248b74cd9eebb362bd96c713806577b179df8ad99c4ac095889f` |
| `K/openai-remote-schema.js` | `c00d15f2f3cad40f48bffab524ce33afa617a3cd85622b235b2cd105bbbd939c` |

Independently computed patch SHA-256 values match the recorded chain:

- Model: `9277d3d8bfb59a56f4c39e84cf68a66cb058309dfe0007fd3ff347858d38cdcd`.
- Refusal: `a9e6ee6c0f49faf195995d988948d9455fb218a52a369c64ab082db704328dae`.
- Preservation: `c1b0c9c41e9387bab3ec1224f2be080d59d9b0c05c231e05104691416a700b9e`.
- Intent: `0a17c01c7333b41d13724611f378cd8a1793c118e4a7a67b91ad37f01605c679`.

The existing `host/omo-check/patches/omo-5.1.35-request-rules.patch` SHA-256 is `9ed4923c6e71cac914be7d06d313d6e992f1bf6fadef5a9ed81d9e18948d9256`. Its Git blob is `0dd98510bdbbc9312776b703e32953f09323c2e3` in both HEAD and HEAD^. The gateway-port manifest blob is also identical in both commits: `f825cc7455b33e938223ed2ec2d3b80cb6e6b0ff`. Its omission of task4 is an explicitly open task6 packaging gate, not a claim that task4 is already installed.

The full provenance JSON records 36 pristine/.5 manifest files, with original mismatch=0 and patched mismatch=0. Those full-package comparisons are the implementer's receipts. I independently reconstructed the fixture chain, not a new full pristine installation. Sparse AgentSession/type fixtures must not be described as independently verified complete-file hashes. None of the eight task4 module output comparisons has that sparse-source limitation. No installed .4 source was substituted or modified.

## Recorded tests and actual mutants

Read and parsed every row of the accepted/rejected JSON and every result in all three mutation JSON files, including data initially elided by the read tool.

`V/task-4-verification.md` records the expected baseline failure:

```sh
env ZGW_COMPACTION_BASELINE=1 bun test test/unit/engine-compaction-intent.test.ts -t "full original intent survives actual default and keep 2048"
```

Exit 1: stored-body original-block count was 0 rather than 1. Final task4 execution is 40 passed, 0 failed, exit 0. The earlier combined input passed 254 tests; it contained 30 task4 tests plus 224 earlier guards. The final additional task4 guards were then checked separately. Genuine `tsc --noEmit` exited 0; LSP was unavailable because the locked compiler has no `tsserver.js`. Fixed security tests passed 19/19 and the final 31-file shipping scan found 0 findings. These are recorded execution receipts, not suites rerun by this verifier.

`V/task-4-intent.json` contains 36 accepted observations; `V/task-4-rejected.json` contains 12 rejected observations. Repeat guards make multiple compactions, so 48 observations and 40 tests are consistent.

- `V/task-4-mutation-seed1638999921.json`: the initial real 7/8 result retains one survivor. It changes source-ID equality from `===` to `!==`, allowing unsafe deletion of equal-text user input with unproven identity.
- `V/task-4-replay/task-4-mutation-seed1638999921.json`: independently compared IDs; the same eight mutants now all fail assertions. The new foreign-retained-item negative control kills that former survivor. It was not excluded as equivalent.
- `V/task-4-mutation-seed3853458976.json`: fresh sample, eight assertion kills, no survivors, timeout kills or equivalent exclusions.
- The mutation driver at `test/mutation/engine-compaction-intent.test.ts:7-55` uses a passing control, maximum eight samples, a 10000ms child limit and a 120000ms test bound. `test/fixtures/mutation.ts:269-288` copies the real patch, replaces the selected code line, then evaluates guards against the copied tree. `sources.ts:39-47` applies the mutated executable patch before evaluation. All 40 behavior checks are guards: 40/41 including the driver, 97.56%, above 20%.

## One focused independent final-payload probe

The existing guards separately covered normal-to-native conversion and sparse native reopen. The uncovered composition was a normal checkpoint followed by native WebSocket conversion, sparse reopen and another native WebSocket compaction. I ran only this composed concern through the existing actual-module fixture; I did not rerun a whole suite or add a probe file.

Exact setup, with `root` expanded from `R/` in the resident Bun kernel:

```js
const fixture = await import(root + "/test/fixtures/engine-compaction-intent.ts");
const modules = await fixture.load(root + "/src", root);
const normal = await modules.run();
const native = await modules.run({ remote: "websocket", entries: normal.sourceAfter });
const last = native.sourceAfter.at(-1);
const index = native.sourceAfter.findIndex(entry => entry.id === last.firstKeptEntryId);
const final = await modules.run({
  remote: "websocket",
  entries: native.sourceAfter.slice(index),
});
```

Inspected `final.payload`, produced after actual Responses conversion and `rewriteOpenAiPayloadWithRemoteCompaction`, not just metadata:

```json
{
  "accepted": [true, true, true],
  "inputTypes": ["context_compaction", "message"],
  "inputRoles": [null, "user"],
  "anchorOpenCount": 1,
  "opaqueCount": 1,
  "opaqueUnchanged": true,
  "protectedUserItems": 1,
  "anchorBytes": 9942,
  "source1Exact": true,
  "source3Exact": true,
  "sourceIds": [
    "public-source-1",
    "public-source-3",
    "public-source-5",
    "public-source-7",
    "public-restart-user-9",
    "public-restart-user-2"
  ],
  "sourceIdsUnique": true,
  "previousOrderPreserved": true,
  "remoteDispatches": 1,
  "textDispatches": 0,
  "storedSummaryHasEndSentinel": true,
  "payloadSha256": "b355935bfcc621b2cc16a6e7730a7998d30b9fe53e48ef7d6055bc55f710ae2a"
}
```

`source1Exact` compares the parsed final user-source record to the complete fixture `ANCHOR`; `source3Exact` compares it to the complete fixture `DIRECTION`. Both include the schema/deletion constraints. `opaqueUnchanged` compares the entire actual encrypted item with the fake transport's original item. No plaintext fact was inserted into that encrypted item. The payload hash is SHA-256 of `JSON.stringify(final.payload)`; it binds the observed final transport object without copying the long source body into this report.

The probe used the fixture's synthetic stream/fetch/auth boundaries. It made no provider request and created no file, server, browser, child task or monitor.

## Cleanup, limits and open gates

The implementer's cleanup receipt reports its scratch removal and zero owned runtime processes/watchers. Independently confirmed that its named task4 scratch root is absent. A fresh process-table inspection found zero matching task4 test/mutation/scratch processes.

Two verifier Git inspection sessions encountered an interactive pager and were stopped; the successful pager-disabled inspection and required diff check are recorded above. A process-count shell expression had an escaping error and exited 2; I replaced only that check with a completed process snapshot and JavaScript filtering, which returned 0 matches. These were inspection failures, not hidden test failures. All verifier command sessions have settled. No owned runtime resource remains.

Only this report was written. No product edits, commits, merges, pushes, delegation, live providers, operating database access or installed-engine changes occurred.

Remaining gates are explicit:

- Task6: manifest registration, final patch-chain/package validation, standalone candidate construction and launcher identity.
- Task7: actual gateway/bridge/RPC continuity, production geometry, resident SDK/restart/active-work behavior, first real Claude/GPT answer recall, and real web/Android checks.
- Task8: latest-dev integrated tests/security/mutation, scoped final review, single dev integration and remote push. Final F1-F4 reviews are still later gates.

These later gates do not excuse missing unit payload evidence: the actual-module payload criteria are confirmed here. Conversely, this unit verdict does not claim those later gates passed.
