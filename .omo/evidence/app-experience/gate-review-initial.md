# App experience final gate review

- recommendation: REJECT
- confidence: High for the review-artifact mismatch; moderate-high for the five feature outcomes, subject to the Android/device limits below.
- date: 2026-10-01
- reviewer: omo-native-gate-reviewer / st_01a0f70a
- scope: The supplied locked review worktree and its correspondence to the parent implementation/evidence. This is NOT a finding that the parent implementation's five features are broken, and is not a deployment approval.

## originalIntent

Improve the Android/web app experience by showing app slash commands and skills, making Zig move at twice idle speed during active work and return afterward, retaining at most two memo images, delivering Android notifications for work questions when no visible web Zig connection exists, and requesting vibration for every notification class. Preserve the deployed same-parent continuity implementation and unrelated work. Android/JDK/Gradle tooling must remain Docker-only. Do not access live host SQLite or mutate production.

## desiredOutcome

A usable, tested 0.7.0-beta.3 / Android code 5 candidate APK and matching source bundle, with the five requested behaviors, no continuity regression, and honest separation between channel configuration evidence and actual phone/haptic verification.

## Criteria mapping

These IDs label the supplied requirements; they do not add feature requirements.

| ID | Supplied requirement |
| --- | --- |
| SC1 | Show app slash commands and skills. |
| SC2 | Twice idle motion speed during active work, then return. |
| SC3 | Retain up to two memo images. |
| SC4 | Notify Android about work questions when no visible web Zig connection exists. |
| SC5 | Request vibration for every app notification. |
| C1 | Preserve deployed same-parent continuity. |
| C2 | Preserve unrelated user work. |
| C3 | Docker-only Android/JDK/Gradle tooling. |
| C4 | Never access live host SQLite; no production mutation/deploy/install. |
| C5 | Clean owned temporary runtimes; preserve code and evidence. |
| E1 | The locked review worktree mirrors the implementation: the task explicitly states the copied source files are identical to the implementation tree. Supplied parent build/test evidence must be attributed to the correct artifact. |

## blockers

### B1 - Supplied review artifact is not the implementation artifact

- violatedCriterion: E1 (also relevant to C2: the extra text change is unrelated to this task).
- evidencePointer:
  - `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:967` in the review worktree versus the same path/line in the parent implementation.
  - `P/.omo/evidence/app-experience/release-candidate.json` files entry for Screens.kt: independently checked, it matches P but not R.
  - `android/build.sh` file mode in review versus parent and acceptance; `git diff de1e624 -- android/build.sh` shows `100755 -> 100644`.
- observation: The review copy replaces the Korean syllable U+B410 with three U+FFFD replacement characters in the inherited `context_changed` label. The parent implementation and acceptance checkout retain the original text. Separately, the copied Docker build entry point lost its executable bit: review is 0644, parent and acceptance are 0755. Therefore the assertion that this locked source artifact is identical to the source behind the APK/XML is false, and the documented direct `./android/build.sh ...` entry point is not executable in the supplied review bundle.
- exact content identity:
  - review Screens.kt SHA256: `b37080eeaba00f8f5ec86ba3df58a85b790983e536cb42c579ccc2b2b770af22`
  - parent Screens.kt SHA256: `be78f38786e9a53e963d9402675cf99382b464437d68b3bcbe129551844e2901`
  - build.sh content SHA256, identical on both sides: `afbbc57f50587919c4e8487e048e12c2fccaa7987438dc3da04a0b3e89f23e8f`; only its mode differs.
- concreteFix: Have the owner refresh/correct the review snapshot from the unchanged parent implementation, preserving exact UTF-8 bytes and executable modes. Re-establish source/mode equality and review that corrected artifact. Do not change the good parent string, import routing server code, or rebuild/deploy merely to repair the review copy. No implementation edit was made by this reviewer.
- severity/scope: Artifact-integrity gate blocker, not a demonstrated SC1-SC5 failure in the parent APK. This is not an architectural/style veto or an inherited application bug.

