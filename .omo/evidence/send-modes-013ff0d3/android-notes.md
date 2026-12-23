# Android lane: Ultra send and Swarm send (work 013ff0d3, improvement 696)

State on 2026-12-23: the code, the strings, the tests, the capture scenarios and the DESIGN.md entry are written and
follow **contract version 2** (`contract.md` of this folder): the mode travels as `input.text` `mode` beside the
unchanged text, the tag is read from the stored `mode` field, and the capability is `sendModes`. The first draft of this
lane followed version 1 (a "/skill:" text prefix, `splitMode`, `skillContext`); all of that is removed.

**Built and tested by the coordinator on 2026-12-23 (12:15 to 12:28 KST).** The lane itself could not build. First full run
(`./android/build.sh test`): 834 app tests, 3 failed, all three new screen tests. Two read the pills before the first frame that
draws them (now they wait for that frame), one compared 48dp in rounded dp (now whole pixels). The pictures showed one real
defect: with the keyboard up and on a 320dp phone the scroll buttons lay under the pills. A test for it failed first (3 failures);
the scroll buttons are now left out where there is no room above the pills, and `SendModeScreenTest` passes 19 of 19. The web page
had the same fault at 390x440 and got the same rule. Statements below that call something unrun, predicted or an estimate are
from before these runs.

## Files

New:

- `android/core/src/main/kotlin/dev/zigmini/core/SendMode.kt`: `SendMode` (`code` "ultra" / "swarm", `skill`
  `skill:ultrawork` / `skill:mass-ulw`), `sendModeOf`, `takesMode`, `offeredModes`, `sendModesSupported`,
  `sessionChangesAfter`. Pure functions.
- `android/app/src/main/kotlin/dev/zigmini/app/ui/SendModes.kt`: the two pills (`SendModePills`), the help bubble, the
  message tag (`SendModeTag`), the motion functions (`settle`, `pillRise`, `pillWiden`, `pillFade`, `pillLabel`) and
  `sendModeStackDp`.
- `android/core/src/test/kotlin/dev/zigmini/core/SendModeTest.kt` (7 tests).
- `android/app/src/test/kotlin/dev/zigmini/app/SendModeGuardTest.kt` (11 tests, 9 of them mutation-watched guards),
  `SendModeMutationTest.kt` (the local mutation run), `SendModeLookTest.kt` (3), `SendModeModelTest.kt` (4),
  `SendModeScreenTest.kt` (18, with 8 captures).

Changed:

- `core/Protocol.kt`: `hello` of a chat socket declares `sendModes: 1` next to `hostFileAttachments: 1`; a notify-only
  socket still declares nothing. `ClientMessages.text` takes `mode: SendMode? = null` and writes `"mode"` as the last
  key of `data` only when one is given.
- `core/Chat.kt`: `ChatItem.User` has `mode: SendMode? = null`, read from `message.user` `mode` with `sendModeOf`. The
  text is never changed, for live messages and history alike. (`referenceSnapshots` is back to its committed text.)
- `core/Decisions.kt`: no change any more (the version 1 `ContextMessage.shown` is removed).
- `core/strings/ScreensStrings.kt`: `screens.sendMode.{ultra,swarm}`, `.tag`, `.help` (the version 2 help texts in both
  languages) and `screens.sendMode.showHelp`.
- `app/AppModel.kt`: `UiState.sendModes` and `UiState.sessionChanges`. Both come from `state.snapshot`
  (`capabilities.sendModes`, `sessionTransitions`); `session.transition` frames start and end a change; both are cleared
  when the socket is not open and in `stopChat`. The sends: `sendText(text)` and `sendWithImages(text, onSent)` keep
  their signatures and send no mode. `sendWithMode(text, mode, onSent)` is the old body of `sendWithImages` with the
  mode passed on to each way out: `sendWithHostDocuments`, the text-only `sendText(text, mode)` (private overload) and
  the frame after the photo upload.
