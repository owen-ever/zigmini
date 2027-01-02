English | [한국어](README.ko.md)

# zigmini Android app

A native app (Kotlin + Jetpack Compose) that gives the same conversation as the gateway web client Zig on the phone. It connects to the gateway through the external access address picked during setup or in the web settings. With Tailscale or your own domain it uses the app port (default `8701`). With home Wi-Fi only it uses the encrypted port (default `8702`) and checks that it is the computer it was enrolled with.

## Features (MVP)

- **Device registration:** the app scans the phone registration QR code of the Mac (or takes the pasted enrollment text) and exchanges the one-time token for a device credential. The issued device secret is encrypted with an Android Keystore key and stored only on the phone. A device revoked on the Mac must register again with a new QR code.
- **More than one gateway:** one app keeps several gateways and receives the notifications of all of them. Tapping a notification switches to its gateway. The work status screen (**Work** in the bottom menu) names the gateway in use in one row, with the CPU, RAM, disk and engine memory of its computer below it. A tap on the row opens the list of all gateways with the same values for each, and tapping another one switches the chat to it and closes the screen. Tapping the gateway in use only closes the list.
- **Model accounts:** "Model accounts" on the connection screen shows the gateway's model accounts. When a sign-in is needed, the "Model accounts" button says **Sign in to a model account** or **Sign in again: <names>** under its name; the chat header shows no notice. On the phone you can sign in (Claude by copy code, ChatGPT by pasting the address the browser ends on), sign in again, cancel your own sign-in, pin or unpin an account (**Pin**, **Unpin**), test an account (**Test (uses one short request)**), and remove an account (**Remove**, after a question). **Change the order or remove an API key on the computer**. API keys are accepted from a phone over Tailscale or your own domain. With Home Wi-Fi only, enter the key on the computer. Methods that need the computer show **This method works only on the computer**, and device code sign-in shows **Device code sign-in is planned**. The app hides this screen when the gateway is older and has no accounts API. See the [user manual](../docs/manual.md) section 4.11.
- **Updates:** a version notice shows a new gateway version with an "업데이트" (Update) button (a change of the permission notice still needs consent on the Mac), and a new app version with a "내려받기" (Download) button.
- **Chat:** shows the history of the `main` conversation, live answers, notices and errors. It also shows answer formatting (headings, lists, **bold**, `code`). Tap a web address in a message to open it in the phone's browser; only `http` and `https` addresses open.
- **Completed-answer statistics:** shows available engine-measured TPS, model processing time and cache hit percentage as separate metadata. Values cover the response turn, including model calls around tools; processing time excludes tool execution. Missing values are omitted. TPS is omitted when the combined measured generation time is under 500 ms. Replayed values stay with the same answer and gateway. Statistics are not copied with answer text or included in notifications. Requires the updated gateway and engine; published work reports do not inherit a rate.
- **Approval cards and question cards:** handles permission requests (approve/reject), choices, confirmations, inputs and ask_user_question question cards.
- **Agent tool requests:** shows an agent's tool request as a "Tool access request" card with "Allow this tool" and "Do not allow". A permission covers the whole tool, so the card names only the tool. "Manage access" opens that permission and "Revoke access" removes it. Editing a scope is on the web; the app has no full agent editor. An app without this support shows "Review this access request on the web" and never answers it with a plain confirm. Requires the updated gateway and app. See Tool permissions in the [user manual](../docs/manual.md#tool-permissions).
- **Security confirmation:** the gateway holds detected values before engine delivery and shows one item in both the inbox and chat. Approval sends the original and remembers the displayed exact values on that gateway. Cancel stops only that transmission; a held inbox answer leaves the original question unanswered. Android does not restore a cancelled message to the composer and never replaces a newer draft. Processing locks both choices; HTTP replies and cross-client events reconcile the result. Unconfirmed delivery is not retried automatically. Older send-only clients do not register allowed values.
- **Allowed values:** open the gateway settings screen that contains Manual, not the work status screen. View each value, type, approval time and approving client. Individual removal and clear-all make future transmissions check those values again without cancelling an already approved transmission. The private installation list survives restart. Saving failure prevents dispatch; a later dispatch failure can leave values remembered. This list never changes repository or release security checks.
- **Diagrams:** draws `zigmini-diagram` blocks in answers (from 0.9.0-beta.1).
- **Stop:** the stop button next to the input field appears only while work is running.
- **New session:** tap the model name in the header and pick **New session** at the end of the menu. It starts a new engine session for the open conversation, and the transcript on screen stays. An agent conversation asks you to confirm and then changes. For the main conversation the app first asks the gateway. If nothing holds the change, the same confirmation follows. If something holds it, the dialog **New session is held** opens instead. It shows why the change is held (for example a running turn, an open question, an unfinished goal or running subtasks), when a forced change happens, what moves to the new session (part of the recent conversation, open works and decisions, the unfinished goal and todo items, subtasks that keep running) and what stops when the old session closes (eval cells, background terminals, monitors, tool calls without a result, other background work). **Change anyway** schedules the forced change and **Cancel** closes the dialog. While the change is scheduled or waits for background work, a line above the input field says so. Requires the updated gateway and app; against an older gateway the main conversation's dialog stays at Loading….
- **Commands and skills:** when you type `/` in the input field, the list of commands and skills of the gateway appears. When you pick an item, it is inserted in the input field, and the send button runs it.
- **Radial skill buttons (Ultra send and Swarm send):** press Send while the input field holds text, and it turns into **Plain**, with **Swarm** and **Ultra** around it. Press one of them to send. Two quick presses on Send are a plain send, and a press anywhere else closes the buttons without sending. Ultra and Swarm start a new work with your message. With **Ultra send** that work sets pass criteria and works until they are checked (skill `ultrawork`). With **Swarm send** it splits the job and runs the parts at the same time (skill `mass-ulw`). Both use more tokens than a plain send. A long press on a button says what it does. The sent message shows the tag **Ultra** or **Swarm**. A skill command you typed yourself is not such a send and gets no tag. The buttons don't show for text that starts with `/`, while the command list or the Mac file sheet is open, while the session is being changed, or when the conversation doesn't have the skill. Send then sends at once. Requires the updated app and a gateway that supports the two buttons; with an older gateway they don't show. The web has the same two buttons.
- **Mac files:** type `@` in the input field to open the "Files on this gateway Mac" sheet. It lists files on the gateway Mac, not on the phone, and it's separate from the phone image picker, which still works as before. A registered device needs no extra folder or device setup. The sheet takes HTML, Markdown, TXT and PDF, up to 10 MiB per file and 4 documents per message. Selecting a file saves an immutable copy, so later edits to the source have no effect, and Send lets only the receiving conversation read it. "Save original" saves a sent file's original to the phone. See "Files on this Mac" in the [user manual](../docs/manual.md) for model routes, revocation limits and macOS permissions. When a gateway takes no files, the file row of the clip's menu is dimmed, and a press on it says why. While the app is still connecting, the row says that instead. Phone images stay available.
- **Work indicator:** the Zig character moves at twice its normal speed while work is running and goes back to the normal speed when the work ends. It follows the system setting that turns off animations.
- **Notes:** shows and edits the same notes as web Zig. It keeps text and up to two images in the gateway DB, and shows edits from other devices too. Deleting an image only removes it from the note and does not delete the uploaded file that the conversation shares.
- **Question notifications:** when no web Zig screen is visible, the app receives work questions as app notifications. Schedule, question and keep-alive notifications use no sound, only the default Android notification vibration, and repeated status updates do not alert again. Android applies the device settings and the Do Not Disturb settings.
- **App notification level:** in **More > Language and notifications**, choose **Inbox notifications only** (the default) or **All reply notifications** (including the inbox). The web settings edit the same saved gateway value. The control changes only the active gateway. A failed save keeps the last confirmed choice and shows Retry. All replies means each completed main/work agent message, not user messages or streaming fragments. Replayed replies do not create another alert. Explicit notices and schedules remain independent. Reply notifications use vibration only and open the sending gateway's chat. Requires the updated gateway and app.
- **Talk:** records while you hold the button, and when you release it, sends a message through the gateway STT.
- **Voice answers:** when turned on, reads a summary aloud when an answer ends. The default is off.
- **Manual:** **More > Manual** shows the user manual of the connected gateway. It shows Korean first, and the "English" button switches the language. A gateway version without the manual (before 0.8.0-beta.4) shows "이 게이트웨이 버전에는 매뉴얼이 없습니다".

