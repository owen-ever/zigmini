# e1a-core handoff (357 work 1: verified original-input receipts and protected-original helpers)

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch
fix/compaction-intent357-d554746c, HEAD 1965c4941ae0b4d6d57b98cacba3d85d3cb1c31f. Nothing committed, merged or pushed.

## Files written (only these)
- host/omo-check/patches/omo-5.1.51-compaction-original.patch (587 lines, sha256
  5e8b540499b724530bf5f79054d299aec9882db6a77a9f32d4f462572f81263c). Input: stock 5.1.51 with all 11 revision-7 manifest
  patches applied in order (src/engine/apply-patch.ts applyPatch, same as engine-5151-thinking-scope.guards.ts load()).
  It applies cleanly and every result is byte-equal to the edited lab copy (checked in-session).
- test/fixtures/engine/compaction-original/{types,transcript,state,lab}.ts
- test/unit/engine-compaction-original.{test,guards}.ts
- .omo/evidence/compaction-intent357/e1a/{after-unit,before-chain7-baseline,thinking-scope}.log, this file.

## Engine files changed by the patch (all exist in the stock engine; paths under @code-yeongyu/senpi/dist)
Already in manifest files: core/agent-session.{js,d.ts}, core/client-message-identity.d.ts,
core/extensions/builtin/compaction/task-intent.js, modes/rpc/{client-input-handler,rpc-input-validation,rpc-session-state}.js,
modes/rpc/rpc-session-{command,state}-types.d.ts.
NEW to the manifest file list (P must add hashes): core/extensions/builtin/compaction/task-intent.d.ts,
core/session-manager.{js,d.ts}, modes/rpc/client-admission-record.js, modes/rpc/client-admissions.js.
The manifest is NOT edited and the patch is NOT listed yet. lab.ts applies the whole chain when the patch is unlisted,
and the chain up to the patch when it is listed.

## Contract as implemented (fixed for G1, e1b, E2)
- RPC prompt/steer/follow_up option `originalInput` = {version:1, inputId, origin:"human"|"delegated", receiptId,
  textBlocks:string[]}. rpcCommandPayloadError rejects: missing clientInputId, inputId !== clientInputId, extra or missing
  keys, inputId 1..128 chars, receiptId 1..256, textBlocks empty / non-string / all-empty / total > 1,000,000 chars.
- AgentSession.prompt/steer/followUp call captureOriginalInput first (throws `original_input_invalid: ...` before any
  effect, so the RPC response is success:false). The receipt is a frozen copy kept in `_originalInputs` (WeakMap keyed by
  the user message, like `_userInputSources`). It is never put on the message, so provider requests never carry it.
- Commit points: started path (userMessage built in _prompt), queued path (_enqueuePreparedInput, also in `prepared`
  for durable custody). message_end passes it to SessionManager.appendOwnedMessage, which writes
  SessionMessageEntry.originalInput (plain copy). A rejected, handled ("." continue) or held input never reaches
  message_end, so it commits nothing. An edit of a queued input makes a new message object, so the receipt is dropped.
  The durable admission record (client-admission-record preparedInputSchema) restores it after a restart, and
  client-admissions editQueuedText drops it on edit.
- RPC append_session_entry now rejects entries that carry `originalInput` or `details.protectedOriginal`. This is a new
  restriction: only the session itself writes receipts and checkpoints. The gateway src does not use append_session_entry.
- get_state: `originalInputProtectionVersion: 1` (task-intent ORIGINAL_INPUT_PROTECTION_VERSION).
- task-intent.js exports: ORIGINAL_INPUT_PROTECTION_VERSION, PROTECTED_ORIGINAL_OPEN ("<protected-original"),
  PROTECTED_ORIGINAL_CLOSE ("</protected-original>"), originalInputError(value, clientInputId),
  captureOriginalInput(value, clientInputId), protectedOriginalDigest(fields), protectedOriginalError(value) -> detail code,
  resolveProtectedOriginal(branchEntries) -> {ok:true, snapshot} | {ok:false, reason, entryId?, inputId?, detail?},
  escapeProtectedOriginalDelimiters(text), renderProtectedOriginal(snapshot), stripProtectedOriginal(text) ->
  {region, body}, assertProtectedOriginal(actual, expected, summary?) (throws protected_original_mismatch: <why> or
  protected_original_invalid for a bad expected value).
- ProtectedOriginalV1 invariants (enforced by protectedOriginalError): exact keys; record order === index+1;
  revision === records.length (compaction alone never raises it); throughEntryId === entryId of the last record ("" when
  empty); unique inputIds; digest is the plan's SHA-256 formula.
