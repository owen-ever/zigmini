English | [한국어](second-mac-check.ko.md)

# zigmini installation trial on another MacBook (npm plan Todo 33)

This trial installs a zigmini trial package on another MacBook before the npm publication and runs it once. The commands, prompts and output texts in this document are the same as in the code of `src/cli/*.ts`, `src/consent/consent.ts`, `bin/zigmini` and `package.json`. This guide describes the trial package `0.0.0-qa.second-mac.1` (2026-10-16). Newer versions print more lines during setup (for example `이 설치의 규칙 파일: ...` (rules file of this installation) after the home folder line, and `Notion 일정: ...` (Notion schedule)); for a current installation, follow the README. The program prints its prompts and outputs in Korean, so this document quotes them in Korean exactly as printed and gives the meaning in English.

## 1. Trial target and scope

- Trial target: the macOS account that is logged in now on another MacBook that the user normally uses.
- Do not create a new macOS account.
- Use the Bun that is already installed in that account. Install or upgrade Bun in section 4 only if Bun is missing or older than `1.4.0`.
- Do not delete or change the OMO (`~/.omo`) of that account.
- The 2 trial files are on the drive.
  - Location: the shared drive (`<공유 드라이브 주소>`: the drive address; the operator gives it to you) > Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit
  - `second-mac-check.md`: this guide.
  - `zigmini-0.0.0-qa.second-mac.1.tgz`: the trial package. Its size is 15213785 bytes.
- Put the downloaded files in the folder `~/Downloads/zigmini-second-mac-kit` on the other MacBook. All commands below use this path.

## 2. What this trial changes in that account

| Target | What changes | How to clean up (section 9) |
|---|---|---|
| `~/.bun/install/global` and `~/.bun/bin/zigmini` | `bun add -g` installs the `zigmini` package globally. | `bun remove -g zigmini` |
| The folder `~/.zigmini` | setup creates it. It contains the permission consent record (`consent.json`), the settings (`config.env`), the external access choice (`access.json`), the DB (`data`), the logs (`logs`), the sessions (`sessions`), the secret values (`secrets`) and the engine for the gateway (`omo`). | `rm -rf ~/.zigmini` |
| `~/Library/LaunchAgents/com.zigmini.gateway.plist`, `~/Library/LaunchAgents/com.zigmini.bridge.plist` | setup registers and starts 2 launchd agents. The labels are `com.zigmini.gateway` and `com.zigmini.bridge`. They start automatically at each login. If they end with an error, launchd starts them again. | `zigmini stop --uninstall` |
| The folder `~/.omo/agent` | The engine uses this folder as its agent folder. So it shares the OMO, the login data (`auth.json`) and the settings (`settings.json`) of that account. Gateway conversations use the model usage of that account. | Do not delete it. |
| The Bun package cache (`~/.bun/install/cache`) | When setup downloads the engine `omo-ai` from the npm registry, files stay in the cache. | Do not delete it. It is the same folder as the other Bun caches of the user. |
| Ports | It opens the web port 8700 (only `127.0.0.1` inside the Mac), the app port 8701 (all network addresses `0.0.0.0`) and the bridge port 18990 (inside the Mac). | `zigmini stop --uninstall` |
| `~/.zshrc` | In section 4 step 5, it creates this file with the Bun PATH lines only if the file does not exist. In section 5 step 6, it adds one PATH line only if the Bun global command folder is not in PATH. | Do not delete it. These lines are necessary to keep using Bun. |

Permission scope: the engine runs with the permission preset `full-access`. Shell commands run without a sandbox, with the permissions of that account. setup shows the full notice.

## 3. Download the trial files

1. Open Chrome on the other MacBook.
2. Log in to the shared drive (`<공유 드라이브 주소>`).
3. Open the folder Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit.
4. Right-click `zigmini-0.0.0-qa.second-mac.1.tgz` and click "다운로드" (Download).
5. Right-click `second-mac-check.md` and click "다운로드" (Download).
6. Open Terminal.
7. Create the trial folder.
   ```sh
   mkdir -p ~/Downloads/zigmini-second-mac-kit
   ```
