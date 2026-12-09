# Todo 23 attempt 2 - mutation
Command (dev slot launcher, kind mutation): ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_BUDGET_MS=3000000 bun test test/mutation/agent-isolation-t23.test.ts.
Regions: todo-23 lines only (attempt-1 regions + attempt-2 code: revoke hook and endRevokedCardRequests, F3 branch and endRefusedParkedContinuation,
endHeldOnOwnerStop and the Hub Stop call, rejectStageInput, the F5 refusal, the session retire filter, the bridge settle).
Final bytes: MUTATION_RESULT seed=1393002476 killed=226/226 ms=147525 and MUTATION_RESULT seed=897204807 killed=226/226 ms=145759; 0 survivors each; EQUIVALENT none. Evidence: attempt-2/mutation-runs/.
Pre-gate iterations: a2-mutation-pre 217/228 (11) -> guards + removal of duplicated conditions -> pre2 222/227 (5) -> pre3 219/219 ->
bridge rule narrowed -> pre4 225/226 (1, the "already ran" check) -> guard -> final 226/226 twice.
Sentinels: 51 unit guards (all run under mutation) of 51 + 3 contract cases = 94% (>= 20%).
