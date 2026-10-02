# Peer-preserving account runtime cutover

This is a one-shot native/bridge replacement controller, not a new service.
It requires separate independent controller review and explicit operational
authorization. Its implementation and tests do not authorize a live operation.

## Executable and local artifacts

Run the TypeScript entry point with the pinned Bun binary:

```sh
/opt/homebrew/bin/bun host/omo-check/account-cutover-cli.ts check /Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/controller/config.json
```

`check` and `plan` are read-only. Both validate the full candidate inventory,
pinned executable/dependency/source/service files, bridge/native incarnations,
gateway evidence and every retained session. They print `CHECKED_NOT_ARMED`
and a digest only when all gates pass. Neither attaches a native session nor
fences, drains, reloads, pauses a Goal, changes a setting, or deploys.

The generated JS bundle is a compile check, NOT the deployment entry point:
the reviewed TS graph deliberately reuses existing Python observers by their
source-relative paths. Keep the reviewed checkout and dependencies together.

After independent review and separate authorization, the external one-shot
invocation is the same command with `execute CONFIG PLAN_SHA256`. The digest
must be produced by a fresh successful plan; there is no force mode.
The operator must be a loaded unique `com.zigmini.account-cutover-*` launchd
job with its actual PID, exact invocation, effective AbandonProcessGroup,
and no KeepAlive. It must run independently of the retiring native host.
Use the existing temporary independent monitor pattern, not a permanent
terminal or an agent-owned background process.

The configured output directory must not exist. A run name/directory is
never resumed. Each stage has an exclusive receipt; errors produce HOLD
with the rollback boundary and no automatic retry.

## Small missing production contract

The previous maintenance API is for ordinary retirement. It refuses workers,
unfinished Goals and stored unresolved decisions. Those policies are unchanged.

This change adds only authenticated, local `/internal/cutover`:

- `GET`: `peer-preserving-cutover-v1`, configured permission preset, current
  owner/blocker, all-conversation accepted-input/worker-command ledger and hash,
  and `retainedRebind: true`. An older endpoint missing this capability is
  refused before mutation as `cutover_rebind_contract_unavailable`.
- `POST acquire`: requires the exact observed hash and a new owner ID.
  It checks current gateway/transport activity and sets the existing admission
  fence synchronously with the ledger read, so no input can enter between them.
- `POST release`: requires the same owner/hash and safe gateway state.
  After native replacement, it validates the requested retained paths and binds
  them under the still-held fence without applying model/compaction defaults
  or running ordinary recovery/report wakes. It then releases the fence once.
  Pre-drain cancellation without retained paths keeps ordinary recovery behavior.
  A lost reply is uncertain; never send another release or roll back blindly.

The gateway reads its own existing Store connection. Neither controller
imports SQLite nor starts a DB helper/container. No production database is
opened externally, even read-only.

Current production does not yet have this endpoint. The read-only executable
check therefore returns `cutover_contract_unavailable` BEFORE any fence or
native signal. The smallest prerequisite is reviewed deployment of this
gateway contract through the normal dev/main and `deploy.sh` process.
Do not substitute a live database query or misuse ordinary maintenance.

## Activity versus durable state

The gateway rejects active admissions, main execution/recovery, live UI
ownership, unfinished accepted input, unknown worker-command receipt and
in-flight worker routing. A persisted worker `running` label, unanswered
inbox record, unfinished todo or blocked/paused Goal is not by itself an
executing tool. The controller preserves their durable data instead of
editing them to manufacture readiness.

Native `get_state` checks streaming, bash, compaction, retry, questions and
all queues. A native reload veto is reported as a veto with its own reason,
not relabelled as proof of a running tool. Its absence is not proof that
hidden native work is empty.

The advertised `generation_handoff` contract is the final barrier: native
waits for active session work and requests, parks attached/detached peers,
and preserves durable wakes for reopen. It intentionally distinguishes
durable wakes from active work. The controller requires the existing Darwin
identity-bound normal NOTE_EXIT observer. Socket disappearance is insufficient.
There is no native SIGTERM/SIGKILL fallback.

## State machine and bounds

1. Read the API ledger and every native peer. Reject unknown owners, unsupported
   kinds, ambiguous attachments, path/UUID mismatch, activity and missing
   capabilities before mutation. Match each main/worker to the gateway ledger.
2. Snapshot raw history length/hash, raw Goal hash, model, explicit thinking,
   service tier, fast mode, compaction, cwd, kind and context for all peers.
   Unfinished todo lives inside the protected raw history prefix.
   Never store credential contents or full user histories in receipts.
3. Subscribe to identity-bound process exits; acquire the exact gateway fence.
   Recheck the ledger, all sessions and protected auth/settings/config files.
   New accepted input invalidates the cutoff; do not discard or replay it.
