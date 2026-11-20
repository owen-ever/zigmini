# Task 4 attempt 2 - QA-T04-F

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

## What attempt 2 changed (verifier finding of verify-attempt-1.json)

The verifier showed that grep returned the bytes of a hardlinked outside file (find/ls listed names) because only read/write/edit used the descriptor core. Attempt 2 connects grep, find, glob and ls (crosswalk T002-T005, files-data:D09):

- src/agent/file-core.ts: new `AgentContentFiles.list(parts)`. The names come from a fresh descriptor of the folder (openat(".") on the checked ancestry, then fdopendir/readdir over bun:ffi), never from a path; each entry is opened with O_NOFOLLOW and described by its own fstat (file/directory/link/other, nlink, size). A link is reported, never entered.
- host/omo-bridge/agent-control.ts: `scanCopy()` builds, through list()/read() of the same core, a private copy (mkdtemp 0700 under TMPDIR) of each path a scan call names: folders with every entry, single-link regular files within MEDIA_MAX_BYTES with the bytes of the descriptor checked (grep) or as empty stand-ins (find/glob/ls; ignore files keep their bytes, also from the folders above). Links, hardlinked, special or oversized files inside a folder are left out and reported (`[agent_scan_skipped: N ...]`); naming one directly is refused (not_single_regular_file / unsafe_path (errno ELOOP) / too_large). Budget 64 MiB / 20000 entries (agent_scan_too_large).
- The tool_call hook rewrites the scan call's path(s) to the copy; the registered filesystem policy admits a live copy only to grep/find/glob/ls and only for read/enumerate; the tool_result hook restores the model's input, maps copy paths back to knowledge paths in content and details, and removes the copy; agent_end, session_shutdown and session_abort remove copies whose call never reported back.
- Decision: the built-in grep/find/glob/ls registrations are kept (no extension override). Registering same-name tools from the gateway extension would change the winning registration to gateway/gateway/<name>, so todo 1's catalog (builtin/engine) would refuse their grants (agentRefusal "tool_changed"). An engine patch was rejected too: grep has no operations hook (it throws on `operations`) and runs ripgrep by path, so an engine-side fix would need a new grep I/O layer.

## Fail before / pass after

1. Failing first (new guards against the attempt-1 code, before any attempt-2 production edit): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-isolation-t04.test.ts` -> exit 1, 21 pass / 7 fail (logs/failing-first.log). The failures show the defect itself:
   - grep over source/ returned `source/linked.txt 1: SECRET_T04_OUTSIDE` (hardlink of an outside file);
   - grep of source/r.txt swapped to a hardlink after the policy check returned `SECRET_T04_OUTSIDE`;
   - ls of outputs/sub swapped to a link into agents/other123/knowledge after the policy check returned `OTHER_AGENT_PRIVATE.md`;
   - the scan copy, the refusal of a named hardlink/link, and core.list did not exist (TypeError core.list is not a function).
2. After: same command -> exit 0, 28 pass / 0 fail (logs/green-final.log).
3. Against HEAD production files (scratch APFS clone of the worktree in my temp root with the 4 production files replaced by `git show HEAD:<file>`): same command -> exit 1, 2 pass / 26 fail (logs/head-t04-guards.log). The scan H guard fails on HEAD only at its new admission assertion (grep with `path: ""` is not refused by the extension on HEAD).

## F scenarios

- "T04 F: grep over a folder holding a hardlink of an outside file returns none of its bytes and reports the skip" (the verifier's probe as a test).
- "T04 F: a scan naming a hardlinked, linked or special file is refused before any read": grep/find/ls of source/linked.txt -> not_single_regular_file; all four tools on a link and on a path through a link -> unsafe_path (errno ELOOP); `../` -> agent_path_outside_knowledge; a path array with a non-string -> agent_path_required.
- "T04 F: a grep target swapped to a hardlink of an outside file after the policy check returns none of its bytes": the fault runs inside the registered policy after it allowed the path (the barrier between the check and the I/O), for a named file and for a folder.
- "T04 F: a scan copy is admitted only to the scan tools for reading and is removed when the call never reports back": policy on a live copy: grep/find/ls enumerate/read allowed; write, the read tool and an unnamed tool refused; agent_end removes the copy and restores the input; afterwards the copy path is refused.
- "T04 F: a scan copy over its entry or byte budget is refused and leaves nothing; copies keep only checked bytes": scanCopy unit checks (skipped 2 for the hardlink and the link, exact budget edges 8/7 bytes and 3/2 entries, overlap and reverse-order named paths copy each entry once, a missing path, a path outside knowledge -> invalid_path).
- "T04 D09: a folder listing names each entry by its own descriptor and never follows a link": list() kinds/nlink/size, a linked folder and a file as folder -> unsafe_path, a missing folder is not created.
- Attempt 1 F guards (write leaf/ancestor swap, read leaf hardlink swap, hardlinked read, lock steal, edit write-back, hardlinked MEMORY, move swap) still pass.

Counters: outside bytes returned 0, outside files changed 0, other-agent names returned 0 (asserted in each guard).
