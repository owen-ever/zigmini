# Bug 674 mutation run

- Command: `bun run heavy mutation --clean-env -- perl -e 'alarm shift; exec @ARGV' 600 bun test test/mutation/work-recovery.test.ts`, run from the worktree. `ZGW_MUTATION_SEED` was unset (`--clean-env`), so the seed is fresh and random.
- Seed: **1375571272**. Replay: `ZGW_MUTATION_SEED=1375571272`.
- Candidates: 65 (the regions of `test/unit/work-recovery.guards.ts` `MUTATION_REGIONS`, now including the bug 674 lines, operators of `test/fixtures/mutation.ts` plus `RELATIONAL_FLIP`), minus 2 existing EQUIVALENT entries (bug 655, unchanged, both still match a candidate).
- Sample: 16 mutants (the suite's default count). Time: 14258 ms. Exit: test 1 pass, 0 fail; heavy exit 0.
- Result: **killed 16/16, survivors: none**. No new EQUIVALENT entries.
- Runner JSON: `.omo/evidence/mutation/2026-12-22T012641.562Z-work-recovery-seed1375571272.json`.

| Mutant | Where | Verdict | Killed by |
| --- | --- | --- | --- |
| `src/work.ts#statement-deletion#0#this.rechecks.set(workId, timer);` | line 1254 | killed | the rechecks stop when a late answer or another read of the work arrives |
| `src/work.ts#relational-flip#0#if (generation !== this.generation \|\| (this.appliedAttempts.get(workId) ?? 0) > missed) return;` | line 1226 | killed | an open answered after the bound, then a hard refusal of the read |
| `src/work.ts#statement-deletion#0#if (prior && !prior.missed) return prior.promise;` | line 982 | killed | a command that waits for the unanswered open goes out with the open sent again, whatever the first one says |
| `src/work.ts#equality-flip#1#if (newest !== opening && newest?.promise === opening.promise) return;` | line 1037 | killed | a command that waits for the unanswered open goes out with the open sent again, whatever the first one says |
| `src/work.ts#statement-deletion#0#this.refuse(workId, error);` | line 1238 | killed | get_state of work 2 is refused for now |
| `src/work.ts#statement-deletion#0#return run;#copy2` | line 1104 | killed | a healthy engine |
| `src/work-recovery.ts#statement-deletion#0#return Promise.race([answer, missed]).finally(() => clearTimeout(timer));` | line 22 | killed | get_state of work 2 never answers until minute 20, then only a later attempt is answered |
| `src/work.ts#negation-removal#0#if (prior && !prior.missed) return prior.promise;` | line 982 | killed | open_session of work 2 never answers until minute 20, then only a later attempt is answered |
| `src/work.ts#equality-flip#0#for (const command of this.store.listWorkCommands(work.id)) if (command.delivery === "sending") this.store.setWorkCommandDelivery(command.id, "unknown", { error: "gateway_restarted" });` | line 1558 | killed | a command that was being sent when the gateway went away is unknown, and a delivered one stays delivered |
| `src/work.ts#negation-removal#2#if (!entries \|\| !this.current(workId, binding) \|\| !this.applies(workId, attempt)) return;` | line 1300 | killed | a healthy engine |
| `src/work.ts#logical-flip#0#if (status === "ready" && this.omo.currentStatus !== "ready") return;` | line 1523 | killed | a healthy engine |
| `src/work.ts#statement-deletion#0#this.recheck(workId, generation, recheckMs);` | line 1222 | killed | get_state of work 2 never answers until minute 20, then only a later attempt is answered |
| `src/work.ts#boolean-flip#0#await answered(this.omo.command("list_sessions", { include_workers: true }), "list_sessions", READ_TIMEOUT_MS);` | line 1552 | killed | recovery ends after every work was read or missed its bound |
| `src/work.ts#equality-flip#0#if (status === "ready" && this.omo.currentStatus !== "ready") return;` | line 1523 | killed | one work at a time |
| `src/work-recovery.ts#statement-deletion#0#return started;` | line 55 | killed | the order |
| `src/work.ts#negation-removal#0#if (!this.ready \|\| generation !== this.generation) return;#copy2` | line 1562 | killed | a healthy engine |

## Bug 674 lines in the candidate set

These mutants of the changed lines are candidates (from enumerating `MUTATION_REGIONS` with the same operators). This run's seed sampled one of them, the `relational-flip` of the late-refusal check, and the new guard "an open answered after the bound, then a hard refusal of the read" killed it.
- `if (generation !== this.generation || (this.appliedAttempts.get(workId) ?? 0) > missed) return;`: equality-flip, logical-flip, relational-flip
- `this.refusedRead(workId, generation, recheckMs, late);`, `this.fail(late);`: statement-deletion
- `if (this.opening.get(work.id)?.promise !== opening.promise) void this.recover(work.id, generation);`: equality-flip
- `const sighting = attempt > (this.uiSightings.get(workId) ?? 0);`: relational-flip
- `this.uiSightings.set(workId, this.attempts);`: statement-deletion
- the body of `refusedRead` (statement deletions and flips of the recheck branch)

Per the one-run rule I did not run a second, targeted run (`ZGW_MUTATION_ID`). Later runs with new seeds sample the other bug 674 mutants.
