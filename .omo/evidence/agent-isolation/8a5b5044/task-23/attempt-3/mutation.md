# Todo 23 attempt 3 - mutation
Command (dev slot launcher at 93896538, kind mutation): ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_BUDGET_MS=3000000 bun test test/mutation/agent-isolation-t23.test.ts.
Regions: todo-23 lines (attempts 1-2) + attempt 3: closePendingRequests, closeCollaborationCards, the Store close line, finalRepliesQueued,
the Hub Store hook line and the wake's inbox refresh (232 candidates).
Pre-gate: a3-mutation-pre 229/232 (finalRepliesQueued x2, wake refresh) -> 2 guards -> a3-mutation-pre2 232/232.
Final bytes: MUTATION_RESULT seed=1650821956 killed=232/232 ms=157704 and MUTATION_RESULT seed=732512104 killed=232/232 ms=156649; 0 survivors; EQUIVALENT none. Evidence: attempt-3/mutation-runs/.
Sentinels: 54 unit guards (all in the mutation guard set) of 54 + 6 contract cases = 90% (>= 20%).
Hand removals for lines the unit guards cannot reach (real-engine only): F2 catch -> T23-G fails; Hub final-reply wake -> T23-R fails.
