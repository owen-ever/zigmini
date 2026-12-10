# Task 4 attempt 2 - QA-T04-A

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t04, branch feat/agent-isolation-8a5b5044-w1-t04, HEAD cf3f5deda30ac8087d808d38b8e93baca61b6599 (uncommitted changes below).
- Engine: E1 installed 5.1.51-zgw.8, read only (AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8). No engine patch and no candidate manifest in todo 4. Tool sources used by the built-in scan tools (sha256): grep/index.js 0d2f43d4...95ec, find.js bd9e1b07...f661, ls.js 7d3941ab...89c8, glob.js 7605f5bb...2322.
- Attempt 1 evidence is kept unchanged in ../ (H.md, F.md, A.md, mutation.md, cleanup.md, logs/); this folder adds attempt 2.

`git -C <wt> diff --stat` at the end of attempt 2 (tracked files; new files: test/unit/agent-isolation-t04.test.ts, test/unit/agent-isolation-t04.guards.ts, test/mutation/agent-isolation-t04.test.ts, evidence):

```
.../takeover-56c69b17/gaps/read/f3-receipts.jsonl  |  10 +-
 .../agent-isolation/8a5b5044/qa-index.json         | 306 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   | 293 ++++++++++++++++++--
 src/agent/api.ts                                   |  11 +-
 src/agent/file-core.ts                             | 119 +++++++-
 src/agent/files.ts                                 |  81 ++++--
 6 files changed, 764 insertions(+), 56 deletions(-)
```
(f3-receipts.jsonl is rewritten by the existing test test/contract/agent-collaboration-read-engine.contract.test.ts on every run; it is not part of todo 4.)

## A scenarios

- "T04 A: a listed folder swapped to a link into another agent after the policy check shows none of that agent's names": for ls, find and glob the fault swaps outputs/sub to a link into agents/other123/knowledge after the policy allowed it; the result lists mine.md and never OTHER_AGENT_PRIVATE. A link to the other agent inside notes/ is never entered by any of the four tools.
- Attempt 1 A guards still pass: another agent's file behind a symlink; apply_patch every target and both ends of a move (second forbidden target refused); MEMORY growth after the size preview; another session's end never releases the owner's lock; a collaboration peer's apply_patch refused.

Command and result: see H.md (28 pass / 0 fail).

## Plan QA command and the 8 pre-existing failures

Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-files.test.ts test/contract/agent-api.contract.test.ts test/contract/agent-control-native.contract.test.ts`

- Changed tree: exit 1, 26 pass / 8 fail (logs/qa-plan.log).
- HEAD production files (scratch copy, see F.md): exit 1, 26 pass / 8 fail (logs/head-qa-plan.log).
- The failing test names are identical in both runs (set comparison true) and each failure is `Expected: 200 Received: 503` (8 occurrences in each log):
  trusted HTTP lifecycle creates, edits, clones, closes, hides and restores the same conversation; agent session opens when startup warnings response is rejected / missing / non-array / null; delete with an open native question returns 409 even without user input; native close refusal preserves visibility and the source folder; deletion admission rejects concurrent input, mutation and duplicate deletion.
- Cause (from attempt 1 and verify-attempt-1, code path): the agent session open is refused with 503 agent_authority_unsupported by src/hub.ts (added by cf3f5ded, todo 2) before any agent file I/O. Not caused by todo 4 and not masked: no test was skipped or changed.

## Related regression set

`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent- test/unit/gc test/unit/housekeeping test/unit/misc-text <30 test/contract/agent-collaboration*/agent-tool* files, gaps-restart excluded>` -> exit 0, 1514 pass / 0 fail across 101 files plus the separately run in-process files (17+5+9+6+3 pass) (logs/related.log).

Typecheck: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bunx tsc --noEmit` -> exit 0 (logs/tsc.log; the first run found two type errors in the new code, fixed: a bun:ffi pointer cast and the test outcome type).
