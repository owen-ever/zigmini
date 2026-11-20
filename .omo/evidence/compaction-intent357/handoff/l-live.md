# l-live handoff (357 plan todo 7, R-9/R-13: live scenario original357 on candidate 5.1.51-zgw.8)

Status: DONE (both runs executed once and recorded). GPT chatgpt-subscription: FAIL (`assistant_not_normal_stop`,
provider HTTP 429 twice). Claude anthropic-subscription: PASS (both rounds). Totals are within all operator limits.
Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c, HEAD 0f6be287.
Nothing committed, merged, pushed, stashed, reset or cleaned. ~/.zigmini was not touched. ~/.omo/agent/auth.json was only read by
the existing runner (in-memory AuthStorage). No settings, account or paid API change.
Preconditions: p-candidate.md and verify-c.md present; verify-c Verdict PASS; candidate.json read.

## Scenario (test/fixtures/compaction-live-original.ts, new)
- Every scripted human prompt is sent like the gateway does it (src/hub.ts): `message` = body, `clientInputId` = inputId,
  `originalInput` = {version:1, inputId, origin:"human", receiptId:"zgw:message:<n>", textBlocks:[body]}.
- Six model sends per provider: original request with round-1 facts -> compaction 1 -> follow-up 1 -> steering (goal ->
  audit-index, schemaRevision -> 8, pathPolicy not restated, plus a fact-free public tail in the same message) ->
  compaction 2 -> follow-up 2. Follow-ups name the three keys only and never restate a value.
- Deviation from the literal plan list, chosen to fit 6 sends: the separate fact-free turn and long public tail of round 1
  are not their own sends. Instead the isolated runner settings use compaction.keepRecentTokens 1, so the cut keeps only
  the newest reply and the receipted original request is in the summarized (split-turn prefix) part. Round-1 geometry is
  still asserted (facts summarized, none retained). Round 2's fact-free tail rides inside the steering message.
- Oracles per round: re-read session file -> exactly N checkpoints; the newest details.protectedOriginal has ALL receipts
  sent so far, in order, byte-equal (inputId, origin, receiptId if stored, textBlocks); every user entry still carries its
  receipt; a local-summary checkpoint's summary starts with the region (rendered by the candidate's
  renderProtectedOriginal). The final observed provider request of the follow-up (last request carrying the question)
  must contain the exact region once and the region opening marker once (counted over all string leaves of the parsed
  HTTP body). Follow-up answers must be the exact JSON (whole-answer JSON.parse + deep equality).

## Runner changes (default scenario unchanged)
- compaction-live.ts: optional `--scenario default|original357` (absent = default; options carry `scenario` only for
  original357). LiveBudget.charge (cumulative estimated input tokens, admitted before each request) and httpStart (Claude
  SDK internal /messages HTTP, bounded by --max-queries) are no-ops outside original357. Mutation anchors unchanged.
- compaction-live-boundaries.ts: observer counts the region per payload when set, follow-up text is configurable
  (default FOLLOWUP), provider usage tally, max output token diagnostic (original357 only). A refused Claude HTTP request is
  never forwarded and aborts the SDK queries. For original357, the SDK child also gets
  DISABLE_NON_ESSENTIAL_MODEL_CALLS / CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC.
- compaction-live-native.ts: prompt(text, params) forwards clientInputId/originalInput; inspect/entries/render for the
  scenario; for original357 only: keepRecentTokens 1, compaction.enabled false (proactive threshold compaction off; manual
  `compact` still runs), and `vertex-garden` added to disabledProviders (5.1.51 registers this extension provider, which
  tripped registry_provider_boundary in the offline dry run).
- compaction-live-candidate.ts: bindOriginalCandidate: manifest 5.1.51 revision 8 by sha256 c636fa0e...f527, verifyHashes
  patchedSha256 over the candidate, candidate.json (target, revision, 13 patch sha256 vs repo files, file/link counts
  29692/13). candidate.json's builtTree digest uses another algorithm, so only the counts are compared.
- test/runtime/compaction-provider.live.ts: binds and runs by scenario; original357 report adds rounds, receipts,
  sdkMessageHttpAdmitted, estimatedInputTokensTotal, providerInputTokens; a native failure after an exhausted admission
  is reported as `<kind>_budget`.

