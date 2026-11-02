# Gateway command text handoff

## Translated text

- `src/version.ts:7-8` -> `View gateway and engine versions (answered by the gateway)`.
- `src/version.ts:11-28` -> `/version` report title, gateway/build line, engine status and pin details, latest version, update notice, and registry error details are bilingual. English examples: `Version information`, `· Gateway: ...`, `· Engine: ...`, `· Latest engine: ...`, `Update available: ...`, `npm registry HTTP ...`, `Timed out (...)`, and `Registry request failed`.
- `src/usage.ts:11-15` -> `View usage for signed-in model accounts (answered by the gateway)` and `Unavailable in this run mode (use after migration)`.
- `src/usage.ts:18-36, 307-349` -> `/usage` report title, empty and unreadable auth-file messages, account/pin labels, remaining/reset/last-used text, failure details, and status messages are bilingual. English examples: `Account usage`, `No signed-in model accounts.`, `Lookup failed (...)`, `Token expired (...)`, `Usage API unavailable`, `No usage in response`, `Timed out`, `Connection failed`, and `Period`.
- `src/compact.ts:5-12` -> `Summarize the conversation, e.g. /compact focus on decisions (sent directly to the engine by the gateway)`.
- Korean values remain unchanged from the source text. The command descriptions use getters, so the gateway reads the current language when it sends the command list.

## Text left unchanged

Engine and gateway version values, build identifiers, package names, engine status values, provider names, account slot names, HTTP codes, time-window abbreviations (`5h`, `7d`), provider-supplied model labels, and timestamps remain data values. The code preserves them instead of translating identifiers or user/provider data.

## Tests and commands

- Added bilingual mutation guards in `test/unit/commands-text.guards.ts`, run by `test/unit/commands.test.ts`.
- Added `test/mutation/commands-text.test.ts`.
- Final focused command:
  `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/version.test.ts test/unit/usage-command.test.ts test/unit/commands.test.ts`
  Result: 40 passed, 0 failed.
- An earlier broader command included `test/unit/docker-image-check.test.ts` and failed. That run also preceded the fixes to the async guard and the `USAGE_UNAVAILABLE` assertion. The remaining out-of-scope incompatibility is described below.

## Mutation run

- Command: `perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run test:mutation commands-text`
- Seed: `1834866726`.
- Result: 8/8 sampled mutants killed, 0 survivors, 10 candidates.
- Evidence: `.omo/evidence/mutation/2026-11-01T111033.258Z-commands-text-seed1834866726.json`.
- The one required mutation run completed before the final `Period` rendering assertion and mapping were added. The final code has a passing bilingual unit guard for that label, but the mutation run does not cover that last addition.

## TypeScript

- Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit`
- The check exited with 4 errors, all in `test/unit/web-i18n-c.test.ts:58-61`. It reported no errors in this task's files.

## Required change outside this scope

- `scripts/docker-image-check.sh:98-99` still searches the `/version` report for the Korean gateway and pinned-engine labels. The new report uses `Gateway` and `Repository-pinned engine`. Update that script and its focused tests in a separate task; this task did not edit files outside its hard scope.
