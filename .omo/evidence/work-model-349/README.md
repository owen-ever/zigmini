# Improvement 349: work model record (work 5e0ea718)

Evidence of the work that shows each work's model on its card and keeps the model history.
Data contract: [contract.md](contract.md). Home paths in copied logs are written as `~`.

## Contract test (real engine)

- Test: `test/contract/work-model.contract.test.ts`.
- Command (from the worktree, clean env, heavy test slot):
  `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- sh -c 'export ZGW_OMO_BIN=$(<build contract engine>) && bun test test/contract/work-model.contract.test.ts'`
- Runs:
  - `contract/run1.log`: failed. The start row came from the engine, but no row followed `zgw.set_model`. The first design read the state after an `entry_appended` of a `model_change` entry; the engine publishes `entry_appended` only for some entries, never for `model_change` (engine `agent-session.js` `_emitEntryAppended` call sites).
  - `contract/run2.log`: the design changed to the engine's `model_changed` event (sent after every admission hook accepted a switch). The model change row passed; the thinking step still waited for an event.
  - `contract/run3.log`: passed (1 pass, 0 fail). A thinking-only change is recorded by the next reconcile, because the engine sends `thinking_level_changed` before a switch's admission and does not report a rollback.

## Web QA (isolated gateway, Aside CLI)

- Fixture: `test/fixtures/work-model-web-qa.ts` (isolated inbox server, test engine, four works in the slots).
- HTTP: `web/api-curl.txt` (`curl -i`): history 200 with four rows, the live work's engine row, `[]` for an old work, 404 `work_not_found`, 400 `id_required`, and the slots' `model` (null for the old work).
- Screens (`web/*.png`): desktop 1440x900 and phone 390x844, Korean and English: the board, the detail with the history, the detail of a work without a record.
  The web has one dark theme (no `color-scheme` or theme rule in `web/`); the `*-light-scheme.png` captures with `prefers-color-scheme: light` look the same.
- Browser: Aside CLI (`aside repl`), one-shot sessions that open and close their own tab.

## Mutation (fresh seeds, local)

| Seed | Sample | Result | Follow-up |
|---|---|---|---|
| 881893834 | 24 of 108 | 22/24 | empty provider not covered (guard added); `change.at <= now` vs `< now` equivalent |
| 2047075270 | all 106 | 97/106 | four guards added; four more equivalents with reasons |
| 1268975349 | all 102 | 102/102 | none |

Logs: `final/mutation*.log`; results: `mutation/*.json`.

## Final gates

- `final/test-all-summary.md`: `test:all` on d7afec4e passed (unit and contract with no failures, tree clean, exit 0).
- Android: the sub-task's run is in `android/`; the merged tree's run is recorded in the final report.
