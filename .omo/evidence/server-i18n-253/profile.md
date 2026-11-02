# server-i18n-253 handoff: profile (default names follow the UI language)

## 1. Translated texts (file:line -> English / Korean)

- src/profile.ts:11 `NICKNAME_DEFAULT` -> `{ en: "Me", ko: "나" }`
- src/profile.ts:12 `AGENT_NAME_DEFAULT` -> `{ en: "Zig", ko: "지그" }`
- `defaultNickname()` / `defaultAgentName()` call `say(...)` when the name is made (not at load). They replace the old constants `DEFAULT_NICKNAME` / `DEFAULT_AGENT_NAME` of src/profile.ts (no other file in src/ imports them; checked with grep).
- web/i18n/profile.js: `profile.nickname.default` (Me / 나) and `profile.agent.default` (Zig / 지그) already existed; only the comment changed.
- web/profile.js: `DEFAULT_AGENT_NAME` is now a live binding of `t("profile.agent.default")`, updated in `onLanguageChange` together with `DEFAULT_NICKNAME`.

Rules implemented (server and web, same logic):
- A missing, blank, or built-in-default (either language) stored value reads as the current language's default.
- Any other stored name stays as written.
- Saving a blank name or a built-in default stores `""` (settings in the store, localStorage in the web), so the name follows the language afterwards.
- The agent name width rule (20 units) is kept. An over-wide stored name reads as the default.

`readProfile().agentName` flows to: src/main.ts:110 (`fullProfile`), :655 (engine/agent name), :701 (`/api/gateway` agentName), src/hub.ts:1834 (notifications). They now show the language default, as intended.

## 2. Left untranslated / not changed

- host/omo-bridge/task-control.ts:109 `DEFAULT_AGENT_NAME = "지그"`: the engine-facing fallback when the gateway does not answer (outside my scope; engine-facing text). Its test is in test/unit/agent-name.test.ts (still passes).
- Android has its own default names (not edited): android/core/src/main/kotlin/dev/zigmini/core/AgentProfile.kt:47 `agentDisplayName` (uses `defaultAgentName(lang)`) and :50 `userDisplayName` (uses `defaultUserName(lang)`); `cleanName` (AgentProfile.kt:52-55) only treats blank as unset. The server now sends the language default (not `""`) for an unset name, so the app shows that text; it does not map a stored "Me"/"나"/"Zig"/"지그" of the other language itself. Strings: android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt:19 (`screens.me`). No change is required for correctness; report only.

## 3. Tests added/changed and commands

Run with the clean env (`env -i HOME USER LOGNAME PATH SHELL TMPDIR LANG=en_US.UTF-8`):
`bun test test/unit/profile-text.test.ts test/unit/profile.test.ts test/unit/profile-web.test.ts test/unit/agent-name.test.ts test/unit/web-i18n-c.test.ts` -> 56 pass, 0 fail.

- New test/unit/profile-text.guards.ts: 11 mutation-guard tests (server and web, both languages) and `MUTATION_REGIONS` for src/profile.ts and web/profile.js.
- New test/unit/profile-text.test.ts: runs the 11 guards against the real code.
- New test/mutation/profile-text.test.ts (copy of server-text mutation test; `copy: ["src","web"]`, 16 mutants).
- test/unit/profile.test.ts: uses `defaultNickname()`/`defaultAgentName()`; new test for language switch, built-in defaults and own names (1 new test).
- test/unit/agent-name.guards.ts: `accepts` now separates the shown name from the stored value (blank stores `""`); defaults are English ("Me"/"Zig") because the server language defaults to English.
- test/unit/agent-name.test.ts: the web-vs-server comparison runs with the web language set to `en` and restores it; reads compare with `web.DEFAULT_AGENT_NAME`.
- test/unit/web-i18n-c.test.ts: the agent default now follows the language (Zig / 지그), plus a built-in default of the other language.
- Share of mutation-guard tests among new tests: 11 of 12 new tests.

## 4. Mutation

- First run: seed 1457976243, killed 14/16. The 2 survivors were the unguarded input checks in `saveProfile` (lines 87 and 89). I added the guard `server-bodies-without-a-usable-name-are-refused-and-write-nothing`.
- Final run (fresh seed): seed 583773339, killed 16/16, 0 survivors, no EQUIVALENT entries.
- Evidence file: `.omo/evidence/mutation/2026-11-01T110550.967Z-profile-text-seed583773339.json` (the first run's file is kept beside it: `...T110323.414Z-profile-text-seed1457976243.json`).
- Command: `perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... bun run test:mutation profile-text`.

## 5. tsc

`bunx tsc --noEmit` (clean env): no error line in src/profile.ts, web/profile.js, web/profile.d.ts, web/i18n/profile.js or any of my test files (filtered by `profile|agent-name`). I did not review errors of other areas.

## 6. For other areas

- test/contract/work-routing.contract.test.ts:126 and :362 return a fixed `agentName: "지그"` from a stub gateway; unaffected, no change needed.
- Anything outside my scope that imported `DEFAULT_NICKNAME`/`DEFAULT_AGENT_NAME` from src/profile.ts: none found in src/, web/, host/ or test/ (other than the unit tests I updated).
- `web/profile.d.ts` needed no change (`DEFAULT_*` stay `string` exports).
