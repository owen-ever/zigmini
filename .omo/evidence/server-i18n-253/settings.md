# server-i18n-253 settings: translated server texts of the settings panel

Scope files: `src/formal-verification.ts`, `src/voice/install.ts`, `src/voice/agents.ts`, `src/gc.ts`, `src/work-watch.ts`. Every text is a module-level `Text` const; `say(...)` runs when the text is made. The existing Korean text is the `ko` value, unchanged.

## 1) Translated texts (file:line -> English)

`src/formal-verification.ts`
- 35 tool description -> "Checks every execution order of concurrent designs (such as session replacement). Installs Homebrew openjdk@21 and tla2tools.jar 1.7.4." (`FormalTool.description` is now a `Text`; the state API sends `say(description)`)
- 58 brew_missing -> "Homebrew (brew) was not found. Install Homebrew from https://brew.sh, then turn this on again."
- 59 brew_failed -> "brew install failed."
- 60 java_missing -> "The installed Java was not found."
- 61 download_failed -> "The tool files could not be downloaded."
- 62 size_mismatch -> "The size of the downloaded file differs from the pinned value."
- 63 hash_mismatch -> "The SHA-256 of the downloaded file differs from the pinned value."
- 64 install_failed -> "No enabled tool could be installed, so formal verification was turned off."
- `FORMAL_ERRORS` is now `Record<string, Text>`; `errorText(code)` and `message()` (about 68-72, 187-191) pick the language when the error happens. The detail suffix ` (…)` is unchanged.

`src/voice/install.ts`
- 20-24 step labels -> "Downloading uv and checking its integrity" / "Copying the voice server files" / "Installing Python dependencies" / "Downloading the voice models" / "Registering the voice servers" (`STEP_MESSAGES` is now `Record<InstallStep, Text>`)
- 26 uv lock -> "host/voice/uv.lock.json has an invalid format"
- 27 -> "The sha256 of the uv {version} download differs from the pinned value. The install was stopped"
- 28 -> "The uv executable is missing from the uv archive"
- 29 -> "Installing the Python dependencies of the {name} server failed (exit code {code})"
- 30, 31 -> "Downloading model: {model}" / "Downloaded model: {model}"
- 32 -> "Downloading the voice models failed (exit code {code})"
- 33 -> "Voice install finished"
- 34 -> "Download failed: HTTP {status} {url}"
- 35 -> "Could not unpack the uv archive (exit code {code})"

`src/voice/agents.ts`
- 15 -> "{label}: this is not a plist of this package, so it is left untouched: {path}"
- 16 -> "{label} could not be stopped: {error}"
- 17 -> "{label} could not be registered: {error}"

`src/gc.ts` (reason texts)
- 34 -> "Outside the newest {keep} and older than {days} days"
- 35 -> "Not the current ({current}) or previous version, and no process is running from it"
- 36 -> "Update log or request file older than {days} days"
- 37 -> "Older than {days} days and no process uses it"
- 38 -> "RPC host daemon of an earlier version, no parent, no connected client"
- 39 -> "Agent archive folder older than {days} days" (ko: "{days}일 지난 에이전트 보관 폴더"; the old ko said 페르소나)

`src/work-watch.ts`
- 108-110 ERROR_LABELS -> "Model error" / "Context compaction failed" / "Retry failed"
- 112 fallback stored error message -> "Model response error"; the `retry_exhausted` fallback reuses the "Retry failed" label
- 113 -> "Running child tasks: {count}"
- 114, 115 -> "No activity for over {duration}" / "No activity for over {duration} while a tool ({tool}) was running"
- 116 -> "The run stopped after the cancel command"
- 117, 118 -> "The command was not confirmed as received" / "Confirming that the command was received"
- 119 -> "Report: {summary}"
- 120-122 -> "The status report request got no response" / "Stopped without a report, so a status report was requested" / "Stopped without a report"
- 123, 124 duration units -> "{count} sec" / "{count} min"
- 125-128 broken-alert update summary -> "Work watcher verdict: failed ({note}). The stored work status was not changed, and no automatic restart or cancel was done." ("failed" is the English UI label `workstatus.state.broken`)

## 2) Left untranslated

