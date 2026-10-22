# Wave A independent engine verification

Date: 2026-10-21.

## Verdicts

| Unit | Verdict | Boundary of confirmation |
| --- | --- | --- |
| Task 1 | **confirmed** | Final provider-aware selection, explicit settings, request preparation, request capacity and SDK ownership changes at `c5bc1264938ce67aae132d061c1f6042a55c4257`, including initial `6a0762715a8c359041ad4f8d094b5168aca88c7f`. |
| Task 2 | **confirmed** | Structured refusal transport and classification at `324bf75dee8630426c330d413bf187a06a64388d`, including existing wrapper traversal, prefix precedence and ordinary-error behavior. |

No blocking source or fixture defect was identified in these final units. These verdicts do not confirm the combined patch chain, full failure preservation, a shippable engine, real provider behavior or the final integration gate.

This review was independent and read-only except for this report. No source edits, delegation, merges, commits, installation changes or live provider calls were made. Task 5, including its separate recovery DAG, was not evaluated.

## Inputs and provenance

The complete approved plan was read: `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md`, SHA-256 `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.

Paths below use these roots:

- `M`: `~/Developer/zigmini-gateway-compaction-784504a7-model`.
- `R`: `~/Developer/zigmini-gateway-compaction-784504a7-refusal`.
- `E`: `.omo/evidence/gateway-provider-compaction/attempt-01` within the specified root.
- `B`: `/tmp/zgw-request-rules-d7b6cc2e`, the preserved read-only pristine/candidate pair.

Both source HEADs matched the requested final commits. Their only dirty entries were untracked handoff artifacts: task 1's DoneClaim and report-file list, and task 2's DoneClaim. The initial task 1 commit and its complete follow-up source/guard diff were inspected.

Independent `shasum -a 256` checks verified all **36 pristine/candidate manifest pairs**, 72 file hashes, against the revision 5 manifest. There were zero mismatches. The source pair was `B/5.1.35` and `B/5.1.35-zgw.5`, not the installed `.4` engine.

Independent plan/patch hashing matched the recorded provenance:

| Artifact | SHA-256 |
| --- | --- |
| Task 1 final patch | `9277d3d8bfb59a56f4c39e84cf68a66cb058309dfe0007fd3ff347858d38cdcd` |
| Task 2 patch | `a9e6ee6c0f49faf195995d988948d9455fb218a52a369c64ab082db704328dae` |
| Preserved request-rules patch | `9ed4923c6e71cac914be7d06d313d6e992f1bf6fadef5a9ed81d9e18948d9256` |

The requested commands were executed in the respective source worktrees:

```sh
git diff --check a547f246..HEAD
```

Both returned exit 0 with no whitespace diagnostics.

## Task 1 evidence

The entire `M/host/omo-check/patches/omo-5.1.35-compaction-model.patch`, actual loader, final guards, mutation driver and final receipts were inspected.

1. **Provider identity is now required.** Patch lines 73-81 require both a recognized provider identity and the corresponding model family. Unknown providers with familiar Claude/GPT IDs therefore have only the current-model candidate. Explicit cross-provider settings are resolved in the earlier explicit branch, not through this automatic preference. The five follow-up dispatch-level guards are in `M/test/unit/engine-compaction-model.guards.ts:27-31`. The final mutation artifact independently identifies both provider-boundary mutations as killed by the corresponding unknown-provider guards.
2. **Selection uses the session model and preserves explicit settings.** Patch lines 36-87 implement absent/`auto`, invalid fixed settings, exact explicit resolution, spent-provider rejection, availability filtering, provider eligibility and input/output capacity. Lines 124-136 forward the current limits model and input estimate through the extension runner. The real `_limitsModel()` caller returns the routed physical model when present, otherwise the session model. Guards exercise global/trusted-project/runtime precedence, untrusted projects, stored-default disagreement, session-model changes, explicit cross-provider dispatch and zero settings writes.
3. **Authentication stays asynchronous and request-time.** The patched core auth method calls `ModelRuntime.prepareRequest`; the extension path also prepares the selected provider before dispatch. The loader executes the real `prepareRequest` body and substitutes auth/provider I/O, not that body. Guards cover deferred auth, missing/expired auth, quota, organization/model denial and no alternative-model dispatch after failure. These are synthetic boundary classifications, not proof of account entitlement.
4. **Input is not shrunk to fit a selected candidate.** The patch removes the extension's initial bounding/pruning and overflow-shrinking retry. Capacity includes source messages, summary controls, system text, tool schemas and output room; a final transformed-request check precedes extension dispatch. Guards compare the actual early-user/assistant-tool/tool-result sequence, skip a small candidate, reject an explicitly small model, and reject post-transform growth. Current-conversation final apply/fit checks remain in the original session path; full application-state preservation belongs to task 3.
5. **SDK ownership and metadata are separated correctly.** The lane policy accepts only a syntactically explicit `provider/model` as its override escape hatch. `auto` does not take ownership from the SDK. Manual ownership, resume-off behavior and the existing cold-seed-overflow exception remain. Guards exercise the ordinary SDK-owned trigger cases. Selection metadata records requested values; observed model fields require `responseModel` and are not fabricated from the selection. Summary requests carry `streamKind: "auxiliary"` and prepared environment options.

### Fixture and mutation credibility

`M/test/fixtures/engine-compaction-model.ts:42-66` reconstructs original source windows, checks their hashes and applies the actual repository patcher. Its evaluator runs the shipped resolver, settings merge, runner wiring, extension summary path and request-preparation method. Registry, auth, provider I/O and several imported helpers are synthetic.

Independent inspection checked all **25 window hashes across 19 source records**. All 25 windows also matched the corresponding actual `.5` source ranges, disregarding only the read tool's presentation of the final newline. Applying the final patch to the reconstructed inputs produced seven changed modules without patch-context failure.

The loader exports only estimation functions from core `compaction.js`; its ordinary guards do not execute `completeSummarization`. The focused check below closes that specific core dispatch concern. It does not turn the fixture into a complete AgentSession/RPC integration test.

The final execution evidence is `M/E/task-1-provider-boundary.md`, `task-1-source-provenance.json`, `task-1-selection.json`, `task-1-rejected.json` and `task-1-mutation-seed4063377976.json`:

- 88 unit checks: 74 final model guards plus 14 existing request-rule checks; exit 0.
- Actual TypeScript compiler check: exit 0. The receipt explains the unavailable tsserver rather than claiming LSP success.
- Fixed tracked-file/history/package security checks: 3 passed, exit 0.
- Mutation seed **4063377976**: 8 sampled code mutations from 15 candidates, 8 killed, zero survivors, zero equivalent exclusions. Each artifact records the changed patch line and a named killing guard. Both provider-identity regressions are represented.
- The mutation driver runs an unmutated control, uses the existing seeded sampler and mutates the patch copied into a disposable tree. It does not merely randomize fixture inputs. All 74 behavior checks are mutation guards.
- Earlier slot-acquisition timeouts are explicitly excluded from successful evidence. The final receipt records scratch/cache removal and zero remaining owned processes. Those historical cleanup observations were not re-created as current process observations.

These passing suites were not rerun. Their receipts were accepted after correlating final source, guard assertions, patch identity and mutation artifacts. The initial 83-check result and earlier seeds are not substituted for the final 88-check result.

## Focused core check executed in this review

Reason: the task 1 loader does not expose the newly changed core `completeSummarization` dispatch body.

Invocation: one in-memory JavaScript `functions.eval` check, using the repository `applyPatch` output for the hash-verified core fixture. The exact executed probe calls and assertions were:

```js
await assertCore2.rejects(
  completeCore2(
    { provider: "public-provider", id: "public-model", contextWindow: coreInput2 + 19 },
    coreContext2,
    { maxTokens: 20 },
    fakeCoreStream2
  ),
  e => e.failure?.kind === "context_budget"
);
assertCore2.equal(coreDispatches2, 0);
await completeCore2(
  { provider: "public-provider", id: "public-model", contextWindow: coreInput2 + 20 },
  coreContext2,
  { maxTokens: 20, streamKind: "main", sessionId: "public-session" },
  fakeCoreStream2
);
assertCore2.equal(coreDispatches2, 1);
assertCore2.equal(coreSent2.options.streamKind, "auxiliary");
assertCore2.equal(coreSent2.context, coreContext2);
assertCore2.equal(coreSent2.options.affinitySessionId, "public-session");
```

`completeCore2` was constructed from the unchanged patched function body between `export async function completeSummarization(` and `async function transformSummarySource(`. The estimator and `normalizeContext` were imported from the preserved actual `.5` pi-ai modules. The normalized input contained `"public ".repeat(80)` as system text, a public read-tool schema and one public user message. Its estimate, `coreInput2`, was **165 tokens**.

Only surrounding dispatch/watchdog/retry/identity boundaries were synthetic: the stream recorded its context/options and returned a fixed public response; retry called the producer once; watchdog called its settlement callback; identity generation returned a public request ID; the server-search wrapper preserved its callback; duration functions returned 1000. No timer-based waiting or provider call was used.

Result: the 184-token window rejected 165 input + 20 output with **zero dispatches**. The exact-fit 185-token window dispatched **once**, retained the same context object and affinity, and forced auxiliary purpose even when the caller supplied main purpose. All assertions passed. This check does not verify watchdog behavior or the complete default-session call chain.

## Task 2 evidence

The complete `R/host/omo-check/patches/omo-5.1.35-compaction-refusal.patch`, actual module loader, final guards, mutation driver and receipts were inspected.

1. **Original wrappers preserve refusal identity.** Patch lines 10-18 make the existing predicate use `getClaudeSdkRefusal`, which traverses existing `original` wrappers. Actual `ClassifiedSdkError` construction stores that original error. The guards cover zero, one and two wrappers, with and without the retry-suppression prefix.
2. **Typed refusal precedes textual classification.** Patch lines 37-40 return the existing non-retryable other classification before parsing error text. Refusal explanations containing HTTP 429, connection-reset words or long-context entitlement words therefore cannot authorize retries, spent-account marking or account rotation.
3. **The real adapter produces structured stop details.** Patch lines 62-64 attach `stopDetails.type = "refusal"` and its explanation in the adapter's existing catch path. The existing error-message path preserves the prefix. The actual summary producer sees that AssistantMessage and creates its own `SummaryRequestError`; the fixture does not fabricate that producer error for the end-to-end adapter cases.
4. **Refusal wins over prefix and truncation approvals.** Patch lines 78-79 reject a refused `SummaryRequestError` before all later fallback approvals. Guards separately exercise prefix/transient/truncation combinations. Ordinary non-refusal fallback classifications remain unchanged by this narrow task; their removal is task 3.
5. **Ordinary errors and usage remain intact.** Guards retain HTTP 429 as retryable rate-limit, connection reset as retryable other, and null/unrelated-wrapper handling. Both normal lanes retain stop, summary text and usage input 11, output 7, cache-read 3, cache-write 2, total 23. Cost calculation is deliberately synthetic and is not billing evidence.

`R/test/fixtures/engine-compaction-refusal.ts:66-96` hashes pristine modules, applies the existing `.5` request-rules patch first, checks baseline hashes, then applies the refusal patch. It evaluates actual adapter, auth-attempt/auth-lane, failover, protocol/event-stream, summary producer and fallback code. SDK query, filesystem/auth/settings/executable boundaries are synthetic. At line 255 the summary-message boundary invokes the real adapter and consumes its stream; it is not a replacement refusal object.

Independent inspection verified all **13 pristine fixture hashes**. The refusal patch was also applied in memory to the four complete actual `.5` input modules. All four baseline hashes and all four output hashes matched `R/E/task-2-provenance.json`.

The final evidence is `R/E/task-2-verification.md`, `task-2-provenance.json`, `task-2-refusal.json`, `task-2-normal.json`, `task-2-security.json` and `task-2-mutation-seed851236399.json`:

- 72 unit checks: 58 refusal guards plus 14 existing request-rule checks; exit 0.
- Actual TypeScript compiler check and fixed security suite: exit 0; 19 security checks passed. The separate fixed scanner receipt covers 29 files with zero findings and no skipped inputs.
- Adapter cases cover both lanes, both refusal wire shapes and output before/after refusal. Assertions require dispatch 1 and retry/spent/failover/fallback each 0, an error terminal event, no done event and preserved partial text when present.
- Mutation seed **851236399**: 8 sampled code mutations from 10 candidates, 8 killed, zero survivors or equivalent exclusions. Artifacts include original-unwrapping removal, fallback-priority removal, stop-details corruption and ordinary-value traversal failures. The driver requires a passing unmutated control. All 58 behavior checks are guards.
- The receipt records completed commands and cleanup. Existing passing suites were not rerun, and these historical observations are not presented as new executions by this reviewer.

## Preserved .5 request contract

Neither unit edits the request-rules patch, request-rules injection implementation or `snapshot:false` configuration. The `.5` patch still forwards request purpose through ModelRuntime/extension metadata and awaits the Claude payload callback and both auth-lane `buildOptions` calls.

The existing 14 request-rule checks cover main/auxiliary/unspecified metadata, asynchronous callback replacement and rejection, ambient/OAuth lanes and resident per-attempt transformation. Task 2 additionally asserts one asynchronous payload callback per synthetic dispatch. Task 1 sets auxiliary purpose in both summary dispatch paths; the focused core check directly confirmed the previously unexercised path.

This is preservation of the unit-level `.5` contract, not proof of exactly-once rule injection through the final combined gateway/SDK request graph.

## Remaining mandatory gates

- **Task 3:** combine these final patch inputs and prove terminal non-refusal failure handling, normal-summary acceptance, common stale/revision/active-model-fit checks, pending input preservation, no emergency/checkpoint/overflow bypass, no false success or SDK invalidation, and remote-before/after-dispatch failure separation.
- **Task 4:** prove whole/split/repeated intent preservation in stored summary and actual next payload, latest-direction precedence, protected-block sizing/deduplication and native remote envelope handling.
- **Task 6:** connect all final patch hashes in order, verify intermediate inputs and final manifest hashes, and build/smoke the independently identified unbundled candidate. This review does not establish a combined task 1/task 2 candidate.
- **Task 7:** run the required candidate-backed gateway/RPC/contract/runtime tests at production geometry, resident/restart/active-work continuity, web and Android evidence, cleanup and separately authorized bounded Claude/GPT live checks. Unit fixtures do not discharge these gates.
- **Task 8:** verify the latest-dev integration tree with required type/full/runtime/mutation/security checks, obtain the scoped final gate review and complete the authorized single dev integration/push. This report is not that final review.

Task 5 remains a separate recovery track and is not marked passed or failed here. The approved plan's final F1-F4 checks and all release/production permissions also remain separate. No dev/main integration, release or deployment is claimed.
