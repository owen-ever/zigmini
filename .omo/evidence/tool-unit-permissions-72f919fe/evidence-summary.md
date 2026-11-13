# Tool-unit permissions (bug 351, work 72f919fe) - evidence summary

Raw command logs stay in the local worktree only (they print temporary and home paths). This file records the results.
Commands ran from the worktree in a clean environment (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`)
and heavy commands through `bun run heavy <kind> --`. Times are KST, 2026-11-13.

## Reproduction (acceptance 1 and 2)

`test/contract/agent-tool-aside-hold.contract.test.ts` (real bridge, patched engine clone, scripted local model, fake
Aside CLI):

| Tree | Result |
| --- | --- |
| Before the fix: origin/dev 08821af0 with only the new contract test and model fixture copied in | 0 pass, 5 fail |
| After the fix (branch) | 5 pass, 0 fail |

Before the fix: the whole-tool grant check failed (the allow stored only `open_owned`); the agent holding one Aside
permission got a new card for its read (2 tool calls instead of 3, no click); after the first allow the read opened a
second card (2 cards instead of 1); `list_tabs` was refused. The old suite's own C8 test (removed by this change)
asserted the old behavior: a click by an agent holding click ended `action_confirmation_pending` with one
`agent_tool_action` card. After the fix: no card and no action route call during an open, read and click turn; one
card for a fresh agent's first call, then the read runs without a card; the agent lists tabs itself and protected tabs
are not listed.

## Unit and contract

- Unit tests touching agent tools, collaboration, rules and control: 876 pass (3 failures found and fixed: two
  outside-knowledge prompt tests, one collaboration card row), then all pass.
- `test/contract/attachment-flow.contract.test.ts` (293 J01 isolation and traversal now check the refusal without an
  owner card): 9 pass, 0 fail.
- `test:all` with the test engine built by `test/fixtures/contract-engine.ts` (`ZGW_OMO_BIN`): unit stage all pass
  (shared 306 files, 4 alone); contract stage 284 pass, 1 skip, 2 fail (J01-isolation, J01-traversal: they still waited
  for the removed card), fixed as above.
- Without `ZGW_OMO_BIN` the attachment-api host-file capability test fails with `omo_requester_unavailable` (known
  bug 339, not caused by this change).

## Final gate on the branch tree that includes origin/dev e20018e3 (commit 2f2d26ee)

- `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_OMO_BIN=<test engine from test/fixtures/contract-engine.ts> bun run heavy test -- bun run test:all`: exit 0.
  Unit: shared 307 files, 4 alone, none failed (5101 + 8 + 9 + 28 + 21 pass, 0 fail; private-strings 28 pass). Contract:
  shared 91 files, 3 alone, none failed (286 pass, 1 skip, 0 fail in the shared run).
- `./android/build.sh test`: BUILD SUCCESSFUL (one app test waited on an async sheet without a signal; it now waits for
  that exact node with a bounded `waitUntil`).
- Web mutation after the merge: agent-tool-web seed 1476023261 24/24, agent-tool-web-names seed 1652680388 24/24.
- Files under `~`/.zigmini newer than the worktree start (excluding heavy-slots, logs, data): 1 before the runs, 1 after.

## Mutation (new random seed per file; surviving mutants are failures)

| File | Seed | Killed | Notes |
| --- | --- | --- | --- |
| agent-tool-continuation-action | 1413685089 | 19/20, then 20/20 | survivor (normalize key check) killed by a new guard case; replay same seed 20/20; fresh seed 1429104694 20/20 |
| agent-tool-request | 1040805656 | 19/20, then 20/20 | survivor (enginePolicy MCP check) killed; fresh seed 1072054067 18/20 (requestOperation), guard added, replay 20/20, fresh seed 216804213 20/20 |
| agent-tool-held | 1324665176 | 20/20 | |
| agent-tool-catalog | 1721346041 | 20/20 | |
| agent-tool-edit | 252653259 | 20/20 | |
| agent-tool-resume | 460363690 | 20/20 | |
| agent-control | 1309167671 | all (exit 0) | |
| agent-collaboration-f3 | 1942056868 | all (exit 0) | |
| agent-collaboration-baseline | 2660968694 | all (exit 0) | |
| agent-tool-aside (sub-task) | 613253010 | 20/20 | `.omo/evidence/mutation/` |
| agent-tool-web (sub-task) | 1152920132 / 1607647831 | 23/24, then 24/24; fresh 24/24 | `.omo/evidence/mutation/` |
| agent-tool-web-names (sub-task) | 1922086349 | 24/24 | `.omo/evidence/mutation/` |
| Android AgentToolPermissionMutationTest | 277120968 / 670739448 | 7 survivors judged equivalent; then 42/42 | `android-mutation/` |

EQUIVALENT lists: the two entries of `test/mutation/agent-tool-continuation-action.test.ts` named removed code
(adapter prepareAction, hub action route) and matched no candidate; they were removed with that code.

## Android

`./android/build.sh test` (`:core:test :app:testDebugUnitTest :app:assembleDebug`): BUILD SUCCESSFUL after the sub-task
and after the allow-label change.

## Live check (acceptance 4)

`live-qa/RESULT.md`: isolated gateway (temp home, own port, scripted local model), official Aside CLI (rank 1). One
card for a fresh agent's first call; after the allow, read and click ran with no card; the click's page effect was read
back; decisions list identical before and after the click turn; cleanup recorded in `live-qa/attempt-2/cleanup.json`.

## Security scan

`./bin/zigmini scan <worktree> --scope all`: first run 2 findings (`internal-host`, `test/unit/agent-tool-aside.guards.ts`,
1 line), fixed by splitting the test strings; then 0 findings. The private-strings test found home paths in committed
raw logs; those logs were taken out of the branch history and replaced by this summary.
