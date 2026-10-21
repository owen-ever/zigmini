# Final contract and parent follow-ups

This addendum supersedes recommendations in the investigation and implementation reports.

## Complete replies

All-replies includes:

- Each successful nonempty native main/work assistant message, keyed by native session and entry identity.
- Each explicit main publication of work results, keyed by its committed gateway event sequence.

The second path produces a separate complete message in the actual chat model.
It is not another notification for a worker's native message. The publication
transaction admits exactly one notification for the whole published message,
not one per update ID. Retrying the publication returns the original event.
Occurrence admission and publication are atomic; reconnect can deliver it after
a crash before fan-out. Default-mode publications are never backfilled.

Generic `message.final` rendering, recovery rendering and precomment progress
events do not admit additional occurrences. The older investigation's proposed
exclusion of all work publication was too broad and is superseded.

## Other corrections found during verification

- Enabled startup now reconciles terminal work sources because a completed report
  can precede the final assistant reply. A new regression failed with no alert,
  then passed after the correction; existing work state remains completed.
- The cancellation guard checks persisted cancellation immediately after disabling.
  The Web control guard checks online-but-unconfirmed disabled state.
- Android shows the gateway-specific control only when an active gateway exists.
  Showing unusable choices without any active gateway broke an existing compact
  work-status test. No existing test was weakened.
- The new contract fixture reads its own temporary native credential file instead
  of embedding a credential-shaped header. The fixed security checker found one
  synthetic authorization occurrence; no allowlist exception was added.
- Android mutation uses the mutation slot, with the existing Gradle volume lock.
- The documented Android script retains its original executable mode.
- Work reply events collect only persisted `entry_appended` evidence immediately.
  They do not trigger full work reconciliation or sample runtime state.
  Existing settled/startup reconciliation still recovers missed entries.
  The removed per-message reconciliation could overwrite a running work with a
  stale nonstreaming state. The existing restart-continuity contract caught it.
  The new unit fixture now emits each persisted entry as the real engine does.

## Delivery limit

The server retries stable occurrence IDs until ACK. Android stores a handled
receipt before posting, so replay after dismissal/process recreation stays quiet.
The OS post and receipt cannot be atomic: a crash between receipt and posting can
lose that alert. No absolute exactly-once distributed transaction is claimed.
