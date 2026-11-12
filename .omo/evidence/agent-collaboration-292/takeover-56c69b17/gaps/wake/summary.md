# Gap wake 56c69b17: final reply for requests that end without a result

Base 6e9dea59. All commands ran under `bun run heavy <test|mutation>` with a minimal environment.

## Fail before (base src, new tests)
- fail-before-unit.log: WAKE-1..8 fail; TERM-1 fails on the new one-reply assertion (5 pass, 9 fail).
- fail-before-contract.log: Q-19 fails: timeout, A stays waiting_peer, the interrupted child has no reply activation.

## Pass after
- typecheck.log: exit 0.
- unit.log: test/unit/agent-collaboration-*: 299 pass, 0 fail.
- contract.log: test/contract/agent-collaboration-*: 23 pass, 0 fail.

## Mutation (fresh random seed)
- New suite test/mutation/agent-collaboration-final-reply.test.ts: MUTATION_SEED {"seed":3129414267,"candidates":12,"sampled":["reply-claims-completed","cancel-tree-replies-early","reject-no-reply","lineage-requires-result","claim-blocks-cancelled-reply","missing-no-reply","wake-list-ignores-direction","reply-to-final-parent"],"excluded":[]}
- Result: kills 8, survivors [], watchers 5/8 new guards (WAKE-1, WAKE-2, WAKE-5, WAKE-6, WAKE-7). Excluded/equivalent: none.
- Whole test/mutation/agent-collaboration-* run (mutation.log): 14 pass, 4 fail.
  - cancellation: anchor broken by this change (settle line now wraps the write); anchor fixed, rerun mutation-cancel.log: 3 kills, 0 survivors.
  - store guards (anchor `if (parent && this.db.query("SELECT id FROM agent_requests`) and admission (anchor `if (reservationId && unclaimed)`): both anchors are absent from base 6e9dea59 too (git grep HEAD finds none). Not caused by this change; not edited.
  - engine gaps: mutant decisions.ts:302 `.slice(1)` survives Q-07. The same seed 4075162677 on a pristine base tree also survives (mutation-gaps-engine-base-seed4075162677.log). Not caused by this change; not edited.
