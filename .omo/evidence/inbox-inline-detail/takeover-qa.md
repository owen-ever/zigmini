# Inbox inline detail candidate handoff

Work: `d0767af6-a34c-4922-9268-763a873e7f05`, commands 1-3, 2026-10-01 UTC.
Source base: `55547fa`. Retained commits, in integration order:

1. `53521cea9e948fde96a15de1661dc02702fc4fd8` - web inline questions and saved choices.
2. `009aadf1c6064e3498a4791228b3c73ee5b4562c` - Android questions and choice descriptions.
3. The commit containing this report - preserve Android read-only questions with no options.

No prior work was rewritten. Backend, runtime, release version and deployment are outside this candidate.
No push, tag, deploy, APK packaging, install, phone interaction or global setting change was performed.

## Takeover and fix

The Android work was already committed and its Docker tests had finished when this session took over.
The original `android-screens.log`, `android-core-test.log`, `android/qa-log.md`, `web/qa-log.md` and
screenshots were retained, not replaced. No cross-identity memory was used.

Command 2 identified completed/suspended task `st_01a0f830`. PID 81936 matched the exact Claude SDK
executable and `--session-id=01a0f830-215e-7aa8-9387-a2c40fcb4a78`, with no child processes.
Only PID 81936 received SIGTERM. Monitor `mon_DGG2P3VNPZKNG3MJ` reported
`OLD_UI_TASK_EXITED`, exit 0. Parent 55482 and bridge/native 96426/96429 were not signaled.

Review found a remaining regression: `OriginalChoices` discarded every question with zero options,
although `Question.options` may be empty and the live form accepts text. This hid the full question
inside needs_review items. The filter now retains a group if it has a question header or choices.
No action permissions, revision handling or submission endpoints changed.

## Android verification

- Red: Docker-only targeted `ScreensTest.aReadOnlyQuestionWithoutOptionsKeepsItsFullTextInsideTheInbox`
  failed because the question node was not displayed. Exit 1, 55 seconds.
  Evidence: `android-free-text-red.log`.
- Green: `./android/build.sh screens`, Docker linux/amd64 `zigmini-android-toolchain`,
  `:app:compileDebugKotlin` and `:app:testDebugUnitTest` passed. Exit 0, 1 minute 29 seconds.
  Evidence: `android-free-text-green.log`.
- Final XML results in `android/app/build/test-results/testDebugUnitTest/`: ScreensTest 35/35,
  AppModelTest 8/8, ReminderNotifierTest 8/8, AttachmentsTest 2/2; zero failures/errors/skips.
  These include memo/photos, speech, busy animation, notification, revision and inbox tests.
- Reused unchanged core results: `android-core-test.log`, BUILD SUCCESSFUL in 33 seconds;
  45 passed, GatewayLiveTest skipped without a live fixture. No redundant core run.
- Kotlin LSP is unavailable (`kotlin-lsp` not installed); Docker compiler checks were used instead.
  Existing toolchain warnings remain: SDK XML version 4 versus parser version 3, and SDK 36 requires
  Java 21 while this image has Java 17. ScreensTest runs its configured SDK, not SDK 36.
- New screenshot directly inspected: `android/takeover-stale-free-text.png`, 1170x2532
  (390x844dp xxhdpi). Full question stays in the inbox; tapping it sends nothing and opens nothing.
  SHA-256: `7384dc5a0c93263fee39ba8a283a4e22e19a828a67ed0eb972042fa25c6be4a2`.
- Also inspected prior stale/live-description captures and fresh expired/pending captures.
  Screenshots are Robolectric renders, not evidence from a physical phone.

Verified source SHA-256:

- `Screens.kt`: `72f1dfea4304fb3d512db540d11e57fd17e2ca7f6082e0b72a414eda2b84f499`
- `ScreensTest.kt`: `551fc978717a2f02ba042b6651c2c9330928a0a9a97354e3aff2a1e8789767cf`

## Real browser verification

Used the existing `test/fixtures/inbox-ui-server.ts` once on ephemeral loopback port 55983 and
owned Google Chrome through omowright, with a disposable profile. No production data or gateway/RPC
was involved. This is real UI plus the fixture's revision-aware HTTP API, not a live backend test.

- Desktop 1440x900: all six fixture items show their question/choices in the inbox.
  Needs_review has two question lines and four read-only tags; expired permission has four
  read-only tags, not approval buttons. Clicking a saved choice keeps the inbox open and locates
  no original-chat card.
- Picked MVP and English on the live question: one POST to `/api/decisions/q-live/answer`,
  expectedRevision 1, mode `answer`, UUID submissionId, both selected answers preserved.
- Mobile iPhone 14 emulation, 390x844 CSS pixels, DPR 3: full-screen inbox, zero overflowing
  item widths; saved-choice click stays inside the inbox.
- Changed `s-resume` on the fixture server from revision 2 to 3 without broadcasting. Submitting
  the old B choice shows the conflict, keeps B only as a reference, and offers three unpicked
  latest choices. Accepted answer count stays 1.
- Explicitly picked new choice C and submitted: one additional POST to
  `/api/decisions/s-resume/answer`, expectedRevision 3, mode `resume`, a new UUID submissionId,
  response `{"value":"C안: 둘 다 지원"}`. Accepted answer count becomes exactly 2.
- New captures directly inspected: `web/takeover-desktop-stale.png`,
  `web/takeover-mobile-stale.png`, `web/takeover-mobile-conflict.png`,
  `web/takeover-mobile-resubmitted.png`. Prior desktop conflict and mobile stale captures were
  also inspected. No new web source changes.
- Reused prior web check record: `web/qa-log.md` records `bunx tsc --noEmit` exit 0 and
  `bun test test/unit` 352 pass / 0 fail. These were not rerun.
- The fixture browser displays the existing microphone-permission denial notice. No microphone
  permission or audio behavior was changed. No independent child review was run (user forbids children).

## Cleanup and integration boundary

Owned Chrome closed; `/tmp/zgw-inbox-takeover-browser-vK82Dl` removed and absence verified.
Fixture monitor `mon_7BMPP5BXEV5EMP9F` killed; process scan found no fixture/browser/old-writer
matches. Both Docker test runs exited and their `--rm` containers disappeared. No owned
gateway, RPC, Gradle container, browser, monitor or temporary fixture remains. Logs and images remain.

Pre-existing deletions of `.omo/senpi-task/tasks/st_01a0ea2d.json`, `st_01a0ea2e.json`,
`st_01a0ea2f.json`, `st_01a0ea35.json`, `st_01a0ea36.json` were not touched or staged.

Integration owner should integrate all three commits onto the deployed lineage, not replace it
with this older-base branch. After their authorized build/release/install, physical-phone checks
remain: use only `https://dm.zigmini.com`; open confirmation inbox on narrow/folded and expanded
screens, read explanations and option descriptions, submit a live choice, handle a changed revision,
and confirm expired permissions cannot approve. Recheck pairing/auth, memo photos, speech, busy
animation and vibration notifications on that device. No duplicate QA app or reverse-loopback setup.
