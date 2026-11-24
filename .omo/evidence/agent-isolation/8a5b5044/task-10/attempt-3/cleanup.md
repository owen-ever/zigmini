# Todo 10, attempt 3: cleanup receipt (at the disk pause)

Moved to the macOS Trash (absolute paths checked, no `..`, Trash not emptied):

| Owned item | Content |
| --- | --- |
| `$RUN` (`$TMPDIR/zgw-t10a3.*`) | APFS engine clone (`zgw-contract-engine/5.1.79-6ba5b04bd562aab0`), four re-derivation views, provisioned ast-grep 0.45.0 (`ast/`, isolated home/cache), TypeScript 6.0.3 copy, scratch scripts and diagnostic test copies, raw logs |
| `$SHORT` (`/tmp/zt10a3.*`) | the test TMPDIR: harness roots and socket folders left by runs, engine runtime caches, Bun compile cache, attachment engine copies, watch-check folders |
| `<wt>/node_modules` | APFS copy of the main checkout's node_modules (same `bun.lock`) |
| `<wt>/.omo/evidence/attachments-293/runtime/model-logs/` | 9 model-log files the attachment-engine contract wrote in the consumers batch (untracked) |

Counts after the move: owned temp roots 0, engine clones 0, provisioned binaries 0, socket folders 0, node_modules copy 0, processes referencing the owned roots 0 (`ps` scan), monitors/background waits 0.

Shared engine source `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`: 91/91 shipped-manifest hashes verified at the start and again after the last run; `ZIGMINI-MODIFIED.md` sha256 `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f` before and after. Never used as a runner path.

`.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (git status clean).

`~/.senpi` and `~/.zigmini` entries newer than the run marker (names only, `heavy-slots` excluded): `~/.zigmini/logs/gateway.log`, `~/.zigmini/logs/bridge-b.log`, `~/.zigmini/data/gateway.sqlite-shm`, `~/.zigmini/data/gateway.sqlite-wal`. These are existing files of the running production gateway and bridge (attribution inferred: every test run used isolated homes; no new file under either folder); none was opened. `~/.senpi`: none.

Disk: 31 GiB free at the start, 13 GiB at the pause (owned folders were about 4 GiB apparent size, mostly APFS clones sharing blocks; the Trash keeps occupying the volume).

## Resume (main command_seq 92)

Re-created and then moved to the Trash (absolute paths checked, no `..`, Trash not emptied): the owned temp root `$TMPDIR/zgw-t10a3.*` (engine clone, `sg` 0.45.0 binary and its isolated home/cache, TypeScript copy, wrapper scripts, logs), the short TMPDIR `/tmp/zt10a3.*` (harness and engine socket folders, mutation temp), and the worktree `node_modules` copy. Remaining: temp roots 0, engine clones 0, provisioned binaries 0, socket folders 0, node_modules copy 0, processes referencing them 0, monitors 0, background waits 0. Shared E2 source 91/91 hashes and `ZIGMINI-MODIFIED.md` sha256 `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f` before and after. `f3-receipts.jsonl` unchanged; no attachment model-logs were written in the resume. Entries under `~/.zigmini` newer than the marker (names only, not opened): `logs/gateway.log`, `logs/bridge-b.log`, `data/gateway.sqlite`, `data/gateway.sqlite-wal`, `data/transcripts/main/2026-11-23.jsonl` - the running production gateway's own files (attribution inferred; every test used an isolated home); `~/.senpi`: none.
