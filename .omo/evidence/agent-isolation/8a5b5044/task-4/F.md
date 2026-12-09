# Task 4 - F (faults at the open/read/write barrier)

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
- Failing first (unchanged production code, guards just written): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-isolation-t04.test.ts` -> exit 1, 3 pass, 12 fail (logs/failing-first.log). Failed before the fix: write leaf swap, write ancestor swap, read leaf hardlink swap, static hardlink read, apply_patch targets, MEMORY growth race, MEMORY bootstrap hardlink, definition hardlink read, definition symlink save, clone hardlink/swap, agent folder symlink trash/restore, API hardlink download/delete.
- After the fix: same command -> exit 0, 20 pass (logs/green-3.log).

## How faults are injected
The guard SDK wraps the native filesystemPolicy option: the fault runs right after the policy allowed the call and before the tool's I/O, so it hits exactly the check-to-use gap for any I/O implementation (barrier() in the guards file). Store and core faults patch AgentContentFiles.prototype methods of the loaded module (readWithIdentity, read, write, open) and restore them in finally.

## Scenarios
- files-data:D02 / T007: leaf replaced by a symlink to an outside file after the write policy -> write fails; outside file still holds its original bytes.
- files-data:D02 / T007: ancestor folder outputs/sub replaced by a symlink to an outside folder -> write fails; outside folder stays empty.
- files-data:D02, D03 / T001: read leaf replaced by a hardlink of an outside secret after the read policy -> read fails; no secret byte in the result.
- files-data:D03 / T001: static hardlinked source file -> read fails with not_single_regular_file.
- files-data:D03: hardlinked MEMORY.md at session start -> not injected into the prompt, warning memory_unsafe; a non-identity fault (plain Error) stops session start instead.
- files-data:D04 / T006: an edit whose file changed after the edit read it -> write-back refused (expected identity), the other writer's bytes kept.
- files-data:D05: writer lock taken by another live session after the policy -> effect-point re-check refuses (agent_knowledge_locked), nothing written.
- files-data:D06: hardlinked agent.md -> read refused, agent not listed; definition changed during the history read -> save refused, file unchanged; hardlinked source -> clone refused before allocating; leaf swapped to an outside hardlink during the clone copy -> clone refused, no outside bytes in any clone.
- files-data:D09: move into an existing destination -> file_exists 409, both files intact; move from a missing folder -> unsafe_path, folder not created; entry swapped between its identity check and the rename -> file_changed 409, original kept.
- Counters: outside bytes read 0, outside bytes written 0, outside entries created 0.
