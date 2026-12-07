# Todo 25 cleanup

## Processes

- Every heavy command ran in the foreground through the slot launcher (kind `test` or `mutation`) with a perl alarm; each ended before the next started (gates/*.log `post:` lines carry the exit code, free disk and fseventsd CPU/RSS).
- One early fail-first wait detached in the harness (bash_31: the queued slot run; bash_34: a duplicate wait I started). bash_34 was killed; bash_31 finished on its own (exit file EXIT=1, the expected fail-first result).
- Test gateways: the contract harness stops each gateway it starts (`stopQuestionGateway`) and removes its temp home (`expect(existsSync(home)).toBe(false)` in each test). After the gate, `ps` shows no process whose command line names .t25-root or this worktree.

## Disk and fseventsd

Free space stayed between about 77.8 and 80.1 GiB (81539848 to 84009780 KiB; always above 28 GiB). fseventsd RSS stayed between 10.7 and 13.8 MB; CPU waits before steps were at most 9 s (gates/*.log `pre:`/`post:`).

## Removed (own garbage, absolute path checked to be inside ~/Developer/zigmini-gateway-wt/.t25-root/ or this worktree's node_modules)

- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25/node_modules (APFS clone of the integration worktree's node_modules)
- ~/Developer/zigmini-gateway-wt/.t25-root/pristine (git archive d0103dc2 + node_modules clone)
- ~/Developer/zigmini-gateway-wt/.t25-root/engines (own contract engine 5.1.79-zgw.10, own E2 revision-3 engine, attachment cache folder)
- ~/Developer/zigmini-gateway-wt/.t25-root/e2r3-src (git archive of 5a774c7f patches)
- After the second scan: ~/Developer/zigmini-gateway-wt/.t25-root itself (scan copy, temporary index, scratch scripts and their logs; the scripts and logs are kept here as build-*.ts.txt and build-*.log)

The shared read-only engine (~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine) was only read (copied from). No other task's folder was touched.

## Not removed

- Evidence (this folder), all code and test changes (uncommitted in the worktree).
- `git add` in the scan copy wrote loose objects into the shared object store; they are unreachable and left to git's own gc.
- Temp folders under $TMPDIR are removed by the harnesses that create them; folders there that other tasks own were not touched.

## Production home

No command wrote to ~/.zigmini on purpose; ~/.zigmini/data was never opened (find pruned it). A names-only listing of files changed under ~/.zigmini during this task: ~/.zigmini/cache/node-compile-cache (Bun compile cache, written by Bun processes on this Mac; not attributed to a specific process), ~/.zigmini/cache/security-scan (1 file, the cache of the required `zigmini scan` run), ~/.zigmini/git-guard/state/pass (7 files, the session's git guard), ~/.zigmini/logs (2 files, the production gateway). The production gateway was only asked by `zigmini scan` for its baseline revision (GET, probe status 200).
