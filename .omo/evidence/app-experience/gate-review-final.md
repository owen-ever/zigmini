# App experience DELTA gate review

- recommendation: APPROVE
- confidence: High for E1 closure and delta isolation; moderate-high for the carried-forward feature findings, with the physical-device and evidence limitations below unchanged.
- blockers: []
- date: 2026-10-01
- reviewer: omo-native-gate-reviewer / st_01a0f717
- scope: Corrected locked source artifact only. This is not authorization to deploy or install.

## originalIntent

The user wanted Android slash command/skill discovery, actual twice-idle Zig motion while work is running followed by idle motion, at most two retained memo images, Android work-question notifications when there is no visible web Zig, and vibration requested for every app notification. Preserve deployed same-parent continuity and unrelated work; keep Android tooling Docker-only and production untouched.

## desiredOutcome

A matching, reviewable source bundle for the existing 0.7.0-beta.3 / code 5 APK, supporting those five behaviors without overstating real-device verification. This delta task specifically repairs the prior review-copy corruption and executable-mode loss, without changing implementation, tests, APK, or deployment.

## userOutcomeReview

APPROVE the corrected review artifact. The only previous blocker, B1/E1, is closed: all 40 manifest paths now match the parent implementation by content hash, exact bytes, and permissions. The corrected Korean label matches the implementation, and the Docker build entry point is executable again. Reconstructing just those two former defects in memory reproduces the prior review's complete tracked-diff hash exactly. There is no additional source delta.

SC1-SC5 remain supported to the same verification boundary as the initial independent review. C1-C5 findings remain valid; the previous C2 concern about unrelated copy corruption is resolved. No new success-criterion failure was demonstrated. The physical phone installation, real-device background delivery, and hardware vibration remain explicitly unverified because the offline-ADB question was unanswered. Approval does not convert channel configuration into hardware proof or authorize deployment.

## Paths and prior review

- R: `/Users/janos/Developer/zigmini-gateway-wt/app-experience-review-20261001`
- P: `/Users/janos/Developer/zigmini-gateway-wt/app-experience-20261001` (read-only)
- Initial review: `P/.omo/evidence/app-experience/gate-review-initial.md`, read fully.
- Initial review SHA256: `bd8049ce579a3961f4d0e4fd02aa9421237d42a36b96600457bbdb2b10396077`.
- Before this report replacement, R's prior report was byte-identical to that preserved P artifact.
- Release manifest: `P/.omo/evidence/app-experience/release-candidate.json`, read fully.
- QA matrix/executor evidence: `P/.omo/evidence/app-experience/verification.md`, read fully.
- Both worktree HEADs resolve to `de1e62458b637c5ee96a9920c9bdc85db2e3014d`.

## E1: independent verification and exact delta audit

### All 40 source paths

Independently loaded the release manifest and checked every entry against both worktrees with SHA256, direct byte comparison, and POSIX permission comparison. Also reproduced the checks using the workstation's `shasum -a 256` and `stat -f %Lp`, rather than accepting the parent's parity assertion.

| Check | Result |
| --- | --- |
| Parent hash versus release manifest | 40/40 match; 0 mismatches |
| Review hash versus release manifest | 40/40 match; 0 mismatches |
| Review versus parent bytes | 40/40 identical; 0 mismatches |
| Review versus parent permissions | 40/40 identical; 0 mismatches |
| build.sh permissions | P=0755, R=0755; executable bit present |
| Other manifest path permissions | P=0644, R=0644 |
| Tracked changes plus untracked source paths versus manifest | Exact 40-path set: 23 tracked changes, 17 untracked source/docs/tests |
| Additional nonignored changed paths | Only the pre-existing gate report path, now replaced by this fresh report |
| `git --no-pager diff --summary de1e624` | Empty: no remaining mode delta |
| `git --no-pager diff --check` | Exit 0 |
| `bash -n android/build.sh` | Exit 0; syntax only, no Docker or build invocation |

### Screens.kt correction

