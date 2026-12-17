# Improvement 477 todo 12 part c: mutation guards for web/schedules.js

Branch `feat/scheduled-runs-477-4bbda703-t12c`, base HEAD 952b59b7. Production code is unchanged.

## What was added

- `test/unit/scheduled-runs-web.guards.ts`: 12 guards over the modules `{ web, i18n }`, the page rig (FocusDocument, scripted gateway, press/submit helpers) that the unit test used to keep for itself, `MUTATION_REGIONS` (16 regions in web/schedules.js) and `load()` for a mutant tree.
- `test/unit/scheduled-runs-web.test.ts`: imports the rig from the guards file instead of its own copy, runs every guard (`for (const guard of GUARDS) test(...)`, the tour-web pattern) so `bun run test:all` executes them, and holds the guards' `LIMITS` and path equal to the gateway's (`SCHEDULE_INPUT_LIMITS`, `SCHEDULE_LIMIT`, `MAX_RUNNING_SCRIPTS`, `SCHEDULED_RUNS_PATH`): 1 new test.
- `test/mutation/scheduled-runs-web.test.ts`: `runMutant` with `copy: ["web/schedules.js"]` (importClosure adds web/i18n.js, the dictionaries, web/accounts.js, web/workid.js), operators default + RELATIONAL_FLIP + NUMBER_SHIFT, default sample 24, budget 240 s, `EQUIVALENT` empty.

Regions and the guards that own them:

| Region (web/schedules.js) | Guard |
|---|---|
| validateForm, wholeNumber | empty/blank name, content, time refused before any body; limits inclusive, UTF-8 bytes for a script; date only for once, weekday only for weekly |
| ruleOf, validateForm body | camelCase body, rule of the chosen cadence, trimmed name and folder, scriptTimeoutS only for a script |
| stateText, reasonText | each state its own words; failure names its reason; unknown state or reason shown as is |
| errorText, limitParams | refusal sentences with the gateway's limits; offline, 403, unknown codes; findings only for secret_in_script |
| send, toggle | whole schedule with expectedRevision and the other state; reload after success or a stale list only |
| saveForm | invalid form sends nothing and marks its field; POST for new, PUT with expectedRevision for edit; stale edit takes the new revision; refused save keeps the form; no double send |
| runNow | claimed plain, overlap warning, both reload; refusal without reload; no body or content-type |
| askDelete, confirmBox, confirm line of item, remove | confirmation on its own row only; Keep sends nothing; refusal stays under it; delete and already-gone reload |
| full | add off at the limit with a line, on one below, off while a form is open; empty line |

## Light checks

- `env -i HOME PATH USER LOGNAME SHELL TMPDIR=<own temp> LANG=en_US.UTF-8 bun test test/unit/scheduled-runs-web.test.ts`: 48 pass, 0 fail (35 earlier tests, 12 guards, 1 limits test).
- `bunx tsc --noEmit`: exit 0.

## Selection

- `bun scripts/mutation-run.ts --list scheduled-runs-web`: `MUTATION_SELECTED scheduled-runs-web.test.ts <- name` (the name mode writes no file).
- `bun scripts/mutation-run.ts --list` (changed files against origin/dev ea3916b6): selects `scheduled-runs-web.test.ts` (target web/schedules.js, the new test code). Evidence `.omo/evidence/mutation/2026-12-17T090154.724Z-mutation-select.json`. Anchors checked 3192, missing 1, exit 1. The one missing anchor is not in this work: `test/unit/work-retitle.guards.ts:19` expects `["precomment", "merge", "retitle"].includes(String(body.operation))` in `src/work.ts`. That line is in origin/dev (`git show ea3916b6:src/work.ts`: 1 match), but no longer in this branch (0 matches; this branch changes src/work.ts by +18/-2). Every anchor of scheduled-runs-web is found.

## Fresh-seed run

`bun run heavy mutation --clean-env -- bun run test:mutation scheduled-runs-web` (random seed, default count 24), exit 0.

- seed 952578893, candidates 103, excluded 0, sample 24, killed 24/24, survivors 0, 2234 ms (control 73 ms of a 10000 ms limit in the replay below).
- Evidence `.omo/evidence/mutation/2026-12-17T095355.941Z-scheduled-runs-web-seed952578893.json`.
- Sampled operators: equality-flip 6, boolean-flip 6, statement-deletion 4, number-shift 4, logical-flip 2, negation-removal 1, relational-flip 1.

## Failure proof

1. Copied the guards file outside the worktree, then removed the guard "a date is needed only for once and a weekday only for weekly" (the only guard with a one-day weekly form).
2. `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=952578893 'ZGW_MUTATION_ID=number-shift#0#if \(form\.cadence === "weekly" && form\.days\.length === 0\)' bun run test:mutation scheduled-runs-web`: `MUTATION_ID_FILTER kept=1 of=103`, mutant line 73 `form.days.length === 0` to `=== 1`, `killedBy: null`, `MUTATION_RESULT killed=0/1`, suite failed, exit 1. Evidence `.omo/evidence/mutation/2026-12-17T100952.589Z-scheduled-runs-web-seed952578893.json` (the survivor record of this proof, guard removed).
3. Restored the file from the copy: `cmp` identical. The removal is not committed. The same mutant was killed by that guard in the fresh-seed run.

## Ratio (improvement 477 tests in this tree, part b not yet in)

Static count of `test(` cases: scheduled-run-time 8, scheduled-runs-api 14, scheduled-runs-loop 25, scheduled-runs-proposal 11, scheduled-runs-script 26, scheduled-runs-store 15, config-timezone 3, scheduled-runs-web 36 (35 earlier + 1 new): 138. Guards: part a 15, this part 12: 27. Ratio 27 / (138 + 27) = 16.4%. Part b adds its guards to reach 20% or more. In this part alone: 12 of 13 new cases are guards.

## Resources

- `df -k ~` free: 55.3 GiB before, 54.7 GiB after. fseventsd RSS: 6 MB before, 10 MB after.
- The first run waited about 50 minutes for the shared mutation slot (held by another work's test:all and scheduled-runs mutation run); those processes were not touched.
- Own temp folder and the second, duplicate select file went to the Trash.