## userOutcomeReview

The five requested feature paths are implemented and supported by the inspected code, independently rerun server tests, Android XML, and actual screenshot files. I found no demonstrated functional blocker in those five paths. The APK checksum matches the task, and the distributed APK is byte-identical to the parent's Gradle APK output. However, I cannot approve the specific locked review bundle as the identical tested implementation when it contains an extra corrupted source string and a lost executable mode.

Physical installation and hardware vibration are not proven. This is a residual environment limit, not a reason to reject SC5: the request is to request vibration, and the actual posted channels are configured to do so. This report does not authorize installation or deployment.

## Scope and baseline audit

Paths used below:

- R = `/Users/janos/Developer/zigmini-gateway-wt/app-experience-review-20261001`
- P = `/Users/janos/Developer/zigmini-gateway-wt/app-experience-20261001` (read-only)
- A = `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance` (read-only Android comparison)

R HEAD independently resolved to `de1e62458b637c5ee96a9920c9bdc85db2e3014d`.
Collected the complete tracked diff against de1e624 and enumerated/read the untracked source files: 23 tracked modifications plus 17 untracked source/docs/tests, 40 paths total before this report. Compared those paths with P by bytes and modes, and compared Android task deltas against A, rather than attributing the whole base diff to this task. Of those 40 paths, 39 match P by bytes; Screens.kt differs. Of the byte-matching paths, build.sh has a mode mismatch.

The subsequently supplied `P/.omo/evidence/app-experience/release-candidate.json` was read and all 40 hashes checked against both trees: all 40 match P, 39 match R, with precisely the Screens.kt mismatch above. Its APK hash also matches the actual distributed APK. This strengthens artifact attribution rather than removing B1. The manifest contains content hashes, not executable modes.

Full tracked diff SHA256 before the report: `d83adf28822cdb3f1eef951c12ec8bd951a4428b805b63eb77618ae2f4e7118c`.

The inherited `Decisions.kt`, `DecisionStateTest.kt`, `GatewayLiveTest.kt`, and build.sh content match A. The inbox/decision HTTP client, inbox UI, report speech, and associated tests are inherited Android work, not a newly imported routing server. No routing/server implementation was imported: the server changes are confined to main/protocol/store plus the new memo/question modules. Existing hub, OMO client, bridge and continuity implementation remain outside the diff. The Android README explicitly identifies the absent inherited test-live fixture; its skipped test is not claimed as live integration.

## Independent verification

### Commands run in R

1. `bun run test:all` initially stopped before tests because R has no node_modules/compiler on PATH:
   ```text
   /bin/bash: tsc: command not found
   error: script "test:all" exited with code 127
   ```
   This is a review-environment dependency gap, not a source failure. No dependencies were installed or linked into the locked tree.
2. `bun test test/unit && bun test test/contract` completed in one execution, exit 0:
   - 151 unit tests, 0 failures, 515 assertions.
   - 37 contract tests, 0 failures, 158 assertions.
   - Includes real memo HTTP/WS/restart, question HTTP/WS routing, and the existing native same-parent continuity/ownership and maintenance contracts.
3. `../app-experience-20261001/node_modules/.bin/tsc --noEmit --typeRoots ../app-experience-20261001/node_modules/@types`: exit 0. Uses the parent's existing compiler/types read-only, checks R sources; no host toolchain installation.
4. `node --check web/app.js`, `node --check web/memo.js`, and `git diff --check`: exit 0.
5. In-memory `Bun.build({entrypoints:["src/main.ts"],target:"bun"})`: success true, one 130826-byte entry output, no logs. No build file written. The contract tests also execute the actual R `src/main.ts` entry point in isolated temporary homes/databases.

No Android containers or Android/JDK/Gradle commands were run by this reviewer. LSP checks were not claimed; the compiler check above is the TypeScript validation.