Release 0.9.0-beta.1 (`versionCode` 27) adds diagrams, the security inbox with exact-value consent and the notification level setting, and keeps room for the model picker in the header. Publishing the APK doesn't install it on your phone; install it yourself as described below. Release notes: [docs/releases/0.9.0-beta.1.md](../docs/releases/0.9.0-beta.1.md).

Release 0.9.0-beta.2 (`versionCode` 28) is a gateway hotfix. The app has no behavior change. Release notes: [docs/releases/0.9.0-beta.2.md](../docs/releases/0.9.0-beta.2.md).

Release 0.9.0-beta.3 (`versionCode` 29) is a gateway fix for failed compactions. The app has no behavior change. Release notes: [docs/releases/0.9.0-beta.3.md](../docs/releases/0.9.0-beta.3.md).

Release 1.0.0-beta.1 (`versionCode` 30) adds settings switches with info dialogs, per-tool formal verification Install buttons, the baseline term list in security settings, the UI language setting and the full-height memo with a 닫기 button. Release notes: [docs/releases/1.0.0-beta.1.md](../docs/releases/1.0.0-beta.1.md).

Release 1.0.0-beta.2 (`versionCode` 31) is a gateway hotfix. The app has no behavior change. Release notes: [docs/releases/1.0.0-beta.2.md](../docs/releases/1.0.0-beta.2.md).

