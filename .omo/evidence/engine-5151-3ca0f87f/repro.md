# Engine 5.1.51 bug 234 reproduction (work 3ca0f87f)

Date: 2026-10-31 KST. Home paths are written as `~`.

## Inputs

- Stock OMO 5.1.51 / senpi 2026.10.27-1, installed with `installStock` into the isolated
  home `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51`.
- Fixture `test/fixtures/engine-5151-pristine.json`: the 68 manifest targets and seven
  unpatched dependencies (`model-scope.js`, `auth-reprobe.js`, `reset-time.js`, `affinity.js`,
  `usage-limit-block.js`, `long-context-retry.js`, pi-ai `auth/pool/select.js`) copied from that
  install.
- Guards: `test/unit/engine-5151-failover.guards.ts`. They evaluate the shipped modules with
  explicit boundaries: an in-memory credential store, an empty subscription-limit snapshot, an
  identity account-context label, and a fake model runtime stream. No real account, provider or
  model request is used.

## Before the fix

Command: the guards with the manifest patch list cut to the first five patches
(`provider-failover` left out), from a scratch root under the isolated home.

```text
FAIL 5151 full pristine replay binds every original and patched target   (expected: hashes are for six patches)
FAIL 5151 one-m credits refusal is a long-context refusal only on a legacy request
PASS 5151 existing phrases and real limits classify exactly as stock
FAIL 5151 legacy one-m refusal retries the same account once and blocks nothing
FAIL 5151 summary request keeps a fresh request id and the caller session affinity
FAIL 5151 summary rate limit with a session writes no shared block and tries one other account
PASS 5151 a sessionless pool request still shares its block
FAIL 5151 all accounts blocked keeps the failure that blocked the last account
```

The two passing guards check behavior that must not change.

## After the fix

Command: `bun test test/unit/engine-5151-failover.test.ts`

```text
8 pass, 0 fail
```

## Mutation watch

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/engine-5151-failover.test.ts`

```text
MUTATION_SEED seed=865829481 sample=5 candidates=12
MUTATION_RESULT seed=865829481 killed=5/5
```

Raw result: `mutation/engine-5151-failover-seed865829481.json`.

## Bug 237: summary model over the standard window (work command 2)

The seventh patch `omo-5.1.51-compaction-long-context.patch` changes `_resolveCompactionModel`.
The guards evaluate the shipped method with a stub host (catalog, availability snapshot, settings)
and a fake subscription lane: `sdkModelId` from the shipped `context-window.js` with long context
available; a request whose id ends in `[1m]` fails with "Usage credits required for 1M context".
Input 437,522 tokens, as in the production `compaction_failed` lines.

Before the fix (manifest cut to the first six patches):

```text
FAIL 5151 full pristine replay binds every original and patched target   (expected: hashes are for seven patches)
FAIL 5151 a summary over the standard window goes to the credit-free 1M main model   (claude-sonnet-4-6 chosen, refused)
FAIL 5151 a native 1M light model also stays within the standard window
FAIL 5151 a summary inside the standard window keeps the light model   (boundary 167,233 tokens)
FAIL 5151 a legacy main model hands a large summary to another credit-free 1M model
PASS 5151 an explicit compaction model still wins over the 1M choice
PASS 5151 other providers keep their summary model choice
(the eight bug 234 guards PASS: the six-patch candidate already has that fix)
```

After the fix: `bun test test/unit/engine-5151-failover.test.ts` 14 pass, 0 fail.

Mutation watch after bug 237:

- Seed 1546763205: 8/9. The survivor was a logical flip in a redundant filter
  (`model.provider === sessionModel.provider && !same(...)`); the loop already checks the provider and a
  repeated candidate is harmless, so the filter was removed (`const longContext = subscription ? available : [];`).
- Seed 1711708026 on the final patch: 9/9, 0 survivors (`mutation/engine-5151-failover-seed1711708026.json`).

Test count: 14 tests in the new file, of which the mutation file samples 9 sentinels each run (more than 20%).
