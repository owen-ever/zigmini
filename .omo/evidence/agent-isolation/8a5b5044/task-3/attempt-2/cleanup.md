# Task 3, attempt 2 - cleanup receipt

## Processes
- Processes left from my runs: 0 (`ps` for this worktree and my temp root, after the last run).
- Engine fixtures, gateway fixtures and harness children: each contract stopped its engine and moved its fixture root to the Trash (`AGENT_TOOL_FIXTURE_CLEANUP`, `AGENT_TOOL_MIGRATION_CLEANUP`, `AGENT_TOOL_REGISTRY_CLEANUP` lines in the logs; registry `processesLeft: 0`).
- Launchd test labels left: 0. My runs started no launchd service.
- Browser tabs: none (no browser QA in this todo).

## Temp folders
- My temp root `$TMPDIR/t03-attempt2-kV5zhg` held the marker, the engine patch rebuild, the regenerated t03 patch, and the APFS clone of the worktree with the pre-change production files. I checked its absolute path and moved it to the macOS Trash with `/usr/bin/trash` (exit 0). Owned temp roots left: **0**.
- `$TMPDIR` is shared with the parallel todo 4 and todo 6 lanes and other sessions. About 400 harness folders newer than my marker exist there (`collaboration-store-*`, `admission-world-*`, `api-world-*`, `retired-zgw-agent-session-*`, `mutable-core-*`, `omo-host-warmup-*`, `omo-lsp-*`, and sibling-lane roots such as `t04-*` and `t06-*`). Their names do not tell which lane created them, so I did not move any of them (rule: move only folders my own runs created). This is reported, not hidden: some unit fixtures appear to leave temp roots behind (for example, `test/fixtures/agent-collaboration-admission-world.ts` creates `admission-world-*` and its `close()` does not remove it). That is inferred from the code, not proven to come from my runs, and it is out of scope here.

## ~/.zigmini
`find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` gives 13 paths. All are the heavy-slot folder, the production gateway and bridge logs, the production DB and WAL (path listed only, never opened), the main transcript, and git-guard state records (`git-guard/state/pass`, `denials`). None is a test home. Every test used isolated homes (`test/preload.ts`, the fixtures' temp `HOME`). Paths caused by tests: **0**.

## Worktree state
- No commit, merge, push, stash, reset, checkout or clean. `CHANGELOG.md` and `docs/patch-notes-next.md` were not touched.
- One tracked file changed by a test harness, not by an edit: `.omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl`. The F3 collaboration contract (`test/contract/agent-collaboration-f3.contract.test.ts`, which my contract regression ran) rewrites it with new receipt ids. I did not revert it, because the brief forbids checking out files. It should not be committed with this todo.
- Attempt-1 evidence in `task-3/` is kept as written. The top-level `task-3/doneclaim.json` now holds the attempt-2 DoneClaim, as the STOP condition requires. The attempt-1 DoneClaim is preserved unchanged as `task-3/doneclaim.attempt-1.json`.

## Disk
`df -g "$HOME"` was checked before every heavy command. Available stayed between 89 and 108 GiB, never below 15.
