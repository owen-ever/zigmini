# Todo 25 attempt 2 cleanup

## Processes

Every heavy command ran in the foreground through the slot launcher (~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev, kind `test` or `mutation`) with a perl alarm, one at a time; each log's `post:` line has the exit code, free disk and fseventsd CPU/RSS. The contract harness stops each gateway it starts and removes its home. After the last step no process names .t25-root or this worktree (`ps`, checked before removal).

## Disk and fseventsd

Free space stayed between 73.5 and 76.5 GiB (77108804 to 80258428 KiB; always above 28 GiB). fseventsd RSS stayed between 10.1 and 13.8 MB. Pre-step CPU waits are in each log's `pre:` line.

## Removed (own garbage; absolute path checked to be inside ~/Developer/zigmini-gateway-wt/.t25-root/ or this worktree's node_modules)

- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25/node_modules (APFS clone of the integration worktree's node_modules)
- ~/Developer/zigmini-gateway-wt/.t25-root (pristine tree, cloned QA and pristine-anchor trees, hand-mutant clones (each also removed by the runner), own engines (contract 5.1.79-zgw.10, E2 revision 3), scan copy and temporary index, scratch probes; the probes are kept here under probes/)

The shared read-only engine was only read (copied from). No other task's folder was touched.

## Not removed

Evidence (this folder, attempt-1 evidence, the per-run JSON files the mutation runner wrote under .omo/evidence/mutation/), all code and test changes (uncommitted). Loose objects that `git add` wrote in the scan copy are left to git's own gc.

## Production home

Nothing was written to ~/.zigmini on purpose; ~/.zigmini/data was never opened. The production gateway was asked only by `zigmini scan` for its baseline revision (GET).
