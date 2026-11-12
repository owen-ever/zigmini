# Q-10 restart gap: real gateway process

Test: `test/contract/agent-collaboration-gaps-restart.contract.test.ts`
Watcher: `test/mutation/agent-collaboration-gaps-restart.test.ts`
Crash seam: `src/test-crash.ts` (`ZGW_TEST_CRASH_AT=<point>`; production never sets it). At the named point the
gateway writes `ZGW_TEST_CRASH_POINT <point>` to stderr synchronously and stops itself with SIGSTOP; the test then
sends SIGKILL and starts a second `bun src/main.ts` on the same isolated home without the variable.

| Boundary (crash point) | Seam location | Observed after restart | Fail before / pass after |
|---|---|---|---|
| `collaboration.admission.before-commit` | inside the `acceptAgentRequest` transaction, after every row is written (`src/store.ts`) | no request, no activation, no collaboration event, B never called | mutant `admission-autocommit` (no transaction) killed: request row survives the kill |
| `collaboration.admission.after-commit` | after `acceptAgentRequest` returns, before dispatch and the HTTP reply (`src/agent/collaboration.ts`) | the restarted gateway dispatches the queued request; completed, 1 result, 1 reply | mutants `recovery-skips-dispatch`, `recovery-marks-queued-unknown` killed |
| `collaboration.input.rpc-written` | right after the `prompt` RPC frame is written, before its receipt (`src/hub.ts` `prompt`) | `delivery_unknown` + `unresolved_delivery` at restart; one input, one admission, never sent again; later evidence recheck ends it `interrupted` (result_missing) | mutants `recovery-ignores-attempted`, `recovery-interrupts-uncertain` killed |
| `collaboration.result.committed` | right after `finalizeAgentActivation` commits the result (`src/hub.ts` `finalizeCollaboration`) | A receives the reply exactly once from the restarted gateway; B's turn is closed | production defect found: `run4-explore-all.raw.log` fails (`openTurns.B` true); fixed in `src/hub.ts` `recoverConversation`; `run5-after-fix.raw.log` passes; mutants `recovery-leaves-finished-turn-open`, `result-commit-drops-reply` killed |

Production fix: `Hub.recoverConversation` reconciled consumption evidence for an authored (collaboration) turn and
returned. A native run that had already finished while no gateway was attached sends no later `agent_end`, so its
turn stayed open and the target conversation refused every later dispatch. Recovery now calls the same
`settleMainTurn` path when the reopened session is not streaming; that path re-checks idle state, `ownedInFlight` and
the ledger before it settles and completes the turn.

Files:
- `restart-matrix.json`: per-boundary outcome from `final-contract.raw.log`.
- `run1`..`run3`: exploration (home layout and fence fixes in the test, no product change).
- `run4-explore-all.raw.log`: before the fix; `run5-after-fix.raw.log`, `final-contract.raw.log`: after.
- `mutation2.raw.log` (fresh seed 3822984270) and `mutation3-seed7-coverage.raw.log` (reproducible seed 7): together
  all seven candidates, 8 kills, 0 survivors. `mutation1.raw.log`: anchor error in the watcher itself, fixed.
- `regress-unit.raw.log` (114 pass), `regress-contract.raw.log` (12 pass), `typecheck.raw.log` (exit 0).
