# Bug 290 evidence (work 504c8b0e, 2026-11-04 KST)

## Reproduction and cause (CONFIRMED)

- Base: dev 93a3530e, engine 5.1.51-zgw.4 (a temp copy of the installed engine as `ZGW_OMO_BIN`), clean `env -i`, `bun run heavy test -- bun test test/contract/session-controls.contract.test.ts`.
- Before the fix: 0 pass 1 fail, `Expected length: 0 / Received length: 2` at line 110.
- The 2 fake-model requests were both main turns woken by `zgw.work_update` custom messages for ONE work update
  (kind `failed`, summary `reconcile_confirm_unreachable` English text "The last command could not reach the work session ...").
  - Request 1: first gateway start, before the restart (timestamps logged by a temporary, uncommitted debug line).
  - Request 2: after the restart; the same unpublished update was notified again with a new notification id.
- RPC order at first start: `open_session` (work) -> `extension_request omo.task.list` -> `get_state` -> `get_entries`
  -> `send_custom_message zgw.work_update` (main).
- Removing only the `this.learnChildren(...)` call (src/work.ts, commit c1433846) makes the unchanged test pass (0 requests).
  With children unknown, `classify` keeps A3 (`children_unknown`); with children 0, A3 confirms (plan submitted-work-gc.md, row A3).

## Fix (operator decision: replace the fixture)

- The retained work of the test now has its command `accepted` and a published `progress` report: no reconcile row.
  Expectation unchanged (0 model requests). After the fix: 1 pass 0 fail.
- No gateway source change.

## Mutation run

- Command: clean `env -i ... bun run heavy mutation -- bun run test:mutation reconcile-work`.
- Seed 1630412671, sample 20 of 133 candidates, excluded 0, killed 20/20, survivors 0.
- Raw result: `2026-11-04T121303.226Z-reconcile-work-seed1630412671.json` in this folder.
- New guard: `bug290-known-children-alert-a-rejected-leftover-once-and-keep-a-reported-work-quiet`
  (test/unit/reconcile-work.guards.ts). 1 new test case, 1 mutation guard (100%).
- Manual check: with the `learnChildren` call removed, the new guard fails (with the 3 existing f1 guards).
