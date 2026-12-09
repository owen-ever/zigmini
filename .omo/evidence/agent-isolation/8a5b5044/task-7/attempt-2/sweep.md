# Task 7, attempt 2 (continuation): regression sweep

- Worktree: feat/agent-isolation-8a5b5044-w2-t07 at HEAD 6f449242, with the 15 uncommitted attempt-2 files. Free disk before the start: 21.1 GiB (df -k ~: 22100716 KiB).
- Command (run from the worktree root, foreground, under `perl -e 'alarm shift; exec @ARGV' 3000`):
  `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/agent- test/unit/release-pack.test.ts test/unit/engine-revision.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-control-native.contract.test.ts`
- Result: exit 1, 1355 pass, 2 fail, 1357 tests across 76 files (bun reported 198.47 s; 468.7 s wall time including the wait for a heavy test slot). Log: logs/sweep.log (home paths replaced with `~`).
- The 2 failures are Q07-T8 and Q07-T11 (agent-collaboration route). The DoneClaim already records that both fail on clean HEAD 6f449242, so they are pre-existing. No other test failed.

## Not run (owed): stopped by the main session's safe-point request (gateway restart)
- Fresh-seed mutation: `env -i ... ZGW_MUTATION_EVIDENCE_DIR=<task-7/attempt-2/mutation-runs> bun run heavy mutation -- bun run test:mutation test/mutation/agent-isolation-t07.test.ts` (0 survivors required). Not started.
- Final home-marker diff: owed after the mutation run. A provisional check for the sweep window (marker made 14:50:46, before the sweep was queued) found 5 entries newer than the marker under ~/.senpi and ~/.zigmini, excluding heavy-slots and data. They are ~/.zigmini/qa (an empty directory, mtime 14:50:52, while the sweep was still waiting for a slot that two other works held), ~/.senpi/agent and ~/.senpi/agent/logs/config-reload.log (14:53:59-14:54:03), and ~/.zigmini/logs/gateway.log and bridge-b.log (written by the running production gateway). The sweep log mentions neither ~/.zigmini/qa nor ~/.senpi. The writers are not identified (it is unknown whether they came from this sweep or from other work running at the same time), so this check does not count as the final diff. Redo it on a quiet machine with the mutation run.

## Cleanup for this continuation
- Processes I started left: 0. Checked with `ps -axo pid=,command=`, filtered for the worktree path, zgw-t07a2c, agent-exec-host.py and zgw-agent-exec-.
- Test launchd labels left: 0 (`launchctl list` filtered for zgw-test, zgw-contract and agent-exec).
- My temp folders left: 0. I moved 1 folder to the Trash with `/usr/bin/trash`: the marker folder `$TMPDIR/zgw-t07a2c-JPXFCF`. Its absolute path and prefix were checked first, the trash command exited 0, and the folder is gone. A non-recursive listing of the $TMPDIR names zgw-t07*, zgw-agent-exec-* and zgw-contract-agent-tool* shows 0.
- Not touched: ~/.zigmini/data, production APIs, launchd agents. No product code or tests changed. Nothing committed. CHANGELOG.md and patch notes were not edited.
