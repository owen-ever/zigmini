# Command33 recovery receipts - independent scoped gate

- recommendation: **REJECT**
- confidence: **High**. The actual positive artifact reproduces, but independent in-memory execution found remaining receipt-provenance defects.
- reviewer: same existing reviewer st_01a1002f. No child/reviewer was spawned; the worker's extra internal review was not used as acceptance.
- reviewed base: `aff9e949c34f6c85a53b8119bface537a2e634ce`
- reviewed HEAD: `e07216690c28ef40ff03f9535c203e02425249c8`
- reviewed tree: `3e68353f1c9527ea45dbee3790f62136d56723fa`
- worktree: `/Users/janos/Developer/zigmini-gateway-wt/omo-5112-review-09740f57`, detached and locked `review:command33-recovery-receipts`.

## Original intent and outcome

**originalIntent:** Add receipt-only instrumentation for the existing owning OmoClient handshake/open traffic, so the first gateway replacement can establish retained requester ownership without an old receipt. Do not change connection/open/close/fanout/model behavior, native packages or parking-reader wire format. Permit only an independently bound same-requester refs1->2 proof, not a generic ref-count waiver.

**desiredOutcome:** Real, source-bound handshake and correlated open receipts, with unknown/malformed/stale/duplicate evidence unable to masquerade as accepted ownership. A cold backup plus old ready/source/database provenance and unchanged bridge/native identity establishes the bootstrap route; all other preservation conditions remain.

**userOutcomeReview:** The bootstrap argument and real happy-path evidence are credible at their stated local scope. The optional comparator preserves default HOLD and joins actual snapshot identity/time/path/handle/ref evidence. However, malformed handshake response envelopes can still produce a fully accepted ownership proof, explicit requested durable IDs are read from the wrong wire field, and a malformed duplicate for an earlier completed open is silently lost. These are within the requested exact-receipt/adversarial criteria, not requests to redesign recovery or reopen the native candidate.

## Blockers

Criterion IDs below label the explicit command33 requirements and BOOTSTRAP conjunction, not new product requirements.

### B1 - Malformed handshake ACKs can produce VERIFIED ownership

- **violatedCriterion:** `RR-ACK-VALIDITY`: unknown/missing/ambiguous handshake evidence must not synthesize ACK; BOOTSTRAP.md requires a valid own handshake, not merely values shaped like epoch/instance/null.
- **evidencePointer:** `src/omo/client.ts:134-159,198-212`; `src/omo/recovery-receipt.ts:112-115,221-230`; `.omo/evidence/recovery-receipts-09740f57/ownership.ts:75-99`.
- **Observation:** The new open-session receipt path validates `response.command` and boolean `success`, but the handshake path only receives already-resolved `data`. The unchanged client resolution accepts truthy non-booleans and does not check command equality. Consequently the logger records `handshake/acknowledged` with reason:null when any of the three handshake responses has a missing command, a different command, or `success:"false"` (a string).
- **Independent execution:** Nine in-memory wire cases (three handshake commands times those three faults) each reached client ready and emitted acknowledged handshake. A full synthetic bootstrap/open/refs1->2 proof generated from the actual OmoClient receipts with `zgw_transport_info.success = "false"` then returned:

```json
{"probe":"malformed-bootstrap-ACK-full-supplement","wireTransportSuccess":"false (string)","handshake":"acknowledged","open":"acknowledged","acceptance":{"status":"VERIFIED","sessions":1,"referenceAcceptance":"same-requester-recovery"}}
```

- **Required minimal fix:** Observe and validate the actual correlated handshake response envelopes for receipt purposes, including expected command and `success === true`; retain an invalid/failed handshake outcome when ambiguous. Keep legacy promise resolution, RPC count/order and connection behavior unchanged. Add focused wire regressions for these handshake faults; the existing open-ACK tests do not cover them.

### B2 - Requested durable identity is not the actual wire value