4. Subscribe to gateway reconnection. Freeze only the identity-checked bridge;
   send native SIGUSR1; require normal native exit before TERM/CONT of the old
   bridge. Refuse an unreviewed launchd supervisor rather than racing KeepAlive.
5. Start the same bridge source path/cwd/environment with the candidate binary.
   Reuse the proven kernel log observer. Persistent bridge logs are regular
   files, not pipes that die or fill when the temporary operator exits.
6. Wait for the owning gateway's disconnect/ready transition while admission
   stays fenced. Reopen the exact paths/UUIDs/kinds/contexts with the gateway's
   configured permission preset, and compare every protected invariant.
7. Require exactly the original peer set and unchanged ledger/auth/settings.
   Rebind the owning gateway to the validated retained main/peer/worker paths
   while admission remains fenced. Native must acknowledge an existing peer;
   an unexpected new peer is a failure, not permission to apply defaults.
   Then release once and exercise the ordinary commands routes.
8. Compare every protected invariant again AFTER owning-gateway rebind and
   command access. Require both controller and gateway attachments, unchanged
   full model digest/thinking provenance/compaction/tier/fast mode, UUID/path/
   context, history prefix, Goal bytes, protected files and input cutoff.
   `gateway-preserved` must precede `verified`; HTTP 200 alone never proves it.
   Never send an ordinary continuation, old input, or Goal resume.

The state-neutral bind is explicitly cutover-only. Normal gateway creation,
recovery, attached-worker saved-model retry, and user-authorized model selection
retain their existing behavior. A peer may differ from the saved gateway model;
its choice is not rewritten to make the comparison pass.

Bounds: gateway HTTP/RPC 15 seconds; native connection 10 seconds; each kernel
exit event 125 seconds; bridge startup log 95 seconds; gateway reconnect
30 seconds; observer cleanup 5 seconds. These are failure bounds, not sleeps.

Before native drain is attempted, a controller failure may release only its
own unchanged fence, retaining the original generation. After drain is
attempted, or release might have happened, no automatic rollback/retry is
allowed. Preserve the journal, original and candidate runtime, and actual
process/fence state for an independently reviewed recovery. Never restore
older DB/JSONL/Goal bytes or resume an uncertain frozen bridge.

## Startup paths and future boots

The prepared configuration intentionally preserves the existing integration
bridge path and `/Users/janos` cwd. It does not bundle a canonical-main path
migration. This follows the latest preparation instruction and must be named
explicitly in operational approval alongside the previously documented
integration-path exception.

The executable changes only the replacement process's `ZGW_OMO_BIN`. It does
not rewrite or reload LaunchAgents, run `start.sh`, deploy a container, change
the checker schedule, change `omo/current`, or touch voice services.
Consequently, the current loaded LaunchAgent would still select the old
package on a later boot. The handoff includes a separately prepared
environment-only gateway plist candidate for a separately approved
persistence step after a VERIFIED receipt. Its ProgramArguments,
WorkingDirectory and all unrelated keys must remain unchanged.
Do not mistake native verification for installation of that startup setting.

The actual gateway permission preset observed during preparation was
`read-only`, cwd `/Users/janos`; do not reuse historical full-access assumptions.
The endpoint attests the running gateway preset and rejects a mismatched
controller configuration.

## Deterministic local verification

On macOS with the pinned Node/Bun binaries and the accepted package:

```sh
ZGW_OMO_BIN=/Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/omo-5.0.1-task7-shared-auth/node_modules/.bin/omo \
ZGW_CUTOVER_BASE_BIN=/Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo \
OMO_RUNTIME=node bun test test/runtime/account-cutover.test.ts
```

This platform-specific suite stays outside cross-platform `test:contract`.
It uses real gateway/native main, peer and worker sessions, synthetic
credentials/history/todo/blocked Goals, and fixture-only profile/onboarding
configuration. It does not use real provider credentials or real inference.

Cases cover persisted unanswered records, accepted-input fence refusal,
an input racing the cutoff, real native bash activity, original-to-candidate
replacement with every session preserved and default still pinned,
pre-mutation HOLD, pre-drain fence rollback, and post-drain uncertainty.
The preservation case deliberately uses a peer AND worker on fake/fake-2 with
explicit high while gateway defaults select fake/fake-1. Strict final comparisons
follow actual ordinary command access. A real HTTP proxy case changes a peer
after a successful command response and must produce HOLD, never VERIFIED.
An unsupported retained-rebind capability is rejected before any mutation.
The unit suite additionally holds rebind on an event latch and proves ordinary
input remains fenced until binding completes. Separate manual HTTP QA in
`.omo/evidence/gpt-account-controller/rebind-qa.ts` verifies both preservation
and subsequent explicit user model selection.
All waits subscribe to exact events with bounded timeouts. Existing fixture
ownership cleanup removes test processes/roots; evidence stays outside them.
