# Task 18 F (failure injection): QA-T18-F

Same tree, engine, models and command as H.md (work contract: test/contract/work-stop-evidence.contract.test.ts on the real bridge harness).

| Injection | Inputs | Observed after (logs/contract-3.log, t18-contracts-final.log) | Before (fail-first) |
|---|---|---|---|
| Failed termination | work with a shell, a watch and an eval cell blocked in a synchronous child; fixture extension test/fixtures/t18-failing-source.ts registers a source that answers every session Stop with an execution it could not end (real engine path, injected failure) | receipt stopped [bash, terminal, eval t18_cell_f-block], failed [fixture fixture-holdout]; the blocked child of the cell is dead (the eval stop ends it for real); verdict broken / cancel_stop_failed with the failed item as evidence; one watcher alert; after reconcile the work is still not cancelled; 0 `cancel-stopped:` | no receipt existed (abort only) |
| Lost Stop answer | the engine receives and runs `interrupt`, its answer never reaches the gateway (proxy drops it) | the engine stopped the shell and the watch; no `owned-stop:` receipt; the watcher never closed the work (0 `cancel-stopped:`); housekeeping reconcile D1 later closed it as reconcile_cancel_unreachable from a state read that shows the session idle and waiting on nothing, and every transition happened after all jobs were dead | no receipt; abort only |
| Child unknown | cancel accepted, no child-task list and no lifecycle read | unit guards: verdict unknown / children_unknown (no close however long) | unchanged (usage leak 14 rule kept) |
| Duplicate Stop | a second interrupt cancel on the already cancelled work | no second transition, no second close (H) | n/a |
| Late result | `completed` report on the cancel command after the close | status stays cancelled (H, unit guard); a late `failed` report still sets failed (bug 72 guard kept) | code read, not run on the pre-fix tree: recordWorkUpdate let a terminal report on the latest (cancel) command replace `cancelled` with `completed` |
| Elapsed time alone | a work whose child task finished (known count 0) with a live shell, watch and cell; Stop | receipt stopped [bash, terminal, eval], failed []; cancelled once, after all jobs were dead | verdict cancel_stopped after 60 s while all three were alive, no receipt; the work was then stored cancelled (logs/fail-first-contract-3.log) |

Unit guards (test/unit/agent-isolation-t18.guards.ts, 12 cases): receipt pending / failed / lifecycle missing / lifecycle before the receipt /
lifecycle not quiet / quiet after the receipt, each with state and reason; cooperative cancel needs a quiet read after the run's stop; time alone
(10 days) never closes; lifecycle quiet rules; receipt parsing (an unreadable answer is one failed item); router sends `interrupt
{background:"session"}` never `abort`, stores the receipt, reads state; a quiet session_lifecycle event alone schedules the closing evaluation; the
late-success store rule; browser Stop receipts and the queue drop; engine registry, stopAll and interruptRunningTurn.