- **violatedCriterion:** `RR-EXACT-REQUEST`: capture actual owned open request metadata and preserve the requested/returned identity relationship rather than inventing absence.
- **evidencePointer:** `src/omo/recovery-receipt.ts:134-136`; `.omo/evidence/recovery-receipts-09740f57/ownership.ts:111-115`; retained legacy native `dist/modes/rpc/rpc-types.d.ts:430-442` and `session-command-router.js:408-420`.
- **Observation:** `openRequested` reads `wire.sessionId` as `requestedDurableId`. The actual native field is **durableSessionId**; its type declaration explicitly distinguishes it from the routing-envelope sessionId. The router consumes `command.durableSessionId`. Two direct logger probes with valid explicit durableSessionId values emitted requestedDurableId:null and then acknowledged the open.

```json
{"probe":"requested-durable-field","wireDurable":"223e4567-e89b-42d3-a456-426614174000","receiptRequested":null,"outcome":"acknowledged"}
{"probe":"requested-durable-field","wireDurable":"323e4567-e89b-42d3-a456-426614174000","receiptRequested":null,"outcome":"acknowledged"}
```

- **Required minimal fix:** Read and validate the actual durableSessionId field; do not relabel sessionId as a durable UUID. Preserve explicit presence versus absence in the receipt and test the real wire key. Leave the transmitted command and native behavior untouched. The green4 requests legitimately omit this optional field, so that happy-path run cannot detect this error.

### B3 - A malformed duplicate of an earlier owned open disappears

- **violatedCriterion:** `RR-AMBIGUITY-COVERAGE`: BOOTSTRAP.md's conjunction excludes orphan/ambiguous/duplicate evidence; counterfactual stale/ambiguous ACKs must HOLD rather than leave a clean complete chain.
- **evidencePointer:** `src/omo/recovery-receipt.ts:75,209-218,232-241`; `src/omo/client.ts:199-203`; `test/unit/recovery-receipt.test.ts:97-123`.
- **Observation:** Only the most recent terminal open ID is retained for detecting malformed replies that omit `command`. After requests req1 and req2 both complete, an additional response with id:req1, success:true and no command emits no receipt. It is a known owned-open ID, not an unrelated response. The same class of duplicate for the latest request is detected, making coverage dependent on completion order.
- **Independent execution:** Two completed logger opens produced five records; `unmatchedOpenResponse({type:"response",id:"req1",success:true}, false)` left the count at five. An ambiguous duplicate is therefore omitted instead of contributing invalid evidence. The existing duplicate test only exercises the latest terminal ID.
- **Required minimal fix:** Preserve sufficient bounded owned-open correlation for the reviewed connection/receipt interval, or fail closed on correlation uncertainty, so earlier owned duplicate/stale/malformed replies cannot be silently dropped. Do not add RPC, change resolution/fanout or log arbitrary unknown raw IDs. Add the two-completed-opens/missing-command counterexample.

## What was verified independently

### Exact source and scope

- HEAD/tree and lock matched; initial status was clean.
- Product delta is limited to `src/main.ts`, `src/omo/client.ts`, and new `src/omo/recovery-receipt.ts`. Hub, WorkRouter, Store, bridge, maintenance, deploy script, compat and parking lifecycle implementation are unchanged.
- The client still constructs/sends the same command spread, resolves/rejects existing promises the same way, and retains existing connect/close/event behavior. New hooks observe existing traffic; no new RPC/provider/open call is introduced. Stale frames remain discarded from consumer dispatch; receipt observation adds invalid metadata only.
- The actual deployment sink uses the separate `zgw.recovery_receipt ` prefix. `observe-parking.ts:47` filters its own prefix; `src/omo/lifecycle.ts` remains unchanged. Receipt gatewayId is independent of lifecycle gatewayId; the plan correctly does not equate them.
- Independently hashed all **19 source/mode bindings and 8 test-input bindings**: no mismatches. Old baseline worktree is clean at exact d6f7ed9.
- The original a425319 comparator in the rollout worktree is unchanged, SHA256 `a6c6405da98f05fa8c4866bdf23f3527789ed16f3ed6b2d3f19b9d7761ef010c`. Git comparison to the new copy shows only the optional ownership join/CLI argument/error handling; its existing tests are byte-identical to the accepted tests. Prior candidate/B1/B2 approvals were not reopened.
- `git diff --check` reports retained `RED.log:5` whitespace only. No source warning was hidden.

