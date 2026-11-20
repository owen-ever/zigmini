# e3-cleanup handoff (357: two leftovers from e2-payload "Open problems")

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c,
HEAD 84b1afbc (checked before editing). Nothing committed, merged, pushed, stashed, reset or cleaned. ~/.zigmini was not used.

## Files written by this node
- host/omo-check/patches/omo-5.1.51-compaction-original-payload.patch: one new file section for
  compaction/rejected-recovery.js (2 hunks, +22 patch lines). Now 418 lines, sha256
  243f3fc9df48cdb8e176d189357cf325df3ee9f8e33e2b0ca74a4cb64611d87a. Nothing else in the patch changed.
- test/unit/engine-compaction-original-payload.guards.ts: 1 new GUARD (mutation sentinel) + 1 new MUTATION_REGIONS entry.
- test/unit/engine-compaction-original-fallback.guards.ts: 1 new BEHAVIOR_GUARD.
- .omo/evidence/compaction-intent357/e3-cleanup/*.log (sanitized: home as ~, temp as $TMPDIR) and this file.
- Not changed: host/omo-check/patches/omo-5.1.51-compaction-original.patch (still sha256 7dfb405a...a472), manifest, src/**,
  the .test.ts runners (they iterate GUARDS / BEHAVIOR_GUARDS, so no new names had to be listed), CHANGELOG.md, docs/**.

## NOT mine: a parallel edit seen in the worktree
- test/fixtures/engine/compaction-original/claude.ts is modified in the working tree (mtime 2026-11-20 01:20 KST, while this node
  ran; git status was clean at my start). The diff renames the local `sessionId` to `session_id` in the fake SDK query
  (behavior neutral). I did not touch it. All runs below include it. The orchestrator later confirmed it made this edit
  (three lines changed to shorthand properties for the repo security scan rule credential-assignment).

## Item 1: remote checkpoint budget (fixed)
- Defect (confirmed by reproduction): wouldCompactionOverflow in rejected-recovery.js built the remote budget input as
  protectedRemoteInput(remote.replacementInput, remote.intentProtection). A 357 checkpoint has no intentProtection, so the
  separate region item that replay adds (remoteCheckpointInput) was not counted.
- Fix: the budget now uses `remoteCheckpointInput(remote, compactionResult.details.protectedOriginal)`. Reason for reading
  details.protectedOriginal directly: getOpenAiRemoteCompactionDetails drops unknown keys, the same reason
  convertBranchEntries reads entry.details.protectedOriginal. A checkpoint without a record keeps the legacy
  protectedRemoteInput(intentProtection) path inside remoteCheckpointInput. The unused protectedRemoteInput import was removed.
- Regeneration: the input text is stock 5.1.51 + the revision-7 chain + omo-5.1.51-compaction-original.patch + the old payload
  patch, read through lab.ts patchedTexts([PATCH, PAYLOAD_PATCH]) (rejected-recovery.js is changed by neither 357 patch,
  so this is the chain text). The section is `diff -u` of that text against an edited copy, with a/ b/ dist headers,
  inserted before the core/sdk.js section. Every hunk header was recomputed from its lines and matched.
- Guard "the overflow budget of a remote checkpoint counts its protected region item, and a legacy checkpoint keeps its own
  input": real runOpenAiRemoteCompaction to a local receiver, then the real wouldCompactionOverflow. The region item adds
  about 1070 tokens. The guard checks the exact budget edge (no overflow at budget = full estimate, overflow at full - 1).
  Then it removes protectedOriginal and checks the same edge at the opaque-only estimate.
  - Before (old patch): FAIL at `the region item tokens count` (false !== true) (e3-cleanup/before-payload-budget.log).
  - After: PASS (e3-cleanup/after-unit.log).
- MUTATION_REGIONS: added `+        ...remoteCheckpointInput(remote, compactionResult.details.protectedOriginal),` (1 line).
  It resolves once, but the mutator gives it 0 candidates (no ===, &&/||, !, true/false, literal or `return null` on the line).
  The existing region `+    if (protectedOriginal === undefined)` (remoteCheckpointInput) is the one whose mutant the new guard's
  legacy half kills. Payload regions are now 12 (28 candidates).

## Item 2: legacy taskIntent in the fallback (already fixed; no patch change)
- Finding (confirmed from the patch text and the patched chain): in the current omo-5.1.51-compaction-original.patch,
  recoverRequiredCompaction (index.js) passes only summary, protectedOriginal, summaryFailure and skippedRequest to
  createRequiredCompactionFallback. It has no `taskIntent:` key, and index.js no longer imports resolveInheritedTaskIntent
  (the patch removes that import). The same holds in the 876248f7 copy of the patch. So e2's note refers to the pre-patch
  chain line that this patch already replaces. createRequiredCompactionFallback is the only caller site and still has its
  original `metadata.taskIntent` handling as unchanged context lines. No caller reaches it, and the summary is always given, so
  the "Task intent:" fixed text is never built. I did not remove those context lines (not needed; a smaller diff).
- Guard (BEHAVIOR_GUARDS) "a legacy model-written task intent stays only inside the previous checkpoint text of a fallback":
  real AgentSession + builtin compaction. A legacy summary.v1 checkpoint with details.taskIntent and a <task-intent> block is
  appended, then an empty summary answer triggers the protected fallback. Checks: the record has no taskIntent key; the summary
  has no "Task intent:" heading; the legacy text appears once, after the protected region, inside the previous checkpoint text,
  and never inside the region (operator decision B).
  - Before: a scratch root (temp copy of host/omo-check/patches) restored the legacy state: the
    `taskIntent: resolveInheritedTaskIntent(snapshot.branchEntries ?? []),` line plus its import in the original patch. Result: FAIL at
    `the fallback record carries no model-written intent` (e3-cleanup/before-fallback-legacy-line.log). On the real patches
    it passes before and after (e3-cleanup/before-guards.log, after-unit.log), which is expected because the code was already correct.
- MUTATION_REGIONS: none added for item 2. The patch has no new lines here, and context lines are not mutation targets.
- All existing MUTATION_REGIONS anchors in the six engine-compaction-original*.guards.ts files resolve on exactly one line
  (0 bad). Candidates: original 84, summary 13, fallback 34, gaps 38, payload 28, claude 15 (e3-cleanup/anchors.log).

## Tests: 2 new, 1 mutation sentinel (50%). Mutation run not done (not requested; no wired mutation test exists yet).

## Commands (worktree root, clean env, heavy slot, foreground)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' <s> bun run heavy test -- <cmd>`
1. Before: `bun test test/unit/engine-compaction-original-payload.test.ts test/unit/engine-compaction-original-fallback.test.ts`.
   Exit 1, 18 pass / 1 fail. The fail was my first threshold (9900/4), a wrong fixture expectation, not the defect. I corrected it to
   `>= 1000` (before-guards.log).
2. Before: `bun test test/unit/engine-compaction-original-payload.test.ts -t "overflow budget of a remote checkpoint"`: exit 1,
   the real defect (before-payload-budget.log).
3. Before, legacy root: a scratch bun test of the item 2 guard with root = scratch patches copy. Exit 1 (before-fallback-legacy-line.log).
4. After: `bun test` over all 6 test/unit/engine-compaction-original*.test.ts files: exit 0, 51 pass / 0 fail (after-unit.log).
5. After: `bun run typecheck` (tsc --noEmit): exit 0 (typecheck.log).
- Known noise, not caused by this node: the payload BEHAVIOR run prints "Unable to write compaction log ... ENOENT". This is the
  e2 harness's log writer flushing after its temp home was removed. It was already in the before-run and fails no test.
- Private-pattern check (home absolute path, user name, macOS temp path) of every file I wrote: 0 hits.
- Cleanup: my scratch folder ($TMPDIR/e3-scratch.*, which held the dumps, scratch runners and legacy root) and the raw logs
  were moved to the trash with /usr/bin/trash. 0 e1a-guard-* lab folders are left in the contract engine cache.
- No model, network, paid API or production service was used.

## For next nodes
- P (manifest): rejected-recovery.js is NEW to the payload patch's file list, so it needs its hash. Its dist path is
  core/extensions/builtin/compaction/rejected-recovery.js.
- Optional follow-up (not done, out of the minimal fix): remove the dead `metadata.taskIntent` branch from
  createRequiredCompactionFallback (deterministic-fallback.js) when the patches are consolidated.
