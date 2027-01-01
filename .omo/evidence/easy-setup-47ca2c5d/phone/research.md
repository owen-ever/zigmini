# Installing the zigmini APK on an Android phone

Checked 2027-01-01. CONFIRMED = I opened the page or file. INFERRED = my reading, not stated by a source. "Not found" = no official source found. No build, test, emulator or browser was run; no phone was used.

## Findings that matter most

- The product warns only about "unknown sources". It never mentions the Chrome warning, Samsung Auto Blocker, Play Protect, or turning the permission off (section 6).
- Auto Blocker stops the install on many Samsung phones and also stops later updates (section 3).
- Developer verification reaches "all" countries in 2027; no Korea date is published (section 4).

## 1. Screens in order

Buttons are from Google source code (Android, Chrome). Samsung's One UI installer may word or lay out screens differently (not verified).

| # | Screen, why | Korean / English | Press; other choice |
|---|---|---|---|
| 1 | Chrome warning: the file is an APK. CONFIRMED [C] | Title "유해한 파일일 수도 있음" / "File might be harmful". "무시하고 다운로드" / "Download anyway" | Press download. Cancel (label INFERRED) means no file. |
| 1' | Samsung Internet download popup. CONFIRMED [S1] | "다운로드" / Download (English INFERRED) | Press download. Its APK warning text: not found. |
| 2 | Open the file from the browser's download notice or list, or Samsung 내 파일 > 다운로드 (folder CONFIRMED [S1]) | "열기" / "Open" in browser: INFERRED | Open it. |
| 3 | Source not allowed yet. CONFIRMED [A] | "보안상의 이유로 현재 이 출처의 알 수 없는 앱을 휴대전화에 설치할 수 없습니다. 설정에서 변경할 수 있습니다." / "For your security, your phone currently isn't allowed to install unknown apps from this source. You can change this in Settings." Buttons "설정"/"Settings", "취소"/"Cancel" | Press Settings. Cancel ends the install. |
| 4 | Switch for that one app (Chrome, Samsung Internet or My Files). CONFIRMED [B] | "이 소스에서 가져온 앱 설치 허용" / "Allow from this source" | Turn on, go back. Left off: blocked. |
| 5 | Install question. CONFIRMED [A] | "이 앱을 설치하시겠습니까?" / "Do you want to install this app?" "설치"/"Install", "취소"/"Cancel" | Install. Cancel installs nothing. |
| 6 | Play Protect (section 2) | | |
| 7 | Done. CONFIRMED [A] | "앱이 설치되었습니다." / "App installed." "열기"/"Open", "완료"/"Done" | Open. Done closes; use the app icon. |
| 8 | Connect (repository, CONFIRMED) | "이 기기를 등록해야 합니다" / "Enroll this device"; "QR로 등록" / "Enroll with a QR code" | Scan the second, enrollment QR inside the app. Camera and notification prompts may appear (INFERRED). With Home Wi-Fi only, press Allow on the computer after matching the number (docs/manual.md:697-700). |

Samsung's help describes an alternative to step 3: a popup asking to allow, where the user chooses "허용" [S3]. With Tailscale, the phone also needs Tailscale installed and connected before it can reach the address (INFERRED).

## 2. Play Protect

**The recommended-scan window.** Official English [P1]: title "App scan recommended"; "Play Protect hasn't seen this app before. To protect your device and data, send some info about the app to Google for scanning before you install."; "More details"; buttons "Scan app" and "Don't install app" (CONFIRMED, text and official screenshot). The Korean page gives the same message with different wording from the operator's screenshot; the screenshot image is English only.

- Operator's Korean "앱 검사 권장됨", "앱 검사", "앱 설치 안함": match the page. "검사 없이 설치" and the "검사를 완료하는 데..." sentence: operator's observation only. English "Install without scanning" and its place under "More details": INFERRED, not confirmed.
- Press "앱 검사". "앱 설치 안함" stops the install. Skipping installs without Google's check.
- After the scan [P2, CONFIRMED]: a result says the app looks safe to install, or that it may be harmful. Exact result titles and buttons: not found.
- Duration: "a short time later" / "잠시 후" [P2]. No seconds or minutes are published.

**Other windows** [P1]:

