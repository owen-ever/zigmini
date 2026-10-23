# Web TPS verification

Date: 2026-10-21

## Scope and checked files

Read the handoff and contract:

- `.omo/evidence/turn-stats-183/web-handoff.md`
- `.omo/evidence/turn-stats-183/plan.md`

Inspected the web implementation and focused tests:

- `web/app.js`
- `web/turn-stats.js`
- `web/turn-stats.d.ts`
- `test/unit/turn-stats-web.guards.ts`
- `test/unit/turn-stats-web.test.ts`

The checkout contained unrelated pre-existing worktree changes. This verification
did not edit source files or those changes.

## Test result

Command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/turn-stats-web.test.ts
```

Result: exit code 0. All 15 tests passed; 0 failed. The heavy-slot watcher
completed successfully.

## Binding and text checks

- `web/turn-stats.js:41-44` validates a nonempty `itemId`, selects the final
  answer's `event.seq` or the statistics event's `data.messageSeq`, and keys
  both with `[itemId, seq]`.
- `test/unit/turn-stats-web.guards.ts:35-47` verifies that pending statistics
  attach only to the answer with matching item and sequence, not a different
  item or sequence. The late-statistics guard at lines 48-58 rejects fallback
  to the newest answer.
- `web/app.js:980-994` sends `message.final` and `message.stats` through the
  tracker after ordinary answer rendering. The focused integration tests
  verify history ordering, duplicate/replayed statistics, and conversation reset.
- `web/turn-stats.js:24-35` creates a separate `.turn-stats` node. It sets a
  data label and accessible name, but does not set node text. The guard at
  `test/unit/turn-stats-web.guards.ts:120-132` checks empty `textContent`,
  `role=note`, and the `aria-label`.
- `test/unit/turn-stats-web.test.ts:20-45` verifies that the original answer
  text and reference payload remain unchanged, and that statistics are not a
  reference source. The test checks renderer text/reference inputs; it does not
  exercise a real browser selection or clipboard.

## Remaining parent QA

The handoff says the parent has not provided the browser QA fixture or execution
environment. No browser was launched. Desktop/mobile layout, actual selection
copy, and the browser accessibility tree remain unverified. This report records
web code and focused-test evidence only; it does not claim full feature
completion or successful browser QA.
