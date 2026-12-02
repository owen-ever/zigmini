English | [한국어](README.ko.md)

# zigmini

zigmini: a personal AI agent gateway that runs on a Mac. You talk with the agent, give it work and get notifications from the web screen on the Mac and from an Android app. launchd starts the gateway and the bridge automatically when you log in to macOS. Docker is not necessary.

## Requirements

- A Mac with Apple Silicon (M chip) and macOS. Intel Macs, Linux and Windows are not supported.
- [Bun](https://bun.sh) 1.4.0 or later. Bun is the only thing the installation needs. Node.js and npm are not necessary.
- The agent engine command `omo` (package `omo-ai`), installed globally with Bun. It is required: without it you cannot log in to the model account, and the gateway does not work. Install steps 15 to 18 install it.
- A model account for the agent (for example a Claude or ChatGPT subscription). You log in with `omo` before `zigmini setup`.
- (Optional) An Android phone. The gateway serves the app itself.
- (Optional) To use the phone away from home: Tailscale, or your own domain with an HTTPS reverse proxy.

## Permission notice

The gateway runs the agent with the permission preset `full-access`. The agent does not ask for approval each time it uses a tool. Shell commands run without a sandbox, with the permissions of this macOS user account. Requests that a registered phone app sends also run with the same permissions.

`zigmini setup` shows the full permission notice before the installation. It installs only when you type `동의` ("I agree") exactly. Any other input or Enter means "I do not agree", and then it installs nothing. There is no option to skip the consent. When the notice changes, the gateway does not start until you agree again. Then run `zigmini consent` in a terminal on the Mac.

Registered agents (the role conversations you create on the web) are the exception. They start with no tool access and use a tool only after you allow it in the inbox. A permission lasts until you revoke it in the agent editor's **Tool permissions** section. Posting, sending, buying or deleting asks again for each action. Their code and shell commands run confined, and they read an Aside tab only after you pick it. This needs the engine the release installs (`5.1.51-zgw.6`); an engine without the support is refused before activation. See Tool permissions in the [user manual](docs/manual.md#tool-permissions).

## Install

1. Check the Bun version. The package needs Bun `1.4.0` or later.
   ```sh
   bun --version
   ```
   - If the result is `1.4.0` or later (for example `1.4.2`), go to step 8.
   - If the result is lower than `1.4.0` (for example `1.3.5`), go to step 2.
   - If the result is `zsh: command not found: bun`, go to step 4.
2. Find where Bun is installed.
   ```sh
   which bun
   ```
   - If the result is `/opt/homebrew/bin/bun`, Homebrew installed Bun. Run `brew upgrade bun`. Then go to step 3.
   - If the result ends with `/.bun/bin/bun`, the official install script installed Bun. Run `bun upgrade`. Then go to step 3.
   - If the result is neither of the two paths, go to step 4. Step 4 installs a new Bun in `~/.bun/bin` with the official script, and step 6 puts that folder at the front of PATH.
3. Run the command of step 1 again.
   - If the result is `1.4.0` or later, go to step 8.
   - If the result is still lower than `1.4.0`, go to step 4.
4. (Only when the result of step 1 is `zsh: command not found: bun`, or when step 2 or 3 sent you here) Install Bun with the official install script.
   ```sh
   curl -fsSL https://bun.sh/install | bash
   ```
   - This script installs Bun in `~/.bun/bin/bun`.
   - If the file `~/.zshrc` exists, the script adds a PATH line at the end of that file and prints `Added "~/.bun/bin" to $PATH in "~/.zshrc"`.
   - If the file `~/.zshrc` does not exist, the script changes no file and prints `Manually add the directory to ~/.zshrc (or similar):`. Then new terminal windows also do not find `bun`.
5. Check whether the file `~/.zshrc` exists.
   ```sh
   ls ~/.zshrc
   ```
   - If the result is one line with a path that ends with `/.zshrc`, the script of step 4 added the PATH line. Go to step 6.
   - If the result ends with `No such file or directory`, write the PATH line with this command. The command creates `~/.zshrc` and writes the same lines that the script writes. After this, new terminal windows find `bun`. Then go to step 6.
     ```sh
     printf '\n# bun\nexport BUN_INSTALL="$HOME/.bun"\nexport PATH="$BUN_INSTALL/bin:$PATH"\n' >> ~/.zshrc
     ```
6. Put the Bun folder in PATH in the current terminal window. This command applies only to the current terminal window and changes no file.
   ```sh
   export PATH="$HOME/.bun/bin:$PATH"
   ```
7. Run the command of step 1 again.
   - If the result is `1.4.0` or later, go to step 8.
   - If the result is an error, stop the installation. Look for lines that start with `error:` in the output of the script of step 4.
8. Install zigmini. There is no install script (postinstall). This step only downloads the files.
   ```sh
   bun add -g zigmini
   ```
   - Until `zigmini setup` (step 19) has finished, the other commands print `` 아직 설치를 마치지 않았습니다. 먼저 `zigmini setup`을 실행하세요. `` (the installation is not finished yet; run `zigmini setup` first) on the error output. `--version`, `--help`, `setup`, `consent`, `migrate` and `migrate-run` do not print it. `zigmini --help` also says to run setup first.
9. Check that the shell finds the `zigmini` command.
   ```sh
   zigmini --version
   ```
   - If the result is one version line that starts with a number (for example `0.9.0-beta.1`), go to step 15.
   - If the result is `zsh: command not found: zigmini`, the Bun global command folder is not in PATH. Go to step 10.
10. Put the Bun global command folder in PATH in the current terminal window. This command applies only to the current terminal window and changes no file.
    ```sh
    export PATH="$(bun pm bin -g):$PATH"
    ```
11. Check whether the file `~/.zshrc` exists.
    ```sh
    ls ~/.zshrc
    ```
    - If the result is one line with a path that ends with `/.zshrc`, go to step 12.
    - If the result ends with `No such file or directory`, go to step 13.
12. Check whether `~/.zshrc` already contains the Bun global command folder.
    ```sh
    grep -cF "$(bun pm bin -g)" ~/.zshrc
    ```
    - If the result is `0`, go to step 13.
    - If the result is `1` or more, the folder is already in `~/.zshrc`. New terminal windows find it. Go to step 14.
13. Write a line at the end of `~/.zshrc` that puts the Bun global command folder in PATH. If the file does not exist, this command creates it. The line contains the folder path that `bun pm bin -g` prints. After this, new terminal windows find the folder.
    ```sh
    printf '\nexport PATH="%s:$PATH"\n' "$(bun pm bin -g)" >> ~/.zshrc
    ```
14. Run the command of step 9 again.
    - If the result is one version line that starts with a number, go to step 15.
    - If the result is still `zsh: command not found: zigmini`, stop the installation. Run `ls "$(bun pm bin -g)"`. If the result does not contain `zigmini`, look for lines that start with `error:` in the output of `bun add -g zigmini` in step 8.
15. Install the agent engine `omo-ai` globally. This step is required: without the `omo-ai` installation and the model account login, the gateway does not work. If you skip steps 15 to 18, `zigmini setup` installs the global `omo` itself and stops at the login step, but you must still log in. Do the steps here anyway. Use the stock version that the gateway pins (`omo` in `src/engine/compat.json`; 5.1.48 in 0.9.0-beta.3; installed releases keep their own pin).
    ```sh
    bun add -g omo-ai@5.1.79
    ```
16. Check that the shell finds the `omo` command. The result must be one version line.
    ```sh
    omo --version
    ```
17. Start `omo`.
    ```sh
    omo
    ```
18. In `omo`, type `/login` and log in to the model account. Then quit `omo`. The login is stored in the agent folder `~/.omo/agent`, and the gateway uses the same folder.
19. Finish the installation.
    ```sh
    zigmini setup
    ```

`zigmini setup` does these steps in this order. You can run it again. It keeps the steps that are already done.

1. It asks for the language: `Language / 언어 [1] English [2] 한국어`. All later messages use this language. The choice is saved in `~/.zigmini/language` and used by `zigmini setup --access`, `zigmini pair` and the ready wait of `zigmini start` and `restart`. `--lang en|ko` picks it without the question. Without a question (`--non-interactive`) the saved language is used, else the system language (`LANG`, `ko…` means Korean), else English.
2. It shows the permission notice and asks for your consent.
3. It creates the home folder `~/.zigmini`. If the rules file of this installation (`~/.zigmini/rules.md`) does not exist, it creates an empty one. See "Agent rules" below.
4. It downloads the pinned version of the agent engine (omo-ai), checks its hash and patches it. The package decides the version (`src/engine/compat.json`; engine 5.1.79 at the time of writing). It shows a summary of the engine license and asks for your consent (`y`).
5. It installs the global `omo` command with `bun add -g omo-ai@<version>`, the same stock version as the pinned engine. If the global `omo` already has this version, it skips the installation. If it has another version, it asks `Replace it with <version>? (y/N)`; without a question it keeps the installed one. If the installation fails, it shows the long command of the pinned engine for the login instead.
6. It checks the agent folder and the login state of the model account. The default agent folder is `~/.omo/agent`. Other OMO installations that use the same folder share the login data. If you are not logged in, it shows this box and waits:
   ```text
   ========================================
   Run `omo` in a terminal and type `/login`.
   ========================================
   After logging in, press Enter to check again; type s to skip:
   ```
   Log in in another terminal, then press Enter. It checks again until a model account is found. There is no time limit. If you type `s`, it shows `Warning: Until you log in, the gateway will not answer chats.` and goes on. With `--agent-dir`, the command in the box is `env OMO_CODING_AGENT_DIR=<경로> omo` (`<경로>`: path). Without a question it only prints the box and goes on.
7. It asks for a Notion token (optional). If you leave it empty, the schedule feature is off.
8. It asks for the external access method. See "External access" below.
9. It writes the service settings (`~/.zigmini/config.env`, permission preset `full-access`) and leaves voice off.
10. It registers the gateway and the bridge with launchd and starts them. It waits until the gateway is ready (up to 600 seconds). While it waits without a health response, it shows the launchd state (pid, last exit code) and the last line of the gateway log. If the engine stays disconnected, it shows the last line of the bridge log and the command `zigmini setup --engine-only --accept-license`.
11. If you picked your own domain, it checks that the domain reaches the app port.
12. It does not draw QR codes in the terminal, because terminal fonts often break them for the camera. It tells you to open the web screen and scan the QR codes there (see "Phone registration" below). If you picked no external access method, it first tells you to run `zigmini setup --access <tailscale|lan|domain>`.

When the installation is done, open http://127.0.0.1:8700 in a browser on the Mac.

To install without questions, use the options. You must still type the permission consent.
```sh
zigmini setup --non-interactive --accept-license --access lan
```

| Option | Meaning |
|---|---|
| `--lang <en\|ko>` | The language of the wizard and the CLI messages |
| `--non-interactive` | Asks nothing |
| `--accept-license` | Agrees to the engine license |
| `--agent-dir <경로>` | A dedicated agent folder to use instead of the shared `~/.omo/agent` (`<경로>`: path) |
| `--notion-token-file <경로>` | The Notion token file (`<경로>`: path) |
| `--access <tailscale\|lan\|domain>`, `--domain <https://주소>` | The external access method (`<https://주소>`: an https address) |
| `--engine-only` | Runs only the engine installation step |

## External access

The web screen opens only inside the Mac (`127.0.0.1`). The phone app connects to a separate app port (default 8701). Pick one of three ways to reach the app port. The phone registration QR code contains the address you pick.

| Method | Option | Where the phone works | Preparation |
|---|---|---|---|
| Tailscale | `--access tailscale` | Anywhere | Install Tailscale on the Mac and the phone and log in with the same account. Turn on MagicDNS in the Tailscale admin console |
| Home Wi-Fi | `--access lan` | On the same network as the Mac | None. It uses the private IP address of the Mac |
| Your own domain | `--access domain --domain https://<도메인>` | Anywhere | An HTTPS reverse proxy that forwards to the app port. Only `https://` addresses are accepted (`<도메인>`: your domain) |

To change it later, run `zigmini setup --access <방식>` again (`<방식>`: method), or change it in "외부 접속" (External access) in the web screen settings. If you pick nothing, the phone cannot connect.

## Phone registration

Open http://127.0.0.1:8700 on the Mac and open "설정" (Settings). The app download QR code is in "앱 내려받기" (Download app), and the phone registration QR code is in "기기 등록" (Register device). An external access method must be picked first (see "External access").

1. On the phone, scan the app download QR code, download the APK and install it. If Android asks to allow "unknown apps" during the installation, allow it.
2. On the first screen of the app, push "QR로 등록" (Register with QR) and scan the phone registration QR code.

The first screen of the app also has the fields "게이트웨이 주소" (gateway address) and "등록 토큰 붙여 넣기" (paste the enrollment token) for a registration without the camera. You can paste into the token field the whole `zigmini://enroll?...` text that the registration QR code contains; then the address in that text is used. The token works only once and only within its time limit.

The web screen settings are the recommended way. The commands below draw the same QR codes in the terminal; some terminal fonts break them. The gateway must be running. If no external access method is picked, they tell you to run `zigmini setup --access <tailscale|lan|domain>` first.
```sh
zigmini pair --apk   # app download QR code (valid for 10 minutes)
zigmini pair         # phone registration QR code (valid for 10 minutes, single use)
```

One app can register more than one gateway. The app stores the address and the credentials of each gateway separately and receives the notifications of all gateways. When you tap a notification, the app switches to that gateway. You can see the registered devices in "등록된 기기" (Registered devices) in the web screen settings.

Choose the app notification level in web settings or the app's work status screen (tap Zig in the header). "확인함 알림만" (Inbox notifications only) is the default. "모든 답장 알림" (All reply notifications) also alerts for each completed agent reply, including replies from work sessions. Both screens change the same saved gateway setting. Other gateways keep their own values. Schedule reminders and explicit notifications are independent of this setting. Notifications remain vibration-only. This feature needs the updated gateway and app.

## App signing fingerprint

The Android app (APK) in the `zigmini` package is signed with only the certificate below. To check that an APK you received is genuine, read the SHA-256 fingerprint of the signing certificate from the APK file and compare it with the value below. For example: `certificate SHA-256 digest` in the output of `apksigner verify --print-certs zigmini.apk` from the Android SDK (it is printed in lower case without colons), or `SHA256` in the output of `keytool -printcert -jarfile zigmini.apk` from the JDK. If there is more than one certificate or the value is different, do not install the APK.

```text
F0:AB:B3:B2:DC:70:1A:45:19:85:69:7D:58:68:F5:FB:4F:AC:33:4F:D8:6A:68:DD:04:5C:53:B2:5C:94:77:8C
```

## User manual

The user manual ([English](docs/manual.md), [한국어](docs/manual.ko.md)) opens from the "매뉴얼" (Manual) button at the top of the web settings dialog, and in the app from the "매뉴얼" button on the connection screen that a short press on the header status tag opens.

## Attaching files from the gateway Mac

Type `@` in the web or registered Android input box to attach a file from the Mac that runs the gateway. Files on the browser's computer or on the phone aren't listed. There's no extra folder or device setup.

- **Formats and limits:** HTML, Markdown, TXT and PDF, up to 10 MiB per file and 4 documents per message. Each web or phone client can hold 16 unsent files and 64 MiB.
- **Snapshot:** selecting a file saves a private copy that can't change. Editing the source afterwards has no effect.
- **Access:** Send lets only the receiving conversation's agent read the file, through the narrow `zgw_attachment_read` tool.
- **PDF routes:** public API routes with PDF input get the PDF, subscription routes get page text and page images, and text-only models get page text with OCR done on the Mac.
- **Keeping and removing:** the original stays available for download. **Revoke** on a sent file (in the message, after confirming) denies future reads, but can't erase what a model already read, downloads, or anything made from the file. Cleanup is explicit and moves files to the macOS Trash. Nothing is deleted automatically.
- **Mac access denied:** that's macOS privacy protection (`host_access_denied`). Allow the location in System Settings > Privacy & Security yourself; the gateway doesn't change System Settings.
- **Older versions:** an older gateway shows that Mac file attachments aren't supported. An older app shows a sent file as `[Attached: name]` text.

Details are in "Files on this Mac" in the [user manual](docs/manual.md).

## What's new in 1.1.0-beta.1

Release 1.1.0-beta.1 (2026-11-12 KST, Android `versionCode` 33) selects engine build `5.1.51-zgw.6`. Full notes: [docs/releases/1.1.0-beta.1.md](docs/releases/1.1.0-beta.1.md).

Release 1.1.0-beta.2 (2026-11-12 KST, Android `versionCode` 34) is a hotfix that changes only the common agent rules. Notes: [docs/releases/1.1.0-beta.2.md](docs/releases/1.1.0-beta.2.md).

Release 1.1.0-beta.3 (2026-11-13 KST, Android `versionCode` 35) lets registered agents ask for the tools they need and makes the `@` Mac file picker browse folders. Notes: [docs/releases/1.1.0-beta.3.md](docs/releases/1.1.0-beta.3.md).

Release 1.1.0-beta.4 (2026-11-13 KST, Android `versionCode` 36) makes an agent's tool permission cover the whole tool, draws question cards as Markdown and removes the recovery error shown right after an update. Notes: [docs/releases/1.1.0-beta.4.md](docs/releases/1.1.0-beta.4.md).

Release 1.1.0-beta.5 (2026-11-14 KST, Android `versionCode` 37) makes work reconcile read the session record of a long-stalled work and close it or ask main (bug 335). Notes: [docs/releases/1.1.0-beta.5.md](docs/releases/1.1.0-beta.5.md).

Release 1.1.0-beta.6 (2026-11-20 KST, Android `versionCode` 38) adds the agent model picker, the git security guard before commit and push, word-for-word request originals in compaction (engine `5.1.51-zgw.8`), merge turns for works, smaller main work tool results and the Korean IME fix in the slash menu. Notes: [docs/releases/1.1.0-beta.6.md](docs/releases/1.1.0-beta.6.md).

Release 1.1.1-beta (2026-11-20 KST, Android `versionCode` 39) fixes the update rollback of 1.1.0-beta.6 (bugs 392 and 346), so it is the first update that brings the 1.1.0-beta.6 changes to a Mac that stayed on 1.1.0-beta.5. Releases now pass an install and update check before npm publish (improvement 393). Notes: [docs/releases/1.1.1-beta.md](docs/releases/1.1.1-beta.md).

Release 1.1.2-beta (2026-11-20 KST, Android `versionCode` 40) is a hotfix: the git security guard no longer checks commits and pushes in the engine's own memory store, so agent memory records again (improvement 398). Notes: [docs/releases/1.1.2-beta.md](docs/releases/1.1.2-beta.md).

Release 1.1.3-beta (2026-11-21 KST, Android `versionCode` 41) is a hotfix for the git security guard and merge turns: a guard card goes only to the session whose git caused it (bug 399), a work session's guard card closes when answered (bug 401), and merge turns and `zigmini merge-check` compare with `origin/<target>` (bug 402). Notes: [docs/releases/1.1.3-beta.md](docs/releases/1.1.3-beta.md).

Release 1.2.0-beta (2026-11-21 KST, Android `versionCode` 42) moves the engine to OMO 5.1.79 (`5.1.79-zgw`), which adds GPT-6.2 Sol and GPT-6.2 Astra for ChatGPT subscriptions (improvement 413). At the first start, Claude subscription accounts from the old sign-in must sign in again through the Claude Code CLI, and the shared thread store moves to schema 14 for good. Notes: [docs/releases/1.2.0-beta.md](docs/releases/1.2.0-beta.md).

Release 1.2.1-beta (2026-11-25 KST, Android `versionCode` 43) is a bug fix release with engine `5.1.79-zgw.3`. An answered Init-deep card no longer blocks a work, and init-deep runs once per repository (bugs 426-430). `/usage` shows Claude usage again (bug 433). Main keeps its thinking level on a fallback model (bug 432), and an unanswered git guard card closes by itself (bug 419). Notes: [docs/releases/1.2.1-beta.md](docs/releases/1.2.1-beta.md).

Release 1.3.0-beta (2026-11-26 KST, Android `versionCode` 44) adds scheduled bug fixes (improvement 443), a question card that takes either a choice or a typed answer, and an eight-step first-run tour with a nickname step. The gateway no longer stops answering for seconds when many works are busy (bug 445), and work notices stay out of main's chat (bug 442). Engine `5.1.79-zgw.3` is unchanged. Notes: [docs/releases/1.3.0-beta.md](docs/releases/1.3.0-beta.md).

Release 1.4.0-beta (2026-11-27 KST, Android `versionCode` 45) shows the model each work runs on in the web and app work cards, with a model history in the card detail (improvement 349). A dialog raised while the gateway had no link now reaches the inbox after it reconnects (bug 453), answers show the stats line again (bug 457), and a second quick Stop and Resume no longer leaves a sub-task stopped (bug 459). The engine moves to `5.1.79-zgw.6`. Notes: [docs/releases/1.4.0-beta.md](docs/releases/1.4.0-beta.md).

Release 1.4.1-beta (2026-11-28 KST, Android `versionCode` 46) is a hotfix that removes scheduled bug fixes (improvement 443, bug 476). It was one install's work instruction, not a package feature, but it shipped on by default in every install. The "Scheduled bug fixes" switch is gone, and stored settings do nothing. The private-data check of Git history works past 1 GiB again (bug 468). Engine `5.1.79-zgw.6` is unchanged. Notes: [docs/releases/1.4.1-beta.md](docs/releases/1.4.1-beta.md).

- **Files on this Mac:** attach files from the gateway Mac to a conversation (improvement 293).
- **Tool permissions:** registered agents start with no tool access; the owner allows it in the inbox (improvement 294).
- **Agent collaboration:** main and agents can ask permitted agents for work and receive result files.
- **Agents and cleanup:** knowledge file areas, drafts, a first-use tour and a new Settings > Cleanup.

## What's new in 1.0.0-beta.3

Release 1.0.0-beta.3 (2026-11-04 KST, Android `versionCode` 32) selects engine build `5.1.51-zgw.4`. Full notes: [docs/releases/1.0.0-beta.3.md](docs/releases/1.0.0-beta.3.md).

- **Models:** GPT-6.1 Terra is in the ChatGPT subscription model list.
- **Usage:** when a provider's usage API answers HTTP 429, `/usage` keeps the last known percent and reset time and says "Limit reached (HTTP 429)".
- **Agent name:** the default agent name no longer changes with the screen language (bug 271).

## What's new in 1.0.0-beta.2

Release 1.0.0-beta.2 (2026-11-03 KST, Android `versionCode` 31) is a hotfix. The engine is unchanged (`5.1.51-zgw.3`). Full notes: [docs/releases/1.0.0-beta.2.md](docs/releases/1.0.0-beta.2.md).

- **Security check:** `zigmini scan` now works when you have not added any baseline terms (bug 268).
- **Agent rules:** common rules have fixed ids; an item in `~/.zigmini/rules.md` can replace one with `<!--replaces:<id>-->`. Check your file with `zigmini rules check`.

## What's new in 1.0.0-beta.1

Release 1.0.0-beta.1 (2026-11-02 KST, Android `versionCode` 30) is the first candidate for 1.0.0. It selects engine `5.1.51-zgw` revision 3 (OMO 5.1.51, immutable build `5.1.51-zgw.3`, senpi 2026.10.27-1, thread schema 10). Full notes: [docs/releases/1.0.0-beta.1.md](docs/releases/1.0.0-beta.1.md).

- **Agents:** make your own specialist chats on the web, each with its own session, model and knowledge folder. Drafts are saved on the gateway while you create one. Upload several files at once (they apply without a new session), download what the agent writes to `outputs/`, and restore deleted files for 30 days. A first-use tour shows the main parts of the app.
- **Security baseline:** one baseline in Settings > Security check, and `zigmini scan` for any repository.
- **Settings:** switches for checks and one UI language (English or Korean).
- **Chat:** `/compact`, and every session knows your profile nickname.
- **Engine 5.1.51:** large summaries no longer fail on the 1M-context credit refusal.
- **App:** new APK for switches, Install buttons and the memo layout.

## What's new in 0.9.0-beta.3

Release 0.9.0-beta.3 (2026-10-29 KST, Android `versionCode` 29) fixes failed compactions that could leave main stuck. It selects engine `5.1.48-zgw` revision 3 (OMO 5.1.48, immutable build `5.1.48-zgw.3`, senpi 2026.10.25-2, thread schema 10). Full notes: [docs/releases/0.9.0-beta.3.md](docs/releases/0.9.0-beta.3.md).

- **Main no longer locks up after a failed compaction:** a message the engine refuses closes with a notice instead of keeping the turn open, "새 세션" works over such a leftover turn, and two failed compactions in a row open a fresh session.
- **No repeated summary against a blocked provider:** after a usage limit or a refused account pool, the engine waits for the retry time; a model switch no longer waits for that summary.
- **Automatic compaction off is respected,** and summaries use the normal multi-account rotation.
- **Clearer diagnosis:** each failed compaction writes one `compaction_failed` line to `gateway.log` with the provider's own error, sensitive values removed.
- **App:** no behavior change; `versionCode` 29 only marks this release.

## What's new in 0.9.0-beta.2

Release 0.9.0-beta.2 (2026-10-29 KST, Android `versionCode` 28) is a hotfix for updating from 0.8.0-beta.7. It selects engine `5.1.48-zgw` (OMO 5.1.48, patch revision 2, senpi 2026.10.25-2, thread schema 10). Full notes: [docs/releases/0.9.0-beta.2.md](docs/releases/0.9.0-beta.2.md).

- **Update from 0.8.0-beta.7 works again:** 0.9.0-beta.1 could not start against a thread store that had already moved to schema 10. This release reads schema 10 and keeps sessions, registrations, settings and history.
- **Clear refusal instead of a timeout:** an update whose engine can't read the shared thread store is refused before anything is installed, with an error in the web settings, even with force.
- **Steadier engine connection:** the gateway no longer uses Bun's WebSocket client for the engine bridge, which could drop the connection in long sessions.
- **App:** no behavior change; `versionCode` 28 only marks this release.

## What's new in 0.9.0-beta.1

Release 0.9.0-beta.1 (2026-10-28 KST, Android `versionCode` 27) selects engine `5.1.44-zgw` (OMO 5.1.44, senpi 2026.10.21-3, thread schema 7). Full notes: [docs/releases/0.9.0-beta.1.md](docs/releases/0.9.0-beta.1.md).

- **Diagrams in chat:** the web and the Android app draw `zigmini-diagram` blocks in answers.
- **Security inbox and exact-value consent:** held security-check items appear in the web and app inbox. When you send one, the gateway remembers the exact displayed values for that installation. You can review and remove them in the settings.
- **Notification settings:** choose "확인함 알림만" (Inbox notifications only) or "모든 답장 알림" (All reply notifications) in the web settings or the app settings screen. Saving "All reply notifications" no longer fails with HTTP 500.
- **UI fixes:** the web scroll buttons no longer cover messages, and the Android header keeps room for the model picker.

Publishing a release doesn't change your Mac or phone. The Mac keeps its installed gateway and engine until you run "업데이트" (Update) or `zigmini update`, and the phone keeps its app until you install the new APK.

Still open: bug 80 (Android reference swipe, only requirements recorded), bug 184 (Android voice button clipping, unconfirmed), bug 205 (only the Git-object scope changed; the 14922 historical findings stay recorded and the GitHub support request stays deferred) and bug 212 (the mutation-record writer is not fixed). Diagnostic reports and the receiver server aren't part of this release.

## Completed-answer statistics

The web chat and updated Android app show available engine measurements below a
completed answer: TPS (tokens per second), model processing time and cache hit
percentage. These describe the response turn, including model calls around
tools. Model processing time excludes tool execution and is not total waiting
time. Missing measurements are omitted; TPS is omitted when the combined
measured generation time is shorter than 500 ms. Statistics are separate from answer
text, copies and notifications. They require the accompanying engine patch;
older engines and gateway-published work reports do not get estimated values.

## Voice

In a new installation, voice is off. To use speech recognition and speech synthesis, push the "음성 설치" (Install voice) button at the top of the web screen on the Mac. The button shows the download size. The gateway downloads uv, a Python environment and the voice models (about 8 GB) to `~/.zigmini/voice`. The chat shows the progress. If it fails, the same button starts again from the failed step. When the installation is done, push "음성 꺼짐" (Voice off) to turn voice on. You install voice and turn it on and off only in the web screen on the Mac. The app shows only the voice state. At the top of the web screen you can also turn on the wake word ("호출어"), double-clap detection ("박수 감지") and spoken answers ("음성 답변").

## Security check

Before the gateway hands a message to the engine, it checks the message for values that would help someone reach or attack your Mac, servers or accounts: private keys, tokens and API keys, passwords, cookies and authorization values, home folder paths, internal IP addresses and host names, email addresses, phone numbers and device ids. The check covers every way user text reaches the engine: the web chat, the app, voice input, referenced messages and free-text answers in the inbox. It runs in gateway memory, with no network or disk access, in well under a millisecond for an ordinary message.

When it finds something, the gateway holds the message and does not send it. The gateway itself (not the engine) shows a "보안검사 결과" (security check result) card on the web and in the app. The card lists each value with its kind and its line and column in the message, and asks whether these values may be exposed. "보내기" (send) sends the original message to the engine unchanged. "보내지 않기" (don't send) drops it, and the web puts the text back into the input box so you can fix it. The values never reach the engine, its session files, the conversation history or the logs. Held messages live only in gateway memory: a gateway restart drops them without sending them, and the web card then says so.

The check is on by default. Turn it off or on with the "Message check before the engine" switch in the web or app settings. The setting is stored in `~/.zigmini/data/security-check` and survives a restart. With the check off, messages go to the engine without a check. The list of kinds that the check finds is in [docs/security-check.md](docs/security-check.md). Each setting shows a short summary; the info icon shows the full description (a tooltip on the web, a dialog in the app). Settings text follows the screen language picked under "Language" in settings (English by default).

Two more switches sit in the web settings (improvement 250). In the security check group, "Output check" (on by default) controls the check of work output: `zigmini scan` finds secret-like values and the values in the security baseline so they do not leak to GitHub or other outside places, and new main, work and agent sessions get the rule to run it before a merge. While on, the git security guard (improvement 389) also checks every `git commit` and `git push` that a gateway main or work session runs, before it runs (see the manual, "Git security guard"). The engine's own memory store is left out of that check (improvement 398). Off lets those git commands pass without a check, makes `zigmini scan` stop without scanning (exit code 4) and removes that rule from new sessions. The check of messages to the engine has its own switch. A "pass the security check before a dev merge" duty is an operator rule, not a gateway feature: this repository's `test:all` security checks run regardless of this switch. The "Formal verification" group (TLA+) is hidden in the web and app settings for now (bug 377). No TLA+ model exists yet, and nothing runs `bun run formal:check` on its own, so the switch promised checks that didn't happen. The gateway API, the installer, your saved choices and any tools already in `~/.zigmini/formal-tools` stay as they are. The group comes back with the concurrency test work (improvement 375).

The "Main conversation" group has the "Automatic continuation (goal)" switch (on by default). On keeps today's behavior: main may set a goal with `create_goal`, and the engine then continues main turns without your input, up to its own limit. Off makes main's `create_goal` and `update_goal` calls fail with `main_goal_disabled`, from the next call in open sessions too; long work goes to works as the main rules already say. Works keep their goals either way.

The same rules also check repositories. The gateway keeps one security baseline: terms you add under "보안 기준" (security baseline) in the web settings, plus this Mac's home path and account name, which it adds by itself. It exports the baseline to `~/.zigmini/secrets/security-baseline.json`. Run `zigmini scan` in a Git repository (or `zigmini scan <repo>`) to check its tracked files and the Git objects of the work branch and `dev`. Exit codes: 0 no findings, 1 findings, 2 input or run error, 3 baseline missing, empty or out of date. A remembered value passes the repository scan only when "저장소 검사에도 허용" (also allow in repository scan) is on for it. To move an old plain-text list into the baseline, run `zigmini security import-baseline` while the gateway runs. Details: [docs/security-check.md](docs/security-check.md#보안-기준과-zigmini-scan).

## Update

When a new version is available, a new-version line appears at the top of the web screen, and a version notice appears in the app. To update, use the "업데이트" (Update) button in the web screen settings ("지금 확인" (Check now) checks for a new version), the "업데이트" (Update) button of the version notice in the app, or the commands below.
```sh
zigmini update            # update to latest
zigmini update <버전>     # update to the given version (<버전>: version)
```

The update backs up the DB, installs the new version, restarts and then checks the state. If the check fails, it goes back to the previous version automatically. If the update changes the permission notice, agree to the new notice on the Mac first. An update from the app cannot accept a new notice.

The update does not start while a question waits for your answer in the inbox (main and works). Answer or delete the questions in the inbox first. `--force` does not override this.

When a new app version is available, the app shows "새 앱 버전" (new app version) with a "내려받기" (Download) button. The button downloads the APK from the gateway. Android asks for the permission to install unknown apps.

If the new version supports a zero-downtime switch (versions after 0.8.0-beta.1), the update does not cut the turns in progress.

1. A new bridge and engine (a new runtime generation) start first on other ports and must pass a check. If the check fails, the update keeps the running ones and rolls back only the installation.
2. Only the gateway restarts. The web and the phone connect again after a few seconds.
3. New sessions open in the new generation. Each session of the previous generation moves to the new generation when its turn ends.
4. The previous generation ends when all its sessions have moved. It waits up to 6 hours if there is enough memory, otherwise up to 1 hour. Turns that are not done by then are cut. When the switch is complete, a one-line notice appears in the main chat.
5. While the previous generation is being cleaned up, the gateway does not accept the next update.

An update to a version that does not support the zero-downtime switch (including the update to 0.8.0-beta.1) restarts the bridge and the gateway together, as before. In that case the update does not start while a turn is in progress. If it is acceptable to cut the turn, add `--force`.

## Commands

| Command | What it does |
|---|---|
| `zigmini setup` | Installs. `--engine-only` installs only the engine, `--access <방식>` changes only the external access (`<방식>`: method) |
| `zigmini start` | Registers the gateway and the bridge with launchd and starts them |
| `zigmini stop` | Stops the gateway and the bridge |
| `zigmini stop --uninstall` | Stops them and removes all launchd plists of this package |
| `zigmini restart [gateway\|bridge]` | Restarts |
| `zigmini status` | Shows the launchd state, the health and the permission consent state |
| `zigmini doctor [--json] [--fix]` | Checks the whole state |
| `zigmini pair [--apk]` | Draws the phone registration QR code or the app download QR code |
| `zigmini consent` | Shows the permission notice and records the consent |
| `zigmini update [버전] [--force]` | Updates (`버전`: version) |
| `zigmini rotate-main [--restart] [--wait <초>] [--foreground]` | Moves the main conversation to a fresh engine session, like "새 세션" (New session) in the web. Runs detached and logs to `~/.zigmini/logs/rotate-main.log`. `--restart` stops and starts the gateway first (`<초>`: seconds) |
| `zigmini migrate` | Copies an old Docker installation (`~/.zigmini-gateway`) to the new layout. The old folder is not changed |
| `zigmini migrate-run` | Waits until idle, stops the old runtime, backs up, runs migrate and setup, then checks. If this fails, it goes back to the old runtime |
| `zigmini scan [<repo>] [--scope all\|tracked\|git] [--progress] [--json] [--out <file>]` | Checks a repository against the security baseline (exit 0 clean, 1 findings, 2 error, 3 baseline unusable). `--progress` writes each phase and file or object count to stderr, so you can tell a long check of a large repository from a stuck one |
| `zigmini merge-check --tested <commit> [--branch HEAD] [--target origin/dev] [--repo <dir>]` | Tells whether the tree to merge differs from the tested commit (exit 0 no new test run needed, 1 code changed, 2 error, 3 conflict) |
| `zigmini security import-baseline [--from <file>] [--dry-run]` | Adds the values of a plain-text list to the security baseline through the running gateway. Prints counts only |
| `zigmini --version` | Prints the installed version |
| `zigmini --help` | Prints the help |

When you send `/usage` in the chat, the gateway replies at once with one line per signed-in model account of the agent folder's `auth.json`, and it asks each provider's usage API itself. A Claude account signed in through the Claude CLI (engine 5.1.79 and later) has no token in `auth.json`, so the gateway reads the token the Claude CLI keeps for that account: the macOS Keychain item of the account's config folder, or its `.credentials.json` on other systems. The gateway only reads the token and never refreshes it; an expired token shows "Token expired". If a provider answers HTTP 429, the line keeps the last usage the gateway saw for that account, with "Limit reached (HTTP 429)" beside it; only when there is no earlier value does it say the lookup failed.
Send `/compact` in a gateway chat to summarize the conversation right away. Text after it, like `/compact focus on decisions`, becomes extra instructions for the summary. It's refused with a short notice, and not queued, while an answer, another summary, a model retry or a session replacement is running, or while the engine is disconnected.

## Agent rules

The bridge appends two rule files after the instructions of each agent session.

- `assets/agent/gateway-rules.md` in the package: rules common to all installations. An update changes it.
- `~/.zigmini/rules.md`: rules only for this installation (for example the form of address, the language, accounts). You edit it yourself. When the two files conflict, this file wins.

Replacing a common rule item: each item in the common rules file has a fixed id in a comment (for example `<!--id:f2468e-->`). The id is set once when the item is made and stays the same when its text changes. The item numbers are only a reading order, not a priority. To replace a whole common item, put `<!--replaces:<id>-->` inside an item of `rules.md`. The gateway then leaves out that common item and uses your item. An item without `replaces` is a new rule and goes after the common rules, as before; `rules.md` still wins on a conflict. If an id no longer exists in the common rules (for example after an update), the item is added as a new rule and `zigmini doctor` shows a warning.

- `zigmini rules`: lists the common items with number, id and first line.
- `zigmini rules check`: shows each `rules.md` item as "replaces common N", "new rule" or "unknown id" (exit code 1 when an unknown id exists).

Sessions that open after a change use the new content. To apply it at once, run `zigmini restart bridge` while nothing is running.

The bridge also tells every session your profile nickname at each turn, so you don't need a rule for it. Main, work and agent sessions get it. Main also gets the default agent name, and each agent gets the name you gave it when you created or edited it. A changed nickname or name applies from the next turn. While the nickname is the default ("Me" or "나"), sessions are told that no nickname is set.

## Troubleshooting

1. Look at the state.
   ```sh
   zigmini status
   ```
2. Check everything. The output shows the problems and what to do.
   ```sh
   zigmini doctor
   ```
3. If an agent has stopped, start it again. `--fix` starts again only the launchd agents that have a problem.
   ```sh
   zigmini doctor --fix
   ```
4. If this does not help, look at the log folder `~/.zigmini/logs`.

- If the gateway does not start and reports that there is no permission consent, run `zigmini consent`.

### Known installation problems

Use these workarounds.

- **The wizard shows only "no health response" in "Waiting for the gateway".** The gateway does not answer on the web port. The cause is not found yet. The wizard now shows the launchd state and the last log lines while it waits, and stops after 600 seconds. Run `zigmini status` and `zigmini doctor`, and read `~/.zigmini/logs/gateway.log` and `~/.zigmini/logs/bridge.log`. If the engine is missing or broken, install only the engine again with `zigmini setup --engine-only --accept-license`, then run `zigmini doctor --fix`.
- **The phone cannot connect, or the QR codes are not available.** You did not pick an external access method, so the app port is off. Pick a method, then scan the QR codes in the web screen settings:
  ```sh
  zigmini setup --access lan   # or tailscale, or domain --domain https://<도메인>
  ```
- **After the installation the agent does not answer.** The model account is not logged in (for example you typed `s` at the login step). Do install steps 15 to 18 (`bun add -g omo-ai@5.1.51`, `omo`, `/login`). Then run `zigmini setup` again. It shows "Model accounts: logged in" and keeps the steps that are already done. If you use `--agent-dir`, start `omo` with `OMO_CODING_AGENT_DIR=<경로> omo` so that it logs in to that folder.
- Old DB backups, unused engine versions, files left by updates, merged worktrees and old gateway Docker images appear in "Cleanup" in the web screen settings. Only the items you select are removed, and files go to the macOS Trash. The worktree of a work that merged and finished is removed on its own with `git worktree remove` when it has no changes, no new or evidence files and no process inside; its branch stays. See [Housekeeping](docs/operator.md#housekeeping).

## Uninstall

1. Stop the gateway and the bridge and remove the launchd registration.
   ```sh
   zigmini stop --uninstall
   ```
2. Remove the package.
   ```sh
   bun remove -g zigmini
   ```
3. Remove the data. This deletes all conversation history, settings, engines and voice models.
   ```sh
   rm -rf ~/.zigmini
   ```

Do not delete the shared agent folder `~/.omo/agent`, because other OMO installations also use it.

## License

This software is distributed under the [Sustainable Use License 1.0](LICENSE.md). You can use it for personal or non-commercial purposes and for internal business purposes of a company. You cannot sell it or offer it as a paid service. For the exact terms, see `LICENSE.md`.

The licenses of the engine omo-ai that the installation downloads and of the libraries included with it are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This software uses a patched omo-ai. The patched copy is a modified version.