- "Harmful app blocked", button "Got it": the install is blocked (screenshot CONFIRMED; Korean title "유해한 앱 차단됨" is the page heading).
- "기기 보호를 위해 앱 차단됨" (App blocked to protect your device): "This app can request access to sensitive data. This can increase the risk of identity theft or financial fraud." Blocks browser, messenger or file-app installs of apps declaring SMS reading, notification access or accessibility, in select markets. zigmini's manifest declares none of these (CONFIRMED), so it should not appear (INFERRED).
- "Send app for a security check?": "Always send unknown apps", "Send this time", "Don't send". Korean labels not confirmed.
- "Unsafe app blocked" for apps built for old Android. zigmini targets SDK 36 (android/app/build.gradle.kts:35), so not expected (INFERRED).

## 3. Settings that block completely

**Samsung Auto Blocker, "보안 위험 자동 차단"** [S3, S4; CONFIRMED]

- On by default on Galaxy devices **released** with One UI 6.1.1 or later, and preselected at first setup. Phones updated from older One UI keep their earlier setting.
- The person sees a warning popup and the app is not installed. Its exact text is not published as text (not found).
- There is no official one-time exception. Samsung says: if the app is confirmed safe, turn Auto Blocker off briefly and retry. Path: 설정 > 보안 및 개인정보 보호 > 보안 위험 자동 차단 / Settings > Security and privacy > Auto Blocker. Use the same switch to turn it on again after installing.
- While on, an app installed this way cannot be updated either [S3].

Others:

- Advanced Protection (고급 보호): blocks installs and updates from unknown sources [G1]. The page also describes a 3-hour pause that allows sideloading.
- Work phone or work profile: "관리자가 알 수 없는 소스의 앱 설치를 허용하지 않습니다." / "Your admin doesn't allow installation of apps obtained from unknown sources" [A].
- Parental controls: no official page found. A restricted user can see "이 사용자는 알 수 없는 앱을 설치할 수 없습니다." [A]; that it covers Family Link children is INFERRED.

## 4. Developer verification

All CONFIRMED [V1-V4].

- 2026-09-30: enforced in Brazil, Indonesia, Singapore and Thailand on certified devices (Android 8+).
- 2027 and beyond: expanded globally. **South Korea: no specific month or date found.**
- Unverified app where enforced: cannot be installed or updated normally. The user needs the "advanced flow": developer mode, a coaching check, restart and sign-in, a one-day wait, fingerprint, face or PIN, then allow for 7 days or indefinitely. A warning remains, with "Install Anyway". Korean texts not found. Installing by cable (ADB) is unaffected.
- Maker, full distribution: Android Developer Console account, identity verification (individual or organisation), register the package name with an APK signed by the release key, $25 fee.
- Maker, limited distribution: free, no government ID, but at most 50 devices that accept an invitation.

**For zigmini:** public distribution needs full distribution: verify identity, pay $25, register `dev.zigmini.app` with the release certificate (docs/operator.md:397). Do it before Korea is switched on in 2027. Otherwise new Korean users, and updates for existing ones, face the advanced flow with a one-day wait (INFERRED from the rules above). Whether to register is the operator's decision.

## 5. Turning the permission off

- Samsung: Settings > Security and privacy > More security settings > Install unknown apps > the browser or My Files > switch off [S5, CONFIRMED in English; Samsung says to disable it after installing]. Korean path 설정 > 보안 및 개인정보 보호 > 기타 보안 설정 > 출처를 알 수 없는 앱 설치: INFERRED.
- Other phones: Settings > Apps > Special app access > Install unknown apps > the app > off (INFERRED).
- Then turn Auto Blocker on again.
- Leaving it off means the next update asks again (INFERRED).

## 6. The product today

**Delivery** (CONFIRMED in code):

| Connection choice | Address the phone downloads from |
|---|---|
| Home Wi-Fi only | `https://github.com/<owner>/zigmini/releases/download/v<version>/zigmini.apk`, needs internet (src/app-download.ts:118-145, src/main.ts:1237). The 4.2.1-beta file answered 200 without sign-in. |
| Tailscale | `http://<tailnet name>:<port>/app/zigmini.apk?t=<token>` (src/cli/access.ts:76) |
| Own domain | the domain address typed by the user + the same path (src/cli/access.ts:84-87) |
| No saved choice | `http://<private IP>:<port>/...` (src/enroll.ts:121) |

