# Recovery receipt B1/B2/B3 correction recheck

- recommendation: **APPROVE**
- confidence: **High for this causal correction delta only.**
- blockers: **[]**. No remaining concrete blocker in the requested scope.
- reviewer: same existing reviewer st_01a1002f; no additional actor or panel.
- scope: `e07216690c28ef40ff03f9535c203e02425249c8..c55dc9ecb1ac55a8f36fcd2e394d169b225cb1fa`
- reviewed HEAD/tree: `c55dc9ecb1ac55a8f36fcd2e394d169b225cb1fa` / `60c53f14340d71e61682cfb4a74af8a631ace4e8`
- worktree: `/Users/janos/Developer/zigmini-gateway-wt/omo-5112-review-09740f57`, detached and locked `review:command33-recovery-receipts`.

## Intent and user outcome

**originalIntent:** Correct only the three receipt-provenance defects: validate correlated handshake envelopes without changing legacy resolution; capture actual durableSessionId; retain enough bounded completed-open correlation to expose earlier malformed duplicates.

**desiredOutcome:** Those counterexamples must produce truthful invalid/retained metadata, never false ownership confidence, while ordinary traffic and the previously accepted bootstrap/preservation behavior remain unchanged.

**userOutcomeReview:** The fixes meet that outcome. All original blocker classes were reproduced independently against the revised code, now with the expected results. The new correlation-capacity behavior fails closed explicitly rather than discarding provenance. This closes B1/B2/B3 only; production coverage, integration/deployment acceptance and MAIN operating-clear are not established.

## Criterion closure

| Criterion | Result and evidence |
| --- | --- |
| B1 / `RR-ACK-VALIDITY` | **CLOSED.** `src/omo/client.ts:199-205` observes each correlated envelope before the unchanged truthy-success resolution. `recovery-receipt.ts:84-96,207-209` tracks the three expected handshake commands/order, matching response command and literal true, with sticky invalid/missing evidence. Nine independent wire faults retained ready status, original command result and four-command sequence, but both handshake and open receipts became invalid/handshake_ack_invalid. |
| B2 / `RR-EXACT-REQUEST` | **CLOSED.** `recovery-receipt.ts:109-114,129-138` reads wire.durableSessionId and UUID-validates it. Independent matching and differing explicit UUID cases retained the requested UUID separately from the returned UUID; routing sessionId was not substituted. Malformed UUID yielded invalid/requested_durable_id_malformed; omitted durableSessionId remained null. Input wire objects were unchanged. |
| B3 / `RR-AMBIGUITY-COVERAGE` | **CLOSED.** `recovery-receipt.ts:37-41,187-198,222-231` retains up to 256 completed owned-open IDs. The original earlier-response-after-two-opens case now emits invalid/duplicate_open_ack. Capacity overflow emits observation_invalid/open_correlation_limit without eviction; old known duplicates remain identifiable and unknown raw IDs are omitted. Independent checks confirmed later reconnect handshake and subsequent open evidence remain invalid after the limit. |

The unchanged ownership checker still rejects invalid receipt streams. The correction changes evidence classification, not command resolution, native calls or ref counts. The requested/returned UUIDs may legitimately differ on existing-file native semantics; telemetry retains both rather than changing the native result. Any supplemental acceptance remains subject to its existing stricter requested/returned join.

## Independent executable verification

Used read-only `bun --no-env-file -` probes with the actual OmoClient/RecoveryReceiptLog. Only the wire boundary was substituted in memory; no socket, service, native host, provider or file fixture was created.

### B1 original fault matrix

For each of zgw_transport_info, get_protocol_info and set_client_info, injected:

- missing response.command;
- response.command = unrelated_command;
- response.success = "false" (string).

All nine cases asserted:

```json
{"readyPreserved":true,"rpcCount":4,"handshake":"handshake_ack_invalid","open":"handshake_ack_invalid"}
```

The exact command order remained zgw_transport_info, get_protocol_info, set_client_info, open_session; the open result equaled the original response data. A separate missing-envelope-state probe returned handshake_ack_missing.

### B2 original identity cases

Observed:

