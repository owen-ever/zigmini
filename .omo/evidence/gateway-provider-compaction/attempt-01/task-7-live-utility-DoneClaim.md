# Task 7 bounded live utility handoff

Scope: live utility implementation and finite offline proof only.
**Semantic live evidence has not been collected. No real provider request was made.**
This does not complete whole task7, UI/Android/gateway continuity or task8.

## Source and candidate

- Branch `test/compaction-live`; input `0ed126c20c7b107367f8db2e2f997d6e70d64109`.
- Entrypoint `test/runtime/compaction-provider.live.ts`.
- Helpers `test/fixtures/compaction-live*.ts`; unit/guard and mutation files have
  matching `compaction-live` names. Existing harnesses, patches and engines unchanged.
- `CHANGELOG.md`, `Unreleased`, records the utility and offline-only scope.
- Manifest `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`,
  all 61 final files checked before runtime setup.
- As-built tree `bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d`.
- Required actual prepared tree
  `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792`,
  graph `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb`.
- Parent's `attempt-07-preparation/proof.{md,json}` reproduces this transition
  with exact upstream preparation and unchanged repeat. Original task6 receipt
  remains intact. The utility requires prepared tree AND graph; it does not
  accept arbitrary manifest-compatible untracked runtime changes.
- Live output records utility file digests, source baseline, actual launcher CLI,
  both candidate identities and manifest digest.

## Limits and finite sequence

Required flags reject missing, duplicate, invalid, zero, fractional or over-limit
values before candidate/auth/SDK/provider work. `ZGW_OMO_BIN` is required.
Provider is exactly `anthropic-subscription` or `chatgpt-subscription`.

| Limit | Enforced boundary |
| --- | --- |
| Runtime dispatch <= 6 | Before native stream/streamSimple, plus direct GPT compact HTTP |
| Query starts <= 6 | Before Claude SDK query, or each GPT response/compact HTTP start including retries |
| Wall <= 360000 ms | Admission clock, worker abort/dispose, parent process-tree hard bound |
| Estimated summary input <= 120000 | Native preparation and actual summary request body before transport |

Wall accounting begins before parent candidate binding. Worker abort leaves
5 seconds for genuine cleanup; parent hard stop leaves 2 seconds for reap.
Cleanup time is reported separately in total wall receipt. It is not a claim
that arbitrary OS process termination is instantaneous.

SDK-internal Claude HTTP may exceed SDK query starts. The owned loopback proxy
observes model/message HTTP and auxiliary/other HTTP separately. It forwards
credentials in memory without reading or persisting header values. It does not
claim a <= 6 bound on SDK-internal HTTP. No SDK maxTurns, maxTokens or output cap
is changed. GPT uses SSE so the real HTTP request boundary, not an RPC count,
controls request starts. No hidden success retry or quota/auth experiment exists.

The fixed sequence is three history prompts, manual normal compaction, then
the FIRST next answer. A fact-free short turn precedes the long public notes.
The original software goal and four project facts are in actual
`messagesToSummarize`, absent retained tail. Assistant messages come only from
native prompt responses. Follow-up gives field names but no expected values.
Strict JSON equality checks both full identifiers, integer schema, no-delete/
reject-duplicate policy and absence of extra keys.

Only the selected provider remains registered. The native CLI factory creates
AgentSession, then native RPC selects a currently available registered model.
Shared credentials are used only through AuthStorage/ModelRuntime APIs. Temporary
agent/settings/session/cwd/HOME/SDK config are isolated. Shared settings are not
loaded, copied or written. Model catalog network refresh is disabled.

The utility records text schema/route/stop/refusal/tool/accepted checks, actual
requested/observed model separately, active estimates, summary and real next
payload fact booleans. For native GPT remote results it checks unchanged opaque
envelope hashes and provider/origin provenance, not plaintext inside encryption.
Original JSONL byte prefix and each original ID's line bytes are checked both
after compact and after continuation. Raw summary, answer, credentials and
conversation are not evidence outputs.

## Offline evidence

`task-7-live-offline.json`: actual candidate CLI factory -> AgentSession -> RPC
prompt/compact with a public synthetic provider boundary. Network-denying fetch
was installed before runtime creation. The fake is not used by the live utility.
Synthetic answers are not presented as provider semantic evidence.

`task-7-live-offline-dispatch.json` and `task-7-live-offline-query.json`:
native second operation denied after one provider start; handler dispose executed.
Unit guards use a deterministic clock, not sleeps or timing luck.

`task-7-live-mutation-seed14751352.json`: existing mutation machinery changes
executable guard lines; 8 killed, 0 survivors, 0 timeouts, no equivalent exclusions.
Seeds 3914539988 and 504829902 preserve the earlier passing guard runs.
New tests: 12 unit + 1 mutation. Ten reusable guards cover 76.92% of that total;
admission boundary guards participate in actual executable mutation runs.

