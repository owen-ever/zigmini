# Todo 26 cleanup

## Processes

- Every heavy command ran through the slot launcher (kinds `test` and `mutation`) with a perl alarm, waited in the foreground (Python kernel, blocking calls), one command per slot. Each log ends with `post:` (free disk, fseventsd RSS/CPU) and `exit:`.
- First QA attempt (qa-run-1.log): the 900 s alarm expired while the run waited for a slot (exit 142); nothing had started. The orchestrator stopped my turn ending early; later runs used a 3600 s alarm. One earlier eval cell (a Bun.spawn wrapper) never started its child and was stopped; no process was left.
- Isolated QA gateways: started and stopped by qa/run.ts in `finally` (each run notes `gatewayStopped: true`); the fake engine RPC stopped with it; the persistent `aside repl` was ended (`exited: 0`). Contract fixtures report `processesLeft: 0` (T26_CONTRACT_CLEANUP). After the gate: no process whose command line names .t26-root, this worktree or a qa home.
- Browser: one tab per run, opened by the run itself in the Aside browser. Before closing: prefers-color-scheme emulation cleared, viewport set back to the size read at the start (1440x900, read again after the reset: 1440x900, dark false), the page-level fetch wrappers removed with the tab. 0 tabs of the QA gateway left (`OPEN 0`). No other tab was attached or touched. `aside help` was never run.

## Disk and fseventsd

Free space stayed between about 59.3 and 72.5 GiB (lowest 59286020 KiB after the ownership run), always above 28 GiB. fseventsd RSS stayed between about 5.9 and 15.6 MB. After real-engine runs its CPU read up to 122.8%; the next heavy command started only after it fell below 50% (waits of 0-10 s, bounded at 150-240 s). No sustained RSS above 500 MB.

## Removed (own garbage; absolute path checked to be inside ~/Developer/zigmini-gateway-wt/.t26-root/ or this worktree before removal)

- A QA home that the second QA attempt made inside this evidence folder (qa-home-*, an isolated store of synthetic agents); later QA homes were made in .t26-root and removed after each run.
- After the final scan: ~/Developer/zigmini-gateway-wt/.t26-root (own engines: E2 revision-3 build and the zgw.10 contract engine cache; pristine 474dcca5 copy with its node_modules clone; scan copy and temporary index; qa scratch and probe scripts; the e2r3 patch archive) and this worktree's node_modules (APFS clone of the int worktree's). The scripts are kept here as qa-run.ts.txt, heavy.sh.txt, build-e2r3.ts.txt, build-engine.ts.txt.

The shared read-only engine (~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine) was only copied from. No other task's folder was touched.

## Not removed

- Evidence (this folder), all code and test changes (uncommitted in the worktree).
- `git clone --shared` / `git add` in the scan copy may write loose objects into the shared object store; unreachable, left to git's own gc.

## Production home

No command wrote to ~/.zigmini on purpose; ~/.zigmini/data was never opened. The production gateway was only asked by `zigmini scan` for its baseline revision (GET). The heavy-slot launcher writes its own slot files under ~/.zigmini/heavy-slots.
