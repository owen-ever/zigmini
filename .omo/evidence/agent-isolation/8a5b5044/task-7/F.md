# Task 7 F: pre-abort, copy error, timeout, surviving descendant, publication failure

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07, branch feat/agent-isolation-8a5b5044-w2-t07, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (uncommitted change below).
Candidate engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (baseline revision 8 verified) + candidate t02, t03, t05, t07; candidate manifest sha256 5621581800ba0b6d65ca1a78c82fceb435abf2329e7916c42f28df6cc253e3fe; t07 patch sha256 6dd4ab7dcc8d4e25b3b97ae73918b6045a8a216c5678852bdf03e0d23eb2a20f.
Model: local scripted HTTP fixture only (no paid or subscription model). Production gateway: not called.

```
 host/omo-bridge/agent-control.ts                   |  44 ++++-
 host/omo-bridge/agent-execution.ts                 | 205 ++++++++++++++++++++-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |  24 +++
 .../agent-isolation-candidate.manifest.json        |  37 +++-
 test/fixtures/agent-tool-engine.ts                 |   7 +-
 test/unit/agent-tool-execution.test.ts             |   8 +-
 7 files changed, 317 insertions(+), 10 deletions(-)
```
plus host/omo-check/patches/omo-5.1.51-agent-isolation-t07.patch, test/contract/agent-tool-restricted-exec.contract.inproc.ts, test/mutation/agent-isolation-t07.test.ts, test/unit/agent-isolation-t07.guards.ts (new, untracked).

## Failing first
1. Pre-change tree (no gateway executor, t07 patch file moved out of the tree for the run, candidate manifest without t07): plan QA command -> exit 1, 17 pass / 14 fail: all 12 new T07 unit/engine guards, the T07 isolation launch case, and the new inproc contract (fails at import: no restricted executor) [logs/failfirst-qa.log].
2. Final tests and final gateway code, engine candidate WITHOUT the t07 patch (owned scratch APFS copy beside the worktree, candidate manifest = HEAD, patch file removed): `bun test ./test/contract/agent-tool-restricted-exec.contract.inproc.ts` -> exit 1, 0 pass / 9 fail (no release event: bash ran unrestricted on the host, eval isolate:false not refused, a managed session without executor not refused); receipt all zero [logs/failfirst-engine-no-t07.log]. Scratch copy moved to the Trash.

## QA-T07-F cases (final tree, logs/qa-final.log)
| case | observed |
| --- | --- |
| timeout (`/bin/sleep 37.25`, timeout 2) | result `timed out`; release event; root gone; `sleep 37.25` processes 0 |
| surviving descendant (`nohup /bin/sleep 41.75 &`) | release `stopped >= 1`; root gone; `sleep 41.75` processes 0 |
| copy error (knowledge with more than SCAN_LIMITS.entries entries) | tool error `agent_scan_too_large`; event `refused` with reason SCAN_TOO_LARGE_REASON; root gone; command never ran (`ran-anyway` absent, `outputs/copy.txt` absent) |
| pre-abort (engine PTY spawn of this managed session with an aborted signal) | rejects `agent_exec_aborted`; terminal manager `create` 0; executor `prepare` 0 |
| publication without the write grant | release refused `[{"name":"outputs/nowrite.txt","reason":"agent_exec_write_not_granted"}]`; note in the result; knowledge file absent; root gone |

Unit guards (test/unit/agent-isolation-t07.guards.ts, run in test/unit/agent-tool-execution.test.ts, 25/0 [logs/green-unit-5.log]): aborted request makes no root and copies nothing; failed copy trashes its root; abort during copy trashes the root; release order stop -> publish -> trash, idempotent; refused publication keeps its reason and the rest is published; failed trash fails the release; past OUTPUT_LIMITS.files the rest is `too_many_outputs`; a stuck root is scanned exactly STOP_ROUNDS times and reported; a shell (cwd in root) and its child (cwd /) are stopped, an outside process keeps running; engine: aborted request before prepare, incomplete launches released and refused, abort during prepare released, signal and kind handed to prepare.
