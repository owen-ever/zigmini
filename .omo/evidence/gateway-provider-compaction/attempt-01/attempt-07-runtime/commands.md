# Commands and receipts

All commands run from `~/Developer/zigmini-gateway-compaction-784504a7-runtime`.
Every long run used a native monitor. No test:all, live utility, Android, dev
integration, push, release or operational DB command was run in this lane.
Monitor output is not archived: it can contain private temporary paths.

## Exact shared prefix

Except the explicitly noted first two probes, the shell prefix was:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy TYPE -- env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR=/tmp
```

`TYPE` is test for contract/runtime/typecheck and mutation for mutation.
The slot wait is outside the runtime deadline. Tests set:

```sh
ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo
ZGW_COMPACTION_RUNTIME_EVIDENCE=.omo/evidence/gateway-provider-compaction/attempt-01/attempt-07-runtime
```

The deadline command was:

```sh
bun -e 'const p=Bun.spawn(process.argv.slice(1),{stdin:"ignore",stdout:"inherit",stderr:"inherit",signal:AbortSignal.timeout(600000)});process.exit(await p.exited);'
```

The composed command is the prefix with TYPE replaced, the shown environment
assignments, the deadline command, and the exact child command below.
The original production probe used env-i before rather than after the wrapper:
`env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR=/tmp env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- env`.
It still had no inherited operational ZGW/ZIGMINI/RPC variables.
The initial typecheck used the standard prefix without the deadline wrapper.

## Test and typecheck receipts

| Run | Exact child command | Exit | Observed result |
| --- | --- | --- | --- |
| Initial typecheck | `bun run typecheck` | 1 | Five new-test diagnostics; corrected without suppression |
| Initial production/SDK | `bun test test/contract/compaction-policy.contract.test.ts` | 1 | 0 passed / 5 failed, 24.17 s |
| Initial gateway | `bun test test/runtime/compaction-gateway.test.ts` | 1 | 0 passed / 5 failed, 461.24 s; provider-entry timeouts |
| Requested contract group | `bun test test/contract/compaction-policy.contract.test.ts test/contract/session-continuity.contract.test.ts test/contract/continuity-ownership.contract.test.ts test/contract/cold-session-controls.contract.test.ts test/contract/omo-plugin.contract.test.ts` | 1 | 12 passed / 6 failed, 37.69 s |
| Same group's typecheck | `bun run typecheck` | 0 | Real tsc --noEmit |
| Native SDK seam replay | `bun test test/contract/compaction-policy.contract.test.ts` | 1 | 2 passed / 3 failed, 15.95 s |
| Wire-purpose replay | `bun test test/contract/compaction-policy.contract.test.ts` | 1 | 4 passed / 1 failed, 104.07 s; overflow trigger remained open |
| Same replay's typecheck | `bun run typecheck` | 0 | Real tsc --noEmit |

The two runs that included typecheck used this exact shell child:

```sh
sh -c 'bun test TEST_FILES; t=$?; bun run typecheck; c=$?; printf "CONTRACT_EXIT=%s TYPECHECK_EXIT=%s\n" "$t" "$c"; test "$t" -eq 0 && test "$c" -eq 0'
```

`TEST_FILES` is the exact test file sequence in the corresponding row.
Both printed `CONTRACT_EXIT=1 TYPECHECK_EXIT=0`.

The requested runtime child is:

```sh
bun test test/runtime/session-continuity-gateway.test.ts test/runtime/compaction-gateway.test.ts
```

Exit 1: 2 passed / 6 failed, 502.12 seconds. The existing reconnect and idle
retirement tests passed. The tightened ownership failure case timed out after
32.72 seconds waiting for the failed gateway notice. All five new manual
scenarios timed out waiting for compaction_end; their observed native event
names were queued and extension_event. This is not proof of manual continuity.
The monitor exited before handoff. No pending command is treated as a pass.

## Executable mutations

The mutation environment after env-i was exactly:

```sh
ZGW_HEAVY_LOCK=/tmp/zgw-compaction-task7-runtime-784504a7.lock
ZGW_MUTATION_COUNT=8 ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150
ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/gateway-provider-compaction/attempt-01/attempt-07-runtime
```

Use the same deadline command with 150000 rather than 600000 and this child:

```sh
bun scripts/mutation-run.ts engine-compaction-preservation engine-compaction-intent
```

Exit 0, 3 seconds, two bundles passed, zero timeouts or unrun bundles.
Intent seed 3216185209 killed 8/8 executable mutants.
Preservation seed 16127995 killed 8/8 executable mutants.
Survivors: zero. Seeds, code changes and individual killing guards are retained
in the two mutation JSON receipts. Those are reused existing loaders/guards,
not mutations to the installed candidate.

## Failures and replay boundaries

- Tool schemas remain present on auxiliary HTTP requests. The initial fake's
  no-tools heuristic misclassified summaries as normal responses. The fixture
  now uses dispatch streamKind when present and actual tool_choice=none for
  projection-prepared auxiliary requests. It never classifies prompt prose.
- The SDK extension loader transformed dynamic imports, creating a different
  SDK-boundary instance from the native engine module. Four early test cases
  reached authentication errors with the public synthetic token before the
  intended seam took effect. No real credential was supplied or read here.
  The exact number of SDK-internal queries/HTTP attempts was not instrumented;
  it is not claimed to be zero or a successful live-provider check. The fixed
  fixture uses native dynamic import for the existing SDK seam and registry.
  It then observed one resident query start and real adapter completions.
- Failure retained all original records and semantic context, but two custom
  message timestamps were reconstructed. Comparing semantic role/content/tool
  fields, separately from exact source-ID records, follows S2; JS diagnostic
  object equality was not a valid preservation contract.
- At threshold-1 the default candidate legitimately starts speculative
  compaction. The fixed assertion forbids threshold/hard-limit triggers there
  and requires the actual speculative_started event, not all compaction.
- There is no claimed verified hash for an intermediate working source.
  Replays and fixture corrections occurred during this investigation, and
  some subprocesses could read a later fixture than their initiating test
  module. No partial pass is promoted to final-source completion.
- The final source hashes will be listed separately. No clean final complete
  group or atomic verified commit exists because the immutable candidate gate
  is blocked. See candidate-startup-blocker.md.
