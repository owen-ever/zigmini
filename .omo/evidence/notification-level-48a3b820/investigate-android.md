# Android notification-level investigation

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Branch observed: `feat/notification-level-48a3b820`.

This is a repository-read investigation, not an implementation or runtime verification.
No tests, builds, gateway requests, device operations, or notifications were run.
The worktree already had a modified `docs/patch-notes-next.md`; this investigation leaves it untouched.
All paths below are relative to the worktree unless prefixed with `~`.
Proposed names and behavior below are recommendations, not existing APIs.

## Required contract

- Exactly two shared, gateway-persisted values: `inbox-only` (default) and `all-replies` (inbox included).
- Both web settings and Android work status change the same gateway value. Do not store the authoritative value in browser local storage or Android preferences.
- All-replies means every completed individual main/work agent reply, not just the last response of a turn or the final work report.
- User messages, thinking, tool progress, and streaming fragments produce no reply notification.
- One logical reply produces one notification per enrolled device, including across retry/reconnect. Separate replies with identical text remain separate.
- Preserve explicit `POST /api/notify`, schedules, routine delivery, and vibration-only channel behavior.

The requested scope is also recorded in `docs/patch-notes-next.md:755-762` (improvement 175). Improvement 173 is a separate, already implemented Android gateway-picker change (`docs/patch-notes-next.md:747-753`).

## Android work status and improvement 173

| Evidence | Current behavior and consequence |
| --- | --- |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:538-548` | The status view replaces chat beneath the same header. It renders `StatusGatewayList`, then weighted `WorkStatusPanel`, and returns before the composer. Put the new notification-level control in this branch; do not confuse it with the connection-management screen. |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/StatusGateways.kt:27-40` | Picker appears only for more than one gateway. Active-gateway taps have no target. Only the active gateway has chat-connection status. |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/StatusGateways.kt:44-65` | Picker uses `UiState.gateways`/`activeGateway`, disables taps while busy, and delegates selection. Keep these rules unchanged. |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:426-430,462-477` | `selectGateway` reuses `activate`. Activation saves the selected gateway, stops chat, cancels the old session job, creates a fresh API/session/state, and refreshes. |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:297-299,332-345` | Session-scoped jobs and captured API references prevent old-gateway operations from being redirected. TTS preference is phone-local and per gateway; it is not a suitable persistence source for the new shared mode. |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:573-595` | Chat reset clears status state and closes the status view. New mode read/write state must reset on gateway activation rather than retaining the previous gateway's value. |
| `android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt:68-70,98-100,114-117` and `ui/Screens.kt:200-215` | Real UI actions bind `AppActions` to `AppModel`; Compose observes the model's state. Add the mode callback through the same route. Here `ui/Screens.kt` is under the same app Kotlin directory. |

The mode control must remain visible with **one** gateway. Do not place it inside `StatusGatewayList`'s multiple-gateway condition.

Existing 173 regressions:

- `android/app/src/test/kotlin/dev/zigmini/app/StatusGatewaysScreenTest.kt:32-86`: 390 x 844 dp Robolectric surface, selected rows, alternate selection, active no-op, single-gateway hiding, and two PNG captures.
- `android/app/src/test/kotlin/dev/zigmini/app/GatewayIsolationTest.kt:111-128`: selecting the active gateway keeps status open; selecting another closes it.
- `android/app/src/test/kotlin/dev/zigmini/app/StatusGatewaysGuardTest.kt:24-44`: visibility, target, and connection-label guard functions.

## Settings APIs and model synchronization

There is a reusable persistence and synchronization pattern, but copying the voice write authorization would prevent the requested Android editing.

| Evidence | Current behavior and implementation implication |
| --- | --- |
| `src/store.ts:504` and `src/store.ts:1038-1044` | Existing `settings` table and `getSetting`/`setSetting` support gateway persistence without introducing a device preference store. A missing mode key should read as `inbox-only`. |
| `src/voice-api.ts:37-54` | Voice setting exposes GET and PUT, validates JSON, persists via its setting object, and publishes `voice.updated`. PUT explicitly rejects untrusted app-port requests. Use the shape, not that restriction. |
| `src/main.ts:595-618,627-644` | App-port requests pass `appPortGate` before shared setting handlers. Put a new authenticated GET/PUT route after that gate and outside the trusted-only branch. No anonymous bypass is needed. |
| `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt:117-120` | Android has a read-only voice-setting method with nullable fallback. The new mode needs both read and write methods, strict two-value parsing, and explicit unsupported/error handling. |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:618-634,681-684,1314-1327` | Connect/reconnect reads voice settings; live updates increment an event counter; a slower GET cannot overwrite a newer event. Use this approach for mode GET, and protect PUT responses against newer updates too. |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:699-700,1575-1592` and `src/main.ts:758-773` | Model selection already uses GET/PUT `/api/model`, response application, and `model.changed` synchronization. This demonstrates app-editable shared state. Its simple load/write code does not by itself provide the stronger stale-read guard found in voice loading. |
| `web/app.js:1330-1332,2469-2490` | Web voice settings use an incrementing read token for GET/event/PUT ordering and a write-busy flag. Reuse the pattern for mode updates and reconnect refresh. |
| `web/index.html:121-128,180-184` | Web has an actual settings dialog and an existing security-setting section. Add a two-option mode selector there, not only in the Android surface. |