| Input | Requested receipt value | Outcome |
| --- | --- | --- |
| Explicit matching UUID | Same exact UUID | acknowledged |
| Explicit different UUID | Different requested UUID retained; returned UUID separately retained | acknowledged |
| not-a-uuid | null | invalid / requested_durable_id_malformed |
| Omitted durableSessionId plus routing sessionId | null, not routing handle | acknowledged |

Wire objects stayed byte-identical under JSON serialization. The retained wire tests additionally assert unchanged command/result values.

### B3 original duplicate and capacity boundary

- Two valid completed opens followed by req1's missing-command response: one new invalid/duplicate_open_ack record naming req1.
- Filled the set with 256 IDs, then completed a 257th: an explicit observation_invalid/open_correlation_limit record appeared. The triggering valid ACK may still be recorded, but the stream is poisoned; this is not an eligible ownership chain.
- A duplicate for owned-0 remained duplicate_open_ack after overflow; it was not evicted.
- The untracked overflow response produced observation_invalid/open_correlation_limit with requestId:null.
- An unknown raw open-response ID was omitted from emitted requestId.
- A new connection handshake and a subsequent open still produced open_correlation_limit invalid evidence. The limit does not silently reset on reconnect.

All assertions passed. This is an observation limit for the logger's lifetime, not authority to restart, repair counters, evict sessions, or ignore receipts.

## Source and retained evidence audit

- Exact HEAD/tree/lock matched; initial worktree status was clean.
- Reviewed the actual product diff, full current logger/types, changed client call site, new review tests, logging capacity test and fixture fault injection.
- The only client runtime addition in this correction is the envelope-observation call before existing resolution. Wire types moved to a type-only sibling; no runtime abstraction/dependency was added.
- Main sink, Hub, WorkRouter, Store, bridge, ownership helper and supplemental comparator have no delta from e072166. Comparator/helper byte equality to e072166 was independently checked. Their prior approvals were not reopened.
- Independently checked all **29 hashes and modes** in review-fix-verification.json: zero mismatches. Original verification.json/test-input-bindings.json remain historical, not current pins.
- REVIEW-REJECT1.md SHA256 is `261b70b249b0fec651c92904aef6903cb00bd3c9621cf09857f8033531722a0a`, matching the original report byte-for-byte.
- Pure LOC measured: logger243, type declarations38, new review tests64. No size-driven runtime abstraction or unrelated refactor.
- `git diff --check` reports only the preserved raw review-fix-red.log:543 source-excerpt trailing whitespace. No source diagnostic was suppressed.

Retained execution evidence, audited rather than rerun as a suite:

| Artifact | Result |
| --- | --- |
| review-fix-red.log | Complete failure tail: 0 pass / 13 fail / 36 assertions. The failure examples show the prior false acknowledged result; duplicate case times out awaiting absent evidence. |
| review-fix-green.log | TS18048 optional-fixture failure, exit1 before tests; retained unchanged. Current explicit fault-presence condition fixes it without suppression. |
| review-fix-green2.log | Compiler0;96 pass / 0 fail /202 assertions; exit0. Includes the nine handshake cases, actual request-field cases, earlier duplicate and capacity boundary. |
| review-fix-runtime.log | Actual legacy runtime1 pass /0 fail /83 assertions; Bun build23 modules; exit0. |

No whole-suite rerun, new compiler/build execution or native/provider execution was performed by reviewer. Historical RED excerpt, other failures and old COMPARE_FAIL remain historical and were not relabeled green.

## New raw run: correction regression coverage

Read the new run at:
`/Users/janos/Developer/zigmini-gateway-wt/gateway-recovery-receipts-09740f57/.omo/evidence/recovery-receipts-09740f57/runs/review-fix`.

This is a check that the correction preserves the recorded happy path, not a reopening of bootstrap architecture or a new production test.