## Offline test (test/unit/compaction-original-live.test.ts, 8 tests)
Fake provider behind the real LiveBudget and the real LiveObserver: 6 sends happy path (both rounds, 1 and 3 records,
region once); hidden 7th send refused (dispatch_budget, cleanup once); lost record (region_records_not_byte_equal); lost
region in the final request (final_request_region_not_once); interruption (interrupted, no further send, cleanup once);
cumulative input refusal (input_total_budget); Claude HTTP 7th refused and default scenario unchanged; receipt shape and
structural counting.
- `env -i ... bun run heavy test -- bun test test/unit/compaction-original-live.test.ts test/unit/compaction-live.test.ts`:
  exit 0, 32 pass / 0 fail (log .omo/evidence/compaction-intent357/l-live-offline-test.txt).
- `bun run typecheck` (clean env, heavy): exit 0.
- Scratch (not kept, trashed): offline dry run of the real native driver on zgw.8 with a fake provider, no network:
  PASS, 6 sends. It found the two issues fixed above. Root cause of the extra summary request seen before the fix: the
  engine's post-turn threshold check ran an automatic compaction update. I did not identify which input made the
  threshold fire at about 6k tokens (estimate only). Switching proactive compaction off removed it in the dry run and in
  the Claude live run (6 HTTP, 6 sends).

## Live runs (command from the brief, clean env, heavy slot, foreground, perl alarm 420)
| run | status | failure | sends | HTTP | elapsed ms | input est. | input provider |
|---|---|---|---|---|---|---|---|
| live-gpt (gpt-6-luna) | FAIL | assistant_not_normal_stop | 2 | 429, 429 | 4143 | 12546 | n/a (error usage only) |
| live-claude (claude-sonnet-5-5) | PASS | - | 6 | 6 x 200 | 19620 | 57945 | 78407 |
- GPT: the first prompt (original request) got HTTP 429 on the first request and on the SDK retry (2 HTTP starts,
  1 dispatch). The diagnostic category is "other", so the cause is a rate/quota limit at the provider (inferred from the
  status code only). No compaction ran, so the GPT path is not proven. Not rerun, per the operator rule.
- Claude: round 1 stored 1 record (byte-equal, region 1043 bytes, summary starts with region), follow-up 1 exact JSON,
  final request region 1 / marker 1. Round 2 stored 3 records (original, follow-up 1, steering; byte-equal, region 3001
  bytes, revision 3), follow-up 2 exact {"goal":"audit-index","schemaRevision":8,...}, final request region 1 / marker 1.
  5 SDK queries, 6 /messages HTTP, no auxiliary or other HTTP, nativeDisposed and observer closed, temp removed.
- Second run limits came from live-gpt/result.json: remaining 10 sends, 715857 ms, 107454 tokens, so 6/6/360000/60000
  stayed within the remainder.

## Budget (.omo/evidence/compaction-intent357/live-budget.json)
Totals: 8 sends <= 12; 23763 ms <= 720000; estimated input 70491 <= 120000; best available (GPT estimate + Claude
provider) 90953 <= 120000. Finding: Claude's provider-reported input (input + cache read + cache write) of 78407 is above
the 60000 per-run share, while the admission (estimate) of 57945 was within it. The admission counts request body size,
and the provider count includes prompt-cache reads. The total limit was kept.

## Private-pattern check
All 7 changed/new source files, live-budget.json, both result.json files and the offline log: 0 hits for the home
path, the macOS home-folder prefix, the user name and "/var/folders".

## Open items
- GPT original357 is unproven (429). A rerun needs new operator budget.
- Mutation sentinels: the global rule wants >= 20% mutation-watched new tests. No MUTATION_REGIONS/guards for
  compaction-live-original.ts were added (out of this brief's file scope). Flagged for the orchestrator.
- CHANGELOG.md / docs/patch-notes-next.md not touched (out of scope).
- If the input limit is meant to count provider-reported tokens including cache reads, the estimate-based admission
  under-counts Claude by about 35%.