Recommended new contract: `GET/PUT /api/settings/notifications`, body/response `{ "mode": "inbox-only" | "all-replies" }`, broadcast `notifications.updated` with the same payload. These names do not exist in the evidence above. Reject malformed bodies and third values with 400. Allow PUT on the trusted web port and the authenticated app port. Missing persistence means inbox-only; an unavailable/older API must not falsely display a successful write.

Android should load the active gateway's mode on connect/reconnect, apply live updates, serialize writes, and expose loading/saving/error state. Use session cancellation plus a request/update generation so a delayed GET or PUT cannot replace a newer event or another gateway's state. Web and a second Android client must converge without restart. No mode changes belong in the model-selection API.

## Push path, vibration, and duplicate prevention

### Existing delivery

- `src/main.ts:343-347` sends `question.notification` from `QuestionNotifications`. `src/main.ts:349-358` sends reminders separately to paired device sockets.
- Notify-only sockets accept hello and notification acknowledgments, not chat input (`src/main.ts:377-382`). Their hello connects question delivery and replays pending reminders, then returns without a chat snapshot (`src/main.ts:409-420`).
- Notify-only sockets do not subscribe to chat topics (`src/main.ts:827-839`). Publishing `message.final` to chat alone will therefore **not** deliver a phone reply notification.
- `android/app/src/main/kotlin/dev/zigmini/app/ConnectionService.kt:43-49,63-76` maintains notification connections for all enrolled gateways and sends envelopes to one notifier. Keep notification rendering here, not additionally in `AppModel`'s chat receiver.
- `android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt:81-99` accepts only reminders and question notifications today. New reply notification decoding, posting, and acknowledgment require explicit support.

### Current inbox notification behavior is narrower than the mode label

`src/question-notifications.ts:35-45,77-105` accepts `method === "question"` action requests and pending approvals. It is not a generic notifier for every decision/inbox event.
`src/question-notifications.ts:127-144` also suppresses question delivery while an identified web client is visible.
Preserve current inbox delivery while adding the all-replies superset; do not silently claim every inbox record already has a push path or broaden decision kinds as unrelated work.
Do not reuse visible-web suppression to discard the explicitly requested every-reply notifications.

### Correct reply boundary

- Main assistant `message_end` becomes `message.final` for nonempty text (`src/hub.ts:1728-1765`). User messages return before that branch. Stream fragments are emitted separately (`src/hub.ts:1717-1725`).
- `turn.completed` is a different, later boundary (`src/hub.ts:2202-2209`). It cannot represent every individual reply.
- Main's current final emission occurs before aborted/error checks (`src/hub.ts:1757-1761`). A blanket final-event subscription can therefore notify partial failed responses. A new completion path must retain the native completion outcome and exclude incomplete/aborted responses.
- Work events are intercepted before `Hub.onEvent` (`src/main.ts:210-213`). `WorkRouter.onEvent` identifies the current bound work, calls `onWorkEvent`, and returns true (`src/work.ts:629-646,662-683`). The current callback only updates the watcher (`src/main.ts:277`; `src/work-watch.ts:340-351`).
- Consequently, listening only to Hub's main final messages misses work agents' individual replies. Add a narrowly scoped completed-reply hook at the current work binding; keep its source identity and owner/work attribution.
- Published work summaries create their own owner-conversation `message.final` with `work_update_ids` (`src/store.ts:1465-1480`; `src/main.ts:259-263`). These are not an additional independent agent reply merely because they look like a final message.
- Recovery can synthesize `message.final` again and uses text matching within the current turn (`src/hub.ts:2341-2355`). Notification dedup must not rely on text or regenerated `itemId` alone.

### Existing dedup limits and required extension

`src/question-notifications.ts:11-19,49-59,108-144` tracks sent items per connection and acknowledged device IDs per pending question. Concurrent sockets for one device are coalesced; reconnect retries unacknowledged items. These maps are in memory, not durable restart protection.

