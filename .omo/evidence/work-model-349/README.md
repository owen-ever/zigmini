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
