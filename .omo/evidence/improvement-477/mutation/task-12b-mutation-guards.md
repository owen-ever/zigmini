# Improvement 477 todo 12 (part 2): mutation guards for the scheduled-run loop, the settings API and main's proposals

Branch `feat/scheduled-runs-477-4bbda703-t12b`, base HEAD `2b26a527` (part a `8b047133` merged). No production code changed.

## Files

- `test/unit/scheduled-runs.guards.ts`: regions for `src/schedule/runs.ts` (19 functions), `src/schedule/api.ts` (13), `src/schedule/proposals.ts` (5) and the proposal parts of `src/store.ts` (6), `src/work.ts` (3) and `src/decisions.ts` (4). New guard exports `LOOP_GUARDS` (12), `API_GUARDS` (7) and `PROPOSAL_GUARDS` (7). `GUARD_SETS` now maps a file to a list of exports: `runs.ts` gets the loop set, `api.ts` the API set, `proposals.ts`, `work.ts` and `decisions.ts` the proposal set, and `store.ts` the part-a store set plus the proposal set.
  - Loop guards use a real Store, a fake content runner the guard resolves, and recording admission, dispatch, notify and publish ports.
  - API guards use a real Store behind a wrapper that can inject store errors, a fake loop, a fake content runner and a header-based owner check.
  - Proposal guards go through the real WorkRouter tool surface, the real DecisionService card answer with the real owner check (AgentToolClients), the settings API and the Store. Only the engine session list is a fake.
- `test/unit/scheduled-runs-guards.test.ts`: a new unit runner, shaped like `work-bounds-guards.test.ts`. It runs every guard set once against the real source, so `bun run test:all` (`test-split.ts unit`) runs all 41 guards.
- `test/mutation/scheduled-runs.test.ts` has five changes:
  - It takes the guard lists from `GUARD_SETS`.
  - The `sql-state-swap` operator also swaps `'open'` and `'conflict'`, for the proposal list query and the dismiss update.
  - EQUIVALENT gains 8 entries (now 15).
  - The part-a script-runner EQUIVALENT id is moved (see below).
  - The target text is updated.

### Part-a region kept whole after a source change

Commit `ce52e304` (the t5 fix "late pipe error", merged into this branch after part a) turned `if (typeof first === "string") return ...` in `script-runner.ts` into a block. Part a's 8-line region from that anchor then lost its last lines, and its EQUIVALENT id stopped matching (a stale-id check found it before the run). Two changes fix this:

- The region is now 12 lines, so it again reaches `return screenOutput(stdout);`.
- The EQUIVALENT entry is now on the new mutant `return { kind: "failed", reason: \`script_kill:${first}\` };` (statement deletion), with the same reason. The string is destructured, then the ending branch awaits the same `ending.done` and gives the same `script_kill` reason.

## Selection (light)

- `bun scripts/mutation-run.ts --list scheduled-runs`: `MUTATION_SELECTED scheduled-runs.test.ts <- name`. This command writes no evidence.
- `bun scripts/mutation-run.ts --list` (changed files since origin/dev): evidence `.omo/evidence/mutation/2026-12-17T084004.058Z-mutation-select.json`. That run printed `MUTATION_ANCHORS checked=3226 missing=1`. The missing anchor is in another suite, see "Found outside this scope".

## Runs (heavy, all candidates, `bun run heavy mutation --clean-env -- env ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_FILE_S=3000 bun run test:mutation scheduled-runs`)

Candidates: 529 enumerated, 15 EQUIVALENT, 514 run.

| Run | Seed | Result | Notes |
| --- | --- | --- | --- |
| 1 (finding) | 1886233935 | killed 512/514, survivors 2, exit 1 | `2026-12-17T095346.514Z-scheduled-runs-seed1886233935.json` |
| 2 (final, fresh seed) | 995368098 | **killed 514/514, survivors 0**, exit 0, 402 s | `2026-12-17T100946.014Z-scheduled-runs-seed995368098.json` |

The two survivors of run 1 were real gaps in the guards, not equivalent mutants:

- `api.ts:143`, statement deletion of `if (!path.startsWith(\`${SCHEDULED_RUNS_PATH}/\`)) return null;`. The route check only tried paths that the slice still refused. The guard now also checks `${base}-archive`: without the line, that path became the schedule id `archive`.
- `runs.ts:234`, statement deletion of `if (!release) return "scripts_busy";`. No guard ran the loop with all four script slots taken. The slots guard now takes four slots, then checks that a timer tick and run now start no script (`scripts_busy`), while a text schedule still runs.

Final run, by file: api.ts 164, runs.ts 95, store.ts 91 (35 part a + 56 proposal), run-time.ts 58, proposals.ts 39, script-runner.ts 28, decisions.ts 23, work.ts 16. Verdicts: 505 killed, 9 timeouts (a hang counts as a kill, as in part a):

- api.ts `const to = run.rule.kind === "once" ? ...` flipped: `occurrences` up to infinity for a daily rule.
- api.ts deletions of `this.testing.add(run.id);`, `if (this.testing.has(run.id)) ...` and `if (!release) return fail("scripts_busy", 409);`: a second test run starts and waits on a content run the guard never ends.
- api.ts deletions of the method list check and of `return await this.runNow(run);`: a request falls through to the test run, which waits the same way.
- The three hangs from part a: run-time.ts `hi - lo > 1`, and in script-runner.ts the deadline return and the `group_alive` return.