`R/android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:967` now contains:

```kotlin
    "context_changed" to "질문 이후 새 지시가 추가됐습니다",
```

The restored syllable is U+B410. Screens.kt contains zero U+FFFD replacement characters. Its current SHA256 is `be78f38786e9a53e963d9402675cf99382b464437d68b3bcbe129551844e2901`, identical to P and the release manifest.

Replacing only that syllable in only that label with three U+FFFD characters, entirely in memory, reproduces the initial review's Screens.kt SHA256 exactly:

`b37080eeaba00f8f5ec86ba3df58a85b790983e536cb42c579ccc2b2b770af22`.

### build.sh correction

`R/android/build.sh` and P both have mode 0755. Content remains identical with SHA256:

`afbbc57f50587919c4e8487e048e12c2fccaa7987438dc3da04a0b3e89f23e8f`.

Read the script directly: Android Gradle invocations remain inside its Docker runner. No build entry point was executed; doing so would violate this delta review's no-container constraint.

### Whole tracked diff attribution

Current `git --no-pager diff de1e624` SHA256:

`8547ed920a89cdf3ef68e067184061c2ce3f518b7038bb456585a3fe438b3273`.

In memory only, restored the old corrupted label and its Git blob hash in that diff, and restored build.sh's former `100755 -> 100644` mode header. The resulting complete diff SHA256 is:

`d83adf28822cdb3f1eef951c12ec8bd951a4428b805b63eb77618ae2f4e7118c`.

This exactly matches the initial independent review's recorded full tracked diff. Together with unchanged hashes for all 17 untracked manifest paths and the exact changed-path inventory, this establishes that only the two E1 corrections separate the reviewed source snapshots. No implementation or test change is hidden by the corrected report copy.

One initial inspection-script assertion used an incorrect guessed full label and failed after completing the 40-path parity loop. I then read the actual source label and corrected the inspection script only. The successful reconstruction above uses the actual line. This was a reviewer-script error, not a source or test failure; no product file was edited.

## APK and retained evidence inspected directly

- `P/android/dist/zigmini-debug.apk`: 12,149,786 bytes; independently reproduced SHA256 `dc4c4ba460112413e510879090b3c916ecf0334d595d27ebee756b515fd659c4`.
- Byte-identical to `P/android/app/build/outputs/apk/debug/app-debug.apk`.
- ZIP integrity check returned no bad entry; AndroidManifest.xml and classes.dex exist.
- Read `P/android/app/build/outputs/apk/debug/output-metadata.json`: dev.zigmini.app, 0.7.0-beta.3, code 5.
- Read `P/android/app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml`: version agrees, min26/target36, VIBRATE and notification/service permissions present. This is merged-manifest evidence, not an independently decoded binary APK manifest.
- Parsed all nine `P/android/core/build/test-results/test/TEST-*.xml`: 46 tests, 0 failures, 0 errors, 1 inherited environment skip; 45 passed.
- Parsed all four `P/android/app/build/test-results/testDebugUnitTest/TEST-*.xml`: 50 tests, 0 failures, 0 errors, 0 skips; Screens=33, AppModel=8, ReminderNotifier=7, Attachments=2.
- Verified the actual XML testcases for idle/busy/idle motion, disabled system motion, slash discovery/retry, memo behavior, question replacement/blocked channel, channel migration, and ongoing notification vibration. Counts alone were not used as proof of feature approval.
- Opened all seven PNGs listed below. Slash rows, skill/command labels, narrow/unfolded layout, two memo tiles with remove controls and disabled add state, uploading state, and web memo/composer separation agree with the QA matrix. Android colored tiles are layout fixtures, not proof of physical-device image loading.

No unaffected test suite, compiler/build suite, browser fixture, or Android container was rerun. The prior independent review's 151 unit / 37 contract test passes and TypeScript, JavaScript syntax, and in-memory build results are carried forward because their source/test inputs did not change. They are not represented as executions by this delta reviewer. The known `bun run test:all` wrapper failure in R (`tsc: command not found`, exit 127) remains an environment limitation; the initial reviewer separately completed its component checks using the parent's existing compiler read-only.