### Android XML inspected directly in P

- `android/app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.ScreensTest.xml`: 33 passed.
- `.../TEST-dev.zigmini.app.AppModelTest.xml`: 8 passed.
- `.../TEST-dev.zigmini.app.ReminderNotifierTest.xml`: 7 passed.
- `.../TEST-dev.zigmini.app.AttachmentsTest.xml`: 2 passed.
- Total app: 50 tests, zero failures/errors/skips.
- All `android/core/build/test-results/test/TEST-*.xml`: 46 tests, zero failures/errors, 1 skipped = 45 passed. The skip is the inherited environment-gated `GatewayLiveTest.realGatewayAuthInboxCasNativePermissionRestartAndRegressions`.

The frame-clock idle/busy/idle test and system-motion-disabled test are present as passed testcases, not inferred from suite counts. The notification report contains the posted question, blocked-channel, reminder, channel migration and ongoing notification testcases. I read their production and test implementations.

### APK artifact inspected in P

- `android/dist/zigmini-debug.apk`: 12149786 bytes.
- SHA256 reproduced: `dc4c4ba460112413e510879090b3c916ecf0334d595d27ebee756b515fd659c4`.
- Byte-identical to `android/app/build/outputs/apk/debug/app-debug.apk`.
- ZIP integrity check: no bad entry; AndroidManifest.xml and classes.dex present.
- `android/app/build/outputs/apk/debug/output-metadata.json`: dev.zigmini.app, code 5, 0.7.0-beta.3.
- `android/app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml`: package/version agree; min26/target36 and VIBRATE permission present.
- The parent subsequently reports that actual-APK permissions were checked for VIBRATE, POST_NOTIFICATIONS, FOREGROUND_SERVICE and FOREGROUND_SERVICE_REMOTE_MESSAGING. These also appear in the merged manifest I read; no raw APK permission-dump receipt was supplied.
- Parent's aapt/apksigner v2 success is stated in verification.md, but a raw tool-output artifact was not supplied/found in the app-experience evidence directory. I did not independently run signature verification or parse the compiled APK manifest with Android tools. Hash/build-output identity is verified; cryptographic signature verification is executor-reported only.

## Goal and constraint breakdown

| Criterion | Finding and evidence |
| --- | --- |
| SC1 | Supported. Screens.kt:317-463 owns the draft/menu, fetch trigger, rank/filter, selection and keyboard handling; AppModel.kt:735-752 loads/caches/retries; Gateway.kt:65-72 requests `/api/commands?conv=main`. Protocol, AppModel and Compose tests exercise transport, failure/retry and insert-without-send. Narrow/unfolded renders are readable. |
| SC2 | Supported. Screens.kt:619-659 uses 2000ms idle and idle/2 busy periods, continuous phase and system duration scale. ChatHeader binds busy to actual chat.running; AppModel receives real turn envelopes. XML includes real AppModel-driven idle -> busy -> idle position checks and zero-motion/resume. See test-oracle note below. |
| SC3 | Supported. Native picker -> upload -> image-only memo patch; server cap/reference validation; SQLite migration/default; text/layout patch preservation and restart retention. Real HTTP/WS contract passes. Android model failure/cap/remove/remote update checks and narrow/wide renders support client behavior. Web screenshots show two previews and distinct remove/add/count controls. |
| SC4 | Supported. Trusted web hello and visibility lifecycle feed presence; only paired LAN notify sockets become delivery targets; per-device ACK/reconnect and resolution state are checked. Unit and real gateway tests pass. Android parser/notifier tests post via NotificationManager, then ACK; blocked channel does neither. |
| SC5 | Supported at configuration boundary. VIBRATE permission, versioned reminder/question/connection channels, nonzero vibration pattern and alert-capable importance, plus only-alert-once updates. Tests inspect the actual posted notification's channel, not Notification.vibrate. Physical motor behavior remains unverified. |
| C1 | Supported. Continuity/bridge/owner implementation unchanged; existing native same-parent contracts and unit regressions pass independently. main.ts recovery still waits for recovery/generation and preserves the maintenance guard before resumeUi. |
| C2/E1 | Review snapshot fails parity as B1 describes. No unrelated implementation edit was made during review. Inherited Android routing UI was not mistaken for a new server bundle. |
| C3 | Honored during review. No Android container was started; no host SDK/JDK/Gradle installed or invoked. Parent Docker-based XML/build artifacts inspected only. |
| C4 | Honored. No live SQLite path opened; only isolated test stores used. No commit, deploy, APK install, external service message or production mutation performed. |
| C5 | Tests completed with their fixture teardown. No standalone browser/server was started outside the suites; a post-run process check found no review-path gateway/bridge/fixture candidates. The only intentional persistent write is this report. |