- `app/MainActivity.kt`: `sendMode = model::sendWithMode`.
- `app/ui/Screens.kt`: `AppActions.sendMode`. `ChatScreen` computes the offered modes, loads the commands when a draft
  first holds words (only for a gateway that answered `sendModes`), owns the one send routine and shows the pills in the
  chat area. `Composer` takes `onSend` (its two send buttons call it). `MessageList` lifts the scroll buttons
  (`navLiftDp`). `MessageRow` shows the mode tag. `filledIcon` is now internal (the pills reuse it).
- `app/ui/Theme.kt`: the `ZigSend` colour tokens.
- `android/DESIGN.md`: colour table, sizes, the two component entries, the motion exception, layout and accessibility.
- `android/README.md`, `android/README.ko.md`: one feature bullet each. This was not in the task's deliverable list. I
  added it because the repository rule asks for user documents in the same change. Drop both bullets if they are not
  wanted.

## Decisions

1. **One send routine.** `ChatScreen` has `send(mode)`. The send button calls `send(null)` and does exactly what it did
   before (`actions.send` for text alone, `actions.sendWithImages` otherwise). A pill calls `send(mode)` after a check at
   tap time, and that goes to `actions.sendMode(draft, mode, onSent)`, which is `AppModel.sendWithMode`. The draft text
   is passed unchanged; the model trims it where it already trimmed (text and photo paths) and adds `mode` to the frame.
2. **A refused send keeps the draft.** The draft is cleared only in `onSent`, which the model calls when the socket took
   the frame (text path), after the upload and the frame (photo path), or when the gateway accepted the submission
   (document path). Offline or a failed upload: the draft stays.
3. **Nothing twice.** A pill tap is ignored unless the mode is still shown, the current draft still takes a mode and no
   IME composition is open. The upload and document paths are guarded by the model (`sendingImages`, `submission`), and
   the pills leave while the send button is locked. A retry of a held document submission re-sends the stored frame,
   which carries the mode.
4. **Offered rule** (`offeredModes`): the gateway answered `sendModes`; trimmed draft not empty and not starting with
   "/"; slash menu and `@` sheet closed; no session change of this conversation; commands known and listing the skill
   with `source == "skill"`, each mode on its own. The screen adds: memo closed and the send button itself would send.
   References, photos and Mac documents in the draft do not block a mode any more. This mirrors `web/sendmode.js`
   (`takesMode`, `offersMode`) and the web's `startsWorks` and `blocked`.
5. **Not a registered agent's conversation.** The app shows the main conversation only (`ChatState.conv` is always
   `MAIN_CONV`; nothing in the app switches it, and the reducer drops every other conversation's events, which
   `AgentConversationGuardTest` watches), so this rule of the contract holds by construction and has no parameter. If
   the app ever shows an agent's conversation, `offeredModes` needs that input.
6. **Older gateway.** Without the `sendModes` answer nothing is offered and the commands are not asked for because of a
   draft (the slash menu still asks for them).
7. **The tag.** `sendModeOf` reads the stored `mode` value; an unknown value, a non-string value and a missing key give
   no tag. A skill command the user typed is shown as typed and has no tag.
8. **Refusals of the gateway** (`invalid_send_mode`, `send_mode_unavailable`) arrive as an `error` event with the code in
   `message` and `code`, the shape of the gateway's other send errors (`src/main.ts`, `input.text`). The app shows them
   like those, on its existing paths: the chat's error line ("Error: <code>"), and a held document submission is
   released with the code and keeps its draft. `SendModeModelTest` covers both. The app adds no text of its own: the
   web's `sendmode.unavailable` line belongs to its keyboard shortcut, and a phone has none, so a pill that is shown is
   always an offered mode. After a text-only refusal the draft is already cleared, as after any other refused text.
9. **Session change.** The app had no state for a running session change, so the snapshot's `sessionTransitions` and
   the live `session.transition` frame are read. Only the mode offer uses it. The plain send is as before.
10. **Commands.** A second `LaunchedEffect(sendModes && takesMode(draft), commands == null)` calls the existing
    `actions.loadCommands`. A failed load (also a 404 of a gateway without the endpoint) leaves `commands` null: nothing
    is offered, no notice shows, and the next draft asks again. The slash menu's own effect is unchanged.