- Parsed recovery-first-deployment.json and its raw wire archive. Eleven receipts equal the raw stdout receipts and proof receipts; all five open requests/ACKs join the actual wire IDs, paths and returned durable IDs.
- Re-executed the unchanged supplemental comparator on its real b0/b1/proof: VERIFIED, five sessions, same-requester-recovery. The same pair without proof still HOLDs session_identity_controls_attachments_changed.
- Independently compared five raw before/after states, Goal bytes, original history prefixes and full ledger: preserved. Raw refs remain 1->2. Before/after native process/protocol identity is equal.
- Private UI/reply count is one each; the raw worker tool result is zgw_work_report, isError:false, update ID `c00dd567-2832-47b7-86e4-0f1760d24ef3`. As before, this effect occurs after the frozen interval, not during an already-active pending-UI preservation proof.
- Backup SHA256 is `d730f9f36a57551c1e862c7945fc0cfd9f448aa8576094c39811773eec76c05a`. Opened only the authorized completed synthetic cold copy using SQLite mode=ro&immutable=1, read the requester setting, closed it, and confirmed unchanged backup bytes. Its requester hash `4823003cc5ddcc04bb84bb3abbbe2e50b30d5951c5f5d243518a5da07ba79bb8` matches backup metadata and the actual new handshake. No raw requester value was printed.
- Native process archive records owned-cleanup remaining=[]. Exact roots `/private/tmp/zgw-contract-8V42tX` and `/private/tmp/zgw-inbox-server-4VeIM2` are absent. Both /tmp and /private/tmp variants of stage-one-compare-sG8Oq4 are absent. No live process probe or cleanup was performed.

## Direct programming / remove-ai-slops recheck

Applied the already consulted programming, TypeScript and remove-ai-slops criteria directly to this causal delta. The preserved original review explicitly records those perspectives; its coverage does not replace this recheck.

- New tests are behavioral counterexamples with actual OmoClient wire handling, plus a deterministic capacity boundary. They are not excessive removal-only, prose-pinned, tautological or implementation-mirroring tests; RED establishes their ability to fail for the named defects.
- Assertions distinguish unchanged legacy resolution/RPC count from invalid receipt evidence, preventing a fix that merely rejects commands from falsely satisfying the telemetry requirement.
- No sleeps/polling were added. Receipt/ready signals are installed before actions and awaited with bounded deadlines. The direct reviewer probes likewise use microtask wire delivery and a bounded failure timer, not timing luck.
- Completed-ID retention has a real bounded provenance purpose and explicit fail-closed exhaustion. No silent eviction, count normalization, extra RPC or speculative recovery layer.
- Type extraction is declarations only. No unnecessary runtime parsing/normalization outside the receipt boundary was introduced.
- No separate new code-review actor or verdict was used. This is the same requested reviewer checking the corrections only.

## Operational limits and evidence gaps

Approval closes **only RR-ACK-VALIDITY, RR-EXACT-REQUEST and RR-AMBIGUITY-COVERAGE on c55dc9e**. It is not integration/deployment acceptance or operating-clear.

The 256-ID correlation ceiling is a deliberate telemetry HOLD boundary. Complete unfiltered receipt capture, independent log-source binding and the previously required bootstrap/manifest/field coverage remain mandatory. A truncated stream or manually removed observation_invalid cannot establish acceptance. The validator is not a collector or completeness attestation.

Current MAIN clearance, writer confirmations, production cold-backup/source/database provenance, fresh complete preservation snapshots and later native gates remain pending. Prior native-candidate approvals, bootstrap reasoning and preservation rules remain closed and unchanged. No current Goal status or completion was altered or inferred.

Checked paths in the review worktree: src/omo/client.ts, recovery-receipt.ts, recovery-receipt-types.ts; test/unit/recovery-receipt-review.test.ts, recovery-receipt-log.test.ts, recovery-receipt-fixture.ts and the small existing test delta; E/REVIEW-FIXES.md, REVIEW-REJECT1.md, review-fix-red.log, review-fix-green.log, review-fix-green2.log, review-fix-runtime.log, review-fix-verification.json; unchanged helper/comparator bytes. External raw artifacts checked are the specified review-fix JSON, cold SQLite, wire and process archive.

Only this REVIEW-RECHECK.md was written. No source edit, commit, additional actor, Docker/provider/production operation, native change, full-suite execution, integration/deployment or cleanup was performed. Parent owns report retention and worktree cleanup.

**Final: APPROVE the scoped B1/B2/B3 corrections; no remaining criterion-linked blocker in this delta.**
