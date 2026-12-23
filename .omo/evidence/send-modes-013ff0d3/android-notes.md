# Android lane: Ultra send and Swarm send (work 013ff0d3, improvement 696)

State on 2026-12-23: the code, the strings, the tests, the capture scenarios and the DESIGN.md entry are written.
**Nothing is compiled and no test has run.** The Android toolchain runs in Docker and was not allowed in this lane, and
no Kotlin language server is installed on this Mac. Every import, signature and string key was checked by reading the
sources. The parent must run the commands below before it trusts any of it.

## Files

New:

- `android/core/src/main/kotlin/dev/zigmini/core/SendMode.kt`: `SendMode` (Ultra `skill:ultrawork`, Swarm
  `skill:mass-ulw`), `SentText`, `withMode`, `splitMode`, `takesMode`, `offeredModes`, `skillContextSupported`,
  `sessionChangesAfter`. Pure functions.
- `android/app/src/main/kotlin/dev/zigmini/app/ui/SendModes.kt`: the two pills (`SendModePills`), the help bubble, the
  message tag (`SendModeTag`), the motion functions (`settle`, `pillRise`, `pillWiden`, `pillFade`, `pillLabel`) and
  `sendModeStackDp`.
- `android/core/src/test/kotlin/dev/zigmini/core/SendModeTest.kt` (10 tests).
- `android/app/src/test/kotlin/dev/zigmini/app/SendModeGuardTest.kt` (12 tests, 10 of them mutation-watched guards),
  `SendModeMutationTest.kt` (the local mutation run), `SendModeLookTest.kt` (3), `SendModeModelTest.kt` (2),
  `SendModeScreenTest.kt` (17, with 8 captures).

Changed:

- `core/Protocol.kt`: `hello` of a chat socket declares `skillContext: 1` next to `hostFileAttachments: 1`; a notify-only
  socket still declares nothing.
- `core/Chat.kt`: `ChatItem.User` has `mode: SendMode? = null` and its `text` is the user's own words. The reducer splits
  the stored text once (`message.user`), so live messages and history agree. A quoted user message in the server's
  `references` loses the skill command too.
- `core/Decisions.kt`: `ContextMessage.shown` (the inbox quote without the skill command). `sourceContext` itself is
  untouched, because a mutation run watches it.
- `core/strings/ScreensStrings.kt`: `screens.sendMode.{ultra,swarm}`, `.tag`, `.help` (the contract's texts in both
  languages) and `screens.sendMode.showHelp`.
- `app/AppModel.kt`: `UiState.skillContext` and `UiState.sessionChanges`. Both come from `state.snapshot`
  (`capabilities.skillContext`, `sessionTransitions`); `session.transition` frames start and end a change; both are
  cleared when the socket is not open and in `stopChat`. No send function changed.
- `app/ui/Screens.kt`: `ChatScreen` computes the offered modes, loads the commands when a draft first holds words, owns
  the one send routine and shows the pills in the chat area. `Composer` takes `onSend` (its two send buttons call it).
  `MessageList` lifts the scroll buttons (`navLiftDp`). `MessageRow` shows the mode tag. `SourceContext` shows
  `ContextMessage.shown`. `filledIcon` is now internal (the pills reuse it).
- `app/ui/Theme.kt`: the `ZigSend` colour tokens.
- `android/DESIGN.md`: colour table, sizes, the two component entries, the motion exception, layout and accessibility.
- `android/README.md`, `android/README.ko.md`: one feature bullet each. This was not in the task's deliverable list. I
  added it because the repository rule asks for user documents in the same change. Drop both bullets if they are not
  wanted.

## Decisions

1. **One send routine.** `ChatScreen` has `send(mode)`. The send button calls `send(null)`, a pill calls `send(mode)`
   after a check at tap time. `withMode(null, text)` returns the text unchanged, so the plain send passes exactly what
   it passed before. A mode send passes `"/skill:<name> " + trimmed text` to the same `actions.send` or
   `actions.sendWithImages` (which covers the documents path). The draft in the composer is never rewritten, so a
   refused or offline send keeps it as typed.