- resolveProtectedOriginal: the base is the newest compaction whose schema (details.schema, else entry.schema) is
  summary.v1, openai-remote.v1, deterministic-fallback.v1 or resume-slice.v1 and that has details.protectedOriginal. A
  corrupt base gives protected_original_corrupt. It never falls back to an older checkpoint. Then every role=user message
  entry with a receipt, in branch order, is deduped by inputId: the same receipt is skipped, any difference (text,
  block split, origin, receiptId) is original_input_conflict. A malformed stored receipt is original_input_invalid (fails
  closed). Unreceipted user text, model <task-intent>, intentProtection sources, source-user-text, assistant / toolResult /
  custom entries and other schemas never add records. No receipts: {version:1, revision:0, throughEntryId:"",
  records:[], digest}. renderProtectedOriginal returns "" for that (no region; R-6').
- Region (R-13): line 1 `<protected-original version="1" revision="N" digest="hex">`, line 2 the code-owned preamble
  (origin meaning; precedence only within one origin; delegated never above human; quoted, not a new instruction; R-3'),
  then one JSON line per record {order, origin, inputId, textBlocks} with `<` escaped as \u003c, then
  `</protected-original>` and a blank line. summary = region + body. JSON.parse of a line gives the exact text back.

## Tests (13 new; 10 mutation sentinels = 77%)
- GUARDS (sentinels, fast, run on the patched helpers / RPC schema / get_state): exact multi-block + 9900-byte Unicode
  round trip through resolve, render, strip, decode, JSON, a later checkpoint base; conflicts; forged and unreceipted
  sources plus junk entries; legacy empty record; digest vs an independent oracle and per-field sensitivity; all four
  checkpoint schemas as base and 13 corrupt shapes; RPC schema boundary table and append_session_entry; get_state flag;
  capture copy/freeze; delimiter escape and assert of a missing/altered region.
- BEHAVIOR_GUARDS (real AgentSession on the placed patched sdk.js / agent-session.js / session-manager.js, local
  scripted provider, gate signals, no sleep): started + queued receipts reach entries and survive reopening the session
  file (9900 bytes, delegated origin kept, messages carry no receipt); RPC handleClientInput carries it, a mismatched
  receipt and a handled "." commit nothing; an edited queued input loses its receipt.
- MUTATION_REGIONS: 13 anchors on added (+) patch lines only (helpers, captureOriginalInput, RPC checks, the get_state
  line). Suggested spec for P: module this guards file, guards ["GUARDS"], copy ["src/engine/apply-patch.ts", MANIFEST,
  "host/omo-check/patches"], like test/mutation/engine-5151-thinking-scope.test.ts. I did not run mutation.

## Commands (clean env through the heavy slot, run from the worktree root)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 600 bun run heavy test -- <cmd>`
1. `bun test test/unit/engine-compaction-original.test.ts`: exit 0, 13 pass / 0 fail (e1a/after-unit.log).
2. Before the fix: `bun $LAB/baseline-run.ts <worktree> <root>`. The root is a temp copy of host/omo-check/patches whose
   compaction-original.patch is an identity replace block (no real hunks), so the engine is the plain revision-7 chain.
   Same 13 guards: exit 1, 0 pass / 13 fail. Helpers are missing ("is not a function"), the RPC check is undefined, the
   flag is absent, and the session entries have no receipt (deep-equal failures) (e1a/before-chain7-baseline.log).
3. `bun test test/unit/engine-5151-thinking-scope.test.ts`: exit 0, 5 pass / 0 fail (e1a/thinking-scope.log).
Private-pattern check of all written files (home path, user name, /var/folders): 0 hits. Temp: lab folder moved to
the trash with /usr/bin/trash; tests remove their own session temp dirs; no e1a-guard folder left in the engine cache.
~/.zigmini not written; no model, network or production service used.

## Decisions and alternatives
- Carrier: WeakMap keyed by message (rejected: a field on the message, which would reach provider payloads and would
  survive queued-input edits through the object spread).
- throughEntryId is the last record's entry, so the digest changes only when records change. That keeps it stable for
  e1b storage checks and the E2 resident fingerprint (rejected: last branch entry, which changes on every compaction).
- Receipts before the base checkpoint are also scanned (deduped), so an input persisted while a summary ran is not lost.

## Open problems / for next nodes
- Held inputs (_holdForRun, _holdPreparedInput: run-owned pause, Stop after acceptance) are handled dispositions. When
  released later they are delivered without a receipt. Decide in e1b/G1 whether to carry it.
- G1: the engine rejects an all-empty textBlocks array and any inputId !== clientInputId. G1 must not send a receipt
  for an empty body or without clientInputId (src/engine/original-input.ts behavior not verified by me).
- Durable-custody restore of a receipt after an engine restart is covered by the schema, not by a test (contract C1).
- No typecheck was run for the engine .d.ts edits (no tsserver in this workspace). The repo typecheck (T1) is still open.
- In the eval kernel only (not in test runs), a disposed prototype session later logged StaleExtensionContextError from
  a builtin extension timer. The test runs reported no unhandled errors.
