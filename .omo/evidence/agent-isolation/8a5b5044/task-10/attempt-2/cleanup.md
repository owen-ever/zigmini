# Todo 10, attempt 2: cleanup receipt

Owned roots created by this attempt (absolute paths checked, no `..`), moved with `/usr/bin/trash`:

- `/tmp/zgw-t10.*` (one root): the APFS engine clone, the offline TypeScript 6.0.3 copy, the test TMPDIR (harness homes, socket and lock folders, launch roots), scratch scripts (`all-mutants.test.ts`, `rehash.ts`, hash verifier), raw logs. rc 0; remaining 0.
- `<worktree>/node_modules` (APFS copy of the main checkout's node_modules; `bun.lock` identical). rc 0; remaining 0.
- `.omo/evidence/attachments-293/runtime/model-logs/` written by the attachment-engine contract run. Moved to the Trash; remaining 0.

Counts after cleanup: owned processes 0 (`ps` match on the owned root and worktree), test launchd labels created 0, owned temp roots 0, socket folders 0 (all inside the trashed root), engine clones 0. Watches: the single completion watch created during the queue wait was stopped; none left. The Trash was not emptied. The preserved evidence root from the previous attempt (`~/.Trash/zgw-agent-exec-mNVhFz`) was not touched.

Shared E2 source after all runs: 91/91 hashes verified; `ZIGMINI-MODIFIED.md` SHA-256 `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f`, unchanged. Installed engine, shipping manifest and `src/engine/compat.json` untouched.

`.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: not rewritten (no status change).

Production home: `find ~/.zigmini ~/.senpi -newer <marker> -not -path '*/heavy-slots*'` (names only, `~/.zigmini/data` not listed or opened) shows gateway/bridge/housekeeping logs, 4 `git-guard/state/pass/<id>` files (20:10, 20:16, 20:30, 21:03) and `~/.senpi/agent/logs/config-reload.log`. None match this attempt's test runs (tests use isolated homes; no git call of this attempt at those times); attribution to the running production services and other works is inferred from timing. No production gateway API was called; no model or vendor service was called; no login/logout.

## AST runtime round (2026-11-22)

Owned roots, moved with `/usr/bin/trash` after absolute-path checks: one `/tmp/zgw-t10.*` root (engine APFS clone, offline TypeScript copy, the provisioned ast-grep `bin/sg` and its downloaded zip, the isolated install home, test TMPDIR with launch roots and socket folders, scratch scripts), two scratch worktree copies for fail-first (`ff-resolver`, `ff-scope`, trashed right after their runs), the worktree `node_modules` APFS copy, the unused scripted-model fixture `test/fixtures/agent-code-model.ts` (written and dropped in this round). Remaining: owned roots 0, provisioned binaries 0, isolated homes 0, owned processes 0, socket folders 0, watches 0.

Shared E2 source after the round: 91/91 hashes verified; `ZIGMINI-MODIFIED.md` SHA-256 unchanged (`e2d89492...a11f`). `~/.cache/omo-ast-grep` absent before and after; no `~/.omo/runtime/ast-grep` entry. Production-home listing since the round's marker (names only, `~/.zigmini/data` not listed): gateway/bridge logs and `~/.omo/agent` host files (subscription session files, credential-pool state, compaction/config-reload logs, gateway inbox) of the running OMO host; none from this round's tests or installer, which used isolated homes (attribution inferred). `.omo/evidence/attachments-293/runtime/model-logs` absent; collaboration receipts unchanged.