2. **Nothing twice.** A pill tap is ignored unless the mode is still shown, the current draft still takes a mode and no
   IME composition is open. The plain path clears the draft in the same call; the upload and document paths are guarded
   by the model (`sendingImages`, `submission`), and the pills leave while the send button is locked.
3. **Offered rule** (`offeredModes`): trimmed draft not empty and not starting with "/"; slash menu and `@` sheet
   closed; no session change of this conversation; commands known and listing the skill with `source == "skill"`, each
   mode on its own; with a reference or a Mac document attached also `skillContext`. The screen adds: memo closed and
   the send button itself would send. This mirrors `web/sendmode.js` (`takesMode`, `offersMode`, `blocked`).
4. **Session change.** The app had no state for a running session change, so the snapshot's `sessionTransitions` and
   the live `session.transition` frame are now read. Only the mode offer uses it. The plain send is as before.
5. **Commands.** A second `LaunchedEffect(takesMode(draft), commands == null)` calls the existing
   `actions.loadCommands`. A failed load (also a 404 of a gateway without the endpoint) leaves `commands` null: nothing
   is offered, no notice shows, and the next draft asks again. The slash menu's own effect is unchanged.
6. **Whitespace.** `splitMode` uses JavaScript's `\s` set, not Java's ASCII one, so the app and the web split one stored
   text alike. A script compared the class with JavaScript's `\s` over all 65,536 code units: no difference.
7. **Never over the composer.** The pills are an overlay at the bottom end of the chat area. A chat area shorter than
   the stack (54dp per pill) shows none. The help bubble is measured after the pills, so a short area cuts the bubble.
8. **Help.** `contentDescription` is the button name, `stateDescription` is the contract's help text, and a long press
   (also the labelled long-click action) shows the same text in a bubble like the work status one.
9. **Notifications.** No Android notification shows the user's own text: reply and question notifications carry the
   gateway's title and the agent's text. Nothing changed there.
10. **Capability check.** `skillContextSupported` is a small copy of the shape of `hostDocumentsSupported`. I did not
    merge them, because a mutation run with no exemptions watches `hostDocumentsSupported`. A shared helper is a
    possible follow-up.

## Commands the parent must run

All from the repository root of the worktree. `build.sh` takes its heavy slot by itself.

1. `./android/build.sh test`
   Compiles core and app, runs every core unit test and every app Robolectric test, builds the debug APK. This is the
   only command that runs the core tests. Pass: `BUILD SUCCESSFUL`, no failed test.
2. `./android/build.sh app-test 'dev.zigmini.app.SendMode*'`
   The new app tests only: `SendModeGuardTest`, `SendModeLookTest`, `SendModeModelTest`, `SendModeScreenTest`.
   Existing tests that exercise code I edited, if a narrower rerun is needed:
   `dev.zigmini.app.ScreensTest`, `dev.zigmini.app.MessageReferenceScreenTest`, `dev.zigmini.app.HostDocumentScreenTest`,
   `dev.zigmini.app.HostPickerStyleTest`, `dev.zigmini.app.AppModelTest`, `dev.zigmini.app.HeaderLayoutGuardTest`,
   `dev.zigmini.app.SourceContextGuardTest`; core: `dev.zigmini.core.SendModeTest`, `ProtocolTest`, `HostDocumentsTest`,
   `HostDocumentContractTest`, `ChatStateTest`, `MessageReferenceTest`, `AppDictionariesTest`.
3. `./android/build.sh screens`
   Then look at `android/app/build/screenshots/send-modes-*.png`:
   - `send-modes-390.png`, `send-modes-ko-390.png`: both pills over the messages, a reference and a photo in the composer.
   - `send-modes-320-large-text.png`: 320dp wide, font scale 1.5.
   - `send-modes-keyboard.png`: 390x460dp with a photo attached.
   - `send-modes-keyboard-full-composer.png`: 390x460dp with four references and two photos; no pill may show.
   - `send-modes-over-light.png`: a white picture behind the left part of the pills, the dark chat behind the rest.
   - `send-modes-help.png`: the long-press bubble (Korean).
   - `send-modes-tags.png`: the Ultra and Swarm tags in history, no "/skill:" anywhere.
   Nobody has seen these pictures yet. The look (ring, glow, shadow, contrast) is unverified until someone does.
