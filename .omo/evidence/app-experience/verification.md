# App experience verification, 2026-10-01

Worktree: `fix/app-experience-20261001`, based on deployed continuity commit
`de1e624`. Implementation commit `b3ef732` is now installed in production.

## Completed checks

- `bun run test:all`: TypeScript check passed; 151 unit tests / 515 assertions
  and 37 contract tests / 158 assertions passed. Exit 0.
- `node --check web/memo.js`, `node --check web/app.js`, and
  `git diff --check`: passed in the same command, exit 0.
- `bun build src/main.ts --target=bun --outdir .omo/evidence/app-experience/build`:
  passed, 18 modules.
- `./android/build.sh test`: Docker-only Gradle build passed. XML reports contain
  45 passed tests, 0 failures, 0 errors, and 1 existing environment-gated
  `GatewayLiveTest` skipped. This is not evidence of Android live integration.
- New real-gateway memo contract test uploads two PNGs through HTTP, observes
  `memo.updated`, preserves images across text/layout patches and gateway
  restart, rejects a third/traversal reference, clears memo images, and verifies
  shared upload files remain readable.
- New real-gateway question contract tests visible-web suppression,
  hide/disconnect delivery, paired-device notify-only routing, reconnect,
  acknowledgement, and resolution.
- `./android/build.sh screens`: app compile and 50 Robolectric tests passed
  (33 screen, 8 AppModel, 7 notification, 2 attachment tests), with no skips.
  Reports: `android/app/build/test-results/testDebugUnitTest/TEST-*.xml`.
- The first app compilation found the wrong package for
  `withInfiniteAnimationFrameNanos`; it was corrected to `animation.core`.
  Initial notification assertions incorrectly inspected the pre-channel
  `Notification.vibrate` field, which AndroidX clears for channel notifications.
  They now assert the actual notification's channel ID, vibration enablement,
  pattern and alert-capable importance. A Compose assertion was moved into
  `runOnIdle` to await the pending effect without a sleep.
- The real AppModel/Compose frame-clock test passes idle -> busy -> idle
  positioning at 2000/1000/2000 ms cycles. A separate test verifies disabled
  system motion remains still and resumes when enabled.

## Android QA matrix

Artifacts below are relative to this worktree. XML files are under
`android/app/build/test-results/testDebugUnitTest/`; PNGs are under
`android/app/build/screenshots/`. The parent opened and visually inspected
the listed narrow and unfolded screenshots after the passing run.

| Scenario | Expected and observed | Evidence | Verdict |
| --- | --- | --- | --- |
| Slash list, filtering, tap/keys, failure/retry | Inserts selected command without sending; retries load failure | `TEST-dev.zigmini.app.ScreensTest.xml`, `slash-menu.png`, `slash-menu-fold-inner.png` | PASS |
| Busy animation | Two times idle speed during actual AppModel turn events; returns to idle speed | `TEST-dev.zigmini.app.ScreensTest.xml` | PASS |
| System motion disabled | No movement at zero scale, resumes when enabled | `TEST-dev.zigmini.app.ScreensTest.xml` | PASS |
| Memo upload, max two, remove, failures, remote update | Two retained references; failure preserves prior text/images | `TEST-dev.zigmini.app.AppModelTest.xml`, `TEST-dev.zigmini.app.ScreensTest.xml`, `memo-photos-full.png`, `memo-photos-full-fold-inner.png`, `memo-photos-uploading.png` | PASS |
| Question delivery and acknowledgement | Posts via NotificationManager; replacement and blocked-channel behavior are checked | `TEST-dev.zigmini.app.ReminderNotifierTest.xml`, `test/contract/question-notifications.contract.test.ts` | PASS |
| All notification classes request vibration | Each posted notification uses a versioned, vibrating, alert-capable channel; ongoing updates alert only once | `TEST-dev.zigmini.app.ReminderNotifierTest.xml` | PASS |

The image loader uses generated colored bitmap fixtures in Compose captures;
these prove layout/loading/removal controls, not physical device network access.

## Web visual and interaction check

An owned headless Chrome profile used `web-ui-fixture.ts`, not production.
The real web assets were rendered at desktop and emulated iPhone 14 sizes.
Both screenshots were visually inspected in the parent session: the memo,
two previews, remove buttons and composer remained separate and readable.

The parent selected two existing launcher PNG files through the real file
input, observed `2/2` and the disabled add button, attempted a third file and
observed rejection without replacement, removed the first image, reloaded,
and observed the remaining `1/2` and unchanged memo text.

This UI fixture substitutes memo HTTP storage and model state. It is not proof
of full production integration. Its incomplete model response and the headless
microphone permission caused unrelated visible errors; neither is claimed as
passing. Backend persistence is covered separately by the real HTTP contract.

The owned browser, temporary profile and both fixture-server attempts were
closed/removed. The fixture source and build artifacts are retained as evidence.

## Pending checks and environment limits

