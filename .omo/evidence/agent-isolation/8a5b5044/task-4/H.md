# Task 4 - H (normal use through the real paths)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t04 (branch feat/agent-isolation-8a5b5044-w1-t04), HEAD cf3f5deda30ac8087d808d38b8e93baca61b6599 (todo 1 + todo 2), changes uncommitted.
- Engine: installed E1 5.1.51-zgw.8 read only through AGENT_TOOL_ENGINE_SOURCE (native read/write/edit definitions). No engine patch was written for todo 4 (no host/omo-check/patches/omo-5.1.51-agent-isolation-t04.patch), so no candidate manifest or hash applies.
- `git diff --stat` at evidence time:
```
.../takeover-56c69b17/gaps/read/f3-receipts.jsonl  |  10 +-
 host/omo-bridge/agent-control.ts                   | 141 +++++++++++++++++++--
 src/agent/api.ts                                   |  11 +-
 src/agent/file-core.ts                             |  37 ++++++
 src/agent/files.ts                                 |  81 ++++++++----
 5 files changed, 234 insertions(+), 46 deletions(-)
```
  New files: test/unit/agent-isolation-t04.guards.ts, test/unit/agent-isolation-t04.test.ts, test/mutation/agent-isolation-t04.test.ts. The evidence file .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl was rewritten by the existing test test/contract/agent-collaboration-read-engine.contract.test.ts during the related runs; it is not part of this change and must not be staged.

## Commands
1. New guards: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-isolation-t04.test.ts` -> exit 0, 20 pass, 0 fail (logs/green-3.log; again inside logs/related-2.log).
2. Plan QA command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-files.test.ts test/contract/agent-api.contract.test.ts test/contract/agent-control-native.contract.test.ts` -> exit 1, 26 pass, 8 fail (logs/final-qa.log). The 8 failures are the same 8 tests, at the same file:line (agent-api.contract.test.ts 121, 157 x4, 200, 215, 230) with the same HTTP 503 on /api/commands, as on the unchanged tree (logs/baseline-qa.log). Confirmed pre-existing: the open of an agent session fails before any agent file I/O (see risks). The lifecycle test passes its upload, clone and file-tree steps before line 121 with this change.
3. Related suites: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent- test/unit/gc test/unit/housekeeping test/unit/misc-text <25 test/contract/agent-collaboration*|agent-tool* files, without agent-collaboration-gaps-restart>` -> exit 0, 1506 tests across 101 files (logs/related-2.log).
4. Typecheck: `env -i ... bun run heavy test -- bunx tsc --noEmit` -> exit 0 (logs/tsc-final.log).

## Scenarios (guard names in test/unit/agent-isolation-t04.guards.ts)
- QA-T04 H / files-data:D01, T001, T006, T007: "T04 H: the registered native tools read source and write outputs, notes and MEMORY through the real admission". The tool_call admission runs first, then the read/write/edit tools that agentControl registers execute with the pinned native SDK. Observed: source read returns the bytes; outputs/r.txt, notes/n/today.md written; MEMORY.md edited within cap; outputs/r.txt edited; a write to source/ is blocked (agent_source_read_only) and source bytes are unchanged; a missing file still reports ENOENT for read and edit.
- QA-T04 H / files-data:D06, D08, operator-contracts:H-R01: owner clone, upload, download, delete to Trash and restore: "T04 D08: owner upload, download, delete and restore keep the bytes ..." (in-process AgentApi with a real Store and Hub) and "T04 D06: trash and restore move only a real agent folder ..." (agent trash/restore round trip). The existing agent-files suite (19 tests, clone copy set, history retention, schema) passes unchanged.
- Counters (guard assertions): outside-file bytes changed 0; files written outside outputs/notes/MEMORY 0; lock releases by a non-owner 0.

## Teardown
Each guard uses its own temp home (withAgent, apiFixture, files helper) and removes it; the fixture server stops in finally. No gateway, bridge or browser was started by the new guards.
