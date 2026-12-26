# Buttons lane report (work 2da34a52)

The web voice button and the script kind of a scheduled run, on a gateway that cannot run them.
Worktree `~/Developer/zigmini-gateway-wt/windows-buttons-2da34a52`, detached at `24ef278d1`. Nothing is committed or staged.
20 files changed (+774, -60), plus this report and 11 mutation evidence files.

## What changed and why

Gateway
- `src/voice-api.ts`: `handleVoiceSetting(req, trusted, setting, publish, platform = process.platform)`. GET adds `unsupported` only where `unsupportedFeature("voice", platform)` is not null. PUT `{enabled:true}` there answers 409 `voice_unsupported` with `message: say(sentence)`, after the 403 and 400 checks and before the installed check.
- `src/schedule/api.ts`: the list answer adds `unsupported: { script }` only where `unsupportedFeature("scheduleScript", deps.platform)` is not null.
- `src/main.ts` needs no change: both default to this computer.

Web (no operating system check: a control is blocked only by the sentence in its own answer)
- `web/i18n.js`: `sentenceOf(text)` reads an `{en, ko}` sentence in the page language, null for anything else.
- `web/voice.js`: `voiceUnsupportedFrom`, `fetchVoiceSetting` (replaces `fetchVoiceEnabled`, see below), `supportedCommands`, `unsupportedReply`, `voiceBlockView`, `refusalText`, and `mountVoiceBlock`: the disabled toggle, the info button with its own click handler, and the note it opens. A second press, Escape or a press elsewhere closes the note.
- `web/app.js`: `readVoiceSetting` reads the field (a failed read keeps the state, an answer without it opens the controls), `renderVoiceToggle` draws it, typed commands and `/옵션` answer with the sentence, the slash menu leaves out `voice on` and `voice off`, a refused PUT is reported with `body.message`, the note is placed under the header's last row with `placeTip` and closed on resize, and open settings read the schedules again on reconnect.
- `web/index.html`: `<span class="voice-gate">` holds `#toggle-voice` (now `aria-describedby="voice-unsupported"`), the hidden `.info-tip` button `#voice-why` (`aria-expanded`, `aria-controls`, `aria-describedby`) and the hidden note `#voice-unsupported`.
- `web/style.css`: `.voice-gate` (one header item, 4px gap), the disabled look of its toggle (opacity 0.5, as the settings buttons), `.info-tip[hidden]`, and a phone hit area that ends at the neighbours. The note reuses the bubble class `.zgw-tip`. `web/tooltip.js` is untouched.
- `web/schedules.js`: the script option is disabled and a note (`#schedule-kind-note`, `.update-note`) stands under the select, named by its `aria-describedby`. An open form follows every list read and every language change. A new form starts with text, and an existing script schedule still opens.
- `web/i18n.d.ts`, `web/voice.d.ts`, `web/schedules.d.ts`: the new exports and `Listing.unsupported`.

## API fields
- `GET /api/settings/voice` on win32: `{"enabled":false,"unsupported":{"en":"...","ko":"..."}}`. Elsewhere `{"enabled":true|false}`, byte for byte as before (a guard compares the text).
- `PUT /api/settings/voice {"enabled":true}` on win32: 409 `{"error":"voice_unsupported","message":"<sentence in the gateway language>"}`. `{"enabled":false}` is still 200.
- `GET /api/settings/scheduled-runs`: the old fields in the old order, then `"unsupported":{"script":{"en","ko"}}` on win32 only.
- A line removed from `WINDOWS_UNSUPPORTED` removes its field, and the web control opens with no web change.

## Tests (heavy slot, `--clean-env`)
- 25 new test cases. 16 of them (64%) are guards that the mutation files run: voice-setting 2, scheduled-runs API 1, voice-web 7, voice-mic-web 2 (V11 and V12 drive the real voice block of `web/app.js`), scheduled-runs-web 4. Plain tests: voice-web 5, windows-web 4.
- Wide run, every unit test that reads a changed file directly or through its guards or fixtures: `tsc --noEmit` exit 0, then `3638 pass, 0 fail, 24705 expect() calls, Ran 3638 tests across 190 files. [201.87s]`.
- Final tree, after one more region line in `voice-mic-web.guards.ts`: `tsc --noEmit` exit 0, then `12 pass, 0 fail, Ran 12 tests across 1 file`.
- Earlier steps: gateway `89 pass, 0 fail` (4 files), web `1438 pass, 0 fail` (63 files).
- Disk free stayed at 143 GiB and fseventsd at 9 to 12 MB around every heavy command.

What failed on the old code (HEAD `src/` and `web/` with the new test files, in a temp tree): `149 pass, 30 fail, Ran 179 tests across 7 files`. The 30 are the 25 new cases and the 5 changed ones below. All 149 untouched cases pass there.