Android posts under a stable tag plus gateway/kind ID and uses `setOnlyAlertOnce(true)` (`android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt:106-145`). This replaces a still-present notification; it does not establish durable exactly-once handling after dismissal or process restart.
Gateway/kind partitioning and supported tap types already exist (`android/core/src/main/kotlin/dev/zigmini/core/NotifyRouting.kt:10-44`). `ITEM_CHAT` can be reused for reply taps; `AppModel.openNotification` switches the gateway and opens chat for non-question targets (`android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:451-457`).

Recommended minimum:

1. Define a stable logical reply identity tied to the persisted source message and its owning session/work. Main stored event sequence can identify a stored final, but native replay/recovery needs a mapping to the same source identity. Work native entry identity availability must be proved during implementation; this investigation did not establish a stable message ID on every native live frame. Do not invent one from reply text or arrival time.
2. Record notification identity/delivery receipts durably per device. Retry with the same identity, and accept acknowledgments only from an approved device that received the item. Extend the notify-only allowlist and `ClientMessage` union (`src/main.ts:377-382,431-440`; `src/protocol.ts:131`).
3. Reuse one gateway-aware Android posting path. Add a reply notification kind/channel, use stable tags and only-alert-once, and retain a durable handled-ID receipt if resends must stay quiet after dismissal. A duplicate must re-ack without posting/vibrating again. Do not post the same reply from both chat and notification sockets.
4. Keep inbox notification identity separate from reply identity, but correlate any two representations of the same underlying item so a summary/recovery/republication cannot create a second reply alert. Identical text from distinct replies must still notify twice.

The current in-memory question tracker is a useful delivery model, not sufficient proof of durable no-duplicate behavior for this feature.

### Vibration and unchanged paths

- `ReminderNotifier.kt:62-79,201-206` creates missing per-gateway channels with null sound and vibration enabled. Existing user channel choices and Android DND remain authoritative. The new reply channel must use the same vibration-only constructor, not sound defaults or TTS.
- `ReminderNotifier.kt:87-97,102-104` acknowledges only after a permitted notification posts. Preserve blocked-channel and denied-permission behavior.
- Explicit notification API calls `reminders.notify` directly (`src/main.ts:583-586`). Scheduled delivery, pending resend, one-off send, and acknowledgment are separate (`src/schedule/reminders.ts:166-228`). Do not gate these functions on the new mode or route reply notifications through `ReminderLoop`.
- Existing assertions cover silent/vibrating channels, duplicate replacement, blocked-channel no-ack, and gateway/tap isolation (`android/app/src/test/kotlin/dev/zigmini/app/ReminderNotifierTest.kt:48-74,111-156,176-217`). These are test definitions, not test-pass evidence from this investigation.

## Minimal change map

Recommended implementation boundaries, not edits made here:

- Gateway: one mode parser/store/API and one update event; route after device authentication; completed main/work reply hooks; stable source mapping and durable per-device dedup/ack. Preserve question and reminder behavior.
- Android core: typed mode GET/PUT and update parsing; typed reply notification/ack. Reuse chat tap routing.
- Android app: `UiState`, `AppModel`, `AppActions`, and `MainActivity` callback; one two-option status control outside the 173 picker condition; reply support in `ReminderNotifier`. Keep `ConnectionService` as the single posting owner.
- Web: one two-option settings section and race-safe GET/PUT/update/reconnect handling.
- Tests: extend neighboring API/contracts, model isolation/race tests, notifier tests, and status screenshot tests. Do not refactor unrelated settings, gateway management, schedules, or model selection.

## Minimum future verification plan

Run only after implementation authorization. Nothing in this section was executed. The implementing engineer owns the checks and records exit codes, assertions, sanitized evidence, and resource cleanup.

### Prerequisites established in files

- Bun >= 1.4.0 and declared development dependencies: `package.json:45-46,65-70`. Commands below run from this worktree. Dependency installation, if needed later, must use the repository lockfile/package manager.
- Android toolchain is Docker-only. `android/toolchain/setup.sh:4-24` builds/scans `zigmini-android-toolchain`; `android/toolchain/Dockerfile:1-15,28-37` supplies JDK 17, Gradle, SDK 36, and build tools. Docker must support linux/amd64 emulation and have the image or network access to build it.
- `android/build.sh:24-99,102-110` serializes shared Gradle-volume access, applies resource limits, removes containers, and uses the heavy-command slot. Reuse the wrapper rather than bypassing locks with parallel direct Gradle commands.
- Android tests use Robolectric native graphics and Android resources; mutation tests are excluded from the normal task (`android/app/build.gradle.kts:67-75,106-110`). No phone, emulator, production gateway, or signing key is needed for the regular test/build and screenshot tier.

### Commands and pass criteria