11. **Never over the composer.** The pills are an overlay at the bottom end of the chat area. A chat area shorter than
    the stack (54dp per pill) shows none. The help bubble is measured after the pills, so a short area cuts the bubble.
12. **Help.** `contentDescription` is the button name, `stateDescription` is the contract's help text, and a long press
    (also the labelled long-click action) shows the same text in a bubble like the work status one.
13. **`SendMode.code`.** The core enum now carries the wire value. The UI's private copy of it (the lowercased enum
    name, used for string keys and test tags) is removed and the UI reads the core value.
14. **Capability check.** `sendModesSupported` is a small copy of the shape of `hostDocumentsSupported`. I did not merge
    them, because a mutation run with no exemptions watches `hostDocumentsSupported`. A shared helper is a possible
    follow-up.

## Commands the parent must run

All from the repository root of the worktree. `build.sh` takes its heavy slot by itself.

1. `./android/build.sh test`
   Compiles core and app, runs every core unit test and every app Robolectric test, builds the debug APK. This is the
   only command that runs the core tests. Pass: `BUILD SUCCESSFUL`, no failed test.
2. `./android/build.sh app-test 'dev.zigmini.app.SendMode*'`
   The new app tests only: `SendModeGuardTest`, `SendModeLookTest`, `SendModeModelTest`, `SendModeScreenTest`.
   Existing tests that exercise code I edited, if a narrower rerun is needed:
   `dev.zigmini.app.ScreensTest`, `dev.zigmini.app.MessageReferenceScreenTest`, `dev.zigmini.app.HostDocumentScreenTest`,
   `dev.zigmini.app.HostDocumentModelTest`, `dev.zigmini.app.AppModelTest`, `dev.zigmini.app.HeaderLayoutGuardTest`;
   core: `dev.zigmini.core.SendModeTest`, `ChatImagesTest`, `MessageReferenceTest`, `HostDocumentsTest`,
   `HostDocumentContractTest`, `AppDictionariesTest`.
3. `./android/build.sh screens`
   Runs every app test; then look at `android/app/build/screenshots/send-modes-*.png`:
   - `send-modes-390.png`, `send-modes-ko-390.png`: both pills over the messages, a reference and a photo in the composer.
   - `send-modes-320-large-text.png`: 320dp wide, font scale 1.5.
   - `send-modes-keyboard.png`: 390x460dp with a photo attached.
   - `send-modes-keyboard-full-composer.png`: 390x460dp with four references and two photos; no pill may show.
   - `send-modes-over-light.png`: a white picture behind the left part of the pills, the dark chat behind the rest.
   - `send-modes-help.png`: the long-press bubble (Korean, the version 2 text).
   - `send-modes-tags.png`: the Ultra and Swarm tags in history, and a typed "/skill:ultrawork" message without a tag.
   Nobody has seen these pictures yet. The look (ring, glow, shadow, contrast) is unverified until someone does.
4. `ZGW_MUTANTS=all ./android/build.sh mutation "" 'dev.zigmini.app.SendModeMutationTest'`
   Every mutant of the new targets once, because the predicted result below was never run. Then, before the dev merge,
   the normal `./android/build.sh mutation` with a fresh seed. Records: `.omo/evidence/mutation/android-send-mode-<time>-seed<seed>.txt`.

## Tests and the 20% rule

44 new test methods: core 7, guard file 11, mutation run 1, look 3, model 4, screen 18. Nine of them are guards that the
mutation run executes against code mutants (`guardKnownMode`, `guardTakesMode`, `guardOfferedWhileTheComposerIsFree`,
`guardOfferedOnlyByAGatewayThatReadsModes`, `guardOfferedPerSkill`, `guardSendModesNumber`, `guardSendModesMissing`,
`guardSessionChanges`, `guardStack`): 9 of 44 = 20.5%.