## Success criteria and constraints

IDs retain the initial review's mapping; no new release requirement is introduced.

| ID | Requirement | Delta disposition and direct evidence |
| --- | --- | --- |
| SC1 | Android slash command and skill discovery | Remains supported. Read Screens.kt:317-463 and AppModel.kt:735-752: menu/filter/selection and fetch/retry remain intact, selection inserts rather than sends. Relevant XML and both slash PNGs inspected. |
| SC2 | Actual 2x busy motion and return to idle | Remains supported. Screens.kt:619-659 uses 2000ms idle and idle/2 busy with continuous phase and motion scale. Read the real AppModel-driven frame-clock test; its passed testcase is at ScreensTest XML:35, disabled motion at XML:6. Test-oracle limitation remains a note below. |
| SC3 | Retain at most two memo images | Remains supported. Read server parser, store diff, native upload/save/remove, web memo code, and real HTTP/WS/restart contract. Cap/reference errors, omitted versus empty images, text preservation, shared-upload retention, and failure behavior remain unchanged; matrix/XML/PNG evidence persists. |
| SC4 | App work-question notification when no visible web Zig | Remains supported. Read QuestionNotifications, main.ts presence/notify/ACK wiring, and actual contract. Trusted web suppression, hidden-web delivery, deduplication, reconnect, invalid ACK and resolution logic remain unchanged. Prior disconnect/unit findings are carried forward, not relabeled as a fresh runtime experiment. |
| SC5 | Request vibration for every app notification | Remains supported at configuration boundary. Read notifier and its seven tests: reminder, question and ongoing connection channels request nonzero vibration with alert-capable importance. Posted-channel assertions and permissions support the request, not motor behavior. |
| C1 | Preserve deployed same-parent continuity | Unchanged. Same base, same source inputs and exact prior diff except E1. Read main.ts recovery diff: generation/readiness and maintenance guard remain around resumeUi. Prior independent continuity/maintenance regression findings remain valid. |
| C2 | Preserve unrelated user work | E1 corruption concern resolved. Exact source/diff identity established; no source edits performed by this reviewer and no routing server imported. |
| C3 | Docker-only Android/JDK/Gradle tooling | Honored. Read script/artifacts only; no Android/JDK/Gradle invocation, installation, or container start. |
| C4 | No live DB access or production mutation/deploy/install | Honored during this review. No DB was opened; no commit, deploy, installation, external message, or production operation performed. Historical no-deployment status remains declared in the manifest, not independently audited against production. |
| C5 | Clean owned temporary runtimes; preserve code/evidence | Honored. This delta review started no standalone runtime/container/browser/test fixture and owns nothing to tear down. The only intentional persistent write is this report; original report remains preserved at P. Prior cleanup evidence limitations remain noted below. |
| E1 | Review artifact matches implementation behind supplied evidence | PASS. All 40 content hashes, bytes and modes agree; exact old-diff reconstruction isolates the two corrected defects. |

The initial adversarial findings remain applicable: malformed/third/traversal memo references, legacy-store migration, omitted/empty images, upload/save refusal, visibility changes, duplicate/reconnect/foreign ACK/resolution, blocked notification channels, command-load failure, disabled animation, and guarded recovery. This correction changes none of those paths or their tests. No new adversarial class arises from restoring a source string and executable permission.

## Direct remove-ai-slops and programming check

Loaded and consulted directly:

- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Applied their review criteria myself to the reconstructed delta, corrected production label/build script, and the feature production/test paths listed above. Their cleanup/refactoring workflows were not executed: only the report may be written. No style preference or speculative hardening is treated as a feature blocker.

