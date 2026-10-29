# Automatic-OFF turn-start summary investigation

Date: 2026-10-29. Baseline branch HEAD: `5557cec3`.
Scope: the existing OMO `5.1.48-zgw.3` patch, without activation.
Implementation commit: `79bb09b7991a9c3edb9ed6811a42a88cd4ad8bbe`.
Author and committer: owen-ever, requested GitHub noreply identity.
This reference is recorded by a following documentation-only commit.

## Incident observations

CONFIRMED: these are the main ChatGPT session's events in
`~/.omo/agent/logs/session.log`. Times are UTC; add nine hours for KST.
Only event metadata is reproduced. No session/account identifiers or conversation
content are included.

| Log lines | Start | End | Reason | Decision | Tokens before/after |
| --- | --- | --- | --- | --- | --- |
| 8269-8270 | 10:39:55.761Z | 10:39:57.105Z | extension | rejected, cancelled-by-extension | 241402 / 241402 |
| 8298-8299 | 10:43:59.042Z | 10:43:59.782Z | extension | rejected, cancelled-by-extension | 241636 / 241636 |
| 8364-8365 | 10:54:08.158Z | 10:54:09.164Z | extension | rejected, cancelled-by-extension | 241840 / 241840 |

All three decisions have `accepted=false`, `aborted=false`, and `willRetry=false`.
`aborted=false` describes the compaction operation, not the enclosing agent turn.
The token count here is the compaction source estimate. It is not the complete
provider request size and does not contradict the reported 445058-token context.

CONFIRMED: `~/.omo/agent/logs/compaction.log:9738-9743,9753-9755`
contains speculative invalidations at 10:39:55.698Z/55.764Z/57.106Z,
10:43:58.969Z/59.044Z/59.783Z and
10:54:08.058Z/08.161Z/09.165Z for this session. It contains no
`hard_limit_trigger` or `threshold_trigger` for this session at those times.
The `threshold_trigger` at line 9737, 10:39:53.165Z, belongs to a different
session with a 1000000-token window. It must not be attributed to this incident.

## Exact defective path

All rev2 references below are relative to
`~/.zigmini/omo/5.1.48-zgw.2/node_modules/@code-yeongyu/senpi/dist/`.

CONFIRMED, source and failing behavioral replay:

1. `core/agent-session.js:9242-9244` stores the session override.
   `_getCompactionSettings()` at 9252-9256 returns `enabled=false`.
   The extension getter at 9568 forwards these effective settings.
2. `core/extensions/builtin/compaction/context-reduction-lifecycle.js:79`
   reads those settings, but line 104 always chooses
   `min(promptContextWindow, contextWindow - reserveTokens, thresholdTokens)`.
   The disabled flag is ignored at this admission boundary.
3. `context-pipeline.js:18` sets `state.compactionRequired` when the outgoing
   messages plus system/tool overhead exceed that ceiling. No summary is needed
   merely to fit the window, but the proactive threshold can require one.
4. `context-reduction-lifecycle.js:119-127` calls `handoff.request(ctx)`.
   `context-reduction-handoff.js:16` calls `ctx.compact()`.
   This is a context-event handoff, not `onBeforeAgentStart`'s logged threshold
   or hard-limit branch. The ordinary threshold predicate already honors OFF
   (`policy.js:112-116`); the speculative predicate does not (`policy.js:98-109`).
5. `core/agent-session.js:9622-9650` implements `ctx.compact()`.
   It calls `_abortActiveAgentAndRetry("system")` at 9631 before executing the
   extension compaction request. A summary failure returned as `cancel:true`
   reaches `_executeCompaction` at 8109, which supplies the default
   `cancelled-by-extension` cause to `_rejectCompaction()` at 8310.
6. `context-reduction-handoff.js:18-20` aborts the agent again from `onError`.
   Thus a summary outage can stop a fitting answer even when auto-compaction
   is OFF. The logged rejection is not proof that the user cancelled anything.

