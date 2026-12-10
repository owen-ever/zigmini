# Task 4 - mutation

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

Runner: test/mutation/agent-isolation-t04.test.ts (existing in-house mutator test/fixtures/mutation.ts; regions in MUTATION_REGIONS of the guards file: agent-control knowledgeFiles, patchTargets, apply_patch admission, MEMORY bootstrap, beforeWrite; file-core move; files.ts definition read, saveFile snapshot block, clone copy block). Not in CI or test:all.

| Run | Command | Seed | Sample | Killed | Survivors | Log / JSON |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy mutation -- bun run test:mutation agent-isolation-t04` | 621574327 | 12 of 87 | 7 | 5 | logs/mutation-1.log, .omo/evidence/mutation/2026-11-20T114203.577Z-agent-isolation-t04-seed621574327.json |
| 2 | same + ZGW_MUTATION_SLICE=1/1 (all candidates) | 1211196010 | 87 of 87 | 62 | 25 | logs/mutation-2.log, ...seed1211196010.json |
| 3 | same + ZGW_MUTATION_SLICE=1/1 | 724811076 | 72 of 72 | 72 | 0 | logs/mutation-3.log, ...seed724811076.json |
| 4 | standard (no slice) | 1935071275 | 12 of 72 | 12 | 0 | logs/mutation-4.log, ...seed1935071275.json |

Runs 1 and 2 failed and are kept. Their survivors were handled as follows: new guards or assertions killed the effect-point re-check deletion, the edit expected-identity loss, the history-read error swallow, the peer apply_patch refusal, the link/hardlink/NUL/envelope checks of apply_patch, the ENOENT mapping, the knowledge-root check of the I/O, the move error code, missing-folder creation and swap check, and the non-identity bootstrap fault. Dead code was removed instead of tested: the unreachable empty-target test in apply_patch admission (trimming removes the marker's trailing space), the not_directory check after an O_DIRECTORY open, and the undefined-name branch of move (an empty name fails component()). Regions were narrowed to changed lines (pre-existing lines of saveFile and copy, and the API download line, which has no mutable operator).

Equivalent (excluded, 1): `host/omo-bridge/agent-control.ts#statement-deletion#0#if (!read) throw new Error("native_read_definition_missing");` - the native SDK's createReadOnlyTools always returns its read tool (the negation mutant of the same line is killed because read is found); without the line the call still rejects, with a TypeError.

New test cases N = 20 (guards). Mutation sentinels = 20 (every guard runs against every mutant), at least ceil(20 x 0.20) = 4. Replay: ZGW_MUTATION_SEED=<seed>.
