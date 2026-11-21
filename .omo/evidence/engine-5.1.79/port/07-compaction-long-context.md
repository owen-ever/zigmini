# Patch 7: compaction-long-context (5.1.51 to 5.1.79)

Purpose of the patch: when the session uses the anthropic-subscription provider, pick the compaction summary model by input size. The newest Sonnet comes first, then the session model, then the other Sonnets (newest first), then any other available model. Each model counts only with the window it opens without usage credits (200k for legacy long-context models, the full window for native 1M models). A candidate with a recorded summary block yields to the next one. Also, a quota or account block while summarizing moves the run once to the next model the resolver offers.

## Conflict blocks (1)

### agent-session.js, import block
- Upstream (5.1.79) added an import of isSignInAgainError from anthropic-subscription/sign-in-again.js right after the ANTHROPIC_SUBSCRIPTION_PROVIDER_ID import.
- The gateway patch adds an import of CLAUDE_CODE_DEFAULT_CONTEXT_WINDOW and LEGACY_LONG_CONTEXT_MODEL_IDS from anthropic-subscription/context-window.js at the same spot.
- Resolution: keep both lines, upstream line first.
- Why: the two imports are independent. Both modules exist in 5.1.79, and context-window.js still exports both names (200_000 and the legacy model set).

## Meaning checks on clean merges

- agent-session.js, _resolveCompactionModel: the clean-merged body still defines chat, available, usable, fits, family, preferred, admit and summaryUnavailable (imported from compaction/speculative.js, still exported in 5.1.79). ANTHROPIC_SUBSCRIPTION_PROVIDER_ID is still imported. The new "fits(model, window)" signature is used only inside this function. No change needed.
- speculative.js, runExtensionCompaction wrapper: selectSummaryModel still exists with the same return shape, the failure kinds "quota" and "account_blocked" are still produced (summary failure classification), and the original body is kept as runExtensionCompactionOnce. No change needed.

## Absorbed hunks
None. Upstream context-window.js has a helper that caps legacy models to 200k, but nothing in 5.1.79 selects the compaction summary model by window, order or block, so every gateway hunk stays.

## Moved code
None. Both files and the functions are still in the same place.