### Bootstrap validity - conditional PASS

I inspected the source rather than accepting the prose:

1. Old d6f7ed9 `src/main.ts:75-77` reads/creates and immediately persists the requester ID before constructing/starting the client. A scoped scan of old production setSetting callers found no other writer for that key.
2. `deploy.sh:65-83` stops gateway first, completes VACUUM INTO and closes the backup connection before starting replacement. Only the completed synthetic cold copy was read during this review, not a live database.
3. Bridge `retained` has only get/set routes in the inspected complete file. `fail` preserves identified entries and their failure; replacement inherits non-null previousFailure. A healthy retained Link reuses its upstream; identified frontend close does not close that upstream. Capacity/upgrade refusal does not erase retained state. Maintenance and shutdown/restart paths do not create an unrecorded same-process healthy-map reset.
4. Therefore old source/ready/database provenance plus this operation's cold requester, unchanged bridge/native incarnation and explicit healthy transport history can identify the same upstream without an old receipt. UUID or null alone still cannot.
5. Container execution identity, not PID inequality, is correctly used because both containers can be PID1.

This validates the **conjunction**, not a self-authenticating JSON document or production readiness. Old source/image/start/mount, no intervening database replacement, backup completion, log-source selection and complete preservation coverage remain independent operational attestations. B1 must be fixed so malformed handshake envelopes cannot satisfy the conjunction.

### Actual final artifact replay

Raw root:
`/Users/janos/Developer/zigmini-gateway-wt/gateway-recovery-receipts-09740f57/.omo/evidence/recovery-receipts-09740f57/runs/green4`.

- Parsed the complete `recovery-first-deployment.json` and raw `rpc-wire.jsonl`, not just verification totals.
- All five request/ACK pairs join one-to-one to actual wire commands/responses, including request IDs, command/success, hashed path, returned handle/durable UUID and attached:true. Eleven receipt objects equal the stdout-prefix records exactly.
- Cold SQLite bytes hash to `0ccdedf9d79b8ee1fc31012e560be5ae25800dc914c6a60f056a4622b9f8f475`. Opened **only this completed synthetic archive** with SQLite URI mode=ro&immutable=1, queried the requester setting and integrity check, then closed it. Requester hash `c90daec126ede64c501570b794198c3c600c1884a7c2582bd7d6146dd03aa688` matches the new receipts; integrity_check is ok and backup bytes remained unchanged. No raw requester value was printed.
- Independently reran the supplemental comparator on raw b0/b1/proof: VERIFIED, five sessions, same-requester-recovery. With no proof the same pair HOLDs `session_identity_controls_attachments_changed`.
- For every raw session, states and Goal bytes are equal, full original history prefix is intact, and refs are unmodified 1->2. Raw before/after ledger is equal. Native identity/process pair is unchanged.
- The archive names actual legacy engine2026.9.27, native instance `68947a73-0b0a-48d2-a9a9-06c5e3b46a48`, bridge/native62160/62161, old/new gateway62174/63133. These are fixture observations, never operational constants.
- B0/B1 command evidence has five open_session requests, existing handshake/recovery queries and no prompt. The private-effect test begins only after closing that interval.
- P1 raw evidence contains one worker private permission, one native permission reply, one tool_execution_end with isError:false and an accepted zgw_work_report update ID `441aea95-3bb5-477a-87f8-abf276495cba`; the decision receipt is delivered. This is an actual synthetic worker report effect with two counted refs, not proof of frozen preservation during an already-active pending-UI worker restart.

### Supplemental negative audit

