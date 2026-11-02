# Revision 3: a blocked summary model hands over to the next candidate (work ad0b0974, command 2)

- Branch `fix/compaction-model-sonnet55-fallback` from origin/dev `d42caa4e`. Clean environment. Command:
  `bun test test/unit/engine-5151-failover.test.ts`.
- Before: revision 2 seventh patch with the new guards. After: revision 3.

## Before (revision 2)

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
error: Compaction summary provider unavailable
(fail) 5151 a blocked newest Sonnet hands the summary to the main model
(pass) 5151 every blocked candidate fails with the first candidate's block
(pass) 5151 a blocked explicit compaction model still fails without a fallback
AssertionError: quota
(fail) 5151 a summary request blocked at runtime moves once to the next candidate
AssertionError: Expected values to be strictly deep-equal:
(fail) 5151 runtime blocks on every candidate try each once and keep the first cause
AssertionError: Expected values to be strictly deep-equal:
(fail) 5151 an explicit model or another failure is not retried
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
(fail) 5151 a blocked newest Sonnet hands the summary to the main model
(fail) 5151 a summary request blocked at runtime moves once to the next candidate
(fail) 5151 runtime blocks on every candidate try each once and keep the first cause
(fail) 5151 an explicit model or another failure is not retried
 22 pass
 4 fail
```

## After (revision 3)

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
(pass) 5151 a blocked newest Sonnet hands the summary to the main model
(pass) 5151 every blocked candidate fails with the first candidate's block
(pass) 5151 a blocked explicit compaction model still fails without a fallback
(pass) 5151 a summary request blocked at runtime moves once to the next candidate
(pass) 5151 runtime blocks on every candidate try each once and keep the first cause
(pass) 5151 an explicit model or another failure is not retried
(pass) 5151 a model offered again after its block is not requested twice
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
 27 pass
 0 fail
```

The "a model offered again after its block is not requested twice" guard was added after the before run; on revision 2 it
fails the same way as the other runtime guards (the revision 2 `runExtensionCompaction` has no retry wrapper).

## Mutation sentinels

All 33 mutants of the 14 long-context regions applied once each (scratch in-process check): 33 killed,
0 survivors. Details: `rev3-long-context-mutants-exhaustive.json`.