CONFIRMED: pre-fix revision 3 left the lifecycle ceiling and handoff unchanged.
Its parked-provider and explicit-switch changes did not repair this path.
The final recovery patch changes the ceiling at
`host/omo-check/patches/omo-5.1.48-compaction-recovery.patch:861-882`
and handles required deterministic reduction at 895 onward.

GUESS, incident attribution: the context handoff above is the source-consistent
explanation of the unlogged turn-start trigger and `reason=extension` rejection.
The existing logs do not record the handoff's computed ceiling or a call stack.
They cannot distinguish which term of the minimum was decisive in each live
request. The defect itself is reproduced, not inferred from timing.

## Summary versus answer credentials

CONFIRMED: rev2 `compaction/speculative.js:173-174` resolves a request before
streaming. `speculative-summary.js:123` forwards that resolved `apiKey`.
`core/model-runtime.js:715-718` disables rotation whenever a request key is
present. Consequently a resolved OAuth token becomes an unintended request pin.
The core-default summary has the same issue through
`core/agent-session.js:1087-1092`.

CONFIRMED: normal runtime streaming calls the generic rotation path at
`core/model-runtime.js:777-795` when no explicit/runtime key or rotation-disabled
policy prevents it. `credential-pool/rotation-stream.js:64-77` uses a request
affinity key, then a pinned/account order or HRW ranking among available slots.
Normal requests can supply a session ID. Local extension summaries do not
supply one (`speculative-summary.js:122-143`), so an unpinned pooled summary
uses a fresh affinity key. Sharing the pool does not promise the same account.

CONFIRMED by credential-free replay of the shipped `couldRotateCredentials`,
`stream`, `streamWithCredentialRotation` and `runCredentialFailover` bodies:

- Pre-fix pooled summary forwards the resolved key, selects the spent synthetic
  slot without rotation, and fails with usage-limit text.
- Fixed extension and core-default summaries leave pool authentication to
  `ModelRuntime.stream`, skip the blocked synthetic slot and succeed through the
  usable slot. Exactly one synthetic transport request is made.
- An explicitly pinned runtime key still disables rotation and is forwarded.
  Both summary routes succeed on that pinned synthetic key.

GUESS: which real login served the incident's summaries or earlier answers.
No account store was inspected and no provider was called. The runtime defect
is confirmed, but actual account identity cannot be recovered from these logs.

## Fix and safety boundaries

CONFIRMED in the new candidate:

- OFF disables threshold/speculative/idle and degradation-triggered automatic
  starts, including the common speculative gate and late idle apply.
- The context event uses only the hard prompt/reserve ceiling while OFF or
  while the summary provider is parked. A fitting turn does not call compact.
- At a hard limit, OFF or a parked provider uses existing `planResumeSlice`
  and normal `applyCompaction` admission. No summary request is created.
  Context-event recovery awaits acceptance, rebuilds the branch projection,
  and retains unpersisted input by entry provenance.
- Pending prompt tokens are reserved in the deterministic plan. Revision and
  final fit checks remain on the ordinary application boundary. Original
  transcript records remain unchanged; the checkpoint is appended.
- A suffix that cannot fit still fails rather than dispatching an oversized
  request. Manual compact while OFF remains a summary operation.
- Core and extension summaries defer authentication only when the existing
  runtime admits rotation. Runtime/per-request key pin checks are unchanged.
  Ordinary transient summary errors keep three bounded extra attempts.

## Red and green evidence

Pre-fix checks used the old candidate and read-only installed rev2, with fake
provider transport and synthetic slots. The selected ten guards included the
new OFF and account cases plus manual/retry controls. Command pattern:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env \
  ZGW_RECOVERY_SOURCE_ROOT="$BASELINE" \
  ZGW_COMPACTION_SOURCE_ROOT="$BASELINE" ZGW_COMPACTION_IDLE_BASELINE=1 \
  bun test test/unit/engine-5148-recovery.test.ts \
  -t 'summary pool|explicit runtime key|automatic off|automatic on|explicit manual|context hard'