| Criterion | Direct finding |
| --- | --- |
| Excessive/useless tests | No test was added or changed by the correction. The existing memoUpdatedData projection test at test/unit/memo-images.test.ts:87-109 has low marginal value alongside the real HTTP/WS contract. NOTE, not an E1 or feature failure. |
| Deletion-only or tests merely verifying removal | None introduced by the delta; no such pattern in the feature tests directly revisited. No prose/string-removal test was added to certify the copy repair. |
| Tautological or implementation-mirroring tests | ScreensTest.kt:1128-1180 calculates its expected sine position using production cycle/amplitude constants. It can detect event/rate wiring errors but is a coupled oracle for the required ratio. Current production independently reads idle/2, so this is an unchanged false-confidence NOTE, not evidence of a broken 2x behavior. |
| Over-mocking/integration honesty | Memo UI fixtures set state and use colored images; they do not prove phone networking. The real HTTP/SQLite/WS contract exercises upload, saved state, broadcast, restart, invalid input and retained shared files. Notifier tests inspect NotificationManager channels. Evidence boundaries remain explicit. |
| Prose/prompt pinning | No prose/prompt/removal pin in the revisited feature tests. Assertions on notification content supplied as fixture input verify content preservation, not prompt wording. |
| Unnecessary extraction/parsing/normalization | No extraction or normalization introduced by the correction. Confirmed memoUpdatedData has one production caller and copies its image array unnecessarily; low-value helper NOTE. Memo input parsing validates real HTTP/media boundaries; the new image cap is not merely cosmetic normalization. |
| Errors and trust boundaries | Revisited parser rejects malformed/reference input; source reuses media validation. Contract harness contains broad reader/teardown catches and casts, which can reduce diagnosability. They are unchanged and not evidence of a failed goal; do not claim flawless strict-programming compliance. |
| Async/determinism | Revisited contracts use a preinstalled buffered WS event listener, exact event/barrier waits and bounded timeouts. No fixed sleep is used in these contracts. Animation tests advance the test frame clock for the timing behavior under test. No new async path or timing test was introduced by the delta. |
| Complexity, duplication, dead code, boundary layering, performance | The correction adds no helper, dependency, branch, layer or runtime cost. Previously documented large-module/comment/commandsLoading maintenance notes remain notes; this gate does not authorize a broad refactor. No new scope drift found. |

### Prior report skill-coverage confirmation

The supplied initial gate report explicitly has a "Direct remove-ai-slops and programming review" section covering excessive/useless and removal-only tests, tautology/implementation mirroring, over-mocking, prose pins, unnecessary extraction/normalization, errors, complexity, duplication/dead code, async, security and scope. Its listed maintenance notes agree with the directly revisited examples above.

A distinct task code-review report and notepad path are still not supplied. The scoped `.omo` artifact search found the initial gate and older unrelated review reports, not a separate app-experience code-review/notepad artifact. Thus I can confirm skill coverage in the supplied initial gate report, but cannot claim a separate code review had that coverage. This remains an exact non-blocking evidence gap from the prior review, not a newly invented release criterion.

## Exact evidence gaps and unchanged notes

1. **Physical device:** no verified APK install, hardware vibration or actual-phone background delivery. The user did not answer the offline-ADB question. No device operation was attempted here; manifest still declares physicalDeviceVerified=false and deployed=false.
2. **Android live integration:** `TEST-dev.zigmini.core.GatewayLiveTest.xml` still skips `realGatewayAuthInboxCasNativePermissionRestartAndRegressions`. Unit/Robolectric/server-contract evidence is not a complete Android-to-real-server end-to-end run.
3. **Separate review/notepad:** no named or discovered separate app-experience code-review report or notepad in the scoped evidence; prior coverage cannot be attributed to a nonexistent report.
4. **APK signature receipt:** raw aapt/apksigner output is not in the inspected evidence directory. Verification.md reports v2 success, but this reviewer independently verified hash, ZIP integrity, output identity and build metadata only.
5. **Web run/cleanup transcript:** actual PNGs are present and inspected; no retained interaction transcript or emitted WEB_QA_CLEANED receipt is supplied in that evidence directory. Prior real gateway contract results remain valid; this delta does not re-prove historical browser teardown.
6. **Prior command receipts:** server suite/compiler/build successes are retained in the independent initial report, not rerun here. No new standalone raw log was supplied with this correction. This follows the explicit delta-only instruction, rather than presenting fresh execution evidence that does not exist.
7. **Unchanged maintenance limits:** motion-test constant coupling, tiny broadcast wrapper/test, broad harness catches, same-field last-writer-wins memo behavior, and inherited inbox endpoint compatibility are not newly demonstrated success-criterion failures. No unrelated cleanup or server import is required for this approval.

