needs-fix

# Task 3 independent verification

Task4 must not edit the shared engine files yet. One reproduced blocker remains: common apply checks the persisted candidate without the concurrent pending messages that it subsequently installs. The resulting active context can exceed the active model's capacity while compaction reports success.

This is per-unit verification, not the final gate review. Inspection date: 2026-10-21. All paths below are relative to `~/Developer/zigmini-gateway-compaction-784504a7-preservation`, unless stated otherwise. `V/` means `.omo/evidence/gateway-provider-compaction/attempt-01/`. `C/` means the reconstructed `@code-yeongyu/senpi/dist/core/`; `K/` means `C/extensions/builtin/compaction/`. Reconstructed line numbers include the model, refusal, and preservation patches in that order.

## Blocking finding

### B1. Common apply omits pending input from final active-model fit

**Requirement:** Approved plan task3, `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md:248-258`, requires common apply, final active-model fit, and exactly-once new input together. S2 requires rejecting candidates that do not fit without deleting old context or concurrent input.

**Exact source:**

- `host/omo-check/patches/omo-5.1.35-compaction-preservation.patch:1024-1040` changes the common acceptance boundary to use the current model and adds a post-await revision/identity check.
- Reconstructed `C/agent-session.js:6414-6424` passes only `pathEntries`, the candidate, extension origin, and the active model to `_wouldCompactionOverflow`. Its later identity check allows pending-persistence appends.
- `test/fixtures/engine/compaction-preservation/extensions--builtin--compaction--rejected-recovery.js.1.txt:9-33` contains the actual `wouldCompactionOverflow` implementation. It estimates `buildSessionContext([...pathEntries, simulatedCompactionEntry])`. Pending messages absent from the persisted branch cannot participate.
- Reconstructed `C/agent-session.js:6449-6463` subsequently builds the identity-deduplicated pending union and installs `[...sessionContext.messages, ...preservedPendingMessages]`. Even `estimatedTokensAfter` estimates only `sessionContext.messages`.
- The baseline windows containing these common methods are `test/fixtures/engine/compaction-preservation/agent-session.js.5800.txt:570-626`; the preservation patch supplies the changed acceptance checks.

**Independent reproduction:** I ran one targeted behavioral probe, not another suite. I loaded `test/fixtures/engine-compaction-preservation.ts` in memory. I changed only its synthetic concurrent user message from the short sentinel to `"PUBLIC_CONCURRENT_15 " + "public pending ".repeat(100000)`. I exposed the sum from its actual `compaction.estimateTokens` over the final active messages. I did not change any engine method, fit decision, model window, reserve, adapter decision, or persisted file.

The scenario was `{ concurrent: "pending", reason: "manual" }`. The existing fixture's real summary producer, common apply methods, session projection, fit helper, and identity-dedup code executed.

| Observation | Result |
| --- | --- |
| Active model context window | 200000 |
| Configured reserve | 16384 |
| Active input ceiling | 183616 |
| Actual final active-message estimate | 393019 |
| Accepted | true |
| Failure | absent |
| Stored compaction entries | 1 |
| Pending input copies | 1 |
| Text dispatches / remote dispatches / retries | 1 / 0 / 0 |
| Success checkpoint / SDK invalidation seam / continuation | 1 / 1 / 1 |

Thus pending identity preservation works, but the accepted context does not fit. This violates the required acceptance boundary before task4 starts. The SDK counter is the existing synthetic invalidation seam, not a claim about a resident SDK process.

The probe can be reproduced without editing product or test files:

```sh
cd ~/Developer/zigmini-gateway-compaction-784504a7-preservation
bun -e '
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = process.cwd();
let source = readFileSync("test/fixtures/engine-compaction-preservation.ts", "utf8");
source = source
  .replace(
    "content: \"PUBLIC_CONCURRENT_15\", timestamp: 15",
    "content: \"PUBLIC_CONCURRENT_15 \" + \"public pending \".repeat(100000), timestamp: 15")
  .replace(
    "return { accepted: terminal?.accepted === true, events, before, after:",
    "return { probeAfterTokens: holder.agent.state.messages.reduce((sum, message) => sum + compaction.estimateTokens(message), 0), accepted: terminal?.accepted === true, events, before, after:")
  .replace(
    "\"../../src/engine/apply-patch.ts\"",
    JSON.stringify(pathToFileURL(root + "/src/engine/apply-patch.ts").href))
  .replace(
    "\"./engine-compaction-refusal.ts\"",
    JSON.stringify(pathToFileURL(root + "/test/fixtures/engine-compaction-refusal.ts").href));
const js = new Bun.Transpiler({ loader: "ts" }).transformSync(source);
const fixture = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const modules = await fixture.load(root + "/src", root);
const result = await modules.run({ concurrent: "pending", reason: "manual" });
console.log(JSON.stringify({
  accepted: result.accepted,
  failure: result.failure ?? null,
  actualAfterTokens: result.probeAfterTokens,
  activeInputCeiling: 183616,
  pendingAfterCount: result.pendingAfter.length,
  storedCompactions: result.sourceAfter.filter(entry => entry.type === "compaction").length,
  counts: result.counts
}, null, 2));
'
```