- Final delta gate review APPROVED the exact 40-file source/mode snapshot.
  The initial review-copy-only encoding and mode defects were corrected;
  no implementation change or APK rebuild was needed for that correction.
- The user enabled wireless debugging. The verified primary APK was installed
  with `adb install -r`; the phone changed from 0.1.0/code 1 to
  0.7.0-beta.3/code 5. The real app opened with its existing registration,
  conversation and GPT-6 Astra model intact. Its screenshot remains local.
- The real primary connection notification uses connection_v2, importance 3,
  vibration enabled and pattern [0,250]. Android's vibrator_manager records
  a FINISHED NOTIFICATION effect for dev.zigmini.app at 19:59:46, with a 250ms
  played step (289ms total recorded duration). This is actual device service
  evidence, not a claim that a human confirmed the sensation.
- Further physical slash/memo/question scenarios await an unlocked phone.
  A separate QA package, dev.zigmini.app.qa20261001, was installed to avoid
  changing the user's conversation, memo or stored server credentials. The
  phone locked, then the owned ADB transport became offline. A user unlock
  request and reconnect discovery are pending. QA-package removal is mandatory
  after the physical tests; it has not yet been possible while offline.
- The harness cannot locate TypeScript or Kotlin LSP executables. Compiler
  checks are used instead; no host JDK/Gradle/Android SDK was installed.

## Final APK and actual web integration

- APK: `android/dist/zigmini-debug.apk`, application ID `dev.zigmini.app`,
  version `0.7.0-beta.3` / code `5`, min SDK 26, target SDK 36.
- SHA256: `dc4c4ba460112413e510879090b3c916ecf0334d595d27ebee756b515fd659c4`.
- Docker aapt/apksigner verification exited 0; v2 signature verified.
  Certificate SHA256: `44a8efab58b5880055a92d0f5557c1bd71a9d4716e3501e0ac508bf91b8b36e3`.
- The parent then repeated the web flow against the ACTUAL isolated gateway
  (`real-web-fixture.ts`; only OMO RPC was a controlled fixture). Real uploads,
  SQLite memo storage, and websocket broadcast were used. It saved two images
  and text, awaited the exact `memo.updated` event before reloading, confirmed
  text plus both references, rejected a third image, removed one, and confirmed
  the remaining reference and text after another reload.
- Screenshots: `.omo/evidence/app-experience/web-memo-desktop.png` and
  `.omo/evidence/app-experience/web-memo-mobile.png`; both were visually
  inspected and had no layout overlap or fixture error banner. This supersedes
  the earlier mock HTTP fixture limitation for memo integration.
- Owned browser/profile closed; isolated web gateway emitted WEB_QA_CLEANED
  and exited 0 after SIGINT.

## Production application

- Maintenance branch fast-forwarded from de1e624 to b3ef732; its unrelated
  deleted task records and untracked continuity evidence were preserved.
- Ran only `COMPOSE_PROJECT_NAME=zigmini-gateway ./deploy.sh`. Exit 0.
  Full command receipt: `deploy-receipt.json`.
- In-container DB backup:
  `gateway-data/backups/predeploy-20261001-201558.sqlite`.
  No host connection to live SQLite was made.
- Container changed from b855034e6437 to 8db8bf5bf558.
  New image: sha256:8987ee1ee56f75ace46a02d93a60bdbbb619e93c962a09ae217a4137cc25f7e0.
- Post-deploy health: ok=true, omo=ready, busy=true, maintenanceHeld=false.
  Bridge 16616 and native 16619 retained their original 17:18:39 start time;
  the same parent continued using tools. Neither was restarted.
- Deployed main/store/memo-images/question-notifications/web-memo file hashes
  equal the reviewed release-candidate hashes. The memo API exposes images=[];
  the user's memo text was neither displayed nor modified by this check.
- Temporary native-PID monitor was stopped after these preservation checks.
- The clean duplicate review worktree was removed without forcing away local
  edits; implementation and both review reports remain preserved here.

## Release verification and remaining device blocker

- Existing CI covered main and PRs only. Commit 5d33b30 adds version-tag pushes
  to the same unchanged unit/contract jobs. Bun's YAML parser verified that
  the original triggers remain present.
- Branch fix/app-experience-20261001 and new tag v0.7.0-beta.3 were pushed.
  No existing published tag was changed.
- GitHub run 36857518555 completed successfully for exact tag commit
  5d33b309ad3dd8ebe7fa3dc67f65777d0574b2b0: unit and contract both succeeded.
  The official run/job result is preserved in ci-receipt.json.
- The unlock question expired unanswered. Reconnect and mDNS attempts did not
  recover device access. The isolated phone gateway and owned relay/FIFO were
  stopped and removed rather than left running. The throwaway QA build directory
  was removed after archiving its APK locally with a matching checksum.
- Remaining: physical slash/memo/background-question scenarios and removal of
  dev.zigmini.app.qa20261001 (plus checking the owned reverse mapping). These
  require the user's phone to be unlocked and reachable by wireless debugging.
  This is not recorded as full task completion.
