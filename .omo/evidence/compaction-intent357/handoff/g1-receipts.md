# G1 handoff: gateway original-input receipts + hub compaction_fallback log

Node: g1-receipts. Branch `fix/compaction-intent357-d554746c`, HEAD `1965c4941ae0b4d6d57b98cacba3d85d3cb1c31f` (verified before editing). Nothing committed, stashed or reset.

## Files changed (uncommitted)
- `src/engine/original-input.ts` (new): `OriginalInputV1`, `originalInputProtected(state)` (true only for `originalInputProtectionVersion === 1`), `originalInput({inputId, origin, receiptId, text})` (byte-exact single block, frozen; empty text -> null; throws `original_input_invalid` on a bad shape), `validOriginalInput(value, clientInputId)` (engine contract incl. inputId === clientInputId), `messageReceiptId(seq)` = `zgw:message:<seq>`, `workCommandReceiptId(id)` = `zgw:work-command:<id>`.
- `src/hub.ts`:
  - `ConvRuntime.originalInputProtection`, set beside `rt.clientInputIdentity` from the open_session state (`originalInputProtected(data.state)`), default false.
  - `prompt()` option `originalText` (accepted body of the stored user message `messageSeq`). A receipt (`origin: "human"`) is sent as `params.originalInput` only when: not authored (collaboration/artifact continuations never), `originalText` given, `rt.clientInputIdentity` and `rt.originalInputProtection`. Otherwise no new field.
  - Callers passing `originalText`: `sendText` (`body`, i.e. the trimmed stored text, before references/images/handoff), `sendDocuments` (`plan.body`), definitely-unsent recovery (`data.text`, or `""` for `documentFallback` -> no receipt), `dispatchDecisionMain` (stored decision-inbox record `data.text`; never parsed from ZGW_DECISION_COMMAND), legacy auto-continue only when it re-sends the accepted text (`CONTINUE_PROMPT` recovery notice gets no receipt).
  - Replay: `acceptedInputId(conv, messageSeq)` reuses the `input_id` of an earlier `main.input` (origin user, native identity) for the same message, so clientInputId and receipt inputId stay the same; receiptId is derived from the message seq, so it is identical on every replay.
  - R-12: in `compaction_end` "completed" branch, `event.fallback !== undefined` -> `logCompactionFallback(fallback, event.reason)` writes `console.error("compaction_fallback", JSON.stringify({...compactionFailureLog(kind, fallback, knownModels, sanitizeProviderError), route, skippedRequest}))`. kind = `fallback.kind` if a known COMPACTION_FAILURE_KIND else `provider`; route = `event.reason` if `/^[a-z][a-z_-]{0,31}$/` else `unknown`; skippedRequest boolean or `unknown`. The rotation counter (`compactionFailuresInRow`) is untouched: a fallback is a completed compaction, so it never counts. A genuine success logs nothing.
- `src/work.ts`: `Binding.originalInput` from open_session state; `delegatedOriginal(command, message, protected)` sends `originalInput` (`origin: "delegated"`, inputId = clientInputId = command.id, textBlocks = [exact envelope sent]) only for `start` and `instruct` (decision answers to a work are instruct commands) whose payload has no `watcher` field. Cancels, interrupts and watcher status requests carry none.
- `test/fixtures/compaction-original-input.ts` (new): `captureOriginalInputs({protection, clientInputIdentity, disposition})` RPC capture (records every call, answers open_session/get_state with the chosen capabilities; `prompts()`, `receipts()`, `waitCall()`), for C1 reuse.
- `test/unit/compaction-original-input.guards.ts` (new, 10 guards + MUTATION_REGIONS + `load`), `test/unit/compaction-original-input.test.ts` (new: runs the 10 guards + 3 plain tests).

