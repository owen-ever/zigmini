# Improvement 253 design: server fixed text in English and Korean

Work c9d7a5e6. Branch `feat/server-i18n-c9d7a5e6`, worktree `~/Developer/zigmini-gateway-wt/server-i18n-c9d7a5e6`, base origin/dev e99191db.

## Language source

- The language is the gateway-wide UI language of improvement 252: the install home's `language` file (`src/ui-language.ts`, `readUiLanguage`). A missing or invalid file means English.
- `src/server-text.ts` (commit 5429be45) keeps one process-wide source. `src/main.ts` sets it once: `setServerLanguage(() => readUiLanguage(runtimeHome()))`. The file is read each time text is made, so a language change in the settings applies to the next text without a restart.
- Code calls `say({ en, ko }, values)` when it makes the text. `textIn(lang, text, values)` picks a given language. `{name}` placeholders are filled from `values`.
- Without a source (unit tests that do not set one) the language is English. A test that needs Korean calls `setServerLanguage(() => "ko")` and restores `setServerLanguage(() => "en")` after the test (bun runs test files in one process).

## Rules

1. Translate only fixed text that a person reads: HTTP JSON `message` fields, chat `notice`/`error` event messages, `action.resolved` cancel reasons, session transition labels, notification titles and bodies, gateway-answered command replies (`/version`, `/usage`) and slash command descriptions, settings progress and result text.
2. Keep every machine value as is: `error`/`code` fields, event types, setting keys, stored identifiers, values other code compares (for example `APP_DEVICE_NAME`, the omo-check verdict, Notion property names, `[참조 #N]` tokens).
3. Keep engine-facing text as is (instructions and context the gateway sends to the OMO engine, for example `[게이트웨이 알림]` blocks, `[이번 메시지]`, the speech summary prompt, the work watcher status request, omo-check instructions).
4. Keep log lines as is (`console.log`, `deps.log`, update helper logs). Terminal CLI output (`src/cli/**`, `src/update/cli.ts`, consent prompts) is out of scope.
5. Keep the existing Korean text exactly. Write natural English that uses the English UI labels of `web/i18n/*.js` (for example the inbox is "Inbox" if that is the English label there).
6. Use "agent"/"에이전트" in new text where the old text said "페르소나" (the rename work 92195686 runs in parallel).
7. Text is chosen when it is made. A notice stored in the chat history keeps the language it was made in.
8. A reader that compares a translated text (for example `src/cli/rotate-main.ts` with `ROTATION_HELD_MESSAGE`) must accept both languages (`isTextOf`).

## Profile default names

- Defaults: nickname "Me" / "나", agent name "Zig" / "지그", by the saved UI language.
- A name the user never set, a blank name, and a stored value equal to a built-in default of either language ("Me", "나", "Zig", "지그") all read as the default of the current language.
- Any other stored name is the user's own name and stays as written in every language.
- Saving a blank name or a built-in default stores no own name, so the name follows the language afterwards.

## Out of scope (reported)

- Terminal CLI text (`zigmini doctor`, `launchd`, `migrate`, `rotate-main` help and others): separate CLI language work.
- Engine answers, user content, the answer notification body.
- Device names stored at pairing (`src/devices.ts`): stored identifiers that `src/enroll.ts` compares.
- TTS speech substitutions (`src/adapters/voice/tts.ts`) and the per-install rules template (`src/agent-rules.ts`).
- Notion calendar property names and database titles (`src/schedule/notion.ts`): machine schema.
