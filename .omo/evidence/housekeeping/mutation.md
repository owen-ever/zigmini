# Housekeeping todo 15 - mutation guards (evidence)

Worktree `~/Developer/zigmini-gateway-wt/housekeeping-t15`, branch `feat/housekeeping-t15` (todos 1-12 merged, base `fd5ccdd4`), 2026-11-04.

## What was added

| Guard file (cases) | Suite | Mutation regions |
| --- | --- | --- |
| `test/unit/housekeeping-engine.guards.ts` (16) | `test/mutation/housekeeping-engine.test.ts` | `engine.ts` createHousekeeping; `audit.ts` createAudit; `trash.ts` command + moveToTrash; `registry.ts` bind; `api.ts` roleView, view, oldCandidate, gcView, gcCleanResult, parseSelection, serialize, handleHousekeeping |
| `test/unit/housekeeping-collectors.guards.ts` (15) | `test/mutation/housekeeping-collectors.test.ts` | `collectors/shared.ts` sized, toCandidate, **gcCollector**; `orphan-test-process.ts` tempPaths, pidOf, orphanTestProcess, parseProcesses, parseLaunchctlPid; `docker-image.ts` parseDockerSize, jsonLines, dockerUsable, images, created, dockerImage; `docker-build-cache.ts`; `worktree.ts` within, parse, worktrees, judge, worktree; `reconcile-work.ts` reconcileWorkId, reconcileWork |
| `test/unit/reconcile-work.guards.ts` (11) | `test/mutation/reconcile-work.test.ts` | `reconcile/work.ts` retryableRefusal, classify, pick, closeEvent; `src/work.ts` T2 catch (3 lines), T3 agent_settled chain (4 lines), T4 session_closed lifecycle + schedule (5 lines), confirm alert summary line |
| `test/unit/reconcile-store.guards.ts` (7) | `test/mutation/reconcile-store.test.ts` | `src/store.ts` Store.closeByReconcile |

`test/unit/housekeeping-guards.test.ts` runs all 49 guards against the unmutated `src/` in `bun test test/unit` (like `gc.test.ts` does for `gc.guards.ts`).

Operators: the default set (equality, logical, negation, boolean, literal swap, return change, statement deletion) plus `RELATIONAL_FLIP` and `NUMBER_SHIFT` in every suite. `reconcile-work` adds `schedule-removal` (`this.schedule(workId|work.id);` -> nothing, because the T3/T4 lines carry a trailing comment that the built-in statement deletion skips) and `summary-untranslated` (`say(RECONCILE_CONFIRM_SUMMARIES[verdict.reason]!)` -> `verdict.reason`). Per-mutant limit unchanged (`MUTANT_TIMEOUT_MS` 10 000 ms, no `ZGW_MUTATION_MUTANT_MS`), `controlTooSlow` unchanged; 20 mutants per suite, 240 s budget per suite.

