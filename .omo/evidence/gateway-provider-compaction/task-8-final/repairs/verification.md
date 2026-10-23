# Verification of the five test-only final-gate repairs (command 23)

Worktree `~/Developer/zigmini-gateway-compaction-784504a7`, branch `feat/gateway-provider-compaction`, HEAD `1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299`, seed under repair 4081065684.

## Overall verdict: CONFIRMED (all five lanes), with one parent-run note for reconnect

Mutation runs (exact seed and fresh seed) were not run here. The parent owns them.

## Scope facts (checked in this session)

- `git diff --name-only HEAD -- src scripts host android assets` lists 0 files. `git status --short src scripts` lists 0 files. No product file changed.
- The repair edits are in `test/fixtures/mutation.ts` and the guard files `mutation-runner`, `work-reconnect`, `cli-launchd`, `cli-migrate` and `cli-setup`. The parent owns the other changed files (CHANGELOG, patch notes, request-rules fixture and guards), which are outside this review.
- Removed lines in the five lanes: 1 loop header in `mutation.ts`, 1 `COPY` tail, 1 reconnect anchor and 1 setup list tail. Each removed line was rewritten with a superset. No assertion line was removed or weakened. No exclusion list, sample count (reconnect still uses 50 finished works) or engine file changed.
- No operational home or credential file is copied. The added dependencies are repository files only: `scripts/secret-rules.ts`, `scripts/secret-scan.rules.json`, `scripts/secret-scan.allow.json`, and for the nested runner copy `scripts/private-strings.ts`. `private-strings.hashes.json` is not copied. `scripts/private-strings.ts` reads it only inside `loadPrivateSet`, and the runner imports only `tildeHome`.

## Lane verdicts

### 1. Sandbox dependencies: CONFIRMED
- Import path check: `src/security-check.ts:1-3` imports `../scripts/secret-rules.ts`, `secret-scan.rules.json` and `secret-scan.allow.json`. `src/decisions.ts` imports `./security-check.ts`. `test/fixtures/mutation.ts:4` imports `scripts/private-strings.ts`. `scripts/private-strings.ts:11-20` imports only Node builtins plus those three files. `scripts/mutation-run.ts:16-17` imports the fixture runner and `mutation-safe.ts`, both already in the nested `COPY`. The report's list is exact and complete.
- The added copy applies only when `root === ROOT` and the copy list includes `src`. Synthetic roots in the runner guards stay unchanged. No control failure is converted to success (the report cites `mutation.ts:299` and `mutation-child.ts:30-35`).
- These 12 failures were unmutated-control load failures, so there is no mutant and no equivalence question.
- Unit evidence: the producer ran 4 pattern-selected tests. Because the nested `COPY` change affects the rest of the file, I ran the whole existing file once: `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun test test/unit/mutation-runner.test.ts --timeout 120000` gave 21 pass, 0 fail, 19.11 s. `pgrep` found no remaining mutant or runner process.

### 2. Reconnect anchor: CONFIRMED (same behavior), kill status pending parent run
- Current `src/work.ts:753-755` is the finished-work reconnect filter: `if (["completed","failed","cancelled"].includes(work.status) && replies?.settings().mode !== "all-replies" && !listWorkCommands(...).some(pending|sending|unknown)) continue;`. The new anchor is its first line, with `lines: 3` covering the whole statement. This is the same behavior region as the old anchor. Only the stale comment was replaced.
- The new line 754 adds two candidates (the `!==` flip and one `&&` flip). They are non-equivalent by reading. The `&&`-to-`||` flip changes the skip result for a work whose status is not finished (`(A&&B)||!X` skips when no undelivered command exists, where the original reconciles). A guard that reconciles a live work with no undelivered command detects it. The producer left this as unproven. I agree that only the parent run proves it. If it survives, the report is blocked and it must not be excluded.
- Unit evidence (producer): `bun test test/unit/work-reconnect.test.ts`, 9 pass, 0 fail. Not rerun, since the result is green and identical.

### 3. Launchd boundary: CONFIRMED
- Contract: `src/cli/launchd.ts:340` has `now - disconnectedSince >= DIAGNOSTIC_EVERY_MS` (10 000, line 31). The mutant `>=` to `>` is non-equivalent. At exactly 10 000 ms with a non-null health response, the original prints the bridge log line and repair text. The mutant waits for a later check.
- The new test uses only the injected fake clock (no sleeps). Health is disconnected until 11 000 ms. The test asserts exit 0, `now === 11000`, exactly one log line and the repair text. Under the mutant the count is 0.
- Unit evidence (producer): `bun test test/unit/cli-launchd.test.ts`, 39 pass, 0 fail.

### 4. Migrate conjunction: CONFIRMED
- Contract: `src/cli/migrate.ts:433` returns the outcome only when `state.done === true && typeof state.outcome === "string"`. Bug 135 is reused (no new number). The `&&`-to-`||` mutant changes the result for `{outcome:"rolled_back"}`, `{done:true}` and `{done:true,outcome:1}`. These are observable differences, so the mutant is non-equivalent.
- Six assertions cover the positive case and each broken half. The test uses the existing `withBox` temp home. No timer is used.
- Unit evidence (producer): `bun test test/unit/cli-migrate.test.ts`, 28 pass, 0 fail.

### 5. Setup language boundary: CONFIRMED
- Mutant 1 (`src/cli/setup.ts:91` `!isLanguage` negation removed): `isLanguage` (`src/cli/messages.ts:124-126`) accepts only `"en"` and `"ko"`. The mutant flips the result type (string vs options object) for `--lang en`, `--lang ko` and `--lang fr`. The parse-args guard now covers all three, plus `EN`.
- Mutant 2 (`setup.ts:309` `trim() === ""` to `!==`): the interactive loop asks the language question when `--lang` is absent. An empty or null answer keeps the default. An answer of `en` or `1` chooses English. The mutant asks again on an empty answer and accepts `en` without choosing. The new guard checks prompt count and output language through injected answers, so the mutant is non-equivalent.
- The allowed-input contract is exactly `1`, `2`, `en`, `ko` plus empty. The new tests do not extend it.
- Unit evidence (producer, after the final edit): `bun test test/unit/cli-setup.test.ts`, 25 pass, 0 fail.

## Typecheck
`env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run typecheck` (`tsc --noEmit`) exited 0 with no diagnostics.

## Not run (owned by the parent)
- Exact-seed 4081065684 replay and the fresh full mutation run.
- Full `test:all`, contracts, and the parent-owned request-rule guard and fixture checks.
- No real provider call, mutation sweep, commit, merge or push was done in this verification.

## Cleanup
No background process, temp file or service of this verification remains. No package was installed. The report uses `~` for paths.