Mutation targets: `sendModeOf`, `takesMode`, `offeredModes`, `sendModesSupported`, `sessionChangesAfter` in
`dev.zigmini.core.SendModeKt`, and `sendModeStackDp` in `dev.zigmini.app.ui.SendModesKt`. 24 random mutants per run,
2 seconds each. Mutants left out come only from the bytecode rule `zeroTestedSites` (a constant that stays non-zero
where its only reader asks "zero or not") and from the mutator's own inline-marker rule. There is no hand-written
exemption. No existing test was weakened, skipped or deleted, and no existing test file was edited.

`sendModeOf` and `sessionChangesAfter` are written with plain loops and early returns on purpose: no inline lambda and
no boolean constant, so the mutants are jumps and value returns that the guards reach one by one.

Predicted, not observed: no survivor. I went through the expected bytecode of each target by hand. If a mutant survives,
check it with `javap -c` before any exemption; the likeliest place is a constant the compiler emits where I assumed a
plain jump (`isNotEmpty` in `takesMode`, the boolean result of `sendModesSupported`).

## Checks I could run (no build)

- A scanner that understands Kotlin strings, templates, char literals and comments: braces, parentheses and brackets
  balance in all 15 changed or new Kotlin files. The same scanner balances the committed `Screens.kt` and `AppModel.kt`.
- A search of `android/` for the removed names (`skillContext`, `splitMode`, `withMode`, `SentText`, `shown`): only the
  two tests that name `skillContext` on purpose (a gateway that still answers it counts as older).
- `core/Decisions.kt` has no difference from the committed file.
- The two icon paths carry exactly the numbers of the mockup's paths (53 numbers of the bolt, 7 circles).
- The names, tags and the version 2 help texts in `ScreensStrings.kt` are the `sendmode.*` rows of `web/i18n/main.js`
  and the table of `contract.md`.
- By hand: label contrast over a white message, lightest point of the glass: Ultra about 5.2:1, Swarm about 7.9:1,
  Swarm's glow about 6.6:1. `SendModeLookTest` computes the same from the shipped constants.
- This folder holds no file with a home path or a user name (count only, 0 of 11 entries).

## Not done or uncertain

- **Compile risk.** These Compose APIs are used for the first time in this app, written from memory of the versions in
  BOM 2025.12.01: `Animatable.animateTo` with `tween(delayMillis)`, `drawWithCache`/`onDrawBehind`,
  `Brush.sweepGradient`/`radialGradient`/`verticalGradient` with stops, `clipPath`/`rotate`/`scale` draw scopes,
  `Path.addRoundRect` with `PathFillType.EvenOdd`, `TransformOrigin`, `TextStyle(brush = ...)`, `combinedClickable` with
  `role` and `enabled`, a `layout` modifier that reads an animated value. The first `./android/build.sh test` will say.
- **White space at the start of a draft.** `takesMode` trims with Kotlin's `trim`, the gateway with JavaScript's. They
  differ for U+FEFF: a draft that is only that character, or that character and then "/", is offered a mode and the
  gateway refuses it (`invalid_send_mode`, an error line, the draft is already cleared). A phone keyboard cannot type
  it; the plain send has had the same difference since before this work. Not changed here.
- **Layout numbers in tests are estimates.** The capture tests assume the chat area is at least 108dp high in three
  configurations (my estimates: about 187dp, 225dp and more) and under 54dp in the full-composer one (about 15dp). The
  motion test samples positions 64 ms and 160 ms into an animation and assumes `getUnclippedBoundsInRoot` reflects a
  `graphicsLayer` translation under Robolectric.
- **The ring standing still** with animations off is not asserted. It relies on Compose's infinite transition following
  the animator duration scale, as the work status drawing does. The pills only appearing is asserted.
- **Row and Column with `weight(1f, fill = false)`** are assumed to wrap their content (as the slash menu's list does).
  If the pill came out full width, that assumption is the cause.
- A chat area too short for both pills shows none; it does not fall back to one row. A very short area with pills shown
  can let the lifted scroll buttons overlap the upper pill, because the lift never leaves the chat area.
- With only Ultra offered, its pill sits on the lower row but still rises 98dp (the mockup's fixed value).
- **End to end.** No frame of this app has reached a gateway. That the gateway stores `mode` and starts the work is the
  gateway lane's proof; the app side is covered only by the frame and reducer tests above.