Release 1.0.0-beta.3 (`versionCode` 32) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.0.0-beta.3.md](../docs/releases/1.0.0-beta.3.md).

Release 1.1.0-beta.1 (`versionCode` 33) adds the Mac file picker, agent collaboration cards and the fix for opening the inbox from a notification (bug 166). Release notes: [docs/releases/1.1.0-beta.1.md](../docs/releases/1.1.0-beta.1.md).

Release 1.1.0-beta.2 (`versionCode` 34) is a gateway hotfix. The app has no behavior change. Release notes: [docs/releases/1.1.0-beta.2.md](../docs/releases/1.1.0-beta.2.md).

Release 1.1.0-beta.3 (`versionCode` 35) makes the `@` Mac file sheet browse folders by typed path, removes the Mac files button and shows readable tool names on tool permission cards. Release notes: [docs/releases/1.1.0-beta.3.md](../docs/releases/1.1.0-beta.3.md).

Release 1.1.0-beta.4 (`versionCode` 36) draws question cards with chat Markdown and shows tool permission cards per tool (no per-action confirm card, no tab picker). Release notes: [docs/releases/1.1.0-beta.4.md](../docs/releases/1.1.0-beta.4.md).

Release 1.1.0-beta.5 (`versionCode` 37) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.1.0-beta.5.md](../docs/releases/1.1.0-beta.5.md).

Release 1.1.0-beta.6 (`versionCode` 38) hides the "Formal verification" group in the app settings (bug 377). Release notes: [docs/releases/1.1.0-beta.6.md](../docs/releases/1.1.0-beta.6.md).

Release 1.1.1-beta (`versionCode` 39) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.1.1-beta.md](../docs/releases/1.1.1-beta.md).

Release 1.1.2-beta (`versionCode` 40) changes only the text of the "Output check" setting: it says that the agent memory store is not checked (improvement 398). Release notes: [docs/releases/1.1.2-beta.md](../docs/releases/1.1.2-beta.md).

Release 1.1.3-beta (`versionCode` 41) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.1.3-beta.md](../docs/releases/1.1.3-beta.md).

Release 1.2.0-beta (`versionCode` 42) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.2.0-beta.md](../docs/releases/1.2.0-beta.md).

Release 1.2.1-beta (`versionCode` 43) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.2.1-beta.md](../docs/releases/1.2.1-beta.md).

