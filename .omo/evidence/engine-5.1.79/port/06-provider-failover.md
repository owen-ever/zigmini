# provider-failover (patch 6): port from OMO 5.1.51 to 5.1.79

Files: anthropic-subscription/errors.js, anthropic-subscription/failover.js, compaction/speculative-summary.js.

## Result
- errors.js: kept (clean merge, meaning checked).
- failover.js: hunk absorbed by upstream; the gateway hunk is dropped. The file is unchanged from 5.1.79.
- speculative-summary.js: kept (one conflict resolved, second hunk clean).

## Conflict blocks

### failover.js, catch block around the account selection (select())
- Upstream (5.1.79) changed: the catch now handles only AllAccountsBlockedError, stores it as poolState, and after the finally block throws ClassifiedSdkError(classification, error, visibleDeltaEmitted, poolState). Other errors are rethrown unchanged.
- Gateway patch does: in the catch, when the selection error has no original, set selectError.original = the classified failure, then rethrow. Purpose: the caller must see the provider's own failure reason, not only "all accounts blocked".
- Resolution: take the upstream block, drop the gateway block (absorbed).
- Why: ClassifiedSdkError keeps the raw provider error as .original (and the pool state as cause and as .poolState), so the caller sees the provider's reason. This is the same behavior the patch added. Evidence: failover.js ClassifiedSdkError constructor sets this.original = original; the throw after finally passes the provider error and poolState. The upstream code does not mutate the error thrown by select(), so no other consumer depends on the old mutation inside 5.1.79.

### speculative-summary.js, import line 1
- Upstream changed: the import from pi-ai now also brings dropFailedAssistantTurns.
- Gateway patch does: also imports uuidv7 (used to give each summary request a fresh sessionId).
- Resolution: one import that has dropFailedAssistantTurns, sanitizeAnthropicToolPairs (aliased) and uuidv7.
- Why: both are needed. uuidv7 is still exported by pi-ai in 5.1.79 (index.d.ts line 70).

## Clean hunks, meaning check
- errors.js: the new regex /\busage credits required for 1m context\b/ classifies "Usage credits required for 1M context" as long_context_unavailable. In 5.1.79 classifyErrorKind still has the same early long-context test (now with an extra askedLegacyLongContext parameter, which does not affect this branch), and the kind long_context_unavailable still exists. Upstream added no rule for the 1M wording (the only other credits rules are "requires usage credits" and similar, later in the function), so the gateway rule is still needed and still runs before them.
- speculative-summary.js, generateSummaryMessage: the fresh sessionId: uuidv7() and affinitySessionId (from context.sessionManager.getSessionId) are passed in the stream options. In 5.1.79 anthropic-subscription stream.js still reads options.affinitySessionId ?? options.sessionId as the affinity key, and session-stream.js does the same, so account affinity and failover blocks stay bound to the caller's session. The surrounding options (streamKind auxiliary, affinityKey, env) are new or unchanged upstream and do not conflict.

## Absorbed hunks
- failover.js: the .original assignment in the select() catch (see above).

## Moved code
- None.

## Meaning fixes beyond text merging
- None needed.
