# Bug 938: one English name per work state on web and app

Lane branch `feat/last-four-names-4e3c382b`, base `4a54ea0ba`.

## Changed and why

- `web/i18n/workstatus.js`: Running -> In progress, Unresponsive -> Not responding, Completed -> Done.
- `web/i18n/decisions.js` (inbox): Running -> In progress, Completed -> Done, "Status unknown" -> "State unknown". The last one is not listed in the patch note: the app inbox already said "State unknown", so the equality test failed on it.
- `WorkStatusUiStrings.kt`: "Waiting for sub-works" -> "Waiting for child tasks".
- `ScreensStrings.kt` (app inbox): Running -> In progress, Completed -> Done.
- Korean names are unchanged. `docs/manual.ko.md` needs no change (it names the Korean words only).
- `docs/manual.md`: new names in section 2.7 and in the app section; removed the sentence that said the web uses another name.
- Head of the work conversation: web (`workchat.js` -> `stateWord`) and app (`WorkTalkPage.kt` -> `stateLabel`) read the card dictionaries, so both show the new names with no code change.
- New `test/unit/state-names-web{.guards,.test}.ts` and `test/mutation/state-names-web.test.ts`: compare card names and inbox names between web and app (English and Korean, same states on both sides), and require the inbox to say the card's English name. Two keys are exempt from the last rule because the inbox words them for the reader: `waiting_input` ("Waiting for an answer") and `unknown` ("State unknown"). No state name is copied into the test.
- Expected values updated in `work-status-web.test.ts`, `work-state-line-web.guards.ts` and `WorkStatusScreenTest.kt`. "Not responding" now takes two lines on a web card (the existing long-name rule), so two line-break expectations list it.
- `WorkStatusTextTest.kt`: "the state word is shown whole" now holds for every state, not only the wait on another work.
- No change to `web/workstatus.js`, `ui/WorkStatus.kt` or the DESIGN files.

## Other meanings of the old words

| Place | What it names | Decision |
| --- | --- | --- |
| `collab.state.*` (web/i18n/agents.js; manual, agent collaboration section) | state of a collaboration request to a registered agent | keep: not a work |
| `progress.state.inProgress` (web/i18n/main.js), `workchat.step.*` (WorkChatStrings.kt) | state of one tool step | keep: not a work |
| `schedules.state.running`, `schedules.test.running` | a schedule's script or test run | keep: not a work |
| gateway notes "Running, but no record for N min", "Running child tasks: N" (src/; tests; work-status-demo.js) | a sentence under the state about the process and its child tasks | keep: not the state label (Korean says 실행 중, not the state name 진행 중), and src/ is outside this lane |
| `gc.reason.session_waiting` ("... child tasks or background work") | a cleanup reason sentence | keep |
| "Running turns will be cut off", "Running operations are asked to stop", "Completed-turn statistics" | turns, operations, answers | keep |
| setup steps, to-do items, uploads, tool lines ("Done", "In progress") | their own items, already these words | keep |

## Runs (KST, 2026-12-30)

All through the heavy slot with `--clean-env`.

| Run | Command | Result |
| --- | --- | --- |
| 20:55 (queued), new test on the old dictionaries | `bun test test/unit/state-names-web.test.ts` | 0 pass, 3 fail (card: running differs; inbox: unknown differs; app inbox says Running, card says In progress) |
| 20:56-20:59 | `bun run typecheck` + 18 related web test files | type check exit 0; 287 pass, 1 fail ("Not responding" wraps to two lines, expectation not yet updated) |
| 21:17-21:18 | `bun test test/unit/work-status-web.test.ts` | 30 pass, 0 fail |
| 21:17-21:18 | `bun test test/mutation/state-names-web.test.ts` | seed 738025033, 147 candidates, 24 sampled, 24 killed, 0 survivors |
| 20:59-21:13 | Android, first try | did not compile: wrong import in a temporary picture test; no test ran |
| 21:13-21:16 | Android (Docker): `:core:test` AppDictionariesTest; app WorkStatus*, WorkTalk*, Inbox*, ScreensTest | core 3 pass; app 168 pass, 0 fail (plus 3 temporary picture tests) |

The Android run used a temporary copy of `android/build.sh` whose `app-test` case named these classes, because `app-test` takes one filter and runs no core test. The copy and the picture test were removed. No Android mutation run: the only Kotlin production change is dictionary text, which the bun mutation run covers.

## Width

Pictures: `~/Documents/zigmini-output/tmp/last-four-4e3c382b/names/` (web 1440 and 390; app 390dp, 416dp and 932dp at text 1.0 and 1.3, with line counts in `lines-*.txt`).

- Web, 1440px and 390px: "In progress" on one line, "Not responding" and "Waiting for child tasks" on two, all whole and inside the card. Taken with Aside CLI in a tab the script opened and closed. The preview server does not run `pages.js`, so at 390px the script moved the status section into the Work page itself.
- App: every state word is whole. At text 1.0 "Waiting for child tasks" and "Not responding" take two lines. At 1.3 "Waiting for child tasks" takes three, and "In progress" two. Nothing is covered (the layout test passes at 1.0 and 1.5, the pictures show 1.3); long titles on the same card are shortened by the card's existing rule.

## Not checked

- No real phone and no production gateway.
- test:all and the whole app suite were not run (lane rule).
- The three-line wrap at 1.3 was not compared with a picture of the old name "Waiting for sub-works".

## Suggested text for the parent

CHANGELOG (Unreleased):

> - Fix (bug 938): in English, the web page and the Android app now give a work's state the same name: In progress, Not responding, Done and Waiting for child tasks, on the cards, at the head of the work conversation and in the inbox. Why: the same work looked like two different states. Korean names are unchanged; no migration.

docs/patch-notes-next.md, 938: fixed, waiting for release. Add that the inbox names `unknown` differed too.

## Open points

- The new README (another work) has an English state picture and text that use "Running" and "Completed"; they need the new names.
- Under "Not responding" the gateway note still reads "Running, but no record for N min". Changing it is a `src/` change for the operator or parent to decide.
- The web preview page (test/preview) shows some untranslated keys (for example STATUS.TITLE). Not caused by this change.
