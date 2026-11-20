# Task 3, attempt 2 - mutation sentinels

Worktree, HEAD (`cf3f5deda30ac8087d808d38b8e93baca61b6599`, changes uncommitted) and candidate engine: as in `H.md`.

## Sentinels
`test/mutation/agent-isolation-t03.test.ts` mutates the regions in `MUTATION_REGIONS` of `test/unit/agent-isolation-t03.guards.ts`, and the 13 GUARDS run against each mutated copy of `src/` and `host/omo-bridge/`:
- `src/agent/tool-delivery.ts`: heldInputMatches, bindHeldOperation (fail closed), continueOnce, resumeAnswer, the binding call before policy, and the deliverer's `continued` record.
- `src/agent/tool-permissions.ts`: existingRequest, deliveryTarget (with the binding), inputSeqOf (owner input, root reply run, continuation), bindOrigin (refuses unmapped ids), continued.
- `src/hub.ts`: the request route's origin (no provisional message, 409 `tool_request_origin_unknown`).
- `host/omo-bridge/agent-tool-request.ts`: callInputId and signedToolContext (the signed native input).

Operators: equality flip, logical flip, negation removal, boolean flip, literal swap, return change, statement deletion. Each run draws a fresh seed, and `ZGW_MUTATION_SEED` replays it. A mutant whose guards never finish counts as killed with verdict `timeout`.

The t03 engine patch (agent-session.js, connection-handler.js) is not mutated, because each mutant would need a full engine clone. The origin contract asserts it on a real clone, including the new rule that refuses an execute expectation without a clientInputId.

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=<EVIDENCE>/task-3/attempt-2/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t03`
Sweeps add `ZGW_MUTATION_COUNT=500`, which samples every candidate.

## Runs (all kept, failures included; JSON in `mutation-runs/`)
| log | seed | sample | result |
| --- | --- | --- | --- |
| logs/mutation-sweep-1.log | 360729382 | 138 of 138 | exit 1, 134/138. Survivors in `callInputId`: deleting the final `return null`, changing it to a string, `&&` -> `\|\|` in the user-message test, and `&&` -> `\|\|` in the loop guard. I added guard cases: a call with no user ancestor, a call after a tool result and a custom entry, and a looping chain. |
| logs/mutation-sweep-2.log | 2020429543 | 138 of 138 | exit 0, 138/138 |
| logs/mutation-final.log | 657742641 | 16 of 138 | exit 0, 16/16 (before the reply-run change) |
| logs/mutation-sweep-3.log | 50751662 | 139 of 139 | exit 1, 137/139, after the inputSeqOf reply-run branch. Survivors: the two `&&` -> `\|\|` flips in `positive`. I added guard cases: a reply admitted before any owner message (`ownerInputRevision` 0) and an owner record whose `message_seq` is a string. |
| logs/mutation-sweep-4.log | 1121075504 | 139 of 139 | exit 0, 139/139 |
| logs/mutation-final-2.log | 836423311 | 16 of 139 | **exit 0, 16/16 killed, 0 survivors (final tree)** |

Equivalent mutants excluded: none (`EQUIVALENT` is empty).

## Case count (attempt 2)
- New todo-3 test cases: 23. That is 13 guards and 2 tests in `test/unit/agent-isolation-t03.test.ts` (held request; tool rows T074/T075/T078), plus 8 scenarios in `test/contract/agent-tool-origin.contract.inproc.ts`.
- Mutation sentinels: the 13 guards. 13/23 = 57%, which is at least ceil(23 x 0.20) = 5.
- Existing tests edited to model the fail-closed contract, which adds no new cases: see `doneclaim.json` risks.

Local only: `test:mutation` is not part of `test:all` or CI.