## Three representative flow traces

### Flow 1: Discover a skill, send explicitly, observe work motion

`MainActivity` binds `loadCommands`/send -> ChatScreen detects slash-only draft -> AppModel loads the current conversation's real endpoint -> GatewayApi decodes the array -> filterCommands orders entries -> row/Enter/Tab inserts `/name ` and moves the cursor without invoking send -> explicit send calls AppModel.sendText -> existing input.text path. Turn events update ChatState.running -> ChatHeader passes busy -> BouncingAvatar switches rate without restarting phase -> turn.completed restores idle rate.

Evidence: SC1/SC2 source locations above; `ProtocolTest.theCommandListIsFetchedForTheConversationAndAnOmoOutageIsAGatewayError`, AppModel command-loading test, Compose selection/keyboard tests and frame-clock testcase. This is not a claim that a physical phone executed a real skill in this review.

### Flow 2: Retain two photos without overwriting memo text

Native photo picker or web file input -> existing upload path (raster typing and size limit) -> upload names -> image-only `PUT /api/memo` -> parseMemoPatch validates max two and mediaFile references -> Store.setMemo merges only supplied fields and persists images JSON -> memo.updated publishes the complete saved memo -> clients display references via authenticated media URLs. Text-only/layout-only patches leave images intact. Reopening the gateway reloads saved references. Removing from memo changes references, not shared upload files.

Evidence: `src/memo-images.ts`, `src/store.ts:288-309`, `src/main.ts:422-441`, `web/memo.js`, AppModel.kt:637-729; independently passing `memo-images.contract.test.ts`, memo store migration/reopen tests; AppModel and UI XML; actual screenshot files listed below.

### Flow 3: Question while desktop is absent -> vibrating Android notification

Existing Hub emits method=question action.request -> main publish feeds QuestionNotifications -> visible identified web suppresses delivery -> web hide/close causes pending delivery -> approved app background socket `/ws?role=notify` receives question.notification only, not chat topic traffic -> ConnectionService passes envelope to ReminderNotifier -> real question channel supports vibration -> NotificationManager receives stable tag/id -> ACK only after posting acceptance -> same device reconnect stays quiet after ACK; unresolved unacknowledged notice is reoffered on reconnect; action.resolved removes it from pending.

Evidence: main.ts:117-132,161-213,511-540; question-notifications.ts:49-146; ConnectionService.kt:69-80; ReminderNotifier.kt:31-123; real gateway contract and notifier XML. Stable replacement and only-alert-once prevent repeated state updates from buzzing repeatedly.

## Edge/adversarial review

