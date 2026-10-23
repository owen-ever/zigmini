# Final security inbox and allowed-value contract

## Scope and design decision

Commands 1-3 authorize bug 203 and improvement 204 through verified dev
integration and push. The user requests one gateway-controlled security item,
accurate outcomes, explicit send-and-remember consent, private exact-value
persistence, and management in both settings surfaces.

The parent started implementation from the first Store-backed contract before
the discovery node finished revising a smaller alternative. That caused the
document/code mismatch found in `integration-check.md`. The later alternative
is retained in `contract-simplification-draft.md`; its FAIL report is not erased.

This contract fixes one shared design: the existing gateway-owned SQLite
connection stores allowed values and opaque hold/receipt records. The existing
confirmation inbox stores only an opaque reference. This avoids separate-file
and database commits disagreeing about whether an approval remembered values.
Both clients already use this contract. No production migration is executed
by this work, and no package or release version changes.

## Identity, original payloads and ordinary decisions

- A hold, its generic inbox item and both client surfaces share one UUID.
  `held.id === decision.id === decision.payload.heldId`.
- Generic payload is exactly `{kind:"security-check",heldId}`. It contains no
  original message, answer text, findings, canonical values or draft.
- `DecisionInfo.security` supplies opaque state. Native answer/dismiss actions
  are empty and their endpoints reject security IDs. Native reconciliation,
  deadlines and action history skip this kind.
- The original answered question has a separate `originalDecisionId`.
  Cancelling a security hold does not answer, cancel, revise or stop that
  question or its work.
- Original text, parsed answer, inspected references/image bytes and callback
  remain in memory. The resumed callback uses the inspected snapshot.
  Terminal transitions discard the original.
- Optional message source submission IDs and existing answer submission IDs
  deduplicate a retransmitted attempt before allowlist filtering. A changed live
  payload under the same key conflicts. A terminal attempt never replays.

## Shared wire contract

`HeldState` contains id, decisionId, revision, conv, source, createdAt,
originalDecisionId, status, submissionId, remembered, allowlistRevision and
errorCode. Status is pending, processing, sent, cancelled, failed or unconfirmed.
`HeldDetail` adds findings, occurrences and optional message draft only while
pending/processing. Each occurrence includes its complete canonicalValue.

| Endpoint | Request and response |
| --- | --- |
| GET `/api/settings/security-check` | Existing `{enabled}` only. |
| GET `/api/security-check/held` | `{held:HeldDetail[]}` for pending/processing only. No receipts array. |
| GET `/api/security-check/held/:id` | Current detail or durable opaque terminal state; absent ID is 404. |
| POST `/api/security-check/held/:id` | New approval `{send:true,remember:true,expectedRevision,submissionId}`; cancel `{send:false,expectedRevision,submissionId}`. |
| GET `/api/settings/security-check/allowed-values` | `{revision,values}`; each entry has id, full value, kind, label, approvedAt, authenticated approvedBy and heldId. |
| DELETE allowed-values or allowed-values/:id | JSON `{expectedRevision}`; result `{revision,removed}`. Stale revision is 409. |

New clients establish support from a successful allowed-values response and
complete canonical details. They do not read an invented rememberSupported
field. A legacy `{send:true}` or explicit remember=false sends once without any
allowlist or approval-metadata write. Remember consent is never inferred from
client version, device or port. Cancel never remembers, even if a remember field
is present. Invalid remember on approval is rejected.

Revision/submissionId must be supplied together or both omitted. The first
normalized intent is fixed. Repeated identical intent returns its current
result; conflicting intent or stale new request is 409. Duplicate requests never
invoke the callback twice. New requests may return processing/202 before the
receipt. Legacy send waits for the existing bounded receipt outcome.

Sensitive responses are no-store. Errors use safe codes, never exception text:
allowlist_persist_failed, state_persist_failed, payload_lost, dispatch_failed,
dispatch_unknown and original_decision_conflict. HTTP 503 is persistence failure,
502 is failed/unknown dispatch, 409 is conflict. A response may contain the last
durable opaque state; absence of a response never proves sending or cancellation.