Reviewer gaps:
1. `export function gcCollector` (shared.ts) is a region of the collectors suite; guards `gc-collector-lists-sized-candidates-inside-the-root-off-protected-folders` and `gc-collector-act-moves-paths-through-remove-and-signals-daemons`.
2. `/private/var` and `/private/tmp`: guard `orphan-temp-paths-cover-private-prefixes-and-word-boundaries` (`/var/folders/...` -> also `/private/var/folders/...`, `/tmp` and `/tmp/` -> also `/private/tmp/...`, a non-`/var`/`/tmp` root gets no `/private` variant).
3. T2, T3, T4 event-only: guards `t2-refused-restart-read-still-schedules-and-asks-main` (onStatus("ready") with a non-retryable open_session refusal and an `unknown` command, so only the catch's schedule leads to the A3 alert), `t3-agent-settled-event-alone-asks-main-with-the-localized-summary` (agent_settled event -> A2 alert), `t4-session-closed-event-alone-closes-through-the-routers-own-schedule` (+ `t4-parked-synthetic-and-generation-ended-closes-are-not-loss`). They only send the event / status and await the router's own `reconciliations` and `flights` promises; no `dispatch` call. Removing any of the three schedule calls is a mutant (`schedule-removal`, statement deletion for T2), and the full-coverage run below kills each one.
4. Localized summary: the T3 guard sets the server language to Korean and asserts the stored alert summary equals `RECONCILE_CONFIRM_SUMMARIES.reconcile_confirm_no_report.ko` (killed mutant `summary-untranslated`).

Production code: unchanged. No guard exposed a defect.

## Fresh random seed run (official command)

```
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun run test:mutation housekeeping-engine housekeeping-collectors reconcile-work reconcile-store
```
(`scripts/mutation-run.ts` filters files by the substring arguments.) Exit 0, `MUTATION_RUN files=4 passed=4 failed=0 timedOut=0 notRun=0 seconds=15`.

| Suite | Seed | Candidates | Excluded (equivalent) | Sample | Killed | Survivors | Control |
| --- | --- | --- | --- | --- | --- | --- | --- |
| housekeeping-collectors | 1678758659 | 285 | 1 | 20 | 20/20 | none | 115 ms / 10 000 |
| housekeeping-engine | 1796034743 | 135 | 0 | 20 | 20/20 | none | 104 ms / 10 000 |
| reconcile-store | 110959697 | 21 | 0 | 20 | 20/20 | none | 130 ms / 10 000 |
| reconcile-work | 149519414 | 122 | 0 | 20 | 20/20 | none | 165 ms / 10 000 |

Mutants and verdicts per suite: `.omo/evidence/mutation/2026-11-04T081024.029Z-housekeeping-collectors-seed1678758659.json`, `2026-11-04T081027.683Z-housekeeping-engine-seed1796034743.json`, `2026-11-04T081031.655Z-reconcile-store-seed110959697.json`, `2026-11-04T081035.546Z-reconcile-work-seed149519414.json`.

## Same-seed rerun

Each suite rerun alone with `ZGW_MUTATION_SEED=<seed>` inside the same `env -i` command: all exit 0, 20/20 killed each. The ordered mutant id list, every verdict and every killing guard are identical to the first run (compared from the JSON files `2026-11-04T081159.070Z-housekeeping-collectors-...`, `081202.230Z-housekeeping-engine-...`, `081205.124Z-reconcile-store-...`, `081207.953Z-reconcile-work-...`).

## Full candidate coverage (development check)

A scratch runner (not committed) ran every candidate of every region once through the same `runMutant` + guard modules: reconcile-store 21/21, reconcile-work 122/122, housekeeping-engine 135/135 killed, housekeeping-collectors 285/286 killed, the one left being the equivalent mutant below. Guards were strengthened until this held (gcView null bytes, Docker unusable with valid replies, array `CreatedAt`, failing `git worktree list` with output, exact worktree reason text).

## Equivalent mutants (excluded)

| Id | Reason no input can observe it |
| --- | --- |
| `src/housekeeping/collectors/docker-image.ts#logical-flip#0#return m && unit ? Math.round(Number(m[1]) * unit) : null;` | `unit` is `m && UNITS[m[2].toLowerCase()]`. When `m` is null, `unit` is null, so `m \|\| unit` is falsy like `m && unit`. When `m` matched, `m[2]` is one of `B`, `kB`, `MB`, `GB`, `TB` (any case), each a key of UNITS with a non-zero value, so `unit` is truthy and both forms take the same branch. |

## Failure QA (weakened guard)

Removed the three assertions of guard `one-open-decision-keeps-the-work` in `test/unit/reconcile-store.guards.ts` and ran the reconcile-store suite with seed 110959697: exit 1, `MUTATION_RESULT killed=19/20`, `MUTATION_FILE_FAILED file=reconcile-store.test.ts seed=110959697`, survivor `src/store.ts#number-shift#0#if (latest?.seq !== expectedSeq || this.unresolvedWorkDecisions(workId) > 0) return null;` (evidence `2026-11-04T081235.664Z-reconcile-store-seed110959697.json`). The guard file was restored byte for byte (checked in the same step); the same seed then passed again with 20/20 (`2026-11-04T081246.838Z-reconcile-store-seed110959697.json`).

## Literal change after the runs

The privacy check before commit flagged the synthetic home-folder-shaped temp root (a `/Users/<name>/tmp` literal) in guard `orphan-temp-paths-cover-private-prefixes-and-word-boundaries`; it became `/opt/qa/tmp` (same role: a root outside `/var` and `/tmp`, so no `/private` variant). No mutation region changed. The collectors suite with the same seed 1678758659 then gave 285 candidates, the same 20 mutants, 20/20 killed, exit 0 (`2026-11-04T081357.210Z-housekeeping-collectors-seed1678758659.json`); unit guards 49 pass and typecheck exit 0 were rerun too.

## Other checks

- `bun test test/unit/housekeeping-guards.test.ts`: 49 pass, 0 fail.
- `bun run typecheck` (`tsc --noEmit`): exit 0.

## Mutation-guard share (plan: at least 20 % of new test cases)

Count method: number of test cases `bun test` runs (`Ran N tests`) for each `test/unit/*.test.ts` file changed or added between base `fd5ccdd4` and this branch, at base (a `git archive fd5ccdd4` tree) and at HEAD; new cases = HEAD - base per file. Guard cases = entries of the new `GUARDS` arrays in `test/unit/*.guards.ts`; they are counted once as guard cases (not again as the unit tests `housekeeping-guards.test.ts` makes of them).

| File | Base | HEAD | New |
| --- | --- | --- | --- |
| cli-doctor | 32 | 34 | 2 |
| gc (runs gc.guards.ts) | 26 | 26 | 0 |
| housekeeping-api | - | 10 | 10 |
| housekeeping-docker | - | 12 | 12 |
| housekeeping-engine | - | 16 | 16 |
| housekeeping-orphan | - | 19 | 19 |
| housekeeping-ported | - | 8 | 8 |
| housekeeping-trash | - | 6 | 6 |
| housekeeping-worktree | - | 14 | 14 |
| reconcile-collector | - | 6 | 6 |
| reconcile-store | - | 6 | 6 |
| reconcile-work | - | 49 | 49 |
| work-watch | 23 | 30 | 7 |
| work | 81 | 95 | 14 |
| settings-text (guards edited only) | 16 | 16 | 0 |

- Todos 1-12: 169 new non-guard cases, 0 new guard cases.
- Todo 15: 49 new guard cases (engine 16, collectors 15, reconcile-work 11, reconcile-store 7).
- Share now: 49 / (169 + 49) = 22.5 %.
- Room for todos 13 (web) and 14 (contract), which are not on this branch: with no further guard cases the share stays at or above 20 % while they add at most 27 more non-guard cases (49 / 0.2 = 245 total). Recount the same way after merging them: (new guard cases) / (all new cases) over the same file set plus their files; their own guard cases (e.g. gc-web.guards.ts) count on the guard side.