## EQUIVALENT entries added (8)

| Mutant | Why no input can observe it |
| --- | --- |
| runs.ts `this.held.delete(keyText(occurrence));` deleted (settle, empty) | `held` is read only by reapStale for running rows. The row was just finished `skipped_empty`, and an occurrence key is never claimed again. |
| same line, `#copy2` (settle, failed) | Same reason; the row was just finished `failed`. |
| runs.ts `this.held.delete(id);#copy2` (endStart) | Same reason; the row was just finished `failed`. |
| runs.ts `this.held.delete(id);#copy3` (tryStart after admission) | Same reason; the admitted finish made the row `started`. |
| runs.ts `startedAt === null \|\| workId === null` -> `&&` | `openStartedOccurrences` returns only started rows joined to their work. The one UPDATE that writes `started` sets `work_id` and `started_at` together, so neither is ever null. |
| api.ts second `\|\|` -> `&&` in `bad !== null \|\| (kind check) \|\| typeof content !== "string"` | `contentError` returns null only when the kind is text or script and the content is a string. So both later operands are false whenever `bad` is null. |
| api.ts `Extract<ScheduleCheck, { ok: false }>` -> `ok: true` | A type annotation; Bun strips it. |
| proposals.ts `if (!shown) throw ...not_found` deleted | `parse` already threw `not_found` for a missing schedule and gives fields for create and update. `propose` reads the same schedule again synchronously, so `shown` is never null. |

## Failure proof (same seed, one new guard removed, not committed)

The loop guard `past-the-work-time-limit-one-cooperative-cancel-and-one-notice-not-at-the-limit` was removed from `LOOP_GUARDS`, with a backup kept outside the worktree. In the final run this guard killed the mutant below.

Command: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=995368098 'ZGW_MUTATION_ID=relational-flip#0#if \(now <= Date\.parse' bun run test:mutation scheduled-runs` (exit 1)

```
MUTATION_ID_FILTER pattern=relational-flip#0#if \(now <= Date\.parse kept=1 of=514
MUTATION_SEED seed=995368098 sample=1 candidates=514 excluded=15
MUTANT {"file":"src/schedule/runs.ts","line":355,"operator":"relational-flip","before":"if (now <= Date.parse(occurrence.startedAt) + occurrence.workLimitMin * 60_000) continue;","after":"if (now < ...) continue;","verdict":"survived","killedBy":null}
MUTATION_RESULT seed=995368098 killed=0/1 survivors=1 ms=821
MUTATION_FILE_FAILED file=scheduled-runs.test.ts seed=995368098
```

The guard file was restored from the backup, and `cmp` reported it identical. Result JSON: `2026-12-17T101010.889Z-scheduled-runs-seed995368098-failure-proof-time-limit-guard-removed.json`.

## Test counts (mutation guards vs plain tests)

New improvement 477 plain test cases in this tree (`bun test`, clean `env -i`, 137 pass, 0 fail):

| File | Cases |
| --- | --- |
| `test/unit/scheduled-run-time.test.ts`, `scheduled-runs-store.test.ts`, `scheduled-runs-script.test.ts`, `config-timezone.test.ts` | 85 (part a count) |
| `test/unit/scheduled-runs-api.test.ts`, `scheduled-runs-loop.test.ts`, `scheduled-runs-proposal.test.ts` | 52 |
| total plain | 137 |

No `scheduled-runs-web` test or scheduled-runs contract test exists in this tree; other lanes have them.

| Guard set | Guards |
| --- | --- |
| TIME_GUARDS, SCRIPT_GUARDS, STORE_GUARDS (part a) | 3 + 6 + 6 = 15 |
| LOOP_GUARDS, API_GUARDS, PROPOSAL_GUARDS (part b) | 12 + 7 + 7 = 26 |
| total guards | 41 |

Ratio by executed cases: 41 / (137 + 41) = **23.0%**; the target is 20%. The unit runner runs the 41 guards once each as test cases (41 pass, 0 fail, 1.9 s). These are the same 41 guards, not more plain cases.

## Checks

- `bunx tsc --noEmit`: exit 0.
- `env -i ... bun test test/unit/scheduled-runs-guards.test.ts`: 41 pass, 0 fail.

## Found outside this scope (not changed here)

`bun scripts/mutation-run.ts --list` reports `MUTATION_ANCHOR_MISSING anchor_missing src/work.ts at=test/unit/work-retitle.guards.ts:19`. That suite's anchor is `"precomment", "merge", "retitle"].includes(String(body.operation))`, and todo 8 added `"schedule_list", "schedule_propose"` to that operation list. The work-retitle mutation suite cannot find its region until that anchor is updated. Cause confirmed: the anchor text no longer occurs in `src/work.ts:423`.

## Resources

- Before the heavy runs: `df -k ~` available 60364560 KiB (about 57.6 GiB); fseventsd RSS 12224 KB.
- Before the final run: available 58725552 KiB; fseventsd 14384 KB.
- After the failure proof: available 57840576 KiB (about 55.2 GiB); fseventsd 13088 KB.
- New files under `~/.zigmini` since the task began (excluding data and heavy-slots): 39 in `cache/node-compile-cache`, 28 in `git-guard/state`, and 1 each in `run/accounts`, `logs/gateway.log`, `logs/bridge.log` and `cache/security-scan`. Estimated, not proven: the live gateway and other works' sessions wrote these. The guards use temp folders under the run's TMPDIR and no test home.
