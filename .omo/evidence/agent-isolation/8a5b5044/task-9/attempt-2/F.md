# Task 9 attempt 2: fail-first and failure handling

See `runs.md` and `logs/` for the initial attempts, including fixture mistakes. Fixture failures are not counted as product reproductions.

## Confirmed red/green pairs

1. On the original task-9 patch, a governed runtime sent to Sonar and returned stop instead of an authority error. The corrected guard passes with zero sends. SDK scoping and the prepared target, rather than the foreground model, are now authoritative.
2. The exact real-process one-argument auxiliary call on the original patch returned `{stopReason:"stop",error:null}`. The fixed candidate refused it before the transport, with no fallback or retry.
3. Original Claude SDK name tools passed the final check. The new guards refuse WebSearch without web_search, WebFetch without webfetch, unknown SDK native names and preset native tool lists. Granted tools and ungoverned sessions remain allowed.
4. The real registered extension-chain late Claude hook failed on the original patch and passed on the fixed candidate: 0 governed sends, 1 main send, 1 work send.
5. The old gateway accepted blocked model saves and opened the stored blocked agent. New API/startup guards refuse both and prove the stored source is unchanged.
6. An attempt-2 runtime-reuse guard found that wrapping a previously scoped runtime could retain the earlier session's authority. This was reproduced before correction. The scope now unwraps its own runtime views before binding the next owner; the same managed-then-main test passes.

## Existing failure paths retained

The registered plan QA passed the throwing-hook, forced-native-tool, revoke-before-send, empty-tools, model-switch, image-write-refusal and revoke-before-image-publication cases. All refused transport/publication counters remained zero. Authority errors retain the turn-retry suppression prefix.

## Mutation

First run: engine seed 496051885 killed 12/12; lane seed 95590075 killed 7/10. Three surviving mutants exposed missing unset/inherited-model coverage, not equivalent code. The test now creates and starts an agent with no dedicated model.

Fresh final run: engine seed 365853386 killed 12/12; lane seed 704434390 killed 10/10. Survivors 0. No EQUIVALENT exclusions.

Both escaped call sites are mandatory real-code mutants on every run: remove SDK runtime scoping, and substitute the runner's foreground model for its actual target. Both were killed. The remaining mutations are a bounded seeded sample.

Cumulative task-9 test cases: 23 (attempt 1's 13 plus 10 added in attempt 2). Mutation sentinels: 13 (9 engine guards plus 4 gateway guards), exceeding 20%. Mutation receipts retain the failed and successful runs.
