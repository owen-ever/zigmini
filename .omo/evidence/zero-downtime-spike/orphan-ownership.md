# Ownership proof for isolated orphan cleanup

## First attempt

확인됨: the first disposable install was `/tmp/zgw77.qR5mDV`
(`/private/tmp/zgw77.qR5mDV` after macOS realpath resolution).
It was created by this task's `mktemp` command and removed by this task.
Production instead executes from `redacted/.zigmini/omo/5.1.30-zgw`.

The original fixture directly launched PIDs 61348 (fake model), 61353
(continuity fake model), 61357 (host A) and 61774 (host B). Those processes
exited through the fixture's finally block.

A subsequent read-only `ps -axo pid,ppid,rss,command` found:

```text
62429  1      .../bun /private/tmp/zgw77.qR5mDV/omo/5.1.30-zgw/node_modules/@code-yeongyu/senpi/dist/modes/rpc/host-lifecycle.js
62518  62429  .../bun /private/tmp/zgw77.qR5mDV/omo/5.1.30-zgw/node_modules/@code-yeongyu/senpi/dist/cli-main.js
```

The supervisor used public socket
`/private/tmp/omo-rpc-24b22d9b/p-a6a6bcc9baef83e9.sock`.
Its child used the owned internal socket
`.../T/senpi-rpc-host-internal-f1d75ce2/host.sock`.
Both commands included only extensions under that unique disposable install.
The matching owned install path and parent-child relationship established
ownership; PPID 1 alone was not used as ownership evidence.

Only supervisor **62429** received SIGTERM. Its child **62518** exited too.
A bounded cleanup monitor waited for both exact PIDs to disappear and printed
`OWNED_SHARD_STOPPED` with exit code 0. No signal was sent to production
PID 25645 or any process under the production install.

This happened after ordinary host teardown, not after native park.
It does not establish that native drain loses child work.

## First resumed attempt

확인됨: the resumed disposable install is `/tmp/zgw77.ac9Z18`.
The failed capability-handshake run launched fixture PIDs 18003, 18004,
18006 and 18028 and then removed their run root in finally.

Its remaining supervisors were **18102, 18140 and 18169**, with children
**18118, 18149 and 18172**, respectively. Every command executed the same
task-owned `/private/tmp/zgw77.ac9Z18/omo/5.1.30-zgw/...` files.
The supervisors' sockets were under `/private/tmp/omo-rpc-0c0a38a1/`;
the children used `senpi-rpc-host-internal-f6fefbea`,
`senpi-rpc-host-internal-f3835dde` and
`senpi-rpc-host-internal-4f396242`.

Only those three supervisors received SIGTERM. A bounded monitor checked all
six exact PIDs, printed `FAILED_RUN_SHARDS_STOPPED`, and exited 0.

## Corrected measurement rule

The initial stop incorrectly included production PID 25645 in the candidate
RSS cutoff. The parent corrected that interpretation. Production is now only
a read-only measurement baseline; the approximately 3 GiB cutoff applies to
task-owned candidates, shards and test runners. The fseventsd approximately
200 MiB cutoff still applies. All subsequent heavy commands use
`sh /tmp/zgw77/heavy.sh <command...>` for their entire lifetime.

## Live compaction fixture and signal attempts

After `raw/drain` failed to latch the compaction request, owned supervisors
42542, 42566, 42605, 42638, 42683, 42719 and 42754 remained. Their children were
42547, 42572, 42609, 42655, 42690, 42724 and 42762. Every captured command executed
files under the unique task-owned `/private/tmp/zgw77.ac9Z18/` installation.
Only the seven supervisors received SIGTERM. The exact-PID monitor reported
`COMPACTION_RETRY_SHARDS_STOPPED`, exit 0.

After `raw/drain2` hit the host A signal-time Bun crash, owned supervisors
57471, 57509, 57547, 57578, 57610, 57646 and 57679 remained. Their children were
57487, 57512, 57551, 57586, 57614, 57651 and 57688. Ownership was again established
from the same unique installation command paths and parent-child relationships,
not from PPID 1. Only these supervisors received SIGTERM. The exact-PID monitor
reported `SIGNAL_CRASH_SHARDS_STOPPED`, exit 0.

The driver finally blocks stopped their immediate fake-model and host processes
and initially removed `zgw77-run-Ds4PKS` and `zgw77-run-udUUYz`. Shard crash logs
recreated directories after that initial cleanup. Final cleanup removed the
recreated roots after all supervisors stopped; see `cleanup.md`.

## Completed native drain and final measurements

The first correctly signalled drain run left supervisors 74330, 74355, 74376,
74408, 74451, 74489 and 74512, with children 74335, 74358, 74392, 74419, 74455,
74493 and 74529. Their command paths were under the same unique owned install.
Only the supervisors received SIGTERM; `DRAIN3_SHARDS_STOPPED` reported exit 0.
Its timeout was the fixture waiting for the wrong park event, not a native
teardown hang.

The successful E3 run left supervisors 76910, 76934, 76959, 76985, 77034, 77068,
77099 and 77283, with children 76915, 76938, 76972, 77002, 77038, 77072, 77107
and 77302. Only those supervisors received SIGTERM after result delivery.
`E3_SUCCESS_SHARDS_STOPPED` reported exit 0.

The final E4/E5/E2 run left supervisors 78654, 78698, 78728, 78759 and 78804,
with children 78676, 78706, 78736, 78767 and 78809. Only those supervisors
received SIGTERM; `FINAL_MEASUREMENT_SHARDS_STOPPED` reported exit 0.
All captured command paths pointed inside `/private/tmp/zgw77.ac9Z18/`.

Known public socket roots were `omo-rpc-0c0a38a1`, `omo-rpc-6a1e4a19`,
`omo-rpc-94137c44`, `omo-rpc-fe5a86f9`, `omo-rpc-f0259eb4` and
`omo-rpc-ae65505e`. Their paths are tied to the owned run roots in captured
commands or `.meta.json` ownership records. For example, checkout socket
`p-50152a3b078b1ae3.meta.json` names creator PID 77257 and the owned
`zgw77-run-hUfzRZ/sessions/checkout.jsonl`.

The initial resumed root `zgw77-run-BBYvNX` was recreated only for crash logs.
Its first crash record names supervisor PID 18102, already proven owned above.
Final cleanup is limited to these proven roots, not all global `omo-rpc-*` or
`senpi-rpc-host-internal-*` directories.
