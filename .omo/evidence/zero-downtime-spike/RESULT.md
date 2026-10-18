# Improvement 77 phase 0 results

2026-10-18. Worktree: `zero-downtime-77-phase0`.
Branch: `feat/zero-downtime-77-phase0`, base `a72f351`.
Part 1 commit: **`de48a0f`**.

## Outcome

E3a-d and both launch forms completed with exit 0 in `raw/drain4/results.json`.
E4, E5 and E2 completed with exit 0 in `raw/remaining/results.json`.
The existing E1 result is reused, not rerun. Policy units, TypeScript and fresh
source mutation checks passed. Production behavior is not enabled by this work.

Native drain is usable as a **final, irreversible drain step**, not a reversible
demotion: it rejects every subsequent `open_session` with `host_draining`.
On this candidate, active required questions still hold the old host until
answered. Optional questions do not hold it. Background task and persistent
monitor delivery survived parent park, other-host reopen and old-host exit.

These are isolated same-build OMO 5.1.30-zgw experiments with fake providers,
not a production upgrade rehearsal or proof of compatibility between different
OMO releases. No main edit, merge, push, version change, production signal,
service restart, Docker action or production database access was performed.

## E1: preserved existing result

Evidence: `raw/results.json`, record `E1`.
Other-host close/open latency was **2,761.106 ms**.
Durable ID `01a14e36-4a66-7e7a-8724-7e9f8aed7a6c`, model `fake/fake-2`,
todo and paused goal survived. Message count stayed 7.
All 16 preceding entries remained; resume added `pi-rules.scan` and
`senpi-memory.session-binding`, making 18 entries. Equal total entry count is
not a valid preservation assertion. The first driver failed that assertion
after recording the successful preservation result.

Todo was seeded through an extension as `senpi.todo-state`. The paused goal
was a direct goal-file fixture; unchanged bytes do not test native create_goal.

## E3: live drain and reopen

Evidence: `raw/drain4/results.json`, `A.jsonl`, `B.jsonl`, `checkout.jsonl`.
Host A PID **76864**, host B PID **76868**, checkout-form host PID **77257**.
All used the owned installation `/tmp/zgw77.ac9Z18`.

| Held activity | Observed drain behavior |
| --- | --- |
| Model request plus queued follow-up | Stayed on A until release; follow-up appears exactly once after reopen |
| Foreground FIFO-latched shell through eval | Stayed on A until FIFO release; this surface reports isStreaming=true, isBashRunning=false |
| Required question | Stayed on A until the actual answer; same durable session reopened afterward |
| Optional question | Parked without an answer; old optional request was cancelled by teardown |
| Manual compaction, provider request held | Stayed on A until release; accepted compaction completed successfully |
| Native background-task parent | Parked while its child was running; reopened on B before A exited |
| Persistent file-monitor parent | Parked and reopened on B; monitor restored before the file trigger |

Handoff completion is **`session_closed` with `reason: "handoff_parked"` and
`sessionPath`**. Retained-idle eviction uses the different `session_parked`
record. The driver now recognizes the actual handoff record.

A emitted `host_superseded`; a subsequent open failed with `host_draining`.
After the held activities were released, A exited automatically with code
**0**, **2,278.561 ms** after the pre-signal measurement point. No termination
signal was used to obtain this drain exit. All five held sessions reopened
with their original durable IDs. Queued user-message copies: **1**.

### Background child and monitor

Task **`st_01a14e82`** was running/resident before park and still running/resident
after A exited, with the same child durable ID
`01a14e82-9e34-7e34-ae25-8666219682cc`.
Its parent durable ID was `01a14e82-9c1c-7691-ae8c-6fe16a4f219b`.
After release, B received status `completed` and the actual result
**`CONTINUITY_CHILD_DONE handoff_child`**. This was a real native task,
not a custom fixture wake-source registration.

B restored persistent monitor **`mon_GXATBD283WDH62YC`** as local `watch_1`.
Only after A exited, the driver created the watched file. B received the
`senpi-monitor:notification` containing the create event and watcher completion.
Both transferred parents emitted `agent_idle` after their respective delivered
notifications. Member RPC shards remained alive independently of A; all
experiment-owned shards were subsequently stopped explicitly.

### Exact launch forms and signal delivery

The forms exercised match engine launchCommand:

```text
bun /tmp/zgw77.ac9Z18/omo/5.1.30-zgw/node_modules/omo-ai/bin/omo.js --mode rpc --listen unix://<owned socket> --session-dir <owned sessions> -e <owned marker>
/tmp/zgw77.ac9Z18/omo/5.1.30-zgw/node_modules/.bin/omo --mode rpc --listen unix://<owned socket> --session-dir <owned sessions> -e <owned marker>
```

For each form, the launch PID equalled the extension-reported runtime PID.
Each runtime had one SIGUSR1 listener. `process.kill(pid, "SIGUSR1")` produced
the announcement, parked records and automatic exit 0 for both forms.
The full argv and ps command lines are in `E3-launch-npm` and
`E3-launch-checkout`.

### Signal API defect and earlier fixture failures

The parent independently verified with tiny children: Bun 1.4.2 macOS
`Subprocess.kill("SIGUSR1")` sends Linux number 10, macOS SIGBUS (exit 138).
`kill("SIGUSR2")` sends 12, macOS SIGSYS (exit 140).
`process.kill(pid, "SIGUSR1")`, `proc.kill(30)` and OS `kill -USR1` work.
The duplicate comparison here was cancelled; the parent's evidence was reused.
The parent corrected the bridge separately. This subtrack changed no bridge.

