# Task 3 partial-output retry review

Review baseline: `a3099ef8e62558c973416d1cd13276a72070f8f0`.
The product correction is one added patch line in `K/speculative.js`: a transient retry now requires `attempt.content.length === 0`, not an empty trimmed text projection.

## Reproduction

The actual producer, summary stream, retry classifier, retry loop and common application methods execute from the task-local source fixture. Only the retry timer is replaced: its registered callback resolves on a microtask and its scheduling is counted. No retry decision or helper is duplicated. There are no sleeps, polling or live calls.

The first proposed transient fixture used `connection reset by peer`. The actual upstream retry classifier does not recognize that text as transient. The positive control exposed this: four negative cases passed, but the expected pre-output retry control failed. The fixture was corrected to `HTTP 503`, which the actual classifier recognizes.

On the uncorrected product patch, this command exited 1:

```sh
bun test test/unit/engine-compaction-preservation.test.ts -t 'actual producer'
```

All four partial-output cases made four dispatches instead of one: `toolCall`, `toolUse`, nonempty `thinking`, and whitespace-only `text`. The empty-content positive control passed with four dispatches and three scheduled retries.

## Corrected behavior

| Provider error content | Dispatches | Scheduled retries | Accepted |
| --- | --- | --- | --- |
| toolCall only | 1 | 0 | false |
| toolUse only | 1 | 0 | false |
| nonempty thinking only | 1 | 0 | false |
| whitespace text only | 1 | 0 | false |
| empty array, transient HTTP 503 | 4 | 3 | false |
| empty array with retry-suppression prefix | 1 | 0 | false |

The test also checks unchanged old working-context projection and source-ID records, pending input exactly once, and zero success checkpoint/event, SDK invalidation or automatic continuation. The positive control checks that every retry uses the same model.

Any returned content block is conservatively treated as output, including an empty block scaffold. This narrows retry eligibility; it does not broaden it. The existing retry count and policy are unchanged when no block was returned.

## Verification

- `bun test test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-model.test.ts test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts`: exit 0, 216 passed at the first corrected increment, including all 146 prior guards.
- `bun test test/unit/engine-compaction-preservation.test.ts`: exit 0, final 71 passed after adding the retry-suppression control.
- `bun run typecheck`: exit 0, genuine TypeScript 7 `tsc --noEmit`. The unavailable tsserver was not replaced.
- The full layered patch applied exactly, and all 11 JavaScript outputs passed parsing.
- `bun scripts/mutation-run.ts engine-compaction-preservation`: final exit 0, fresh seed `3595647934`, eight actual code mutants killed, zero survivors and zero timeout kills. The length-gate inversion was killed by the actual toolCall producer test.

All 71 behavior tests are guards, or 71/72 including the mutation driver (98.61%). The existing runner used the shared mutation slot followed by a task-local lock, 150-second file/total limits, 120-second bundle budget and 10-second child limit.

The earlier mutation seed `3110802813` failed with two survivors; its receipt remains. One changed the redundant transient flag on an already-refused error. That mutant is explicitly excluded with its exact ID and rationale: the refused flag, structured refusal and refusal-first gates still produce the same terminal compaction behavior. The other changed the error-message fallback operator and could remove the machine retry-suppression prefix. It was not excluded. An actual producer-boundary prefix guard now detects that loss.

The new tests and final evidence are in `task-3-preserved.json` and `task-3-mutation-seed3595647934.json`. The final fixed scanner and cleanup receipts are kept alongside them. No previous patch, manifest, gateway/TPS code, live installation or task ownership changed. Candidate/UI/provider and parent integration gates remain open.