The gateway route is src/main.ts:1247 to `serveApk` (src/app-download.ts:197-213): 10-minute token, attachment `zigmini-<version>.apk`. The QR opens the file directly: there is **no landing page**. Chrome may add an insecure-download warning on `http` (INFERRED).

| Place | What it says |
|---|---|
| web/index.html:471-477; web/app-download.js:41-46 | "Download the app" box: QR, version, timer, one hint |
| web/i18n/app-download.js:3-4 (English), 21-22 (Korean) | Allow unknown sources, scan, install; the GitHub variant adds "use the camera app, internet needed" |
| web/onboarding.js:17,143 | Setup "phone" step orders connection, app, enrollment; no extra explanation |
| web/i18n/enroll.js:22 | Update an old app first |
| src/cli/messages.ts:127,129 | Terminal QR: scan with camera, allow unknown sources |
| README.md, README.ko.md (:14, :85) | Mention the Android app and link android/README; no install steps |
| docs/setup.md:141,193,257; setup.ko.md:141,193,256 | Create, scan, allow "unknown apps"; in-app Download for updates |
| docs/manual.md:697,755,1053,1143; manual.ko.md:693,751,1049,1139 | Same, plus GitHub/internet note |
| android/README.md:123-124 | Scan, open, allow "Install unknown apps" |
| docs/second-mac-check.md:196-199 | Trial install: allow "unknown apps" |
| android/.../AppModel.kt:3496-3511 | In-app "내려받기" opens the link in the browser, so the update repeats the same screens |

For the lead's notes (not edited): the setup guides should cover sections 1-3 and 5, and say that updates need Auto Blocker off again. This is a candidate improvement for docs/patch-notes-next.md.

## 7. Virtual phone

- The repository has work-specific scripts, not a general command; android/build.sh has none.
  - `.omo/evidence/wave-starts-cabd5bf9/app/emulator.sh start-adb`, then `run 33` (background), `wait 33`, `stop 33`, `stop-adb` (also 31, 26). `.omo/evidence/send-glass-270511de/emulator/emulator.sh` is the earlier form.
  - `test/fixtures/attachments/android/q15_runner.py` boots an API 36 image.
- Their SDK folders are no longer on this Mac (the ones named by these three are absent), so each needs preparing again (`prepare.py` beside the scripts).
- Images used are `default` (AOSP) arm64: **no Play Store or Google services, so Play Protect cannot be seen.** One unexecuted plan names a `google_apis` image (.omo/evidence/security-inbox-9cecda8d/android-discovery.md:121); that is not the Play Store variant (INFERRED). Seeing Play Protect needs a `google_apis_playstore` image or a real phone (INFERRED).

## Sources (all opened 2027-01-01)

- [C] https://raw.githubusercontent.com/chromium/chromium/main/chrome/browser/ui/android/strings/android_chrome_strings.grd and .../translations/android_chrome_strings_ko.xtb
- [A] https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/packages/PackageInstaller/res/values/strings.xml and values-ko
- [B] https://android.googlesource.com/platform/packages/apps/Settings/+/refs/heads/main/res/values/strings.xml and values-ko
- [P1] https://developers.google.com/android/play-protect/warning-dev-guidance (?hl=ko), and its images
- [P2] https://support.google.com/android/answer/2812853?hl=en (and hl=ko)
- [S1] https://www.samsungsvc.co.kr/solution/36604
- [S3] https://www.samsungsvc.co.kr/solution/1711930 (bottom note)
- [S3] https://www.samsungsvc.co.kr/solution/1711930
- [S4] https://www.samsung.com/us/support/answer/ANS10003636/
- [S5] https://www.samsung.com/ae/support/mobile-devices/how-to-enable-permission-to-install-apps-from-unknown-source-on-my-samsung-phone/
- [G1] https://support.google.com/android/answer/16339980?hl=en
- [V1] https://developer.android.com/developer-verification
- [V2] https://developer.android.com/developer-verification/guides
- [V3] https://developer.android.com/developer-verification/guides/faq
- [V4] https://developer.android.com/developer-verification/guides/limited-distribution

Source code strings are from the main branch; a given phone may show older or vendor wording.