8. Move the 2 downloaded files to the trial folder.
   ```sh
   mv ~/Downloads/zigmini-0.0.0-qa.second-mac.1.tgz ~/Downloads/second-mac-check.md ~/Downloads/zigmini-second-mac-kit/
   ```
   - If macOS asks whether Terminal may access files in the Downloads folder, click "허용" (Allow).
   - If the command ends without output, go to step 9.
   - If the result contains `No such file or directory`, check the names of the downloaded files.
     ```sh
     ls ~/Downloads | grep -E 'zigmini|second-mac'
     ```
     - If a name ends with ` (1)`, an old file with the same name was in `~/Downloads`. Move the new files to their original names with these commands. Then go to step 9.
       ```sh
       mv ~/Downloads/"zigmini-0.0.0-qa.second-mac.1 (1).tgz" ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
       mv ~/Downloads/"second-mac-check (1).md" ~/Downloads/zigmini-second-mac-kit/second-mac-check.md
       ```
     - If the files are not in the list, start again from section 3 step 4.
9. Check the hash of the trial package.
   ```sh
   shasum -a 256 ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
   ```
   - If the result starts with `878a82ff6431dc947014355fe4b87a3508a764fa2c2407922601864a816be062`, go to step 10.
   - If the result is different, delete the tgz in the trial folder and start again from section 3 step 4.
10. Check the size of the trial package.
    ```sh
    stat -f %z ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
    ```
    - If the result is `15213785`, go to section 4.
    - If the result is different, delete the tgz in the trial folder and start again from section 3 step 4.

## 4. Check Bun

The package needs Bun `1.4.0` or later (`engines.bun` in `package.json` is `>=1.4.0`). Node.js and npm are not necessary.

1. Check the Bun version.
   ```sh
   bun --version
   ```
   - If the result is `1.4.0` or later (for example `1.4.2`), go to section 5.
   - If the result is lower than `1.4.0` (for example `1.3.5`), go to step 2.
   - If the result is `zsh: command not found: bun`, go to step 4.
2. Find where Bun is installed.
   ```sh
   which bun
   ```
   - If the result is `/opt/homebrew/bin/bun`, Homebrew installed Bun. Upgrade it with this command. Then go to step 3.
     ```sh
     brew upgrade bun
     ```
   - If the result starts with `/Users/` and ends with `/.bun/bin/bun`, the official install script installed Bun. Upgrade it with this command. Then go to step 3.
     ```sh
     bun upgrade
     ```
   - If the result is neither of the two paths, stop the trial. Write the result in the comment of section 8. Do not change the Bun of that account.
3. Run the command of step 1 again.
   - If the result is `1.4.0` or later, go to section 5.
   - If the result is still lower than `1.4.0`, stop the trial. Write the result in the comment of section 8.
4. (Only when the result of step 1 is `zsh: command not found: bun`) Install Bun with the official install script.
   ```sh
   curl -fsSL https://bun.sh/install | bash
   ```
   - This script installs Bun in `~/.bun/bin/bun`.
   - If the file `~/.zshrc` exists, the script adds a PATH line at the end of that file and prints `Added "~/.bun/bin" to $PATH in "~/.zshrc"`.
   - If the file `~/.zshrc` does not exist, the script changes no file and prints `Manually add the directory to ~/.zshrc (or similar):`.
5. Check whether the file `~/.zshrc` exists.
   ```sh
   ls ~/.zshrc
   ```
   - If the result is one line that starts with `/Users/` and ends with `/.zshrc`, the script of step 4 added the PATH line. Go to step 6.
   - If the result ends with `No such file or directory`, write the PATH lines with this command. The command creates `~/.zshrc` and writes the same lines that the script writes. After this, new terminal windows find `bun`. Then go to step 6.
     ```sh
     printf '\n# bun\nexport BUN_INSTALL="$HOME/.bun"\nexport PATH="$BUN_INSTALL/bin:$PATH"\n' >> ~/.zshrc
     ```
6. Put the Bun folder in PATH in the current terminal window. This command applies only to the current terminal window and changes no file.
   ```sh
   export PATH="$HOME/.bun/bin:$PATH"
   ```
7. Run the command of step 1 again.
   - If the result is `1.4.0` or later, go to section 5.
   - If the result is an error, stop the trial. Write the output of the script of step 4 and this result in the comment of section 8.

## 5. Install

1. Install the trial package globally.
   ```sh
   bun add -g ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
   ```
   - This package has no install script (postinstall). This step only copies files.