The affected process here was owned **OMO RPC host A, PID 57398**, immediately
after the signal, before announcement/park/reopen. It was not the bridge,
driver or shard. Log: `raw/drain2/A.log`, Bun 1.4.2
`panic(main thread): Bus error at address 0x0`. Actual runtime command:

```text
/opt/homebrew/Cellar/bun/1.4.2/bin/bun /private/tmp/zgw77.ac9Z18/omo/5.1.30-zgw/node_modules/@code-yeongyu/senpi/dist/cli.js --extension /private/tmp/zgw77.ac9Z18/omo/5.1.30-zgw/node_modules/omo-ai/plugin --mode rpc --listen unix:///var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw77-run-udUUYz/A.sock --session-dir /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw77-run-udUUYz/sessions -e /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw77-run-udUUYz/marker.ts
```

`raw/drain` failed to latch compaction because those requests also contain
tools. `raw/drain3` completed parks but waited for the wrong terminal event.
Neither is counted as a successful full E3 run. `raw/drain4` corrected both.

## E4: memory and mixed production load

Evidence: `raw/remaining/results.json`. Physical memory: **25,769,803,776 bytes**.
All three samples had pressure level **1** and swap used **4,682,940,416 bytes**.

| Candidate A sessions | Candidate tree RSS bytes | MiB | Available bytes | Raw production OMO tree RSS bytes |
| --- | ---: | ---: | ---: | ---: |
| 0 | 292,732,928 | 279.17 | 7,600,652,288 | 5,370,724,352 |
| 1 | 639,123,456 | 609.52 | 7,762,853,888 | 5,580,767,232 |
| 5 | 2,173,190,144 | 2,072.52 | 7,427,440,640 | 6,237,798,400 |

Read-only launchd lookup identified production bridge PID **25641**.
Its measured tree RSS was **6,614,450,176 bytes**, with available
7,272,349,696 bytes, pressure 1 and the same swap value.
Production OMO PID **25645** was never signalled.

These are not idle-machine measurements. The experiment driver descended from
production OMO, so raw production OMO/bridge trees include owned descendants.
Do not add those raw trees to candidate RSS as independent memory allocations.
Other production work also changed during measurements. The E3 successful run
had swap 4,691,329,024 bytes, available memory 8,297,922,560 before setup and
7,387,414,528 before drain. At that drain snapshot raw production tree RSS was
6,535,905,280 and the owned driver tree was 2,954,428,416 bytes.

Recommendation: retain the current **2 GiB reserve, 60% combined-tree limit,
1 GiB swap-growth limit, 1/6-hour initial windows and 15/5-minute graces**.
The measured 5-session tree is about 2.02 GiB; a single short fake-provider run
does not justify relaxing limits or guarantee six hours of production overlap.
Use independent generation roots when feeding the operational policy.

## E5: extension reload

The old session read marker **v1** and kept **v1** after its extension file
changed. A newly opened session in the same host read **v2**. A newly opened
session in the other host also read **v2**. Therefore an old host can load new
extension code for a new session when its files change. Immutable generation
snapshots and one-version extension protocol compatibility remain necessary.

## E2: shared agent directory

A PID **78632** and B PID **78634** shared one isolated agent directory.
Both reported protocolVersion **1** and identical runtimeBuildId
`sha256:44270f9802dd3ebe2a20482f0c0879abc5b9254d1d666468b7832eade2fc8861`.
Auth and settings bytes were unchanged; only fake provider credentials existed.
Captured schema/conflict/error/warning log matches: **0**.

The recorded directory listing includes `rpc/task-stores.json`,
`rpc-host-daemon/layout.json`, distinct shard endpoint/settings/host.pid files,
reservations and generation owner/alive records. Captured process trees show
separate member shard sockets under the owned public socket root. No conflict
was observed for this same-build pair. This does not prove schema compatibility
with a future or older OMO release, nor concurrent auth mutation safety.

## Part 1 checks and evidence

Commit **`de48a0f`**, including the Unreleased line in `CHANGELOG.md`:
pure overlap reducer, read-only macOS sampler, parser/traversal guards and
bounded source mutation verification.
**29 units passed; TypeScript passed; seed 1535651515 killed 73/73 mutants.**
One documented equivalent mutant is excluded. See
[`../zero-downtime-77/overlap-mutation.md`](../zero-downtime-77/overlap-mutation.md)
and its unchanged captured output. TypeScript LSP lacked tsserver.js;
the explicit compiler check passed. No broader integration/deployment gate is
claimed for these currently unconnected modules.

All heavy commands held `sh /tmp/zgw77/heavy.sh` for their full lifetimes.
Final experiment commands used `SPIKE_STAGE=drain4` and `SPIKE_STAGE=remaining`,
`SPIKE_HOME=/tmp/zgw77.ac9Z18`, isolated HOME/agent/memory roots and local fake
providers. The existing E1 was skipped in the remaining-experiments run.

## Cleanup

See [`cleanup.md`](cleanup.md) and [`orphan-ownership.md`](orphan-ownership.md).
The approximately 3 GiB RSS cutoff applied only to owned candidate/test/shard
processes, never production. fseventsd remained below approximately 200 MiB.
No final successful run reported a cutoff violation.
Final shared-lock cleanup exited 0 and printed `OWNED_CLEANUP_COMPLETE`.
The owned installation, six run roots, six public socket roots and temporary
dependency symlink were removed. The worktree and all requested evidence remain.
