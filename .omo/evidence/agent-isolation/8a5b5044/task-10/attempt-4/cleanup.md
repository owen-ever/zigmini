# Todo 10, attempt 4: cleanup receipt

Moved to the macOS Trash (absolute paths checked, no `..`, Trash not emptied):

| Owned item | Content |
| --- | --- |
| `$TMPDIR/zgw-t10a4.*` | APFS engine clone (`zgw-contract-engine/5.1.79-6ba5b04bd562aab0`), staged sources, attempt-3 source copies, ast-grep 0.45.0 with its isolated home/cache/tmp, TypeScript 6.0.3 copy, scripts, raw logs (sanitized copies in `logs/`), mutation seed records (copied to `mutation-runs/`) |
| `/tmp/zt10a4.*` | the test TMPDIR: harness roots, socket folders, engine runtime caches, mutation temp |
| `<wt>/node_modules` | APFS copy of the main checkout's node_modules (same `bun.lock`) |
| `<wt>/.omo/evidence/attachments-293/runtime/model-logs/` | 9 model-log files written by the attachment-flow run (untracked folder) |

Counts after the move: owned temp roots 0, engine clones 0, provisioned binaries 0, socket folders 0, node_modules copy 0, processes referencing the owned roots 0 (`ps` scan), background sessions and monitors 0 (the two extra wait sessions of the first contract run were stopped on main's instruction; every other command finished).

Shared engine source `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`: 91/91 shipped-manifest hashes before and after; `ZIGMINI-MODIFIED.md` sha256 `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f` before and after (`logs/shared-hash-before.log`, `logs/shared-hash-after.log`). Never used as a runner path.

`.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (git status clean).

`~/.senpi` and `~/.zigmini` entries newer than the run marker (names only, heavy-slots excluded, none opened): `~/.zigmini/git-guard/state/pass` and two entries in it, `~/.zigmini/logs/gateway.log`, `~/.zigmini/logs/bridge-b.log`, `~/.zigmini/data/gateway.sqlite`, `-shm`, `-wal`, `~/.zigmini/data/transcripts/main/2026-11-23.jsonl`. Attribution inferred: the running production gateway and the git guard of other sessions (attempt 4 made no commit and every test used isolated homes). `~/.senpi`: none.

Disk: 26.6 GiB free at the first heavy command, never below 23 GiB.