2. Check that the shell finds the `zigmini` command.
   ```sh
   zigmini --version
   ```
   - If the result is `0.0.0-qa.second-mac.1`, go to step 8.
   - If the result is `zsh: command not found: zigmini`, the Bun global command folder is not in PATH. Go to step 3.
   - If the result starts with `zigmini는 Apple Silicon(arm64) 맥에서만 동작합니다.` (zigmini works only on Apple Silicon (arm64) Macs), this MacBook is an Intel Mac. Stop the trial and write that line in the comment of section 8.
3. Put the Bun global command folder in PATH in the current terminal window. This command applies only to the current terminal window and changes no file.
   ```sh
   export PATH="$(bun pm bin -g):$PATH"
   ```
4. Check whether the file `~/.zshrc` exists.
   ```sh
   ls ~/.zshrc
   ```
   - If the result is one line that starts with `/Users/` and ends with `/.zshrc`, go to step 5.
   - If the result ends with `No such file or directory`, go to step 6.
5. Check whether `~/.zshrc` already contains the Bun global command folder.
   ```sh
   grep -cF "$(bun pm bin -g)" ~/.zshrc
   ```
   - If the result is `0`, go to step 6.
   - If the result is `1` or more, the folder is already in `~/.zshrc`. New terminal windows find it. Go to step 7.
6. Write a line at the end of `~/.zshrc` that puts the Bun global command folder in PATH. If the file does not exist, this command creates it. The line contains the folder path that `bun pm bin -g` prints. After this, new terminal windows find the folder.
   ```sh
   printf '\nexport PATH="%s:$PATH"\n' "$(bun pm bin -g)" >> ~/.zshrc
   ```
7. Run the command of step 2 again.
   - If the result is `0.0.0-qa.second-mac.1`, go to step 8.
   - If the result is still `zsh: command not found: zigmini`, stop the trial. Write the output of the command of step 1 and the output of `ls "$(bun pm bin -g)"` in the comment of section 8.
8. Start setup.
   ```sh
   zigmini setup
   ```
   setup first asks `Language / 언어 [1] English [2] 한국어:`. Type `2` and press Enter, so that the messages match the Korean lines below.
9. setup shows the permission notice (the title `zigmini 권한 안내 (안내문 버전 1)` (zigmini permission notice (notice version 1)) and 10 numbered items) and asks `동의하려면 '동의'를 입력하세요. 다른 입력이나 Enter는 동의 안 함입니다:` (type '동의' to agree; any other input or Enter means no). Read the notice, type `동의` and press Enter.
   - If the result starts with `권한 동의를 기록했습니다:` (permission consent recorded) and ends with `/.zigmini/consent.json`, go to step 10.
   - If the result is `동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다.` (nothing was installed because you did not agree; the gateway cannot be used), the input was different from `동의`. Start again from step 8.
10. setup shows a summary of the engine license and asks `엔진 라이선스에 동의하면 y를 입력하세요:` (type y if you agree to the engine license). Type `y` and press Enter.
    - setup downloads, patches and test-runs the engine. This can take a few minutes.
    - If the result starts with `엔진:` (engine) and ends with `설치와 기본 동작 확인을 마쳤습니다.` (installation and basic operation check done), go to step 11.
    - If the result starts with `엔진 설치 실패:` (engine installation failed), stop the trial. Write the whole line in the comment of section 8.
