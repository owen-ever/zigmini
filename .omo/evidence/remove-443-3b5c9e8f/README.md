# Bug 476: scheduled bug fixes (improvement 443) removed from the package

Work 3b5c9e8f, branch `fix/remove-bug-fix-schedule-3b5c9e8f`. Fix commit `c692ed63` (parent: dev `db2c7d6a`); the 1.4.1-beta release carries the same change as `36c1d4ac`.

## Before and after, same clock and same conditions

A scratch contract test (not committed) ran the real gateway (`src/main.ts`) with the fake-model bridge and OMO. A preload set the process clock and the Claude usage API answer from stdin, and printed each reminder tick. Steps:

1. Clock 2026-11-30 12:00 KST, usage `seven_day.resets_at` 2026-12-02T05:00Z; wait for 3 reminder ticks.
2. Clock 2026-12-03 12:00 KST (the day after the reset, no work), next reset 2026-12-09; wait for 5 reminder ticks.
3. One main ping turn, then read main's history.

The test asserts: no gateway-sourced main input, no usage lookup, `GET /api/settings/bug-fix-schedule` 404, no model call with `ZGW_SCHEDULED_BUG_FIX`.

| Tree | Result | Log |
| --- | --- | --- |
| dev `db2c7d6a` (before) | fail: 1 main input `ZGW_SCHEDULED_BUG_FIX {"cycle":"2026-12-02",...}` from `{channel: gateway, adapter: bug-fix-schedule}`, 2 usage lookups, API 200, 2 model calls with the marker | `before-db2c7d6a.raw.txt` |
| branch `ce767595` (after) | pass: 0 inputs, 0 lookups, API 404, 0 model calls | `after-ce767595.raw.txt` |

The same before run also ran the existing `test/contract/bug-fix-schedule.contract.test.ts`: pass (main gets the instruction once, also across a restart).

## Same check on the release (main instruction, 2026-11-28)

Same scratch test and render, on v1.4.0-beta (`fcfbd014`) and on `release/1.4.1-beta` (`6412fa60`, which also has the bug 468 commits). Files in `release-1.4.1-beta/` (`before-v1.4.0-beta-fcfbd014.raw.txt`, `after-release-6412fa60.raw.txt`, `settings-render.json`).

| Tree | Scratch result | Web "Main conversation" switches |
| --- | --- | --- |
| v1.4.0-beta `fcfbd014` | fail: 1 gateway input with the marker, 2 usage lookups, API 200, 1 model call with the marker. The existing contract test passed (instruction once). | `toggle-main-goal`, `toggle-bug-fix-schedule` |
| release `6412fa60` | pass: 0, 0, 404, 0 | `toggle-main-goal` only |

## Web settings

Isolated gateways (closed engine port, own temp homes) from both trees, rendered with the Aside CLI (`aside repl`, own background tabs, closed after). Result in `settings-render.json`: before, the "Main conversation" group has the switches `toggle-main-goal` and `toggle-bug-fix-schedule`; after, only `toggle-main-goal`. The before gateway also logged `bug-fix schedule: anthropic-subscription default usage lookup failed (auth.json missing)`; the after gateway logged nothing about it. Screenshots stay outside the repository because they show the temp home path and the account name.

## Stored settings

`bug-fix-schedule.enabled`, `bug-fix-schedule.state`, `bug-fix-schedule.cycle.*` and `bug-fix-schedule.failure-notice.*` stay in an existing database. `git grep "bug-fix-schedule"` over `src/` and `web/` finds nothing after the change, so no code reads them. No migration.

## New tests

None. The change only removes code and its tests, so there is no new test to put under mutation guards.