Release 1.3.0-beta (`versionCode` 44) changes the question card: each question takes either a picked choice or a typed answer, not both. The "Add a note (optional)" box stays on. Release notes: [docs/releases/1.3.0-beta.md](../docs/releases/1.3.0-beta.md).

Release 1.4.0-beta (`versionCode` 45) shows the model each work runs on in the work cards. The next release names it the assigned model, adds the model the work session moved to ("now") and the models of running sub-tasks ("sub"), and drops the model history from the long press. Release notes: [docs/releases/1.4.0-beta.md](../docs/releases/1.4.0-beta.md).

Release 1.4.1-beta (`versionCode` 46) is a gateway release. The app has no behavior change. Release notes: [docs/releases/1.4.1-beta.md](../docs/releases/1.4.1-beta.md).

## Build (only inside Docker)

```sh
./android/toolchain/setup.sh     # 한 번만: JDK·SDK·Gradle 이미지 (체크섬 고정 + ClamAV 검사)
./android/build.sh apk           # → android/dist/zigmini-debug.apk
./android/build.sh scan          # 내려받은 Gradle·Maven 라이브러리 ClamAV 검사
./android/build.sh test          # dev 머지 전 검사: CI android job과 같은 core 단위 + 앱 Robolectric + 디버그 APK 빌드
./android/build.sh test-live     # 임시 게이트웨이를 띄워 등록·채팅·쪽지 실제 연동 테스트
./android/build.sh screens       # 화면 렌더 → android/app/build/screenshots/*.png
./android/build.sh app-test [필터] # 앱 Robolectric 테스트 다시 실행 (예: 'dev.zigmini.app.ChatCopyTest', 반복 실행용)
./android/build.sh mutation [시드] # 변이 테스트(로컬 전용, dev 머지 직전) → .omo/evidence/mutation/
```

What the commands do:

Notification changes have a focused check: `bash android/build.sh notification-test`.
To run only their seeded code mutations, use
`bash android/build.sh mutation <seed> dev.zigmini.app.NotificationSettingsMutationTest`.
Use a fresh random seed before integration and the recorded seed to reproduce a result.
Mutation commands acquire the mutation slot; other Gradle commands use the Android slot.
Both retain the shared Gradle-volume lock. Use `bash android/build.sh` if a checkout
does not have the executable bit.

- `toolchain/setup.sh`: only once; builds the JDK, SDK and Gradle image (pinned checksums + ClamAV scan).
- `apk`: builds `android/dist/zigmini-debug.apk`.
- `scan`: ClamAV scan of the downloaded Gradle and Maven libraries.
- `test`: the check before a dev merge: the same core unit tests as the CI android job + the app Robolectric tests + the debug APK build.
- `test-live`: starts a temporary gateway and runs real integration tests of registration, chat and notes.
- `screens`: renders the screens to `android/app/build/screenshots/*.png`.
- `app-test [필터]` (filter): runs the app Robolectric tests again (for example `'dev.zigmini.app.ChatCopyTest'`, for repeated runs).
- `mutation [시드]` (seed): mutation tests (local only, just before a dev merge), results in `.omo/evidence/mutation/`.

Mutation tests do not run in the normal tests (`test`, `screens`) or in CI. Gradle leaves out `*MutationTest` without `-PzgwMutation`. Run `./android/build.sh mutation` once just before you merge a unit branch into dev.

