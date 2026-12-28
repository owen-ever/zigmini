English | [한국어](second-mac-check.ko.md)

# zigmini installation trial on another MacBook (npm plan Todo 33)

This trial installs a zigmini trial package on another MacBook before the npm publication and runs it once. The commands, prompts and output texts in this document are the same as in the code of `src/cli/*.ts`, `src/consent/consent.ts`, `bin/zigmini` and `package.json`. This guide describes the trial package `0.0.0-qa.second-mac.1` (2026-10-16). Newer versions print more lines during setup (for example `이 설치의 규칙 파일: ...` (rules file of this installation) after the home folder line); for a current installation, follow the [setup guide](setup.md). The program prints its prompts and outputs in Korean, so this document quotes them in Korean exactly as printed and gives the meaning in English.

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
| Ports | It opens the web port 8700 (only `127.0.0.1` inside the Mac), the app port 8701 (all network addresses `0.0.0.0`), with home Wi-Fi only also the encrypted port 8702 (versions with the encrypted connection, all network addresses) and the bridge port 18990 (inside the Mac). | `zigmini stop --uninstall` |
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
   setup prints `Finish setup in the browser page: http://127.0.0.1:<port>/...` and opens that page in the browser. The terminal waits for the page. Don't close it.
   - If no browser opens, open the printed address in a browser on the same MacBook.
   - If the result starts with `Another zigmini setup is already running`, finish or stop that setup first.
9. On the page, choose **English**, so that the labels match the lines below. On **Permission notice**, read the notice, type `동의` in the field and press **Agree**.
   - If the page shows **You did not agree**, the word was different from `동의`, or you pressed **Do not agree**. Nothing was installed. Start again from step 8.
10. On **Engine license**, press **Accept**. On **Install the engine**, press **Install**. The page shows Download, License, Check and Ready. This can take a few minutes.
    - If all four reach Ready, go to step 11.
    - If the page shows an error, write the whole error text in the comment of section 8 and stop the trial.
11. On **Start the gateway**, press **Start**. The page says `Starting. This page moves on when the gateway is ready.` The terminal prints the launchd registration lines; the paths in them are plist files in `~/Library/LaunchAgents`.
    - If macOS asks whether to allow incoming network connections for bun, click "Allow". The phone needs it to connect to the app port 8701, and to the encrypted port 8702 in versions with the encrypted connection.
    - If the terminal says that this Mac uses the old runtime layout and names `zigmini migrate`, stop the trial. Don't run `zigmini migrate`. Write the whole output in the comment of section 8.
    - If the page says ``The gateway did not start. Check the terminal and `zigmini status`.``, run `zigmini status`, note its output and go to section 7.
12. When the gateway is ready, the browser opens http://127.0.0.1:8700/setup (**Set up zigmini**, step 1 of 3: "Model accounts"). The terminal prints `Setup complete.` and `Web: http://127.0.0.1:8700`.
13. In "Model accounts", press **Sign in** on Claude or ChatGPT (whichever account you have) and follow the provider's page. When the section asks for a code or an address, paste it and press **Submit**. When it shows **Signed in**, press **Next**.
    - If you can't sign in now, press **Skip for now** and note it in the comment of section 8.
14. On the phone step, pick home Wi-Fi in "External access" and save it. If the app port was off, the gateway restarts itself; wait until **Create** buttons appear under "Download the app" and "Device enrollment". You make the QR codes in section 6, so don't press them now. Press **Next**.
15. On **Done**, press **Start chatting**. You can make the app download and phone registration QR codes at any time in "Settings", with **Create** under "Download the app" and "Device enrollment". Each one is valid for 10 minutes. The download code can be used more than once in that time, and the registration code works only once.

## 6. Log in and chat once

1. Check the result of section 5 step 13.
   - If "Model accounts" showed **Signed in**, go to step 5.
2. Open http://127.0.0.1:8700 on the MacBook. Press **Settings** at the top of the chat. Scroll down to "Model accounts".
3. Press **Sign in** on your provider and sign in as the page tells you.
4. When it shows **Signed in**, go to step 5. You don't need to restart anything.
5. Choose the phone steps.
   - The trial APK is signed with a debug certificate. Its app ID is `dev.zigmini.app`, the same as the production app. So the trial APK does not install on a phone that has the production app. Do not delete the production app.
   - If you have an Android phone or an Android emulator without the zigmini production app, go to step 6.
   - If you have only a phone with the production app, skip the phone steps and go to step 11.
6. Connect the trial phone to the same Wi-Fi as the other MacBook.
7. On the MacBook, open http://127.0.0.1:8700, open '설정' (Settings) and then '앱 내려받기' (Download the app). Press '생성' (Create) and scan the QR code with the camera of the trial phone. Download the APK from the address that opens.
   - In versions with the encrypted connection and home Wi-Fi only, the address is on GitHub and needs a released APK with the same content. For a trial package without such a release, no QR code appears. Ask the operator for the APK file.
   - The QR code goes away after 10 minutes. If it's gone, press '생성' (Create) again.
8. Install the APK on the trial phone. If Android asks to allow "unknown apps", allow it.
9. In the web settings, press '생성' (Create) under '기기 등록' (Device enrollment). Open the app on the trial phone. On the first screen of the app, push "QR로 등록" (Enroll with a QR code) and scan that QR code.
   - If the phone then shows a number, check that the MacBook shows the same number and press "허용" (Allow) there.
   - When the phone has enrolled, the QR code goes away by itself. If it goes away after 10 minutes and the phone isn't enrolled yet, press '생성' (Create) again.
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