- `formalCheck` `deps.log` lines in `src/formal-verification.ts` (about 333-350): log lines, as ordered.
- `STATUS_REQUEST_INSTRUCTIONS` in `src/work-watch.ts` (the "(게이트웨이 작업 감시자: ..." engine prompt): engine-facing, as ordered. A guard checks that it stays the same in both languages.
- Machine values: error codes, `reason` values, state names, update `details`, `sourceKey`.
- `InstallError` codes in formal-verification and `VoiceInstallError` codes.
- Code comments and doc comments (Korean or English as before).

## 3) Tests added and commands run

Added:
- `test/unit/settings-text.guards.ts`: 15 guards, all checking English and Korean (formal error and description, failed install with detail, plain errors, error code table, voice step labels and progress, model lines, install failure messages with codes, uv lock text, real unpack and download failures, voice agent errors, six cleanup reasons, daemon reason filter, work watcher notes for quiet, tool, children, errors, cancel, delivery, report, status request, and the unchanged engine prompt). `MUTATION_REGIONS` and `load` are in the same file.
- `test/unit/settings-text.test.ts`: runs the guards on the real `src`.
- `test/mutation/settings-text.test.ts`: copy of the server-text mutation test with new names and target.
- `test/unit/work-watch.test.ts`: English alert summary assertion in the existing broken-alert test, plus one new test for the Korean alert summary (uses `setServerLanguage`, restored in the cleanup list).
- Existing Korean assertions changed to English (default language): `test/unit/voice-install.guards.ts` (step labels, model lines, error substrings, agent errors), `test/unit/work-watch.test.ts` (notes), `test/unit/formal-verification.guards.ts` (`FORMAL_ERRORS.X!.en`, the test tool description as a `Text`).

Commands (cwd: the worktree; clean env as ordered):
- `env -i HOME USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun test test/unit/settings-text.test.ts test/unit/formal-verification.test.ts test/unit/voice-install.test.ts test/unit/gc.test.ts test/unit/work-watch.test.ts` -> 101 pass, 0 fail (before the extra work-watch test).
- `bun test test/unit/work-watch.test.ts` after adding the Korean alert test -> 23 pass, 0 fail.

## 4) Mutation

- Command: `perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... bun run test:mutation settings-text`, run once.
- Seed 215770048, killed 8/8, 0 survivors, 26 candidates, 0 in EQUIVALENT.
- Evidence file: `.omo/evidence/mutation/2026-11-01T110544.146Z-settings-text-seed215770048.json`.
- Regions: `errorText` and `message` in formal-verification, `modelLine`, `installDeps`, `fetchModels` in voice/install, the three error checks in voice/agents, `daemonCandidates` in gc, `duration` in work-watch. Mutants in other lines of these files are not mutated by this suite because the operator set only touches equality, logic, negation, booleans and `return null`.
- Guards are 15 of 18 new tests in this area (the 3 other tests are the unit runner and the Korean alert test); well above 20%.

## 5) tsc

`bunx tsc --noEmit` in the clean env: no error in any of my files (the 5 source files, `settings-text.*`, `formal-verification.guards.ts`, `voice-install.guards.ts`, `work-watch.test.ts`). Errors about `DEFAULT_NICKNAME` and `DEFAULT_AGENT_NAME` in `test/unit/agent-name.*`, `profile.test.ts` come from another worker's profile area.

## 6) Other areas must know

- `test/contract/**`: no assertion on my Korean texts (grep of the new/old texts found nothing).
- `src/main.ts` and `src/hub.ts` pass `FormalVerification` state and gc candidates through unchanged; the text is made in the language at that time and stored text (the alert update summary, the failed tool `error`) keeps the language it was made in.
- `web/i18n/gc.js` still labels the persona-trash kind as "Archived persona folder" / "페르소나 보관 폴더"; the server reason now says "agent archive folder". The rename work (92195686) or the web area owns that label; `test/unit/gc.test.ts:125` asserts the Korean label and must change with it.
- `FormalTool.description`, `FORMAL_ERRORS` and `STEP_MESSAGES` changed type from `string` to `Text`. Callers inside `src` only use them through the state API; no other source file imports them.
- The work-status board may show a cached Korean note after a language change until the next judgment; the verdict key includes the note, so the next evaluation refreshes it.