4. `ZGW_MUTANTS=all ./android/build.sh mutation "" 'dev.zigmini.app.SendModeMutationTest'`
   Every mutant of the new targets once, because the predicted result below was never run. Then, before the dev merge,
   the normal `./android/build.sh mutation` with a fresh seed. Records: `.omo/evidence/mutation/android-send-mode-<time>-seed<seed>.txt`.

## Tests and the 20% rule

45 new test methods: core 10, guard file 12, mutation run 1, look 3, model 2, screen 17. Ten of them are guards that the
mutation run executes against code mutants (`guardWithMode`, `guardSplitMode`, `guardSplitWhitespace`,
`guardTakesMode`, `guardOfferedWhileTheComposerIsFree`, `guardOfferedWithAttachedContext`, `guardOfferedPerSkill`,
`guardSkillContextNumber`, `guardSkillContextMissing`, `guardStack`): 10 of 45 = 22%.

Mutation targets: `withMode`, `splitMode`, `takesMode`, `offeredModes`, `skillContextSupported` in
`dev.zigmini.core.SendModeKt`, and `sendModeStackDp` in `dev.zigmini.app.ui.SendModesKt`. 24 random mutants per run,
2 seconds each. Mutants left out come only from the bytecode rule `zeroTestedSites` (a constant that stays non-zero
where its only reader asks "zero or not") and from the mutator's own inline-marker rule. There is no hand-written
exemption. No existing test was weakened, skipped or deleted, and no existing test file was edited.

Predicted, not observed: no survivor. I went through the expected bytecode of each target by hand. If a mutant survives,
check it with `javap -c` before any exemption; the likeliest place is a constant inside a call the compiler emits
differently from what I assumed (string concatenation in `withMode`, the `first { }` loop in `splitMode`).

## Checks I could run (no build)

- A script over the sources: braces and parentheses balance in all 15 changed or new Kotlin files; no unused or doubled
  import except the `getValue`/`setValue` operator imports that `by` needs.
- The whitespace class of `splitMode` equals JavaScript's `\s` on every code unit, and the pattern gives the same
  result as the pattern of `web/sendmode.js` on 15 samples (run in JavaScript, not in Kotlin).
- The two icon paths carry exactly the numbers of the mockup's paths (53 numbers of the bolt, 7 circles).
- The six English and six Korean contract texts (two names, two tags, two help texts) are in `ScreensStrings.kt`
  character for character.
- By hand: label contrast over a white message, lightest point of the glass: Ultra about 5.2:1, Swarm about 7.9:1,
  Swarm's glow about 6.6:1. `SendModeLookTest` computes the same from the shipped constants.

## Not done or uncertain

- **Compile risk.** These Compose APIs are used for the first time in this app, written from memory of the versions in
  BOM 2025.12.01: `Animatable.animateTo` with `tween(delayMillis)`, `drawWithCache`/`onDrawBehind`,
  `Brush.sweepGradient`/`radialGradient`/`verticalGradient` with stops, `clipPath`/`rotate`/`scale` draw scopes,
  `Path.addRoundRect` with `PathFillType.EvenOdd`, `TransformOrigin`, `TextStyle(brush = …)`, `combinedClickable` with
  `role` and `enabled`, a `layout` modifier that reads an animated value. The first `./android/build.sh test` will say.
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

## For the parent, outside this lane

- `.omo/evidence/send-modes-013ff0d3/.work-green.raw` and `.work-red.raw` (another lane's files) contain a home path and
  a user name. I did not touch them. They would fail the privacy check if they were committed as they are.
