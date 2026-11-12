# Gap: one definition of final collaboration request states

Base: b52701f3. Branch: gap/terminal-56c69b17.

- Final states, defined once in src/agent/collaboration-types.ts: AGENT_REQUEST_FINAL_STATES = completed, failed, cancelled, interrupted, version_conflict.
  unresolved_delivery is not final (an evidence recheck resolves it; never auto-retried).
- agentRequestRetryable: final and not completed (failed, cancelled, interrupted, version_conflict); retryOf stays main/operator only, same requester conversation.
- Migration: on open, agent_requests_child is dropped and recreated when its stored SQL lacks the current final-state list.

Evidence files:
- fail-before.txt: new unit tests against base src: 5 fail, TERM-5 (unresolved_delivery stays non-final, a behavior-preserving guard) passes.
- mutation-run-1.txt: test/mutation/agent-collaboration-terminal.test.ts, seed 4075165278, 7 sampled of 10, 7 killed, 0 survivors, 6/6 new cases are watchers.
- mutation-recovery-reanchored.txt / mutation-recovery-variant0.txt: existing recovery suite re-anchored to the shared SQL list; seeds 2690610956 and 1, 3/3 killed each, both variants of the busy-check target killed.
- regression.txt: typecheck OK; test/unit/agent-collaboration-*.test.ts 282 pass 0 fail; test/contract/agent-collaboration-*.contract.test.ts 17 pass 0 fail.
