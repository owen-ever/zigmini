English | [한국어](README.ko.md)

# zigmini Android app

A native app (Kotlin + Jetpack Compose) that gives the same conversation as the gateway web client Zig on the phone. It connects to the device registration port of the gateway (LAN, default `8701`).

## Features (MVP)

- **Device registration:** when you request registration in the app, a confirmation number appears on the web Zig screen on the Mac. Approve it within 30 seconds. After 3 rejections or an expiry the registration locks, and only the Mac can unlock it. The issued device secret is encrypted with an Android Keystore key and stored only on the phone.
- **Chat:** shows the history of the `main` conversation, live answers, notices and errors. It also shows answer formatting (headings, lists, **bold**, `code`).
- **Approval cards and question cards:** handles permission requests (approve/reject), choices, confirmations, inputs and ask_user_question question cards.
- **Stop:** the stop button next to the input field appears only while work is running.
- **Commands and skills:** when you type `/` in the input field, the list of commands and skills of the gateway appears. When you pick an item, it is inserted in the input field, and the send button runs it.
- **Work indicator:** the Zig character moves at twice its normal speed while work is running and goes back to the normal speed when the work ends. It follows the system setting that turns off animations.
- **Notes:** shows and edits the same notes as web Zig. It keeps text and up to two images in the gateway DB, and shows edits from other devices too. Deleting an image only removes it from the note and does not delete the uploaded file that the conversation shares.
- **Question notifications:** when no web Zig screen is visible, the app receives work questions as app notifications. Schedule, question and keep-alive notifications use no sound, only the default Android notification vibration, and repeated status updates do not alert again. Android applies the device settings and the Do Not Disturb settings.
- **Talk:** records while you hold the button, and when you release it, sends a message through the gateway STT.
- **Voice answers:** when turned on, reads a summary aloud when an answer ends. The default is off.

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
- Target 3: the auto-copy toolbar at the end of a selection (`AutoCopyToolbar.showTextContextMenu` in `AutoCopy.kt`). Each run, the same seed picks 12 mutants and runs the four guards of `AutoCopyGuardTest`. The record is `android-auto-copy-<시각>-seed<시드>.txt`.
- Reproduction: pass `seed=` from the output to `./android/build.sh mutation <시드>` (or `ZGW_MUTATION_SEED`) to get the same mutants and results. `ZGW_MUTANTS=all` runs all mutants.
- Record: the seed, the mutants and their results, and the excluded equivalent mutants with the reasons are written to `.omo/evidence/mutation/android-work-status-layout-<시각>-seed<시드>.txt`.
- Tool: a small in-house bytecode mutator (ASM). PIT 1.19.5 (`pl.droidsonroids.pitest` 0.2.27) also runs with the same guard tests in this Docker environment (confirmed 2026-10-09, all 29 `geometry` mutants killed). But PIT has no feature that picks a random subset of mutants with a seed in each run. So the in-house mutator is used.

The integrated release candidate has the same `versionName 0.7.0-beta.4` and `versionCode 6` as the server. It includes work routing and the inbox, session continuity and app usability improvements together. The earlier beta.2/beta.3 tags and artifacts are not changed.

The beta.4 candidate built from `dc327d7` of the earlier app-experience worktree is `android/dist/zigmini-debug.apk`, with package `dev.zigmini.app` and SHA256 `ebf0b7c68560d7d28b9f0f71034acc992c7eb2e308277dd7ff54b2ada2d037bf`. It is not yet installed on a phone or deployed. The SHA256 of the kept beta.3 file `android/dist/zigmini-debug-0.7.0-beta.3.apk` is `dc4c4ba460112413e510879090b3c916ecf0334d595d27ebee756b515fd659c4`.

The real-device verification of beta.4 installs over the existing app and runs only on the production domain (`https://<도메인>`) connection, without changing the server address or the global sound, vibration and Do Not Disturb settings.

If the final Android source is the same as the build commit of an existing APK, that APK can be reused. If it is different, build it again with `./android/build.sh apk` and check the package, version and SHA256 from the real file. The additional verification of this integration was cancelled at the user's request, and the earlier verification of individual features is not claimed as integrated verification.

Google's aapt2 exists only for x86_64 Linux, so the build container runs as `linux/amd64` (emulated on Apple Silicon). The debug signing key stays in the Docker volume `zigmini-android-home`, so a rebuilt app installs over the existing app without deleting it.

## Install on the phone

1. Move the `android/dist/zigmini-debug.apk` that matches the final source to the phone. USB, cloud or a messenger all work. To update an app that is already installed, use the "Update with wireless debugging (adb on the Mac)" procedure below.
2. Open the APK on the phone, allow "Install unknown apps" and install it.
3. When you open the app, the gateway address is filled in like `http://<맥의 사설 IP>:8701` (the private IP of the Mac). If it is different, correct it and push **주소 저장 후 다시 확인** (Save address and check again).
4. Push **등록 요청** (Request registration), check that the number at the top of web Zig on the Mac (127.0.0.1:8700) is the same as in the app, and push **승인** (Approve).
5. When you push the talk button for the first time, allow the microphone permission.

To use it from outside (an NPM domain), change the address in step 3 to `https://<도메인>` (your domain). Turn on WebSocket support in the NPM proxy so that the chat arrives in real time.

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