**Required correction:** At common apply, validate the actual candidate context including the same identity-deduplicated pending union that will be installed. Preserve the existing stale/current-model/abort checks across asynchronous work. Reject an oversized final context with `context_budget`; do not save it, emit success, invalidate the SDK success seam, continue automatically, truncate input, or rewind concurrent input. Add a regression at this boundary and refresh the affected evidence and verified commit before independent re-verification. This report makes no product edits.

## Other task3 criteria

| Criterion | Independent assessment and evidence |
| --- | --- |
| Required commits exist | Confirmed. HEAD is `264bfc1e00ebbfaa400108d4de4347c3c6a8ff93`, directly above `a3099ef8e62558c973416d1cd13276a72070f8f0`, above input `36dddb53b1c668979f5e992480ba9167dd9d7360`. Both task3 commits include `CHANGELOG.md`. No missing commit blocker. |
| Strict text acceptance | Confirmed for the task3 contract: normal `stop`, no refusal, no `toolCall`/`toolUse`, and nonempty body after `extractTaskIntent`. Reconstructed `K/speculative.js:31-41,243-268`; preservation patch `:31-40,76-136`. Core default wraps the actual stream result with the same validator. The parser still permits plain untagged text; the approved contract does not require a particular prose/tag format. |
| Partial-output retry suppression | Confirmed by source and existing actual-producer evidence. Patch `:80` requires `attempt.content.length === 0` before a transient retry. `test/unit/engine-compaction-preservation.guards.ts:41-72` covers toolCall, toolUse, thinking, whitespace, the genuine empty-output retry control, and suppression-prefix control. `V/task-3-partial-output-review.md` records the pre-fix four-dispatch failure and final one-dispatch results. |
| Failure versus actual cancellation | Confirmed for inspected execution paths. Patch `:1020-1022,1041-1066` uses the actual signal for cancellation and passes structured failure through common rejection. Stored unsignalled-abort and signalled-abort scenarios distinguish them. The manual caller retains failure kind rather than replacing it with cancellation. |
| Remote pre/post dispatch separation | Confirmed at this unit scope. Patch `:943-976` introduces `accepted` / `ineligible` / `failed`; `K/index.js:322-328` propagates post-dispatch failure. Endpoint, Responses v2, and WebSocket retain native envelope handling. Existing machine rows cover quota, watchdog timeout, and malformed output on all three transports: remote 1, text 0, accepted false. Blocking endpoint failure has the same counts. |
| No lossy checkpoint/emergency/overflow recovery | Confirmed in the inspected patch chain. `K/index.js` removes deterministic recovery; preservation patch `:835-918` removes context-event reduction and emergency pruning; `K/context-reduction-handoff.js:18-20` aborts on failure without resume. The prior model patch `:155-255` removes initial history bounding and overflow shrinking from summary generation. The old helper files remain fixtures, but these routes no longer invoke them to accept a failure. |
| No rewind of concurrent input | Confirmed for stored stale-revision and replacement scenarios and common rejection source. Old model-visible projection, source-ID records, and pending identities are separately asserted, not by whole-object immutability. `test/unit/engine-compaction-preservation.guards.ts:6-17,103-127`; `V/task-3-preserved.json`. |
| Exactly-once pending input | Confirmed for tested pending identities, including duplicate references. Common union uses a `Set` and agent order. This does not establish capacity fit; B1 independently demonstrates that distinction. |
| Final active-model fit | **Fails: B1.** Current-model selection and post-await identity checks exist, but the final installed pending union is omitted from the estimate. Existing small-pending success guards assert acceptance/counts without checking this larger final context. |
| No success actions after rejected summary | Confirmed for the stored rejected/cancelled cases: all 60 rows have zero stored compactions, accepted events, checkpoints, invalidations, and continuations. Both context-handoff observations preserve messages and have zero continuations. B1 is an incorrectly accepted candidate and therefore reaches success actions. |
| Idle failure and breaker handoff | Confirmed by source and stored warm/core/blocking scenarios: inherited failed warm work is terminal, without a replacement dispatch. Breaker context handoff aborts without compacting or reducing input. |