| Target | Existing command | Minimum evidence/pass criterion |
| --- | --- | --- |
| Gateway types, unit, and isolated contracts | `bun run test:all` | Exit 0; script includes typecheck, unit, and contract suites (`package.json:54-62`). Existing tracked-file and reachable-Git-object security checks run in unit tests (`test/unit/private-strings.test.ts:19-44`). Add behavior cases to these existing suites rather than claiming present coverage for the new mode. |
| Android core/API, app behavior, and debug build | `./android/build.sh test` | Exit 0 for `:core:test :app:testDebugUnitTest :app:assembleDebug` (`android/build.sh:153-156`). Inspect changed-file diagnostics before running the build. No APK installation. |
| Android visual surface | Reuse PNGs produced by the regular app test above; if a focused forced rerun is needed, `./android/build.sh app-test 'dev.zigmini.app.StatusGatewaysScreenTest'` | Wrapper supports the exact filter and rerun (`android/build.sh:224-225`). Existing capture writes `android/app/build/screenshots/status-gateways-390.png` and `status-gateways-single-390.png` (`StatusGatewaysScreenTest.kt:48-65,83-86`). Extend those neighboring tests for the new control, then inspect generated images: both modes, one/multiple gateways, readable controls, unchanged picker, no clipping. Existing 390 dp captures alone do not prove compact-width behavior. |
| Screenshot collection alternative | `./android/build.sh screens` | Runs the app unit-test task and lists PNGs; it does not force a rerun (`android/build.sh:220-222`). Not an extra required pass after equivalent fresh screenshots already exist. |
| Local mutation guards before dev integration | `./android/build.sh mutation` and, for gateway guard additions, `bun run test:mutation` | Fresh bounded seeded mutants, no unexplained survivors, sanitized evidence. Android wrapper excludes ordinary tests for mutation and copies logs to `.omo/evidence/mutation/` (`android/build.sh:227-242`; `app/build.gradle.kts:73-74`). Existing 173 run samples 10 code mutants with bounded guard execution (`StatusGatewaysMutationTest.kt:19-60`). Extend guards for changed behavior; unchanged 173 guards alone do not test the new mode. Gateway command is declared in `package.json:62`. |

Required behavior cases for the existing suites:

1. Missing persisted key defaults to inbox-only; exactly two valid values; malformed/third values rejected without changing storage; restart retains the choice.
2. Web and enrolled Android can GET/PUT the same setting; anonymous/revoked devices cannot; update broadcasts synchronize a second client; unsupported older gateway shows no false save.
3. Android connect/reconnect reloads; delayed GET/PUT cannot overwrite a newer update; switching A to B cancels A's operations and displays B's persisted choice.
4. Inbox-only adds no reply notifications. All-replies retains inbox delivery and sends each individual main/work completed reply. User, delta, thinking, tool, incomplete/error/aborted, synthetic summary, and turn-boundary events cannot double-count a reply.
5. Two distinct replies with identical text both notify; repeated publication/recovery, concurrent same-device sockets, lost ack, reconnect, restart, and dismissed-notification replay do not produce another alert for the same logical reply.
6. Existing inbox, explicit notify, scheduled/routine, blocked-channel/no-ack, vibration-only, gateway-isolated channel/tap, and improvement 173 cases remain unchanged.

Use fake RPC and temporary data rather than real OMO or production:
`test/contract/question-notifications.harness.ts:151-180` overrides HOME, gateway data, session/work paths, ports, and schedule/token sources for an isolated child.
Its bounded startup/stop functions are at lines 185-216.
`test/contract/voice-app-read.contract.test.ts:15-55` demonstrates enrolled-app settings HTTP/WS checks and cleanup.
`test/contract/app-stream-topics.contract.test.ts:36-57` demonstrates deterministic fake native events and stream assertions.
Subscribe before actions and wait for exact events/deferred completions, not fixed sleeps; model stale-read tests already use `CompletableDeferred` (`android/app/src/test/kotlin/dev/zigmini/app/AppModelTest.kt:1700-1724`).
Close owned sockets, stop the isolated gateway and fake RPC server, and remove the temporary data in `finally`, as these contracts do.

`./android/build.sh test-live` is a separate existing real-OMO harness, not a minimum prerequisite here: it needs an executable candidate `ZGW_OMO_BIN`, launches the fixture, uses FIFO readiness, and runs `GatewayLiveTest` (`android/build.sh:157-165,192-218`); its cleanup is at lines 180-186. Do not run it, install APKs, use a real phone, access production, or send real notifications as part of this investigation.

## Investigation result

The smallest correct design is a shared persisted two-value setting plus explicit completed-reply delivery from both main and work paths. Adding a local Android toggle or observing only `turn.completed`/chat traffic is insufficient. Source identity, failed-response filtering, and durable dedup are implementation gates; the existing channel and isolated verification harnesses can be reused.
