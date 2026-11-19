# e1c-gaps handoff (357 stage A gaps: resume admission, reopen predicate, held-input receipts)

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c,
HEAD 876248f7 (checked before editing). Nothing committed, merged, pushed or stashed. ~/.zigmini was only read.

## Files written (only these)
- host/omo-check/patches/omo-5.1.51-compaction-original.patch: regenerated, 2140 lines, sha256
  7dfb405ab21e596ff5e649d321ffea5df9922dc4b6769b7907e7633c2caba472 (stage A input was 81e819df..., e1b's).
  Same method as e1a/e1b: the chain input is stock 5.1.51 + the 11 revision-7 manifest patches (lab.ts patchedTexts); the
  patch is `diff -u -L a/<path> -L b/<path>` of that input against the edited copies, in sorted path order. Before editing I
  regenerated the stage A patch this way and it was byte-equal (cmp). After editing, src/engine/apply-patch.ts on the
  chain input gives byte-equal copies for all 25 files. The diff against stage A changes only hunk line numbers and the gap
  lines; every e1a/e1b MUTATION_REGIONS anchor (13 + 11 + 15) is still present exactly once.
  NEW file in the patch (P must add its hash to the manifest): core/lifecycle-delivery.js.
- test/fixtures/engine/compaction-original/gaps.ts (new), test/unit/engine-compaction-original-gaps.{test,guards}.ts (new).
- Evidence: .omo/evidence/compaction-intent357/e1c/{before-stageA-patch,after-four-files,typecheck}.log, this file.

## Engine changes (paths under @code-yeongyu/senpi/dist)
1. Resume admission (R-11). The restore call is in core/sdk.js (out of scope: E2 owns sdk.js): it runs
   planResumeSlice({entries, projection}) and then session.applyResumeSlice(plan). Fixed in files I own:
   - compaction/resume-slice.js(+d.ts): planResumeSlice records each returned plan's {entries, projection, protection} in a
     WeakMap. New export protectResumeSlicePlan(plan, protect): returns a plan made with protection unchanged; plans an
     unprotected plan again from the same entries and projection with protect(entries, projection) (plan undefined when the
     protected summary no longer fits); throws resume_slice_plan_unknown for a plan it did not make.
   - core/agent-session.js(+d.ts) applyResumeSlice: makes every slice protected through protectResumeSlicePlan. A slice
     that no longer fits throws ModelUsabilityBudgetError (the same outcome as sdk's "no plan"). It stores
     details.protectedOriginal, runs protectedCompactionError before storing, and passes storedProtectedOriginalError as
     appendCompaction's verify, like _executeCompaction.
     _reduceForSwitchTarget and _applyPendingModelSwitch now plan through _planProtectedResumeSlice. The protection budget
     is window minus resolveEffectiveReserveTokens, the same as index.js deterministicCompaction.
   - An untrusted record (conflict/invalid) or a record over budget throws ProtectedOriginalError. At restore this refuses
     to open the session: no unprotected slice is ever applied.
2. Reopen predicate (plan todo 3), in core/session-manager.js(+d.ts), limited to compaction entries:
   - New export inactiveCompactionIds(entries). A compaction is inactive when a senpi_compaction_storage_rejected marker
     names it, or when it carries details.protectedOriginal and protectedCompactionError fails for the path before it.
     That path excludes earlier inactive compactions, so the expected record comes from the separately stored receipts
     plus the newest valid earlier checkpoint. A self-consistent altered or reordered record is therefore refused, not only
     a bad digest. Legacy compactions without protectedOriginal are never inactive (R-6').
   - Computed at file load (_adoptFileEntries, before the tail trim) and at ingest (_loadEntries); reset in
     _resetToNewSession; the in-process storage-check failure adds its id. getBranch (and the branch-cache extension),
     _projectCurrent (buildSessionContext/projection) and buildContextEntries all filter inactive compactions through
     _activePath. Context, compaction preparation and resolveProtectedOriginal therefore all see the newest valid
     checkpoint. _retainLoadedTail does not trim when any compaction is inactive.
   - A torn last JSONL line was already cut by SessionManager.open (terminateFinalSessionLine); the test pins that.
3. Held inputs:
   - agent-session.js: _holdForRun and _holdPreparedInput keep options.originalInput (the captured, frozen receipt) in the
     held-input custody data. HeldInputs already round-trips unknown data keys, so held-inputs.js is unchanged.
   - Delivery carriers: _takeHeldInputs (held-input messages sent with a person's input after a Stop) and
     _startResumeTurnWith (one session-resumed message for a run Resume) record the receipts in a WeakMap
     (_heldOriginalInputs). sendCustomMessage and _deliverCustomMessage carry the entry to their message copies.
   - Commit: the custom_message entry stores originalInputs (plain copies) where the transcript entry is written. That is
     message_end (appendCustomMessageEntry) or, for a lifecycle-ticketed delivery such as the run-Resume message,
     consumeLifecycleDelivery at message_start (lifecycle-delivery.js, via session.heldOriginalInputsOf).
   - task-intent.js resolveProtectedOriginal also reads originalInputs on custom_message entries of type held-input or
     session-resumed (imports from held-inputs.js and stop-resume-directive.js). A malformed list fails closed with
     original_input_invalid, and dedupe/conflict rules are unchanged. Other custom types and a singular originalInput on a
     custom message still never add records (the e1a forged-source guard passes).
   - rpc-input-validation.js: append_session_entry also rejects entry.originalInputs and entry.data.originalInput, so RPC
     cannot forge held custody receipts. The RPC hold_input command passes only inputId/revision/text (checked).

## Tests (9 new; 6 mutation sentinels = 67%)
- GUARDS (sentinels, fast; patched resume-slice, task-intent, session-manager, RPC schema):
  1. An unprotected plan is planned again with the region and record; a protected plan is kept (protect not called); an
     unknown plan throws. 2. A slice whose protected summary no longer fits returns plan undefined (no unprotected apply).
  3. inactiveCompactionIds: altered, reordered, summarized-record-dropped, digest-corrupt and region-only damage plus a
     storage marker are inactive; a kept-entry record missing is still valid (the write rule); a legacy checkpoint is never
     inactive; a later valid checkpoint stays active; one built on a reordered base is inactive too.
  4. SessionManager.open on variant files (intact, altered, reordered, digest, marker, torn last line): the active
     checkpoint and the context summary are the newest valid ones; the bad one is not on the branch; resolve gives the
     original receipts.
  5. Held deliveries become records in order (session-resumed with two receipts, held-input, a redelivery deduped);
     memory/singular receipts are ignored; malformed lists fail closed; a changed text is a conflict.
  6. The RPC refusals table; appendCustomMessageEntry stores unfrozen plain copies, and no key without receipts.
- BEHAVIOR_GUARDS (real AgentSession, builtin compaction, scripted local provider, bounded waits, no sleeps):
  "restore admission applies a protected resume slice": reopen with a 32k window; one resume-slice.v1 whose record
  equals the receipts (9900-byte block); the region appears once; the context sends it; a reopen keeps it.
  "reopen never activates a corrupt or rejected checkpoint and the next compaction works": altered, reordered, digest,
  storage-marker and torn variants of a real file; after reopen a new compaction is accepted and its record is all
  receipts (original text); a reopen activates it.
  "held inputs keep their receipt through release": run Resume and person-input-after-Stop; the receipt is on exactly one
  custom_message entry, never on a user entry; the record is in order; a compaction protects it; reopen keeps it.
- MUTATION_REGIONS: 12 regions over added (+) lines only (resume-slice, session-manager predicate/_activePath/
  appendCustomMessageEntry, task-intent entryReceipts, RPC check), 38 mutants (enumerateMutants; 2 zero-mutant regions
  removed). agent-session.js and lifecycle-delivery.js lines are covered by BEHAVIOR_GUARDS only, so they are not listed.
  Suggested spec for P: module this guards file, guards ["GUARDS"], copy ["src/engine/apply-patch.ts", MANIFEST,
  "host/omo-check/patches"]. I did not run mutation.

## Commands and results (from the worktree root)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' <s> bun run heavy test -- <cmd>`
1. `bun test test/unit/engine-compaction-original.test.ts test/unit/engine-compaction-original-summary.test.ts
   test/unit/engine-compaction-original-fallback.test.ts test/unit/engine-compaction-original-gaps.test.ts`:
   exit 0, 37 pass / 0 fail (e1c/after-four-files.log, final code).
2. `bun run typecheck`: exit 0 (e1c/typecheck.log, final code). An earlier run had 4 errors in my new files
   (findLast is ES2023, two casts), which I fixed; the e1b-reported state.ts errors are gone.
3. Before the fix: `bun <lab>/scripts/baseline-run.ts <worktree> <root>`. The root is a temp copy of
   host/omo-check/patches holding the stage A patch (sha256 81e819df...). The scratch runner (not committed) calls the
   final guards' load() and loadGapEngine() with that root. Exit 1, 0 pass / 9 fail (e1c/before-stageA-patch.log): helpers
   missing; reopen activates the altered checkpoint; held receipts are absent from the delivery entries and RPC accepts
   them; the restore slice has no protectedOriginal; the run-Resume delivery has no receipt.
Private-pattern check (home path, user name, macOS temp folder path) of every file I wrote: 0 hits. My lab folder went to
the trash with /usr/bin/trash; tests remove their own temp folders; no lab folder of mine is left in the engine cache.

## Decisions (alternative rejected)
- Resume admission is fixed by re-planning in applyResumeSlice from the plan's own recorded inputs. Rejected: making
  planResumeSlice protect by default (it breaks e1b's "plain slice has no region" guard and its other callers) and
  wrapping the finished plan's summary (the cut was measured without the region, and the region would be doubled).
- Reopen predicate = the write-time check (protectedCompactionError) over the valid prefix path, applied as a branch/
  context filter. Rejected: digest-only checking (a resealed record passes it), moving the leaf or rewriting the file
  (crash-recovery scope), and changing resolveProtectedOriginal to skip corrupt bases (e1a contract: corrupt base fails).
- Held receipts live on the delivery custom_message entry (originalInputs, session-written only). Rejected: details (an
  extension-controlled field, a forgery channel) and turning held deliveries into user messages (upstream delivery change).

## Open problems / for next nodes
- P: add core/lifecycle-delivery.js to the manifest file list and hashes (with e1b's 10). The new guards file is
  mutation-ready, but the mutation suite was not run.
- E2 (parallel, same worktree) added omo-5.1.51-compaction-original-payload.patch and changed lab.ts; its default
  (patches=[PATCH]) behaves as before and my files do not overlap its files. If E2 changes sdk.js to pass protection at
  restore, applyResumeSlice keeps that plan as it is.
- A redelivered held input (for example after a newer Stop aborted the first delivery turn) can leave its receipt on two
  delivery entries; resolve dedupes it to one record. A ticketed delivery replayed from durable custody after a restart
  carries no receipt (the held-input custody entry keeps it, so a redelivery from custody does). Not tested.
- A session whose file has any inactive compaction stays fully resident (no tail trim); this is memory only.
- At restore, a conflicting or over-budget protected record refuses to open an over-window session (fail closed by
  design; no partial context).
