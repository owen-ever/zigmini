# Task 11 - cleanup

- Processes: 0 left. Every engine host of the fixture is reaped by its working folder and its engine clone path, and stop() waits (bounded, 5 s) until none is left; the contract's afterAll asserts processesLeft 0 (T11_CONTRACT_CLEANUP in logs/t11-final.log); `ps` after mutation run 2: 0 processes naming zgw-t11-.
- launchd test labels: none created (no launchd use).
- Temp folders left: 0. Owned folders moved to the Trash (absolute paths checked, no '..', Trash never emptied):
  - 14 x /private/tmp/zt11-* (short socket folders of mutation run 1: a killed mutant child never reached disposeEngine) -> ~/.Trash/zt11-*-<uuid>
  - $TMPDIR/zgw-t11-contract-itcs4n (after-fix run 1, a failing run: an engine process that was not a child and not in the world's working folder recreated world/engine-agent after the folder was moved) -> ~/.Trash/zgw-t11-contract-itcs4n-<uuid>
  - $TMPDIR/zgw-t11-cache-3z9UsQ, $TMPDIR/zgw-t11-cache-n71lwj (ZGW_CONTRACT_ENGINE_CACHE of the two mutation runs) -> ~/.Trash/zgw-t11-cache-*-<uuid>
  - $TMPDIR/zgw-t11-scratch-G5KyF5 (scratch reproduction runs and the marker; sanitized logs kept as logs/repro-patched.log and logs/repro-unpatched.log) -> ~/.Trash/zgw-t11-scratch-G5KyF5-<uuid>
  - ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t11/node_modules (installed by me with `bun install --frozen-lockfile --ignore-scripts` for tsc; git-ignored) -> ~/.Trash/zgw-t11-node_modules-<uuid>
  - $TMPDIR/zgw-t11-scanidx-* (temporary git index of the security scan) -> ~/.Trash/zgw-t11-scanidx-*-<uuid>
  - Each test file trashes its own world (unit: disposeEngine, contract: afterAll, clone check: rename to the Trash).
  - Not mine, left as found: $TMPDIR/zgw-mutant-tmp-5j4U0j and $TMPDIR/zgw-mutant-tmp-BGSJOt (created 00:25 and 00:32 local time, before this session started).
- Teardown defect found and fixed (test/fixtures/agent-memory-identity.ts): the socket now lives inside the world folder (goes with it even when a mutant child is killed), and stop() also reaps processes running the world's engine clone and waits until none is left. Re-verified: t11-final (11/0, processesLeft 0) and mutation run 2 (0 sockets, 0 temp folders, 0 processes afterwards). The change touches only the t11 fixture, so the other suite runs (same product code and inputs) stay valid.
- Home check: marker created in the scratch folder before the first engine run; `find ~/.senpi ~/.zigmini -newer <marker> -not -path '*/heavy-slots*'` (names only) after the last run: ['~/.zigmini/logs/gateway.log', '~/.zigmini/data/gateway.sqlite-wal']. Both are pre-existing files of the running production gateway (its own log and its own database WAL), modified by that process; no entry was created by these runs (every run used isolated HOME/agent folders and ports; no test talks to port 8700). ~/.zigmini/data was never opened.
- .omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl: unchanged (git status clean). Attachment model logs: none written (.omo/evidence/attachments-293 unchanged).
