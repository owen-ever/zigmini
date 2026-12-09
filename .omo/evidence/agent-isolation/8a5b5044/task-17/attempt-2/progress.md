# Todo 17 attempt 2 progress (F1: a peer's request lifts the owner's Stop)

Start 2026-11-27T14:03:41.037Z. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, branch feat/agent-isolation-8a5b5044-w3-t17, HEAD e475e13d + uncommitted
todo 17 (attempt 1). Scope: release the user stop and reset the blocked audit only on the owner's real input (one decision, existing Hub/engine data,
fail closed when the origin is unknown). Model anthropic-subscription / claude-opus-5-5.

## 2026-11-27T14:23:34.375Z
- Cause traced: the Hub sends the owner's own message with clientInputId + originalInput {origin "human"} and a peer's request (authored) with clientInputId
  only (src/hub.ts prompt); the engine labels both "agent" (no interactive_user) and never showed the receipt to extensions.
- Fix (one decision): runner.js emitInput adds originalOrigin to the input event; agent-session.js passes options.originalInput.origin on the prompt and queued
  paths; dispatch.js agentOwnerInput(event) = originalOrigin === "human"; direct-input-lifecycle.js releases (onUserInput) only for an admitted owner input.
  No new record; ungoverned sessions unchanged (the release is a no-op for them); unknown origin fails closed.
- Fail-first on the attempt-1 tree: Hub contract (logs/a2-fail-first-hub.log): peer collaboration input wrote agent-wake-release, peer-time wake delivered;
  engine contract (logs/a2-fail-first.log): peer input restarted the blocked count (1 of 3) and lifted the stop (after-peer job delivered).
- Patch regenerated (8 files), manifest rows updated (dispatch, direct-input-lifecycle, agent-session, runner); re-derive 72/72 0 mismatches.
- Guards + wiring sentinels: units t17/t13/t14/t16 54/0.

## 2026-11-27T15:04:54.529Z done
- Post-fix contracts 12/0; units 431/0; call-path contracts 72/1 (pre-existing provider-process); compaction pin 87/0; rev-7 2/0; ownership x3 48/0; plan QA 37/0;
  tsc 0; known failures same 19; mutation seed 556257167 27/27; re-derive 72/72. Evidence F1.md, mutation.md, cleanup.md, doneclaim.json; 2 qa-index rows.
  Temp root and scratch copy removed; scan after the last write (result in the report).