11. Check the `에이전트 폴더:` (agent folder) line and the `모델 계정` (model account) line that setup printed.
    - If the `에이전트 폴더:` line ends with `/.omo/agent (공유)` (shared), it is correct.
    - If it starts with `모델 계정: 로그인됨(제공자` (model account: logged in (providers), for example `모델 계정: 로그인됨(제공자 1개)`, go to step 12.
    - If a box between two `====` lines appears with ``모델 계정에 로그인하세요: 터미널에서 `omo`를 실행한 뒤 `/login`을 입력합니다.`` (log in to the model account: run `omo` in a terminal, then type `/login`), setup waits at `로그인한 뒤 Enter로 다시 확인하세요. 건너뛰려면 s를 입력하세요:` (press Enter after the login to check again; type s to skip). Do section 6 steps 2 and 3 in a new terminal window, then press Enter here. When the result is `모델 계정: 로그인됨(제공자 ...)`, go to step 12.
12. setup asks `Notion 토큰(비우면 일정 기능 꺼짐):` (Notion token; empty turns off the schedule feature). Type nothing and press Enter.
13. setup asks `외부 접속을 고르세요 [tailscale/lan/domain, 비우면 맥 안에서만]:` (pick external access; empty means inside the Mac only). Type `lan` and press Enter.
    - If the result starts with `외부 접속: lan http://` and ends with `:8701 (앱 포트 8701, 폰 등록 QR이 이 주소를 씁니다)` (app port 8701; the phone registration QR code uses this address), go to step 14. The address between the two parts is the private home Wi-Fi IP of that MacBook (for example `192.168.0.12`).
    - If the result is `기본 경로 네트워크의 사설 IP(10.x, 172.16-31.x, 192.168.x)를 찾지 못했습니다. 집 Wi-Fi에 연결한 뒤 다시 실행하세요.` (no private IP found on the default route network; connect to home Wi-Fi and run again), connect the MacBook to the home Wi-Fi and start again from step 8. When it runs again, setup prints `권한 동의: 확인됨(안내문 버전 1, ...)` (permission consent: confirmed) and does not ask for consent again.
14. setup prints `음성: 꺼짐 (웹·앱 설정에서 바꿉니다)` (voice: off; change it in the web or app settings) and registers the launchd agents. Check that a line that starts with `등록됨: com.zigmini.bridge` (registered) and a line that starts with `등록됨: com.zigmini.gateway` appear. The part in parentheses is the plist file path in `~/Library/LaunchAgents`.
    - If macOS asks whether to allow incoming network connections for bun, click "허용" (Allow). The phone needs it to connect to the app port 8701.
    - If the result contains ``이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요`` (this Mac uses the old runtime layout; use `zigmini migrate`), stop the trial. Do not run `zigmini migrate`. Write the whole output in the comment of section 8.
    - If the result contains `브리지를 시작하지 않았습니다. 게이트웨이 health(http://127.0.0.1:8700/api/health)가 omo=schema_too_new를 보입니다.` (the bridge was not started; the gateway health shows omo=schema_too_new), the OMO of that account uses a newer schema than the engine. Skip section 6 and go to section 7. Write this in the comment of section 8.
15. Check that setup prints `준비됨: http://127.0.0.1:8700` (ready), `설치를 마쳤습니다.` (installation done) and `웹: http://127.0.0.1:8700` (web). If it is slow to get ready, lines `아직 준비 중 (N초 경과): ...` (still getting ready (N seconds elapsed)) appear every 30 seconds before that. It waits up to 600 seconds.
    - If all three lines appear, go to step 16.
    - If the result contains a line that starts with `게이트웨이가 600초 안에 준비되지 않았습니다. 로그:` (the gateway was not ready within 600 seconds; log) and a line that starts with `서비스 시작에 실패했습니다.` (service start failed), setup ends without drawing the QR codes. Run `zigmini status` and note its output. Go to section 7.
16. At the end setup draws no QR code. It prints a line that tells you to open http://127.0.0.1:8700, open '설정' (Settings) and scan the QR codes in '앱 내려받기' (Download app) and '기기 등록' (Register device). The two QR codes are valid for 10 minutes. The phone registration QR code can be used only once.

## 6. Log in and chat once

1. Check the result of section 5 step 11.
   - If it was `모델 계정: 로그인됨` (model account: logged in), go to step 5.
   - If you logged in during setup, go to step 5.
2. Open a new terminal window. Run `omo` in that new window. The engine screen opens.
3. On the engine screen, type `/login`. Log in to the model account as the screen tells you.
4. When the login is done, close the new window where the engine opened. In the original terminal window where you ran setup, run this command.
   ```sh
   zigmini restart
   ```
5. Choose the phone steps.
   - The trial APK is signed with a debug certificate. Its app ID is `dev.zigmini.app`, the same as the production app. So the trial APK does not install on a phone that has the production app. Do not delete the production app.
   - If you have an Android phone or an Android emulator without the zigmini production app, go to step 6.
   - If you have only a phone with the production app, skip the phone steps and go to step 11.
6. Connect the trial phone to the same Wi-Fi as the other MacBook.
7. On the MacBook, open http://127.0.0.1:8700, open '설정' (Settings) and then '앱 내려받기' (Download app). Scan the QR code with the camera of the trial phone. Download the APK from the address that opens.
   - If the QR code has expired, make it again in the same place.
8. Install the APK on the trial phone. If Android asks to allow "unknown apps", allow it.
9. Open the app on the trial phone. On the first screen of the app, push "QR로 등록" (Register with QR) and scan the QR code in '기기 등록' (Register device) of the web settings.
   - If the QR code has expired or was already used, make it again in the same place.
10. Send 1 chat message (for example `안녕`, "hello") in the app on the trial phone and receive the answer. Go to step 12.
11. (Only when you skip the phone steps) Open http://127.0.0.1:8700 in a browser on the other MacBook. Send 1 chat message (for example `안녕`) and receive the answer.
12. Check the result.
    - If you received the answer, go to section 7.
    - If no answer arrives, note the error text on that screen and go to section 7.

## 7. Make the result file

1. Save the check result to a file.
   ```sh
   zigmini doctor --json > ~/Downloads/zigmini-second-mac-kit/report.json
   ```
   - This command ends with exit code 1 if there are `이상` (problem) items. The file is still created.
2. Check that the file was created.
   ```sh
   ls -l ~/Downloads/zigmini-second-mac-kit/report.json
   ```
   - If the result is one line that ends with `report.json`, go to section 8.
   - If the result ends with `No such file or directory`, do step 1 again.
3. The pass criteria are below. The main agent on the production Mac reads report.json and decides.
   - `ok` is `true`.
   - `consent.version` is `1`.
   - `counts.devices.approved` is 1 or more. If you skip the phone steps, it is 0.
   - `counts.conversations.turns` is 1 or more.

## 8. Send the result

1. In Chrome on the other MacBook, open the folder the shared drive (`<공유 드라이브 주소>`) > Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit.
2. Upload `~/Downloads/zigmini-second-mac-kit/report.json` to that folder.
3. In the zigmini app on the production phone (the app connected to the production gateway), open the inbox.
4. Open the question "다른 맥 결과" (other Mac result).
5. Write this in the comment:
   - report.json location: `Team Folder/zigmini-resource/20261016/zigmini-second-mac-kit/report.json`
   - Phone steps: done or skipped
   - If you stopped the trial at a step, that step number and the output you noted

## 9. Clean up

This section deletes only what this trial created. Do not delete the OMO (`~/.omo`), Bun, the Bun cache or `~/.zshrc` of that account. Run it after you finish section 8.

1. Stop the gateway and the bridge and remove the launchd registration.
   ```sh
   zigmini stop --uninstall
   ```
   - The result shows the lines `중지됨: com.zigmini.gateway` and `중지됨: com.zigmini.bridge` (stopped), and lines that start with `삭제됨:` (deleted) and end with `/Library/LaunchAgents/com.zigmini.gateway.plist` and `/Library/LaunchAgents/com.zigmini.bridge.plist`.
2. Remove the globally installed zigmini package.
   ```sh
   bun remove -g zigmini
   ```
3. Remove the zigmini home folder.
   ```sh
   rm -rf ~/.zigmini
   ```
4. Remove the downloaded trial folder.
   ```sh
   rm -rf ~/Downloads/zigmini-second-mac-kit
   ```
5. Check that no launchd registration remains.
   ```sh
   ls ~/Library/LaunchAgents | grep com.zigmini; launchctl list | grep com.zigmini
   ```
   - If the result is empty, the cleanup is done.
   - If lines remain in the result, also write those lines in the comment of section 8.
6. (Only if you installed the APK on the trial phone) Delete the trial app on the trial phone.

## 10. Security scan on another Mac

This section applies to versions that include `zigmini scan` (improvement 232). Each Mac keeps its own security baseline. The two baselines don't need to match.

1. Install the gateway with `zigmini setup`.
2. Add private terms under "보안 기준" (security baseline) in the web settings. Or copy the old plain-text list to this Mac and run `zigmini security import-baseline` while the gateway runs.
3. Don't type the home path or the account name. The gateway adds this Mac's values by itself.
4. Clone the repository. The registered hash list (`scripts/private-strings.hashes.json`) comes with it, so shared values (names, domains, device ids) are caught on both Macs.
5. Run `zigmini scan` in the repository. It uses the same rules and the same scope (work branch and `dev`).
6. Read the exit code. 0 means no findings, 1 findings, 2 input or run error, 3 the baseline is missing, empty or out of date. Right after setup the baseline is empty and the scan exits 3 until step 2 is done.
7. If the gateway is off, the scan uses the exported file and can't tell whether it's out of date. Start the gateway and scan again when the result matters.