## Checked artifact inventory

### All source paths: hashes, exact bytes and modes checked in both P and R

Every path below equals its recorded hash in release-candidate.json. All modes are 0644 except android/build.sh (0755).

```text
android/DESIGN.md
android/README.md
android/app/build.gradle.kts
android/app/src/main/AndroidManifest.xml
android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt
android/app/src/main/kotlin/dev/zigmini/app/ConnectionService.kt
android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt
android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt
android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt
android/app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt
android/app/src/test/kotlin/dev/zigmini/app/AppModelTest.kt
android/app/src/test/kotlin/dev/zigmini/app/ReminderNotifierTest.kt
android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt
android/build.sh
android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt
android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt
android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt
android/core/src/main/kotlin/dev/zigmini/core/QuestionNotifications.kt
android/core/src/test/kotlin/dev/zigmini/core/DecisionStateTest.kt
android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt
android/core/src/test/kotlin/dev/zigmini/core/ProtocolTest.kt
android/core/src/test/kotlin/dev/zigmini/core/QuestionNotificationsTest.kt
android/core/src/test/kotlin/dev/zigmini/core/SlashCommandsTest.kt
package.json
src/main.ts
src/memo-images.ts
src/protocol.ts
src/question-notifications.ts
src/store.ts
test/contract/memo-images.contract.test.ts
test/contract/question-notifications.contract.test.ts
test/contract/question-notifications.harness.ts
test/unit/memo-images.test.ts
test/unit/memo-store.test.ts
test/unit/question-notifications.test.ts
web/DESIGN.md
web/app.js
web/index.html
web/memo.js
web/style.css
```

### Other inspected artifacts

- `R/AGENTS.md`
- Initial report, manifest and verification matrix at exact P paths above.
- APKs, output-metadata.json and merged manifest at exact P paths above.
- `P/android/core/build/test-results/test/TEST-dev.zigmini.core.{ChatImagesTest,ChatStateTest,DecisionStateTest,GatewayLiveTest,ImagesTest,ProtocolTest,QuestionNotificationsTest,ReminderTest,SlashCommandsTest}.xml`
- `P/android/app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.{AppModelTest,AttachmentsTest,ReminderNotifierTest,ScreensTest}.xml`
- `P/android/app/build/screenshots/slash-menu.png`
- `P/android/app/build/screenshots/slash-menu-fold-inner.png`
- `P/android/app/build/screenshots/memo-photos-full.png`
- `P/android/app/build/screenshots/memo-photos-full-fold-inner.png`
- `P/android/app/build/screenshots/memo-photos-uploading.png`
- `P/.omo/evidence/app-experience/web-memo-desktop.png`
- `P/.omo/evidence/app-experience/web-memo-mobile.png`
- Skill files at the exact paths above.

## Report location and write policy

Consulted `agentToolkit.status()` through the SDK in a JavaScript evaluation from R, reading `s.result?.currentAttemptDir`. It returned undefined and `ULW_LOOP_PLAN_MISSING` for this child session. No plan was created. Required fallback:

`R/.omo/evidence/app-experience-gate-review.md`

This fresh report replaces only the review-tree report after verifying that the original was preserved byte-for-byte at the supplied P path. No source, tests, APK, parent artifact, git commit, deployment, installation or production database was changed. No children or temporary runtimes were started.