## Provenance and fixture validity

- The approved plan SHA-256 independently matches `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.
- The actual preservation patch independently hashes to `17995b01598c9e98aa55baf70a4f7b97dcd7ced85d18fa684be1f9bf63165773`. The model and refusal patches independently match `V/task-3-provenance.json`.
- I reconstructed all 70 fixture windows from 62 source entries, including explicit whitespace restoration, and verified every window hash. The exact model/refusal/preservation chain applies in memory. All 14 complete task3 input/output files match their recorded pre/post hashes. `agent-session.js` and `extensions/types.d.ts` are sparse windows, so their concatenated fixture hashes are not comparable to whole-file hashes. Their window hashes and exact patch application pass.
- `V/task-3-provenance.json` records the reconstructed `.5` engine baseline and 36 manifest files with zero mismatches. I verified the committed source-window and patch-chain evidence; I did not independently rebuild all 36 manifest files from a separate pristine installation. No installed engine was modified.
- `test/fixtures/engine-compaction-preservation.ts:67-162` loads shipped module bodies and exact AgentSession methods. Missing imported fixture modules are tracked even if a product catch handles the error. `:207-224` supplies append-only synthetic persistence but uses the actual session projection. `:297-322,344-353` supplies external stream/fetch responses rather than replacing remote accept/failure logic. The imported refusal fixture executes the actual SDK boundary, classification, failover, and stream modules.
- Auth/settings, network responses, persistence, SDK invalidation, and clocks are synthetic boundaries. The simplified Responses converter is not evidence of the final real outgoing GPT payload. I accept the remote unit evidence only for adapter result handling and common apply, not provider-wire fidelity, recall, or resident SDK behavior. No fixture fabricates the final fit calculation; the independent probe executes that calculation and exposes its failure.

## Checks, machine artifacts, and cleanup

- Independently ran `git diff --check HEAD^ HEAD`: exit 0. The inspection command containing an initial process-table filter had an `awk` syntax error; I replaced the filter with an in-memory process-table filter. That inspection error is not a product or test failure.
- Reused unchanged passing results instead of rerunning suites: final preservation unit suite 71 passed; preceding combined engine guards 216 passed; genuine TypeScript typecheck exit 0. Exact commands, earlier failed attempts, and the final correction are recorded in `V/task-3-verification.md` and `V/task-3-partial-output-review.md`. These are prior execution receipts, not fresh suite executions by this verifier. The earlier receipt's 65/54 counts are superseded by the final guard/artifact state.
- Parsed machine artifacts: `V/task-3-accepted.json` has 9 accepted observations; `V/task-3-preserved.json` has 60 rejected/cancelled observations plus 2 context observations. The final unit total of 71 agrees with those observations.
- Inspected every result in `V/task-3-mutation-seed3595647934.json`: seed `3595647934`, 8 actual code mutants, 8 assertion kills, 0 survivors, 0 timeout kills. One precisely identified refused-error transient-flag mutant is excluded with a valid refusal-first rationale. The partial-output content-gate inversion is killed by the actual producer guard. The earlier failing seed is retained. The mutation driver uses the existing runner, bounded sampling and deadlines; 71 behavior guards meet the required 20% ratio.
- `V/task-3-security.json` records 89 scanned files and zero findings. The fixed 19-test security run is recorded in the verification receipt. No private values are reproduced here.
- `V/task-3-cleanup.json` records completed supervisors, zero standing watches, zero owned processes, and removed original/follow-up temporary roots. I independently confirmed that all three named temporary roots are absent and found no matching task3 test/mutation processes in the process table. No pending task3 monitor or incomplete cleanup is evidenced.
- This verification created no monitor, server, browser tab, temporary file, or child task. The single targeted probe ran in memory and settled. No live provider calls, commit, merge, or product edits occurred. Only this report was written.

## Task4 decision

**Blocked by B1.** All other inspected per-unit criteria have supporting evidence within the limits above. Task3 needs a pending-aware final-fit correction, its regression evidence, and a verified committed increment before this verdict can become `confirmed`. Task4 must read this verdict and wait for that confirmation before editing shared engine files. Candidate packaging, real gateway/RPC/provider/UI verification, and final integration gates remain later plan tasks; they are not substituted for this missing unit criterion.