1. **Third image / malformed reference / traversal / unsupported format:** boundary parser rejects before store mutation; independently passing memo unit/HTTP tests. mediaFile additionally rejects symlinks/non-files; existing media tests passed. No new arbitrary-path read surface found.
2. **Old database / omitted versus empty images:** default migration produces [], omitted fields preserve prior state, [] clears only references; reopen contract and old-schema unit test passed.
3. **Upload or save failure:** Android pending tiles/lock clear in finally and existing displayed images/text remain; AppModel test checks upload refusal and save refusal separately. Web catches errors and preserves prior references. Simultaneous same-field edits remain last-writer-wins, not a newly promised multi-writer merge feature.
4. **Visible, hidden, and disconnected web:** trusted identified web presence gates delivery; actual WS visibility suppression/hide tested, disconnect covered directly by unit test. Ordinary observers/notify sockets cannot claim web presence through the relevant handler branch. Multi-tab any-visible logic inspected; no dedicated multiple-tab runtime test was supplied.
5. **Duplicate/reconnect/foreign ACK/resolution:** repeated action publication deduplicates; unacknowledged reconnect resends; trusted ordinary-web ACK is ignored; approved notify ACK suppresses later reconnect; resolved questions are not replayed. Independently reproduced real HTTP/WS contract.
6. **Android blocked channel:** NotificationManager channel importance NONE results in no post and no ACK; passed actual Robolectric notifier testcase. Device DND/user vibration changes remain OS authority.
7. **Slash list unavailable/malformed; explicit selection:** HTTP 503/malformed-array protocol cases, AppModel failure retry and fresh-OMO invalidation, UI empty results/retry and keyboard selection inspected and present in passing XML. Selection does not auto-send.
8. **System animation disabled:** zero motion then re-enable testcase is passed; no real-device animation scale experiment claimed.
9. **Maintenance and recovery:** new notification synchronization does not replace the guarded native recovery/resume machinery. Native continuity/maintenance contracts pass. Notification ACK state is in-memory, so restart-level exactly-once delivery is not claimed or required.

## Actual screenshot inspection

Opened all seven requested PNG files, not just their filenames:

- P/android/app/build/screenshots/slash-menu.png
- P/android/app/build/screenshots/slash-menu-fold-inner.png
- P/android/app/build/screenshots/memo-photos-full.png
- P/android/app/build/screenshots/memo-photos-full-fold-inner.png
- P/android/app/build/screenshots/memo-photos-uploading.png
- P/.omo/evidence/app-experience/web-memo-desktop.png
- P/.omo/evidence/app-experience/web-memo-mobile.png

Observed: selected slash row, skills/commands source labels, descriptions with expected narrow-screen ellipsis, composer still separate; full memo with two removable thumbnails and disabled 2/2 add control; uploading state clearly identified; no overlapping composer at the captured narrow/unfolded sizes. Android image contents are intentionally generated colored fixtures, not evidence of device network image loading. Web images are actual rendered mascot previews; mobile shows saved memo text and two images, desktop shows the earlier two-image state with empty-text placeholder. These captures support layout, not by themselves persistence. Persistence/broadcast/cap are independently supported by the real gateway test. No new browser run or fresh screenshots were created by this reviewer.

## Direct remove-ai-slops and programming review

Loaded and consulted:

- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- its `references/typescript/README.md`

Applied directly to the diff, added/changed tests and production paths, not by relying on executor prose. No cleanup/refactor was performed: this task permits only a report, and size/style/alternative-design observations cannot become feature blockers without a stated criterion failure.

