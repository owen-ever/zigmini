# Summary model order Sonnet 5.5 > Opus 5.5 (work ad0b0974)

- Branch `fix/compaction-model-sonnet55` from origin/dev `c22797c4`. Clean environment (`env -i` with HOME, USER, LOGNAME,
  TMPDIR, PATH). Command: `bun test test/unit/engine-5151-failover.test.ts`.
- Model catalog (CONFIRMED): pristine OMO 5.1.51, pi-ai `getModels("anthropic")` (data file
  `@earendil-works/pi-ai/dist/providers/data/anthropic.json`): `claude-sonnet-5-5` contextWindow 1,000,000, maxTokens
  128,000, not in `LEGACY_LONG_CONTEXT_MODEL_IDS`. `claude-sonnet-5` 1,000,000; `claude-sonnet-4-6` 1,000,000 (legacy,
  credits); `claude-sonnet-4-5` 200,000; `claude-opus-5-5` 1,000,000.

## Before the fix (revision 1 seventh patch, new guards added)

```
(pass) 5151 full pristine replay binds every original and patched target
(pass) 5151 a summary over the standard window goes to the credit-free 1M main model
(fail) 5151 a summary over the standard window goes to the credit-free 1M newest Sonnet
(fail) 5151 a small summary also goes to the newest Sonnet
(fail) 5151 an unusable newest Sonnet hands the summary to the main model before older Sonnets
(fail) 5151 remaining Sonnets follow the main model newest first within their credit-free window
(pass) 5151 a legacy Sonnet never gets its credit-gated 1M window
(pass) 5151 an explicit compaction model wins over the newest Sonnet
(pass) 5151 the Anthropic API provider keeps its summary model choice
(pass) 5151 a summary inside the standard window keeps the light model
(pass) 5151 a legacy main model hands a large summary to another credit-free 1M model
(pass) 5151 an explicit compaction model still wins over the 1M choice
(pass) 5151 other providers keep their summary model choice
(pass) 5151 one-m credits refusal is a long-context refusal only on a legacy request
(pass) 5151 existing phrases and real limits classify exactly as stock
(pass) 5151 legacy one-m refusal retries the same account once and blocks nothing
(pass) 5151 summary request keeps a fresh request id and the caller session affinity
(pass) 5151 summary rate limit with a session writes no shared block and tries one other account
(pass) 5151 a sessionless pool request still shares its block
(pass) 5151 all accounts blocked keeps the failure that blocked the last account
 16 pass
 4 fail
```

## After the fix (revision 2 seventh patch)

```
(pass) 5151 full pristine replay binds every original and patched target
(pass) 5151 a summary over the standard window goes to the credit-free 1M main model
(pass) 5151 a summary over the standard window goes to the credit-free 1M newest Sonnet
(pass) 5151 a small summary also goes to the newest Sonnet
(pass) 5151 an unusable newest Sonnet hands the summary to the main model before older Sonnets
(pass) 5151 remaining Sonnets follow the main model newest first within their credit-free window
(pass) 5151 a legacy Sonnet never gets its credit-gated 1M window
(pass) 5151 an explicit compaction model wins over the newest Sonnet
(pass) 5151 the Anthropic API provider keeps its summary model choice
(pass) 5151 a summary inside the standard window keeps the light model
(pass) 5151 a legacy main model hands a large summary to another credit-free 1M model
(pass) 5151 an explicit compaction model still wins over the 1M choice
(pass) 5151 other providers keep their summary model choice
(pass) 5151 one-m credits refusal is a long-context refusal only on a legacy request
(pass) 5151 existing phrases and real limits classify exactly as stock
(pass) 5151 legacy one-m refusal retries the same account once and blocks nothing
(pass) 5151 summary request keeps a fresh request id and the caller session affinity
(pass) 5151 summary rate limit with a session writes no shared block and tries one other account
(pass) 5151 a sessionless pool request still shares its block
(pass) 5151 all accounts blocked keeps the failure that blocked the last account
 20 pass
 0 fail
```

## Mutation sentinels

All 19 mutants of the six long-context regions were applied once each (scratch in-process check, BEHAVIOR_GUARDS as
sentinels): 19 killed, 0 survivors. Details: `long-context-mutants-exhaustive.json`.

## Candidate build

`5.1.51-zgw.2` built by `check-omo.sh 5.1.51` in lab home `~/Developer/zigmini-omo-check-ad0b0974`. Its
`core/agent-session.js` SHA-256 equals the manifest `patchedSha256`
(`bfc9ea2112edc57044d1867c339251349cb5bdc77a29fee3f94cd94e395efbf9`).