Existing expectations I changed, each because the read must now hand back the whole answer:
- `voice-web.test.ts` "the setting is read from GET ...": same inputs and expected values, read through `fetchVoiceSetting` and `voiceEnabledFrom`.
- `voice-web.test.ts` wiring pin: `await fetchVoiceEnabled(fetch)` became `await fetchVoiceSetting(fetch)`.
- `voice-web.guards.ts` `ok-read-applies-the-body`, `failed-read-says-nothing`, `read-asks-the-setting-path-uncached`: they call `fetchVoiceSetting`, and the region anchor follows.

Rigs changed, no expectation changed: `slash-ime.guards.ts` hands `supportedCommands` to `renderSlashMenu`. `voice-mic-web.guards.ts` has the region anchor `fetchVoiceSetting`, new regions for `voiceUnsupportedFrom` and the two toggle lines, and a gateway stub that can add the sentence. The voice-setting guards load `server-text` and `platform`. The scheduled-runs API rig takes a platform.

## Mutation (one heavy command, new random seeds, no survivor, no new EQUIVALENT entry)

| file | seed | killed/total | candidates |
|---|---|---|---|
| voice-web | 1872768243 | 16/16 | 57 |
| voice-mic-web | 1218306608 | 12/12 | 52 |
| voice-setting | 1667746087 | 16/16 | 86 |
| scheduled-runs | 828297161 | 24/24 | 527 |
| scheduled-runs-web | 1484184667 | 24/24 | 115 |
| slash-ime | 32689636 | 12/12 | 40 |

Every mutant on the changed lines, chosen with `ZGW_MUTATION_ID` in the same command: voice-web 36/36 (seed 1129374864), voice-mic-web 15/15 (1274760694), voice-setting 7/7 (1752767169), scheduled-runs 1/1 (1439698938), scheduled-runs-web 12/12 (1244771035).
One kill in the scheduled-runs sample is a timeout: an endless loop in `run-time.ts`, not a changed line. The 14 exclusions of that file are the old ones.
Evidence: the 11 files `mutation/2026-12-26T0749*` and `mutation/2026-12-26T0750*` beside this report.

## Tour, onboarding and typed commands
- Search: `grep -n -i -E 'voice|음성|script|스크립트|schedule|예약'` over `web/tour.js`, `web/i18n/tour.js`, `web/onboarding.js`, `web/onboarding-bootstrap/*`, `web/manual.js`, `web/i18n/manual.js`. Only the tour step `scheduledRuns` matches ("You add, test and switch them here"). It names neither voice nor scripts. No place there tells the user to turn voice on or to add a script schedule, so nothing was changed.
- Other texts: `head.voice.tip` is replaced by the sentence while blocked. `voice.installDone` and `head.voiceInstall.tip` cannot show on such a gateway, which has no installer. `schedules.note@windows` already leaves scripts out.
- Typed commands answered with the sentence: `/voice on`, `voice off`, `voice 켜줘`, `/tts on`, `tts off`, `/wake on`, `/clap on`, `/read`, `음성 답변 켜줘`, `호출어 켜줘`, `박수 감지 켜줘`, `전체 읽어줘`, `귀 닫아`.
- `/옵션` and `/options` print the sentence as their line. `/기기`, `/기기 삭제 2` and ordinary messages are as before.

## Pictures
The pictures in `ui/` were taken on the real Windows gateway (windows-check.md, section 7). They show the note and the header at 390 px too. The page has one dark theme.
Before that I opened and closed my own background Aside tab twice to probe the REPL. No picture was kept.
That REPL offers no touchscreen and no CDP session, so it cannot send a real touch tap.

## What the documents should say (I edited none)
- `CHANGELOG.md` Unreleased: on a gateway that cannot run voice or scheduled scripts (Windows) the web voice button and the script kind are disabled and say why. Name the two API fields and the 409. A Mac answer is unchanged, and an older page or an older gateway keeps working.
- `docs/operator.md` and `docs/operator.ko.md`: the fields above. On Windows the voice toggle is disabled with an info button, and a schedule takes a written instruction only.
- `README.md`, `README.ko.md` and the web manual: the same two Windows limits in the user's words.
- `docs/patch-notes-next.md`: the two unrelated items below.

## Open problems
- Not checked by me in a browser: the place of the note, the header wrap at 360 to 390 px, the hover tip of the disabled toggle, the phone hit area.
- Unrelated: `bun run heavy test --clean-env --limit 20 -- sh -c '<command of about 4 kB>'` ran nothing and said "Could not check whether <folder>/<command> is in a folder that moved: the lookup failed with ENAMETOOLONG." I did not read the cause, because the heavy slot is another lane. A file list read with `$(cat file)` avoids it.
- Unrelated, from reading the code only: an existing script schedule on such a gateway cannot be switched off or saved, only deleted. The switch sends the whole schedule and `update()` validates it, so the answer is `script_unsupported`.
- If `scheduleScript` leaves the list, `schedules.note@windows` needs a PC wording that names scripts. It follows the gateway's `windows` flag, not the field.
- Bug 691 is unchanged for the other info icons. I did not read the Android code; the instruction says it reads `enabled` only.
- No test was pointed at the production home. I did not list `~/.zigmini`, because the instruction forbids opening it.
- Cleanup: no process, no tab and no temp folder is left.