| Check | Direct finding |
| --- | --- |
| Excessive/useless or removal-only tests | No deletion-only/requested-removal tests in the task deltas. Most tests cover actual outcomes and failure paths. The tiny `memoUpdatedData` projection test at test/unit/memo-images.test.ts:87-109 has low marginal value now that the HTTP/WS contract verifies actual broadcast data. |
| Tautological / implementation-mirroring tests | The motion test at ScreensTest.kt:1128-1180 imports production IDLE_CYCLE_MS/BUSY_CYCLE_MS/SWAY_DP and reproduces the sine formula. It detects the original stuck-rate/event wiring failure, but changing the production busy/idle ratio could move its oracle too. This is a false-confidence NOTE, not evidence the current ratio is wrong: production explicitly uses idle/2. Prefer a black-box timing comparison or independently specified periods when strengthening it. |
| Over-mocking | Android UI image loader substitutes colored fixtures and memo UI tests set UiState directly; these are layout/control tests, not integration proof. The real AppModel test and GatewayApi wire tests cover separate seams, and real HTTP/SQLite/WS contracts cover the server. No claim of Android-on-real-gateway end-to-end success is made. Inherited Inbox UI test wiring mirrors core state and is not new task code. |
| Prose pins | No prompt/document wording pin introduced. Notification titles/text and memo strings asserted against supplied input are shipped-copy/content preservation, not prompt prose tests. |
| Unnecessary extraction / normalization | `memoUpdatedData` at src/memo-images.ts:68-70 is a single-production-caller wrapper and redundant array copy; can be inlined in a later focused cleanup. The main parser extraction has a real boundary/testability role. Reusing mediaFile and the existing upload path is appropriate. Web memo extraction isolates the touched concern. No new speculative parsing framework or normalization layer found. |
| Error handling / trust boundaries | Request memo parsing and media validation are necessary boundary checks. New question class accepts generic Envelope data and narrows it. Android malformed JSON decoding follows the existing pattern; `memo.updated` decode failures are silently ignored and deserve diagnosability consideration, not a demonstrated goal failure. New test harness close/read cleanup contains broad catches, but test process shutdown and owned cleanup execute; no failure was hidden in this run. |
| Complexity / module size | Existing large modules grew: approximate nonblank/noncomment lines: main.ts 526, store.ts 297, web/app.js 1388, AppModel.kt 725, Screens.kt 1391; ScreensTest.kt 1055. New question module 127, memo parser 59, web/memo.js 208. These are maintenance-burden notes; the requested narrow feature gate does not authorize a broad modular refactor or make it a release condition. |
| Duplication / comments / dead code | Some new KDoc and helper comments restate straightforward code; no feature-breaking dead branch identified. `commandsLoading` is populated but list unknown/error state drives the menu. PhotoTile is genuinely reused by memo and composer. No new dependency or unrelated server architecture imported. |
| Async / nondeterminism | New contracts use exact WS events/buffered event collectors and bounded timeouts, not fixed sleeps. Frame clocks and Robolectric looper time advancement cover actual animation/debounce behavior. Existing contract fixtures use isolated temporary roots and owned-process teardown. AppModel photo busy handling serializes local photo changes; server independent-field patches are synchronous at read/merge/write. No CAS/merge guarantee for simultaneous same-field edits is claimed. |
| Security / scope | New routes inherit the approved-device LAN gate; question delivery is registered on approved device notify connections. Reference validation reuses flat-file raster/no-symlink restrictions. No added executable image format, arbitrary path, or unauthenticated LAN notification consumer found. |

### Separate code-review-report coverage check

The input did not name or supply an app-experience code review report or notepad path. I enumerated P/.omo review artifacts and searched the parent for a notepad filename; the review artifacts found were older session-continuity/research reports, not this task's code review. P/.omo/evidence/app-experience contains verification.md, release-candidate.json, fixture sources, build and web screenshots, but no separate code review report. Therefore I CANNOT confirm a prior code-review report explicitly covered these two skills or the required overfit/slop categories. The direct coverage above is my own work and is not misrepresented as a prior report. Record this as an exact evidence gap; do not invent a path or a separate approval. B1 is the gate blocker; this missing input is not used to manufacture an additional feature failure.

## Exact evidence gaps and non-blocking notes

