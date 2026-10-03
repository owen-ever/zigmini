# Corrections to e072166's scoped review

`REVIEW-REJECT1.md` is the same reviewer's complete original report. Its
conditional bootstrap/source reasoning and actual happy-path audit stand.
Only RR-ACK-VALIDITY, RR-EXACT-REQUEST and RR-AMBIGUITY-COVERAGE are reopened.

## RR-ACK-VALIDITY

OmoClient now supplies each correlated handshake response envelope to the
receipt logger before existing promise resolution. The logger requires the
three expected commands in order, matching response.command and literal
success:true. The invalid state is sticky through the handshake. The existing
client still resolves/rejects and becomes ready exactly as before; telemetry
records invalid rather than inventing a successful source.

Nine wire regressions cover missing/wrong command and string success for each
handshake command. They assert original ready/resolution and exact RPC order/
count as well as invalid handshake/open receipts.

## RR-EXACT-REQUEST

The actual native request field is durableSessionId. It is captured and UUID
validated without modifying the wire. Routing-envelope sessionId is not
relabelled as a durable ID. Tests preserve explicit matching and differing
requested UUIDs separately from the returned durable UUID and reject malformed
metadata. Existing-file native semantics still decide the actual result.

## RR-AMBIGUITY-COVERAGE

The logger retains a bounded set of 256 terminal owned-open request IDs rather
than only the latest. Earlier duplicates, including missing/wrong command,
remain identifiable. Unknown raw IDs are not printed.

At the bound, an explicit observation_invalid/open_correlation_limit record
poisons the evidence rather than silently evicting ownership history. Further
uncertain replies and subsequent handshakes/opens cannot claim valid source
evidence. RPC execution, resolution and fanout are unaffected. This is a
telemetry limit, not an instruction to restart or repair a production service.

The two-completed-open counterexample and the overflow boundary are tested.
Wire types moved to recovery-receipt-types.ts; no runtime layer or dependency
was introduced, and the parking wire contract is unchanged.

## Evidence and limits

- `review-fix-red.log`: all 13 reviewer reproductions fail before correction,
  with 36 assertions and a complete test tail.
- `review-fix-green.log`: retained TS18048 in the new optional fault fixture
  before any tests ran. The explicit fault-presence check fixes that test
  typing issue; no suppression or timeout change.
- Current correction verification and source bindings are recorded separately
  from the original e072166 verification.json. Do not relabel old pins as new.
- The original RED.log remains only an excerpt. Complete parent negatives and
  historical COMPARE_FAIL remain unchanged.

No dev/main integration, app import, production change, native/package change,
Docker use or new review actor is authorized by this correction.