Executed 24 in-memory mutations of the actual final proof against unchanged raw snapshots. All HOLD, no unexpected passes: requester mismatch, old not-ready/wrong source, wrong cold source/missing digest/bad order, native generation/bridge process change, previousFailure missing/value, stale epoch/connection, failed/invalid/unmatched/missing/duplicate open, false or malformed attached, wrong returned path, late ACK, refs3, wrong routing, duplicate session.

The helper correctly rejects these malformed **recorded receipts**. The blockers concern evidence that the instrumentation incorrectly labels or omits before the helper sees it; a good helper cannot recover the discarded envelope information.

## Retained QA audit and distinctions

| Artifact | Actual evidence and scope |
| --- | --- |
| `final-verification.log` | Compiler0;82 focused tests/0 failures/135 assertions; actual native runtime1/0/83 assertions; actual Bun build23 modules; final exit0. Audited, not rerun as a suite by reviewer. |
| `log-contract-final.log` | Final three logging contract cases pass, nine assertions. The prose-pinning assertion was removed; current code asserts warning occurrence and no private error leakage rather than exact warning wording. |
| `first-deployment-red2.log` | Complete actual pre-feature negative: preservation checks reached receipt count, observed0, test exit1/49 assertions. This is the receipt-absence RED. |
| `first-deployment-red1.log` and retained source | Real active-worker setup changed main state through work updates. The unchanged-state check fails; this remains HOLD, not a hidden pass or receipt-absence RED. |
| `ack-ambiguity-red.log` | Complete parent negative: open responses with missing command or nonboolean success previously yielded acknowledged; two failures. Current open receipt check closes these specific cases, but not handshake counterparts B1. |
| `stale-null-red.log` | Complete parent negative: stale null frame caused TypeError. Current stale nonobject guard restores prior discard behavior. |
| `first-deployment-green1.log`, verification recovery | The fixture failure/cleanup interruption is retained. Current Promise.all joins idle and actual decision-response wrapper. It is not a pass receipt. |
| `targeted-final.log` | Retained TS2769 failure before the explicit generic correction, not a suppressed type error. |
| `RED.log` | **Only a 772-byte excerpt**, literally ending `(fail) identified handshake and o…`. Independently confirmed. No missing tail/count/exit was inferred; not used as a complete raw test receipt. |

The historical old COMPARE_FAIL (refs AND settings drift) and the two historical full-suite teardown failures remain outside this increment and non-green. No full suite was rerun or declared green here.

## Cleanup audit

- Read all five archived normal native process logs for red1/red2/green2/green3/green4; each records owned-cleanup remaining=[]. Their native and inbox roots are currently absent.
- Green1's separately recovered archive exists with 11 files including its provider log and sessions. Both exact green1 roots are absent. verification.json records the separate PID/cwd absence checks and exact removal; I did not re-query live processes or claim those historical PIDs identify anything now.
- LEASE34-RETURN.json is a historical reservation return receipt, not authority for this reviewer. No Docker, build, launchctl or cleanup action was performed by reviewer.
- The preserved serving-bridge source file hashes to `fb6de3a1e00bd58ca7e9c507200babe31553a3ad2fa77e6c3bbeec7f3030bb5a`, equal to the bound bridge code. This was a source-file hash only, not a serving process probe.

## Direct programming / remove-ai-slops pass

Applied the programming, TypeScript and remove-ai-slops criteria already consulted by this same reviewer directly to this increment's code, tests and diff.

