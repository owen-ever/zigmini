# Task 4 attempt 2 - QA-T04-H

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

## H scenarios (real registered/built-in tools, real admission)

Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent-isolation-t04.test.ts` -> exit 0, 28 pass / 0 fail (logs/green-final.log; also logs/green-3.log before the type-only fix).

- "T04 H: the registered native tools read source and write outputs, notes and MEMORY through the real admission" (attempt 1 guard, still green).
- "T04 H: granted grep, find, glob and ls search the knowledge folder and show knowledge paths; no copy outlives the call": grep over knowledge/ finds source/a.txt and notes/n.md and shows knowledge-relative paths (no "..", no copy name), details.paths = [knowledge]; grep of one file, of a `file:L1-L1` selector and of a path array; a missing path is reported as `Path not found: <knowledge>/source/none.txt`; .gitignore of knowledge/ is honored for grep and for glob of a sub folder; find *.md, glob source/*.txt, ls of knowledge/ (also `path: ""`), ls source, ls of a missing folder; the input object names the model's path again after tool_result; the set of zgw-agent-scan-* folders in TMPDIR is unchanged after the calls.
- "T04 D08: owner upload, download, delete and restore keep the bytes; ...": also the download refusal order (other area 400 file_not_readable, folder 400 not_a_file, missing 404 file_not_found) and one agent.updated event per delete and per restore.

Counters: copies left after the H guard 0 (asserted); effects outside knowledge 0.
Teardown: every guard uses withAgent/files fixtures (isolated temp home, removed in finally); no process, PTY, browser or launchd label was started.