## Tests added: 13 (10 are mutation sentinels = 77%)
Sentinels (GUARDS, run by unit test and usable by a mutation runner via `load`):
1. typed text with a reference keeps the body apart from the wire (CRLF/inner spaces byte-exact; receipt == stored text; wire has the quote)
2. decision-inbox answer to main sends the stored record text
3. definitely-unsent documents replay their body, not the document wrapper; documentFallback gets no receipt
4. replay of an accepted input keeps its input id and receipt
5. engine without the capability (absent, 2, "1", or no clientInputIdentity) gets no `originalInput` field
6. work start, instruct and a decision answer are delegated originals (textBlocks == exact envelope)
7. watcher status requests and cancels carry no receipt
8. work on an older engine gets no receipt
9. fallback compaction logs one `compaction_fallback` line per fallback (exact field set incl. route/skippedRequest) and no rotation with `freshSessionCompactionFailures: 1`; genuine success logs nothing
10. genuine failure still logs `compaction_failed` and rotates at the limit
Plain: receipt byte-exact/frozen + empty -> null; contract rejects id mismatch/bad shape; only version 1 proves support.

MUTATION_REGIONS cover the changed code in original-input.ts, hub.ts (receipt block, acceptedInputId, decision call site, logCompactionFallback + its call) and work.ts (delegatedOriginal). Note: four one-line regions enumerate 0 mutants (no operator on those lines: the two capability assignments, the `originalInput` spread and the recovery `originalText` line); they are harmless and the rest enumerate 5/6/24/7/11/1/10/1/11. No `test/mutation/compaction-original-input.test.ts` runner was written (file not in my scope; mutation suite not run per rules).

## Commands (worktree root; all via clean env `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy test -- ...`)
1. Before fix (only new module + tests present, hub/work unchanged): `bun test test/unit/compaction-original-input.test.ts` -> exit 1, 6 pass / 7 fail (guards 1,2,3,4,6,7 assertion failures: receipt null / random inputId; guard 9 waited for the missing fallback line until the 20 s test timeout; that wait is now bounded at 5 s). Log: `.omo/evidence/compaction-intent357/g1/before-fix.log`.
2. After fix: same command -> exit 0, 13 pass / 0 fail.
3. VERIFY: `bun test test/unit/compaction-original-input.test.ts test/unit/hub.test.ts test/unit/work.test.ts test/unit/compaction-failure-log.test.ts` -> exit 0, 260 pass / 0 fail. (`test/unit/compaction-notices.test.ts` does not exist; the compaction-notices guards run inside hub.test.ts.) Log: `g1/verify.log`.
4. `bun run typecheck` -> exit 127: `tsc` not found because this worktree has no node_modules. Substitute: `~/Developer/zigmini-gateway/node_modules/.bin/tsc --noEmit -p . --typeRoots ~/Developer/zigmini-gateway/node_modules/@types` -> exit 1 with 12 errors, all in `test/fixtures/qr-decode.ts` and `test/unit/blocked-main-question.test.ts` (missing `jsqr`/`fast-check` packages in the worktree); 0 errors in src/hub.ts, src/work.ts, src/engine/original-input.ts or the new test files. Log: `g1/typecheck.log`.
Also ran (read-only) `enumerateMutants` over MUTATION_REGIONS to confirm every anchor resolves.

## Decisions taken from context
- Receipt text for main/agent = the stored accepted body (sendText trims before storing, so the trimmed body is the original; no further normalization). Image/document-only inputs (empty body) get no receipt.
- Native slash commands still carry the receipt when the capability is present (engine does not commit handled/rejected inputs per the plan's admission order).
- Work exclusion uses `"watcher" in payload` (any watcher-authored command), a superset of `payload.watcher === "status_request"`.
- Fallback is logged only on a `completed` outcome (engine sets `fallback` on an applied fallback, `accepted: true`); a `fallback` on a failed/cancelled event is not logged as fallback.

## Open problems
- The legacy auto-continue replay path (hub `recoverConversation`, re-sending `lastUser.text`) now passes `originalText`, but no guard drives that path (needs a ledger-synced legacy turn); covered by code review only.
- Replay inputId reuse scans `store.eventsAfter(conv, messageSeq)` per receipt-carrying prompt (only when the capability is 1); cheap for fresh sends, linear in later events for old pending recoveries.
- No temp folders left: tests use mkdtemp + rmSync inside the rigs; no processes started besides the test runs.
