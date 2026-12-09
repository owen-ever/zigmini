# Task 4 - A (misuse)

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

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-isolation-t04.test.ts` -> exit 0, 20 pass (logs/green-3.log); failing-first evidence in logs/failing-first.log.

## Scenarios
- files-data:D01, D06 / T001: another agent's MEMORY.md behind a symlink inside knowledge -> tool_call blocked (agent_path_outside_knowledge); a direct execute of the registered read without admission also fails without the secret; a path outside knowledge whose link resolves inside is refused by the I/O itself (agent_path_outside_knowledge).
- tools-permissions:B-A01 / T008 apply_patch (granted through the real zgw.agent_tool_tools push with an engine-shaped registry row): every target and both ends of a move are admitted. Allowed: Add outputs/a.txt + Update notes/n.md moved to outputs/n.md. Refused: second target source/b.txt (agent_source_read_only); Move to ../../escape.txt (agent_path_dotdot); indented header naming .lock (agent_lock_protected); MEMORY.md (agent_memory_patch_unsupported); hardlinked target (agent_linked_file_read_only); target through a link in source/ or to source/ (agent_source_read_only); root link into outputs (agent_patch_link_target); no envelope, empty or non-string input, NUL in a path (agent_patch_invalid); a collaboration peer's apply_patch (agent_patch_peer_unsupported).
- files-data:D04: MEMORY grew after the size preview (cap 10 bytes) -> the effect-point cap check refuses the edit with the cap message, MEMORY keeps the other writer's bytes; a second MEMORY call during the reservation -> agent_memory_busy.
- files-data:D05: another session of the same agent starts (knowledge_locked), its write is refused (agent_knowledge_locked), its shutdown leaves the owner's .lock in place, the owner still writes.
- files-data:D06 / D09: agent id entry that is a symlink to another agent -> trash refused, the other agent intact; archived symlink entry -> restore refused.
- files-data:D08: hardlinked outputs file -> download 400 without its bytes, delete 400 and the file stays.
- Not applicable classes (one line each): prompt injection - no model text is interpreted, apply_patch text is only parsed for targets and over-matches; cancel/resume - covered by todo 3/18; hung commands - no subprocess added; flaky tests - no sleeps or timing, all faults are deterministic hooks; misleading success output - each guard checks bytes on disk, not tool messages; repeated interruptions - not in scope; dirty worktree/stale state - see cleanup.md and risks.
