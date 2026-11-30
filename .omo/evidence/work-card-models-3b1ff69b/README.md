# Work 3b1ff69b: work card assigned / now / sub models (improvement 478)

## Real engine contract test (`test/contract/work-card-models.contract.test.ts`)
- Before (dev db2c7d6a + the new test): `contract-before-fix.txt`. Fails at "running child model on the card": while the work's background
  category child ran, the engine's `omo.task.updated` carried `effective_model` fake/fake-2, and the card showed only the work session model.
- After (this branch): `contract-after-fix.txt`. Passes: assigned model kept after main's model setting changes, sub-task model while it runs,
  gone after it ends, "now" after the work session's own model changes.
- The read-only preset asks before the work's task call; the test answers "Allow once", as other contract tests do.

## Android
- `./android/build.sh test`: passed before the merge (613 app tests) and on the merged tree 22df70c2 (`android-build-test-merged.txt`).
- Mutation watches (fresh seeds): `android-mutation/` (assigned 5/5, current 1/1, children 4/4).

## Gateway and web mutation
- `mutation/`: seed 2022289576, 24/24 killed.

## Web QA (isolated gateway, Aside CLI `aside repl`, own tab opened and closed)
- Fixture `test/fixtures/work-model-web-qa.ts`: four works (live work with a held background sub-task on fake-2, a finished work whose
  session ended on another thinking level, a finished work with one model, an old work without a record).
- `web/api-work-status.json`: the slots' `model`, `currentModel`, `childModels`; `GET /api/work-status/models` answers 404.
- `web/*.png` (local only: `.gitignore` keeps `.omo/**/*.png` out of git): desktop 1440x900 and phone 390x844, Korean and English: the board and the detail of each kind of work.