- Target: the work status layout code (`geometry` in `WorkStatus.kt` and the default value bridge). Each run, a new seed picks 20 mutants and runs the guard tests (the two tests of `WorkStatusLayoutGuardTest`) on each mutant. If a mutant survives, the run fails. The time limit per mutant is 2 seconds.
- Target 2: the swipe-left reference rules (`referenceSwipeAdds`, `referenceSwipeCancels`, `referenceSwipeOffset` and `referenceSwipeStarted` in `ReferenceSwipe.kt`). Each run, the same seed picks 12 mutants and runs the four guards of `ReferenceSwipeGuardTest`. The record is `android-reference-swipe-<시각>-seed<시드>.txt` (time, seed).
- Target 3: the auto-copy toolbar at the end of a selection (`AutoCopyToolbar.showTextContextMenu` in `AutoCopy.kt`) and the rules of what a text field copies (`FieldCopies` in the same file). Each run, the same seed picks 12 mutants of each and runs the eight guards of `AutoCopyGuardTest`. The records are `android-auto-copy-<시각>-seed<시드>.txt` and `android-auto-copy-fields-<시각>-seed<시드>.txt`.
- Target 4: the bookmark (improvement 996): the rules of both swipes (`messageSwipeEnd`, `messageSwipeOffset` and `messageSwipeMarks` in `ReferenceSwipe.kt`), and what the gateway says of the bookmark and where its message is (`Bookmark.kt` in `core`). Each run, the same seed picks 12 mutants of each and runs the six guards of `BookmarkGuardTest`. The records are `android-bookmark-swipe-<시각>-seed<시드>.txt` and `android-bookmark-state-<시각>-seed<시드>.txt`.
- Reproduction: pass `seed=` from the output to `./android/build.sh mutation <시드>` (or `ZGW_MUTATION_SEED`) to get the same mutants and results. `ZGW_MUTANTS=all` runs all mutants.
- Record: the seed, the mutants and their results, and the excluded equivalent mutants with the reasons are written to `.omo/evidence/mutation/android-work-status-layout-<시각>-seed<시드>.txt`.
- Tool: a small in-house bytecode mutator (ASM). PIT 1.19.5 (`pl.droidsonroids.pitest` 0.2.27) also runs with the same guard tests in this Docker environment (confirmed 2026-10-09, all 29 `geometry` mutants killed). But PIT has no feature that picks a random subset of mutants with a seed in each run. So the in-house mutator is used.

Versions: `versionName` in `android/app/build.gradle.kts` is the same as the server version in `package.json`, and `versionCode` increases by 1 for each production deployment. `./android/build.sh apk` builds a debug APK. The APK in the npm package is built with `./android/build.sh release` and signed with the release key (see "Release signing key" in `docs/operator.md`). The gateway serves the APK of its package for "앱 내려받기" (Download app).

Before you install an APK, check its package, version and SHA256 from the real file.

Google's aapt2 exists only for x86_64 Linux, so the build container runs as `linux/amd64` (emulated on Apple Silicon). The debug signing key stays in the Docker volume `zigmini-android-home`, so a rebuilt app installs over the existing app without deleting it.

## Install on the phone

1. Get the APK on the phone. For a new installation, scan the app download QR code (`zigmini pair --apk` or "앱 내려받기" (Download app) in the web settings) with the phone camera. To update an app that is already installed, use the "내려받기" (Download) button of the new app version notice in the app, or the "Update with wireless debugging (adb on the Mac)" procedure below.
2. Open the APK on the phone, allow "Install unknown apps" and install it.
3. On the first screen of the app, push **Enroll with a QR code** and scan the phone registration QR code (`zigmini pair`, or press **Create** under **Device enrollment** in the web settings). Without the camera, press **Copy the enrollment text** on the computer, send the text to the phone and paste it into **Paste the enrollment text**. You can leave the address field empty. With home Wi-Fi only, the app then shows a number; if the computer shows the same number, click **Allow** there. The app refuses a home Wi-Fi QR code of an older zigmini version, whose connection is not encrypted: update zigmini on the computer and make a new QR code. A phone that was enrolled over that connection cannot connect any more: update the app, press **Enroll this device again** on its screen and scan a new QR code.
4. When you push the talk button for the first time, allow the microphone permission.

The address in the registration QR code is the external access address that you picked on the setup page, in "External access" in the web settings, or with `zigmini setup --access` (Tailscale, home Wi-Fi or your own domain). With home Wi-Fi only, it is an `https` address on the encrypted port and it also carries the fingerprint of the computer. For your own domain, turn on WebSocket support in the reverse proxy so that the chat arrives in real time.

One app can register more than one gateway. The gateway list in the app selects or removes a gateway.

### Update with wireless debugging (adb on the Mac)