`task-7-live-journal.md` retains initial failed checks and causal corrections.
Materialized bookkeeping `parentId` differs for two entries after compaction;
persisted original records and byte prefix remain unchanged. The output reports
this distinction. No whole-object invariance claim is made.

## Exact offline commands

From `~/Developer/zigmini-gateway-compaction-784504a7-live`:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- sh -c 'bun run typecheck && bun test test/unit/compaction-live.test.ts'

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo ZGW_COMPACTION_LIVE_OFFLINE_EVIDENCE=.omo/evidence/gateway-provider-compaction/attempt-01/task-7-live-offline.json bun run --silent heavy test -- bun test/fixtures/compaction-live-offline.ts

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo ZGW_COMPACTION_LIVE_OFFLINE_LIMIT=dispatch ZGW_COMPACTION_LIVE_OFFLINE_EVIDENCE=.omo/evidence/gateway-provider-compaction/attempt-01/task-7-live-offline-dispatch.json bun run --silent heavy test -- bun test/fixtures/compaction-live-offline.ts

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo ZGW_COMPACTION_LIVE_OFFLINE_LIMIT=query ZGW_COMPACTION_LIVE_OFFLINE_EVIDENCE=.omo/evidence/gateway-provider-compaction/attempt-01/task-7-live-offline-query.json bun run --silent heavy test -- bun test/fixtures/compaction-live-offline.ts

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_HEAVY_LOCK=/tmp/zgw-mutant-live-lock-784504a7 ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/gateway-provider-compaction/attempt-01 bun run --silent heavy mutation -- bun scripts/mutation-run.ts compaction-live

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- bun test test/unit/private-strings.test.ts
```

For deterministic mutation replay, add `ZGW_MUTATION_SEED=14751352` to the
same command. New normal runs omit it and generate a fresh seed. Mutation child,
file and whole-run limits remain bounded and the lock is task-local.

## Safe parent-only real execution

Parent personally inspects this utility and final commit before spending either
separately authorized invocation. These commands were **not executed here**:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo bun run --silent heavy test -- bun test/runtime/compaction-provider.live.ts --provider anthropic-subscription --max-dispatches 6 --max-queries 6 --deadline-ms 360000 --max-input-tokens 120000 --evidence-dir .omo/evidence/gateway-provider-compaction/live-claude

env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo bun run --silent heavy test -- bun test/runtime/compaction-provider.live.ts --provider chatgpt-subscription --max-dispatches 6 --max-queries 6 --deadline-ms 360000 --max-input-tokens 120000 --evidence-dir .omo/evidence/gateway-provider-compaction/live-gpt
```

Use each command once, in a new evidence directory. An existing result is refused.
A failure is evidence, not permission for another attempt. Parent owns later
decisions, actual model availability/auth outcomes and semantic interpretation.
These manual runs cannot prove automatic/large/restart/UI gates by themselves.

## Completion receipt

- Final native offline suite: exit 0. Normal run has 5 synthetic starts,
  dispatch/query exhaustion runs have 1 each; all report zero external attempts,
  native disposal, isolated temporary-root cleanup and no semantic live evidence.
  Claude synthetic query/loopback proxy checks also pass.
- Final `bun run typecheck`: exit 0. Final unit run: 12 passed, 0 failed.
  LSP cannot initialize because the pinned TypeScript 7 package has no
  `tsserver.js`; actual `tsc --noEmit` is the type evidence.
- Final mutation seed 14751352: control 68 ms, 8/8 killed, 0 survivors/timeouts.
  Earlier passing seeds remain as historical evidence.
- Source review: each new source has one bounded role, no implicit provider
  fallback, no raw evidence dump, no type suppression, no skipped test, no
  placeholder and no `process.exit`. Native orchestration is below 250
  nonblank/noncomment lines after moving shared JSONL parsing to the existing
  boundary helper. No extra subagent was launched.
- `task-7-live-cleanup.json` records resource snapshots and cleanup. Disk stayed
  at 44 GiB; owned native/mutation children and live temporary roots are zero.
  Prepared candidate tree is unchanged. Temporary dependency link is removed;
  its shared target is unchanged. All native and mutation monitors have exited.
- Fixed `private-strings.test.ts`: 19 passed, 0 failed, including all staged
  tracked files, all-ref history, package and APK sources. Actual HOME and USER
  were preserved. No private-list value was read or copied by this lane.
- Initial fixed shipping-set scanner: 20 files, 0 findings, 0 skipped.
  Final self-inclusive scan: 21 files, exit 0, 0 findings and 0 skipped.
  The report is `task-7-live-security.json`; it includes the report, cleanup
  and this handoff in the shipping set.
- This document is part of the atomic utility commit. The parent receives its
  exact final commit SHA in the execution handoff; no amend/rewrite, merge or push.

Final shipping-set command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- bun scripts/secret-scan.ts --pack .omo/evidence/gateway-provider-compaction/attempt-01/task-7-live-shippable.txt --out .omo/evidence/gateway-provider-compaction/attempt-01/task-7-live-security.json
```