```

Selected output excerpts after fixture corrections:

```text
pre-fix 5.1.48-zgw.3:
AssertionError: Expected values to be strictly deep-equal:
AssertionError: {"kind":"quota","provider":"chatgpt-subscription","model":"claude-sonnet-4-6","error":"You have hit your ChatGPT usage limit.","inputTokens":25232,"inputTokensSource":"estimate"}
3 pass
7 fail
Ran 10 tests across 1 file. [126.00ms]
BASELINE_EXIT=1

read-only 5.1.48-zgw.2:
AssertionError: Expected values to be strictly deep-equal:
AssertionError: Expected values to be strictly equal:
3 pass
7 fail
Ran 10 tests across 1 file. [127.00ms]
BASELINE_EXIT=1
```

Final command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test \
  test/unit/engine-5148-recovery.test.ts \
  test/unit/engine-5148-provenance.test.ts \
  test/unit/engine-5148-compaction.test.ts
node_modules/.bin/tsc --noEmit
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- \
  bun run test:mutation engine-5148-recovery
```

```text
manifest replay: 126 pass, 0 fail, 126 tests across 3 files [1089.00ms]
TYPECHECK_PASS
new actual candidate: 126 pass, 0 fail, 126 tests across 3 files [1064.00ms]
MUTATION_SEED seed=482782088 sample=10 candidates=24
MUTATION_RESULT seed=482782088 killed=10/10
MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0
```

Repository security gate:
`env -u ZIGMINI_HOME -u ZGW_HOME -u ZIGMINI_PRIVATE_STRINGS bun run heavy test -- bun test test/unit/private-strings.test.ts -t 'every file git tracks'`.
The committed scanner passed (1 pass / 0 fail; zero findings), including
staged evidence. `git diff --cached --check` also passed.

Mutation evidence: `auto-off-mutation/engine-5148-recovery-seed482782088.json`.
The earlier seed `1122550971` killed 9/10. The missing positive speculative
start check allowed a start-suppressing mutant to survive. A positive start
guard now accompanies the OFF and parked guards. The original failed-seed
artifact is retained; no equivalent mutation was excluded.

Intermediate fixture failures were not engine successes: a context fixture
initially exceeded the hard budget, estimator imports needed their actual pi-ai
binding, actual-dist pool imports needed the candidate root, and the evaluator
needed async generator exports. These were corrected before the red/green
results above. One old 5.1.48 warm-summary assertion became stale: a parked
provider no longer aborts a fitting turn. The version-specific replacement
asserts no second dispatch, no abort/continuation/checkpoint and unchanged
live/source history. Historical engine assertions remain unchanged.

## Candidate and limits

Candidate:
`/tmp/zgw-compaction-recovery-a2a758aa-autooff-mebclJ/release/omo/5.1.48-zgw.3`

Built through `installStock("5.1.48")` and `buildPatched("5.1.48")` with HOME and
OMO_DIR under that new temporary root. Revision remains 3. The pristine fixture
adds ten original dependency bodies and their SHA-256 values for the real
credential rotation/stream guards. The manifest still binds 67 targets.
`auto-off-candidate-hashes.json` records all 67 observed final hashes and five
patch hashes. Manifest SHA-256:
`07e4348410f0e089a958a17baf61b0d9b3f4bad19bf5bc99bc77734fa5f4d0d9`.

No production mutation, account/settings change, restart, provider call,
push or merge occurred. No file under `~/.zigmini/data` was opened.
LSP initialization was unavailable (TypeScript 7 has no tsserver.js; Biome is
not installed). The required compiler command passed instead.
An independent review spawn was rejected by the nesting-depth limit. No
independent review approval is claimed.