- Tests assert observable machine receipts, unchanged command data/resolution, secret exclusion, proof refusals and real effect. No remaining prose pin, deletion-only or requested-removal test was found. Endpoint/protocol fakes retain the real OmoClient and logger; real native evidence supplies the integration tier.
- Async tests subscribe to specific receipt/ready/idle/close signals and use bounded deadlines, not timing-luck sleeps. Green1's previously unjoined promise is disclosed and corrected in the final fixture.
- The main maintenance burden/false-confidence findings are B1-B3: validation covers open response envelopes but not the handshake, uses a wrong native field, and only remembers the latest completed open for malformed duplicates. Tests currently omit those exact classes.
- No new dependency, speculative recovery framework, binding reuse, normalization of raw counts, counter repair or balancing close. Typed HOLD errors and fixed warning/hash telemetry avoid raw error leakage. The sink catch is a logging boundary with an explicit warning, not silent success of an operation.
- Pure LOC observed: receipt logger247, client189, ownership133, comparator250. No unrelated extraction is requested to satisfy a size preference.
- The worker's unauthorized extra internal review is not a gate and was not counted. No new independent panel was created. No separate authoritative increment code-review/notepad path was supplied; this report records the direct skill-perspective check rather than inventing prior coverage.

## Reproduction method for findings

B1 ran the actual OmoClient against a minimal **in-memory wire substitute only**. Its send handler returned the normal epoch/previousFailure:null, native mode/instance/generation and set_client_info data, modifying exactly one response envelope. Responses were delivered via queueMicrotask; a bounded ready deadline was installed before start. No socket/server/native/provider existed. All production handshake, pending-correlation and receipt code executed unchanged. The nine variants were:

```text
zgw_transport_info: command absent; command=unrelated_command; success="false"
get_protocol_info:  command absent; command=unrelated_command; success="false"
set_client_info:    command absent; command=unrelated_command; success="false"
```

Every emitted handshake was acknowledged/reason:null. A further one-session synthetic proof using those emitted receipts reproduced full helper VERIFIED as shown under B1. Fixture bootstrap hashes/identities in that probe were synthetic, not represented as production attestations.

B2/B3 used the exported RecoveryReceiptLog directly after a valid identified transport/protocol/handshake:

```typescript
const wire = { id: "req1", type: "open_session", sessionPath: "/fixture/req1.jsonl",
  durableSessionId: "223e4567-e89b-42d3-a456-426614174000" };
const context = log.openRequested("open_session", "req1", wire);
// Actual response shape, including returned durable UUID and attached:true.
log.openResponse(context, { type: "response", id: "req1", command: "open_session", success: true,
  data: { sessionId: "rpc-req1", attached: true,
    state: { sessionId: wire.durableSessionId, sessionFile: wire.sessionPath } } });
// Receipt requestedDurableId is null, not wire.durableSessionId.
// Complete req2 likewise; there are now five records including handshake.
log.unmatchedOpenResponse({ type: "response", id: "req1", success: true }, false);
// Record count remains five: earlier malformed duplicate is omitted.
```

These are scope-bound reproductions of evidence behavior; they do not change RPC/native behavior or require a new production test.

## Checked artifacts and explicit gaps

Read RESULT.md, BOOTSTRAP.md, verification.json, test-input-bindings.json, all product changes and their surrounding client/bridge/bootstrap callers; unit logger/client fixtures/tests; ownership helper/tests; the comparator delta and unchanged-test comparison; real runtime test and fixture changes; final/negative logs named above. Read complete structured green4 artifact, raw stdout/wire/process evidence and the authorized completed cold backup. Source and test binding hashes were independently checked.

No current production source/image/ready/database attestation, completed production backup, fresh complete snapshot/manifest, writer acknowledgement, log-source binding or operating clearance was supplied or acquired. The JSON helper cannot attest these on its own. Native full-package inventory was not rehashed or re-reviewed; actual fixture executable selection and unchanged wrapper/source bindings were checked. Prior candidate review remains closed.

Only this REVIEW.md was written. No source edit, Git commit, native-package mutation, production API/DB/config/auth/provider call, Docker/build, service launch, identity impersonation or cleanup was performed. Parent owns report preservation and worktree cleanup.

**Final: REJECT the exact increment until B1-B3 are corrected with receipt-only changes and focused regressions. Bootstrap source reasoning, scoped happy-path evidence and existing strict preservation gates are not rejected or broadened. No integration/deployment or native activation is authorized by this review.**