1. Separate task code-review report and notepad: no path supplied, none found in the scoped searches; prior-report skill coverage cannot be confirmed.
2. Physical phone install, delivery with the app backgrounded on actual hardware, and hardware vibration: unverified. ADB offline/discovery status and the unanswered physical-device question timeout are executor-reported; no ADB or external device operation performed here. release-candidate.json explicitly records physicalDeviceVerified=false and deployed=false.
3. Android live integration: inherited GatewayLiveTest is skipped and its fixture absent as documented. App XML, core wire tests, source trace and real server contracts are not labeled as a full Android/real-server end-to-end run.
4. APK cryptographic signature verification: parent reports v2 success, but no raw aapt/apksigner receipt was provided in the inspected app-experience directory; reviewer reproduced checksum, ZIP integrity, Gradle-output identity and build metadata only.
5. Actual browser interaction transcript and WEB_QA_CLEANED receipt: verification.md and fixture source describe the run; the screenshots exist and were visually inspected. The cleanup marker exists in the fixture source, not a retained runtime transcript in that directory. I do not count its mere source presence as proof it was emitted. Real memo integration/persistence was independently reproduced by the contract test.
6. Same-field concurrent memo writes are last-writer-wins. In-flight image updates intentionally defer remote image changes; no cross-device CAS/merge test exists. That hardening was not a stated goal and is not a blocker.
7. Inherited Android inbox UI will have no decision endpoint on this main-only server. Its client fallback still permits ordinary chat-card answers when no decision is loaded (`Decisions.kt:435-444`, AppModel.kt:603-626). Do not import the unrelated routing server to address this inherited compatibility limitation as part of these five changes.
8. Compiler availability in R is a tooling gap worked around read-only as documented; the exact `bun run test:all` wrapper itself did not succeed in R, although all its checks succeeded independently. No hidden retry of a failing test suite was used.

## Checked artifact inventory

### All tracked changes against de1e624 (R)

- android/README.md
- android/app/build.gradle.kts
- android/app/src/main/AndroidManifest.xml
- android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt
- android/app/src/main/kotlin/dev/zigmini/app/ConnectionService.kt
- android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt
- android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt
- android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt
- android/app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt
- android/app/src/test/kotlin/dev/zigmini/app/ReminderNotifierTest.kt
- android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt
- android/build.sh
- android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt
- android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt
- android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt
- package.json
- src/main.ts
- src/protocol.ts
- src/store.ts
- test/unit/memo-store.test.ts
- web/app.js
- web/index.html
- web/style.css

### All untracked source/docs/tests (R, before this report)

- android/DESIGN.md
- android/app/src/test/kotlin/dev/zigmini/app/AppModelTest.kt
- android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt
- android/core/src/main/kotlin/dev/zigmini/core/QuestionNotifications.kt
- android/core/src/test/kotlin/dev/zigmini/core/DecisionStateTest.kt
- android/core/src/test/kotlin/dev/zigmini/core/ProtocolTest.kt
- android/core/src/test/kotlin/dev/zigmini/core/QuestionNotificationsTest.kt
- android/core/src/test/kotlin/dev/zigmini/core/SlashCommandsTest.kt
- src/memo-images.ts
- src/question-notifications.ts
- test/contract/memo-images.contract.test.ts
- test/contract/question-notifications.contract.test.ts
- test/contract/question-notifications.harness.ts
- test/unit/memo-images.test.ts
- test/unit/question-notifications.test.ts
- web/DESIGN.md
- web/memo.js

### Other directly consulted evidence/context

- P/.omo/evidence/app-experience/verification.md (read fully)
- P/.omo/evidence/app-experience/release-candidate.json (read fully; all 40 source hashes and APK hash compared independently)
- P/.omo/evidence/app-experience/real-web-fixture.ts
- P Android XML, screenshots, APK/Gradle metadata/merged manifest at exact paths above
- A Android counterparts for inherited/task-delta comparison
- R/AGENTS.md, tsconfig.json, src/media.ts, relevant src/hub.ts command/action paths, test/contract/harness.ts
- Skill files at exact paths above

## Report location and review write policy

Consulted agentToolkit.status using the SDK in a JavaScript evaluation in R. It returned `ULW_LOOP_PLAN_MISSING` and no currentAttemptDir. Therefore the required fallback location is used:

`R/.omo/evidence/app-experience-gate-review.md`

No implementation file, git commit, deployment, external service or production data was modified. This report is the sole intentional persistent review artifact.
