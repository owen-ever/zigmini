# CLI setup repair (command 23, seed 4081065684)

Scope: `test/unit/cli-setup.guards.ts` only. Source HEAD 1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299, branch feat/gateway-provider-compaction. No product source, expected value, exclusion, sample count or engine change. No commit.

## Observed survivors (from the `cli-setup` mutation receipt of seed 4081065684)

| # | Mutant | Line |
|---|---|---|
| 1 | `negation-removal`: `!isLanguage(options.lang)` became `isLanguage(options.lang)` | `src/cli/setup.ts:91` |
| 2 | `equality-flip`: `answer.trim() === ""` became `answer.trim() !== ""` | `src/cli/setup.ts:309` |

## Classification: both non-equivalent

1. `--lang` is a documented option (`VALUE_FLAGS`, `src/cli/setup.ts:67`). The contract is that only `en` and `ko` pass (`isLanguage`, `src/cli/messages.ts:125`); anything else returns `badLanguage`. The mutant returns the error for `--lang en`/`ko` and accepts `--lang fr`. The result type changes (string vs options object), so it is observable. No existing guard passed `--lang` at all.
2. Contract (`src/cli/setup.ts:305-313`): an interactive run without `--lang` asks the language question once. An empty or null answer breaks the loop and keeps the saved/default language. `1`/`en`/`2`/`ko` choose. Any other answer prints `chooseLanguage` and asks again. The mutant makes an empty answer ask again (second prompt) and makes any non-empty answer, including `en`, break without choosing. Both are observable through the injected `prompt` (call count) and the injected `out` (message language). Every existing guard set `lang` in `BASE`, so the loop never ran.

## Changes (all in `test/unit/cli-setup.guards.ts`)

- Existing guard "setup arguments parse the documented options...": added `["--lang","fr"]` and `["--lang","EN"]` to the rejected list. Added `--lang en` and `--lang ko` accepted checks. Existing assertions are kept.
- New guard "the interactive language question ...", using the existing sandbox with injected `answers` and no timers or sleeps:
  - answers `""`, `"  "`, `null`: exactly one language prompt, Korean output (default from the sandbox `LANG`). Kills #2 (the mutant asks twice).
  - answers `" en "`, `"1"`: one prompt, English output. Kills #2 (the mutant keeps Korean).
  - answers `"x"`, `"2"`: two language prompts, Korean output (a wrong answer asks again).
- The new guard uses only the existing sandbox, `BASE` and `runSetup`. It is listed in `GUARDS`, so it also runs as a mutation guard against the `runSetup` region already in `MUTATION_REGIONS`.

## Checks and results

- `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun test test/unit/cli-setup.test.ts` (run after the final edit): 25 pass, 0 fail. An earlier run failed 1 test because my first Hangul-regex language check also matched Hangul in English output. I replaced it with exact markers (`홈 폴더:` / `Install home:`) and reran.
- Mutation re-run with the exact seed and the fresh full suite: not run here. The parent owns those runs. Expected: the new assertions fail under mutants #1 and #2 by the reasoning above.
- Output carried absolute temp paths only in a temporary debug run that I deleted. This report contains none.

## Cleanup

Temporary debug test file `/tmp/dbg-setup.test.ts` was removed. Each sandbox removes its own temp folder. No process, server, package installation or credential was touched.
