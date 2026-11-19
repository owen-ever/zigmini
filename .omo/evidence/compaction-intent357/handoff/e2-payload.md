# e2-payload handoff (357 works 4 and 5: protected region in the final provider input; generic JSON / native OpenAI / Claude SDK)

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c,
HEAD 876248f7cf53a7ccfe74ceb1271006c2cfaef62d. Nothing committed, merged, pushed or stashed. ~/.zigmini was only read.

## Files written (only these)
- host/omo-check/patches/omo-5.1.51-compaction-original-payload.patch (396 lines, sha256
  c5eb3a47807fa2c810d6c6cdbb16a2ea574e339384e3d993bfb5791aefe27a26). Input: stock 5.1.51 + the 11 revision-7 patches +
  omo-5.1.51-compaction-original.patch. It was generated as the diff of that chain to edited copies and applied back byte-equal.
  It is still valid on the current stage A patch (sha256 7dfb405a...a472, which e1c edited after e1b's 81e819df...); all runs below used that.
- test/fixtures/engine/compaction-original/lab.ts: `PAYLOAD_PATCH`. `patchedTexts`/`loadLab` take `patches` (default [PATCH]), stop the chain
  before the first of them, apply them in order and read every patch file at each load. Default behavior is unchanged.
- test/fixtures/engine/compaction-original/{payload,claude}.ts (new); test/unit/engine-compaction-original-{payload,claude}.{test,guards}.ts (new)
- .omo/evidence/compaction-intent357/e2-payload/{after-unit,typecheck,before-chain-baseline,before-behavior,after-behavior}.log, this file.

## Engine files changed by the patch (dist paths)
Already in the manifest list: core/sdk.js, compaction/openai-remote.js, compaction/openai-remote-convert.js, anthropic-subscription/stream.js.
NEW to the manifest list (P must add hashes): compaction/openai-remote-convert.d.ts, anthropic-subscription/session-stream.js,
anthropic-subscription/session-stream.d.ts. openai-remote-responses-v2.js is NOT changed: v2 returns only the opaque item, and the
region is added for every transport in runOpenAiRemoteCompaction and at replay.

## Contract as implemented
- Check helpers (openai-remote-convert.js): `PROTECTED_ORIGINAL_MESSAGE_START` = COMPACTION_SUMMARY_PREFIX + "<protected-original".
  `protectedOriginalExpectation(branch)` returns frozen {revision, digest, region} from the LATEST compaction's details.protectedOriginal.
  Its value is renderProtectedOriginal: "" when no record or an empty record is stored, and it throws protected_original_invalid when the
  record is corrupt. `assertProtectedOriginalPayload(payload, expectation, delta)`: the structural location is a text that STARTS with
  the summary prefix + the region opening line. Only direct texts of role:"user" objects count: string content, content/parts blocks
  of type text, input_text or none (Bedrock). Assistant/model echoes, tool_result/function_call_output and image/output_text blocks never count.
  Expected count: 1 (byte-equal to the expectation) when the expectation has a region and delta is false, else 0. The error is
  `protected_original_payload_mismatch: N regions, expected M (revision R)` or `... region differs ...`. It carries no text.
- Generic (sdk.js streamFn): the expectation is captured once per dispatch from sessionManager.getBranch() and passed to the provider
  as `options.protectedOriginal`. options.onPayload is wrapped so that the check runs AFTER every extension hook (the native rewrite
  included), outside the runner, which swallows hook errors. A failure rejects onPayload, so pi-ai ends the turn with an error before
  any HTTP send. Skipped: api claude-sdk-oauth (its hook sees SDK options; the lane checks its blocks) and cursor-agent (binary run request).
- Native (openai-remote.js / -convert.js): `collectIntentProtection`/`resolveInheritedTaskIntent` are no longer used on the remote route.
  runOpenAiRemoteCompaction resolves `protectedOriginalFor(branch, window - reserve)`. A ProtectedOriginalError gives status ineligible
  and sends no request. An accepted checkpoint stores summary = protectedSummary(region + escaped native text) and details.protectedOriginal.
  Retained items that are code-owned summary copies (text starts with COMPACTION_SUMMARY_PREFIX) are dropped; user text is kept.
  details.intentProtection is no longer written, and the request input gets no appended source-user-text item.
  `remoteCheckpointInput(details, protectedOriginal)` = stored items + one separate user item (PREFIX + region + SUFFIX) after
  the opaque items; checkpoints from before 357 keep protectedRemoteInput(intentProtection). It is used by the replay rewrite and
  convertBranchEntries. latestRemoteCompaction reads entry.details.protectedOriginal (the schema parser drops unknown keys).
- Claude (stream.js / session-stream.js): `protectedPromptBlocks(blocks, expectation, delta)` (exported). One-shot: the query is wrapped;
  each attempt builds the final blocks (after dedupeUltraworkBlocks, for its lane's cache TTL), checks them and only then calls the SDK
  query, so a failed check starts no SDK query. Resident: a cold seed is built and checked BEFORE any registry entry or query is created.
  The final blocks are checked again right before createSessionTurnAttempt (seed: once; delta: zero). Delivered digest: a WeakMap keyed by the
  resident entry holds {digest, sdkSessionId}. It is recorded only when the attempt's own success bookkeeping ran
  (sentHashesForEntry changed, that is, recordSyncedStream). A delta/reattach/fork continues only when the recorded digest
  (same sdkSessionId) equals the expectation's digest ("" counts as none); otherwise the decision becomes flatten (reason tainted_compaction),
  so a revision change cold-seeds the full region. After a restart the lineage cannot be proven, so a region checkpoint cold-seeds once.

## Tests (12 new; 9 mutation sentinels = 75%)
- payload GUARDS (6, sentinels): structural locator table (completions, Anthropic, Responses, Bedrock, Gemini; echoes and tool output not
  counted); empty/legacy record expects 0 and delta expects 0; once and byte for byte (duplicate, cut, revision, digest, middle byte, drop);
  corrupt record throws and a swapped summary region fails; remote checkpoint via the real runOpenAiRemoteCompaction to a local
  /responses/compact receiver, then the real markOpenAiRemoteReplayBoundary + convertResponsesMessages + rewrite (opaque item byte-equal,
  region item right after it, exactly one region, 9900-byte blocks decoded); untrusted record sends 0 compact requests.
- payload BEHAVIOR_GUARDS (3, real AgentSession + builtin compaction + real pi-ai adapters to a local HTTP receiver):
  "final native and JSON requests preserve exact originals" (openai-completions summary.v1 and openai-responses remote checkpoint);
  "late transformation loss blocks every send" (a last-registered hook changes the revision, digest or a middle byte, drops or duplicates the region,
  or edits in place and throws: 0 turn requests each time, an error with the mismatch code, session file kept as a prefix; a clean
  request is sent afterwards; native drop also 0); the dispatch passes its frozen expectation and leaves Claude SDK options and Cursor run requests unchecked.
- claude GUARDS (3, sentinels; real adapter, prompt builder, dedupe, continuity, registry and pump; fake SDK query):
  "new revision cold seeds originals and stable revision preserves continuity"; "final SDK block loss or stale lineage prevents dispatch"
  (0 SDK starts and 0 prompts; the lineage still takes the next delta); protectedPromptBlocks table.
- MUTATION_REGIONS: payload 11 regions (28 candidates), claude 7 regions (15 candidates), added (+) lines only; all anchors resolve
  (enumerateMutants). Suggested spec for P: module = each guards file, guards ["GUARDS"] (payload may add "BEHAVIOR_GUARDS", ~0.5 s),
  copy ["src/engine/apply-patch.ts", MANIFEST, "host/omo-check/patches"]. Statement deletion does not apply to "+" lines, so the plan's
  "delete the last assert call" mutant is not generated; the guard that would kill it is "late transformation loss blocks every send".
  I did not run mutation.

## Commands and results (from the worktree root; clean env through the heavy slot)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' <s> bun run heavy test -- <cmd>`
1. `bun test test/unit/engine-compaction-original.test.ts test/unit/engine-compaction-original-fallback.test.ts
   test/unit/engine-compaction-original-payload.test.ts test/unit/engine-compaction-original-summary.test.ts
   test/unit/engine-compaction-original-claude.test.ts test/unit/engine-compaction-original-gaps.test.ts`: exit 0, 49 pass / 0 fail
   (final code; e2-payload/after-unit.log).
2. `bun run typecheck` (tsc --noEmit, whole repo): exit 0 (final code; e2-payload/typecheck.log).
3. Before the fix: a scratch runner (not committed) ran the same 12 guards with load(src, root). root was a temp copy of host/omo-check/patches
   whose payload patch is an identity replace block, which leaves the stage A chain without this patch. Exit 1, 0 pass / 12 fail. 8 fail on missing helpers;
   the real defects: a late hook's changed region WAS sent (3 !== 2); the remote checkpoint summary has no region; the remote route sent a
   compact request for a conflicting record (e2-payload/before-chain-baseline.log). Scratch behavior probes on the same root
   (e2-payload/before-behavior.log): a Claude prompt that lost the region reached the SDK (promptsDelivered 1, regions 0). After a
   remote checkpoint, details.protectedOriginal was absent and the next native request carried 0 regions, so the receipted 9900-byte input was lost.
   The same probes on the fixed chain gave 0 prompts (one-shot and resident) and 1 region (e2-payload/after-behavior.log).
Private-pattern check (home path, user name, macOS temp path) of every file written: 0 hits. Temp: my scratch folder and one leftover
fixture folder were moved to the trash with /usr/bin/trash; tests remove their own temp folders and lab folders (0 left in the engine cache).
No model, network or production service was used.

## Decisions (alternative rejected)
- Check outside the hooks, in the dispatch's onPayload wrapper. Rejected: a builtin hook as the checker, because the runner catches hook errors and
  later hooks could still change the payload.
- Structural location = role:"user" text starting with the summary prefix + region open line. Rejected: counting all strings (assistant echoes
  and tool output would count) and counting by text match anywhere.
- Shared helpers live in openai-remote-convert.js (in my file list). Rejected: task-intent.js, because it is outside this node's list and e1c
  edits the same file in parallel. Request for P/stage A: move the four helpers to task-intent.js when the patches are consolidated.
- Delivered digest bound to the resident entry and its sdkSessionId, recorded on turn success only. Rejected: folding the digest into
  configFingerprint, because the entry stores the fingerprint at creation, before the turn succeeds.

## Open problems / for next nodes
- rejected-recovery.js (not in my list) still estimates a remote checkpoint's budget with protectedRemoteInput(replacementInput, intentProtection);
  for new checkpoints this omits the region item tokens. Request: use remoteCheckpointInput(details, protectedOriginal) there.
- Cursor (cursor-agent) requests are not checked (binary protobuf run request); OpenAI WebSocket turn deltas are checked as the full payload
  before the transport sends a delta. Claude HTTP /messages bodies are C1/L scope (observer), not proven here.
- A kept user message whose text itself starts with the exact summary prefix + "<protected-original" would count as a second region
  and block sends (fail closed). This needs a pasted code-owned summary; it was not observed.
- In the AgentSession native harness the replay rewrite itself fell back with `unproven-remote-replay-boundary` (an upstream boundary check,
  not changed here); the text path then carried the region once. The rewrite is proven by the module-level guard on the real functions.
- index.js (stage A) line `taskIntent: resolveInheritedTaskIntent(...)` in recoverRequiredCompaction metadata is outside my list.
