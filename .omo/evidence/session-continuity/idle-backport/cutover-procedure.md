# Maintenance continuity cutover

This procedure applies only to the gateway-only continuity backport in this
tree. It does not authorize a live-parent restart, compaction, close, session
replacement, deployment, database change, vendor update, or model/auth change.
The parent coordinator owns the actual operation.

## Preconditions

1. Deploy only a reviewed commit from this maintenance tree. Confirm the diff
   contains the gateway Hub/config/main changes, `continuity-control.ts`, the
   bridge launch/context change, focused tests, and this evidence directory.
   It must not contain work/inbox APIs, client changes, OMO/vendor files,
   package/version changes, permission widening, or production DB changes.
2. Use installed OMO 5.0.1. Do not switch the pinned runtime to a candidate.
3. Stop new gateway input admission for every parent owned by the bridge.
4. Positively prove full native quiescence for every parent before stopping the
   bridge/native host:
   - `isStreaming:false`
   - `isCompacting:false`
   - `isBashRunning:false`
   - `pendingMessageCount:0`
   - `retryAttempt:0`
   - no steering, follow-up, or ordered queue entries
   - no unresolved native UI request
   - no active child/worker
   - initialized native task wake publication with zero active tasks
   - zero positive monitor or other wake source
5. Preserve the exact HOME, OMO agent directory, gateway home, session
   directory, absolute JSONL paths, goal extension files, cwd, kind,
   permission preset, retention profile, and matching conversation context.
6. Record each parent JSONL and goal-file SHA-256 before stopping the owned
   bridge/native host. A Docker-only restart is insufficient and must not be
   represented as loading the extension.

If any precondition is unknown, keep the existing parent and defer cutover.

## Controlled operation

1. Stop only the owned outside-native-process bridge supervisor after every
   parent satisfies the quiescence checklist. Do not use `stop.sh`, and do not
   stop a current/live parent to force capability acquisition.
2. Start the maintenance bridge with its normal production launcher. Verify the
   native argv includes both `model-control.ts` and `continuity-control.ts`.
3. Reopen each retained parent by its original canonical absolute
   `sessionPath`, with the same cwd, interactive kind, context, permission
   preset, and retention profile. Do not provide or mint a replacement durable
   parent ID.
4. Compare the reopened native durable UUID and canonical path with the
   pre-stop values. Compare goal/todo state and source hashes. Any mismatch is
   a failed cutover: do not send input.
5. Call `zgw.continuity_readiness`. Missing RPC, malformed response, mismatched
   UUID/path, or any non-`ready` result is a hold, never proof of idle.
6. A paused goal remains paused. If continuation is intended, issue the
   supported native command `prompt {message:"/goal resume"}` to the same
   parent. Then send the next real user input exactly once. Never replay an
   earlier accepted input or copy work into a new parent.

## Failure handling

- A replacement-host startup failure must leave parent JSONL and goal hashes
  unchanged. Keep admission stopped, correct the host launch, and reopen the
  same canonical paths.
- If `close_session` or its post-close registry confirmation fails during idle
  retirement, the gateway writes `session.close.unknown`, keeps the source path
  pinned, and refuses automatic reopen/replay. Parent coordination must inspect
  native ownership before any retry.
- Existing parents without the readiness RPC remain usable for same-parent
  native compaction and interaction, but are ineligible for idle retirement.

## Success criteria

- New host process identity differs; every durable parent UUID/path is equal.
- Goal/todo state is unchanged across restart.
- Readiness is available and conservatively reflects ownership.
- One supported resume, when needed, plus one new input advances the same
  goal/todo without duplicate tool effects.
- All owned verification processes and temporary roots are removed.