Connect the phone and install the APK with the Mac's own adb, not inside the Docker container.

- adb executable: the `adb` of the Android SDK platform-tools installed on the Mac (`<adb 경로>` below: adb path)
- adb key: `~/.android/adbkey`
- Name shown on the phone: `<맥의 사용자 이름>@<맥의 호스트 이름>` (Mac user name @ Mac host name). The list of paired devices on the phone shows `<맥의 호스트 이름>`.

adb makes the name it sends to the phone from `LOGNAME@<host name>` of the running environment, not from `adbkey.pub`. So when it runs on the Mac, `<맥의 사용자 이름>@<맥의 호스트 이름>` is sent. When it runs in the default Docker toolchain container, `@<컨테이너 ID>` (container ID) is sent, and an unknown name appears on the phone.

Keep these rules:

- Install only with `adb install -r`. The app data stays. Do not use `adb uninstall`.
- Do not change the gateway address (HTTPS) setting of the app.
- Do not use a `127.0.0.1` address or an `adb reverse` path.
- Do not leave the pairing code in logs, evidence files or commits. Do not write the code on the command line; type it when `adb pair` asks.

Procedure (in a Mac terminal, from the repository root):

1. Put the adb path in a variable.

   ```sh
   ADB=<adb 경로>
   ```

2. On the phone, open Settings → Developer options → Wireless debugging → "Pair device with pairing code". The screen shows the pairing IP:port and the code. If this Mac (`<맥의 호스트 이름>`) is already paired, skip steps 2 and 3.
3. Pair. Type the code at the prompt.

   ```sh
   $ADB pair <IP>:<페어링 포트>
   ```

   (`<페어링 포트>`: pairing port.)

4. Find the connection port. The pairing port and the connection port are different. The connection port changes each time wireless debugging is turned on again. You can see it in "IP address & Port" on the wireless debugging screen, and you can also find it on the Mac with these commands (end each command with Ctrl+C).

   ```sh
   dns-sd -B _adb-tls-connect._tcp local.                   # 서비스 이름(adb-...) 찾기
   dns-sd -L <서비스 이름> _adb-tls-connect._tcp local.     # 그 서비스의 현재 연결 포트
   ```

   (The first command finds the service name (`adb-...`). The second shows the current connection port of that service.)

5. Connect and check the state. It must show `device`.

   ```sh
   $ADB connect <IP>:<연결 포트>
   $ADB -s <IP>:<연결 포트> get-state
   ```

   (`<연결 포트>`: connection port.)

6. Install the APK as an update.

   ```sh
   shasum -a 256 android/dist/zigmini-debug.apk
   $ADB -s <IP>:<연결 포트> install -r android/dist/zigmini-debug.apk
   ```

7. Check the installed version.

   ```sh
   $ADB -s <IP>:<연결 포트> shell dumpsys package dev.zigmini.app | grep -E 'versionName|versionCode'
   ```

If pairing or connecting with the adb server that is already running (default port 5037) fails with `No route to host` or `protocol fault`, start a server on a separate port in the current shell and do steps 3 to 7 again. On 2026-10-03, a server running since 2026-09-26 failed, and a port 5038 server started in the current shell succeeded. The cause is assumed to be a difference in the macOS local network permission; it is not confirmed.

```sh
ADB="<adb 경로> -P 5038"
$ADB start-server
# 3~7단계를 같은 $ADB로 실행합니다.
$ADB kill-server        # 끝나면 이 서버를 끕니다.
```

(Run steps 3 to 7 with the same `$ADB`. When you are done, stop this server with the last command.)

`./android/build.sh install <연결IP:포트> [<페어링IP:포트> <코드>]` (connection IP:port, pairing IP:port, code) is an alternative that uses the same `~/.android` key with the adb inside the toolchain container. It gives the container `--hostname` (the host name of the Mac) and `LOGNAME` (the user name of the Mac), so the phone shows the same `<맥의 호스트 이름>`. The default is the Mac adb procedure above. When you start a container separately to use adb, always give `--hostname <맥의 호스트 이름>` and `LOGNAME=<맥의 사용자 이름>`.
