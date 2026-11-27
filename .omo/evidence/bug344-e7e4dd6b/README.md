# Bug 344 evidence (work e7e4dd6b)

Test fixed: `test/contract/update-restart-continuity.contract.test.ts`, case "bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn".

## Cause (confirmed by reproduction)

- The OMO host (the bridge's child `senpi dist/cli.js --mode rpc`) and the engine daemons under it keep starting short-lived `ps` processes.
- The old test read the bridge's process tree with one `ps` run, then sent SIGSTOP to every listed pid. A `ps` child that its still running parent reaped in between was gone, so `process.kill` threw ESRCH.
- On macOS, SIGSTOP to a zombie succeeds (checked with a forked child that was not waited for), so ESRCH means the parent had already reaped the child.

## Reproduction (pre-fix code path)

`repro/probe.contract.test.ts.txt` is a copy of the bug 118 case. To run it, copy it back to `test/contract/bug344-probe.scratch.test.ts` and set `BUG344_ALGO=old|new` and `BUG344_PROBE_OUT=<file>`. At the moment where the test sends SIGSTOP, it runs freeze cycles (SIGSTOP the tree, then SIGCONT it). Phase A runs 150 cycles right after the first main turn. Phase B runs cycles during a second main turn, at most 400. `old` is the pre-fix code (one `ps` run, then SIGSTOP to each listed pid). `new` is `freezeTree` from the bridge's `omoPid`.

Runs were made with `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --` and a clean `env -i` environment, on tree `a79c9381` (contract engine `5.1.79-zgw.3`). Results are in `repro/results.json`:

| Run | Method | Cycles (A + B) | ESRCH | Vanished process (parent) |
| --- | --- | --- | --- | --- |
| old-1 | pre-fix | 150 + 2 | 2 (cycles A1, A101) | `(ps)` (an engine daemon under the OMO host) |
| old-2 | pre-fix | 150 + 2 | 1 (cycle A75) | `(ps)` (the OMO host `senpi dist/cli.js --mode rpc`) |
| new-1 | freezeTree | 150 + 400 | 0 | - |
| new-2 | freezeTree | 150 + 400 | 0 | - |

Cycle A1 is the exact point where the original test sends SIGSTOP. `helperLifetimes` in `results.json` lists every process seen under the bridge during one run, from harness start to the SIGSTOP point: short-lived `ps`, `git`, `python3` and keychain helper children of the OMO host, and zombies.

## Fix checks

- The changed contract file passed 3 times in a row (2 pass, 0 fail each), each run in its own heavy test slot.
- `test/unit/freeze-tree.test.ts` passes 6 of 6. Against the pre-fix one-read method, 3 of its 5 guards fail, and the real shell case gets ESRCH in 15 of 20 rounds.
- Mutation watch `test/mutation/freeze-tree.test.ts`: results are in `mutation/`, one file for each seed.