`security-check.state` and `security-check.allowed-values.updated` use global
conv `"*"`, without values. Legacy held events carry details only to authenticated
live screens and bypass history/notification storage. Legacy resolved events
trigger authoritative detail reads. Generic decision events/counters include the
opaque security item, so clients do not add a duplicate badge count.

## Canonical values and persistence

Detectors, entropy, repository allowlists and raw detector results stay intact.
Runtime extraction identifies complete PEM/SSH records, quoted paths and values,
URL tokens, credential/cookie values and complete tokens. Nested hits in one
complete unit share that unit. Matching and deduplication use exact original
strings, not prefixes, categories, ranges, regexes, normalization or decoding.

For an unclosed quoted value, retain the value from its opening quote to input
end; exclude the preceding explanation. An unclosed PEM begins at its BEGIN
marker. Never store an unrelated whole message as the allowed value.

The dedicated allowed-value and opaque-hold tables belong to the installation's
existing Store connection. The data directory is 0700 and database/sidecars are
0600. No repository, package or release scanner reads these tables.
Allowlist read failure does not authorize a detected value or pretend the list
is empty. It fails closed with a safe error; no send callback is admitted.

Claim happens before any await. Remembering canonical values, revision and
dispatch reservation commit together before callback admission. Cancel adds
nothing. Actual insertion/deletion alone advances list revision; duplicate
approval preserves first metadata. Removal applies to future checking and does
not revoke an already-started transmission or auto-send an older hold.

## Delivery and partial failure

- Message sent requires the linked message's main-input ACK, not merely callback
  return. Answer sent requires the original decision AND original submissionId
  to match a delivered receipt. Another answer is never proof of this send.
- Receipt subscription precedes dispatch. Unknown delivery stays unconfirmed;
  a late exact receipt may upgrade it to sent without another dispatch.
- Main message acceptance, its pending marker and the hold receipt link share
  one transaction. A failed link leaves no input for later recovery to dispatch.
- Exhausted session recovery after committed admission is unconfirmed, not
  definitely failed. The pending input and receipt remain linked; subsequent
  recovery may dispatch once and the exact ACK then confirms sent.
- Failed claim/remember commit means no callback. Committed remembering followed
  by failed/unknown dispatch keeps remembered=true and reports both facts.
- Failure to store a result does not reopen the reserved dispatch. It returns a
  safe persistence error or remains unconfirmed until an authoritative read.
- Restart never restores/replays original payloads. Unreserved pending holds
  become failed/payload_lost; reserved unresolved holds become unconfirmed.
  Opaque terminal evidence and exact remembered values remain queryable.

## Client behavior and verification

Both surfaces lock synchronously before await/coroutine launch. HTTP and events
share a revision-aware reducer; stale responses and prior gateway sessions are
ignored. Reconnect reads the live list and dedicated detail for missing known
IDs. No receipt, 404 or lost response is treated as sent. An uncertain approval
is not automatically retried. Web retains the intent request identity after
authoritative pending confirmation. Android starts a new explicit selection
with a new UUID. Both use the same hold ID and current revision; the gateway's
durable claim prevents a second dispatch.

Before selection, explain original transmission and remembering, cancellation
of this transmission only, and unanswered original questions. Web restores a
cancelled/definitely-unsent message only into an empty same-conversation composer
without newer images/references. Android does not auto-restore the message.
Neither replaces a newer draft; unconfirmed messages are not auto-restored.

Web settings reuse the security section. Android uses the settings screen with
Manual, not work status. Both show complete values, type, approval time/client,
individual removal, clear-all and their consequences, plus loading/empty/error/
offline/busy states. Delete uncertainty requires GET, not automatic DELETE retry.

The parent owns final same-tree gateway/Android gates, fixed repository security
scope, fresh seeded mutation checks, real isolated web/emulator QA, one independent
gate reviewer, cleanup and a single verified dev integration/push. Earlier FAIL
reports and mutant failures remain evidence. `verification.md` records their
resolution; no implementation-node completion substitutes for these final gates.
