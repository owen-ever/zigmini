English | [한국어](setup.ko.md)

# zigmini setup guide

This guide shows how to put zigmini, a gateway for AI agents, on a Mac. You don't have to be a developer. You paste one line, and everything else happens in your browser. For a Windows PC, see the [Windows setup guide](setup-windows.md). For an overview, see the [README](../README.md).

## Contents

1. [Requirements](#requirements) and [Permission notice](#permission-notice): read them before you start.
2. [Install](#install): what you see and what you press, in order.
3. [Text for your AI](#text-for-your-ai) and [Rules for the AI](#rules-for-the-ai): if you want an AI to help you.
4. [Everyday use](#everyday-use).
5. [External access](#external-access), [Phone registration](#phone-registration) and [App signing fingerprint](#app-signing-fingerprint): connect the Android app.
6. [Completed-answer statistics](#completed-answer-statistics), [Voice](#voice) and [Security check](#security-check): features and settings after the installation.
7. [Update](#update), [Troubleshooting](#troubleshooting) and [Uninstall](#uninstall).
8. For people who know a terminal: [Commands](#commands), [Agent rules](#agent-rules), [Install with commands](#install-with-commands) and [Install without the browser](#install-without-the-browser).

## Requirements

- A Mac with an Apple chip (M1 or newer) and macOS 13 or newer. Macs with an Intel processor and Linux don't work.
- 3 GB of free disk space.
- A Claude or ChatGPT subscription, or an API key of an AI company.
- If you want to use your phone, too: an Android phone. To use it away from home, you also need Tailscale, or your own domain with an HTTPS reverse proxy.

You don't need an administrator. We haven't checked this installation yet on the Mac of a person who never had developer tools on it.

## Permission notice

The agent can do everything on this Mac that your own account can do. It can read, change and delete all your files, including the desktop, documents and pictures. It doesn't ask you each time, and nothing keeps it inside a closed-off area. A request from a phone that you registered runs the same way. (The technical name of this setting is `full-access`.)

The setup page shows the full notice. The engine is installed and the agent starts only after you type `동의` ("I agree") there yourself. If you type anything else or press **Do not agree**, you haven't agreed. This step can't be skipped. Pasting the line or opening the page agrees to nothing. If the notice changes later, nothing starts until you agree again: paste the line from [Install](#install) into Terminal again, and the setup page shows you the new notice.

Registered agents (the role conversations you create on the web) are the exception. They start with no tool access and use a tool only after you allow it in the inbox. A permission lasts until you revoke it in the agent editor's **Tool permissions** section. Posting, sending, buying or deleting asks again for each action. Their code and shell commands run confined, and they read an Aside tab only after you pick it. This needs the engine that the package installs; an engine without this support is refused before activation. See Tool permissions in the [user manual](manual.md#tool-permissions).

## Install

1. Open Terminal: press Command and Space together, type `Terminal` and press Return.

2. Bring the line into Terminal:
   1. Copy this line and paste it into the Terminal window:
      ```sh
      curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash
      ```
   2. Your Mac may now show a window that says "Possible malware, Paste blocked". It can come on macOS 26.4 and later if you don't use Terminal often. It doesn't come on every Mac. If you don't see it, go on with the next step.

      Your Mac is fine. macOS shows this window to protect people from pasting a line that a stranger gave them. Press **Paste Anyway** only because you copied this line yourself, from this guide on github.com/owen-ever/zigmini. If you got the line anywhere else, press **Don't Paste**.

      ![A small window in front of Terminal says that the paste was blocked. Paste Anyway is marked as the button to press, only for the line from this guide.](images/setup-mac-paste.en.svg)

      We haven't seen this window ourselves. The picture follows Apple's description, and words in brackets only give the meaning, so the words can differ: [If your Mac blocks a Terminal command paste or script](https://support.apple.com/127377). If your window has no **Paste Anyway** button, macOS has found malware that it knows. Then don't paste the line, and tell us in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).
   3. Press Return.

      ![The Terminal window with the line pasted. Return is marked as the key to press.](images/setup-mac-terminal.en.svg)

   After a minute or two your browser opens. Then you can close the Terminal window.

3. Go on in the browser:
   1. **Language**: press **English** or **한국어**.
   2. **Permission**: read the notice. If you agree, type `동의` and press **Agree**. Without a Korean keyboard, copy the word from this guide and paste it.
   3. **License**: read the summary and press **Accept**.

   Now the installation runs by itself and then starts the program. This takes a few minutes, and you don't have to press anything. It goes on even if you close the window or the tab.

4. The page **Set up zigmini** opens:
   1. **Model accounts**: sign in to Claude or ChatGPT. Other companies and API keys are under **Other providers**.
   2. The phone: press **Skip for now** if you want to do it later. The steps are under [Phone registration](#phone-registration).
   3. **Done**: press **Start chatting**.

**If anything stops, paste the same line into Terminal again.** It goes on where it stopped. If the page shows **Try again**, press that first.

If you press **Do not agree**, nothing starts, and Zigmini does nothing on this Mac. The files that were downloaded before that page stay until you [uninstall](#uninstall) them.

What the installation puts on your Mac:

- The program itself and Bun, which runs it. A Bun you already have stays if it's new enough.
- Git, a helper program, in zigmini's own folder. This happens only if the Mac has none that works.
- **Zigmini** on the desktop. It opens the web page.
- The start at sign-in, so that you don't have to start anything yourself.

## Text for your AI

Any AI can help you, also a chat AI that can't do anything on your Mac. Copy this text and paste it there:

```text
Help me install zigmini, an AI agent gateway, on this Mac. I'm not a developer.
Follow the part "Rules for the AI" in this guide: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
If you can run commands on this Mac, run the installation command from that part yourself.
If you can't, tell me how to open Terminal. Before I paste, tell me about the window in which macOS may block the paste. Then give me this line:
curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash
The permission, the license and the sign-ins on the setup page are mine. Don't do them for me.
```

## Rules for the AI

This part is for the AI that helps. The person reads the parts above.

- **If you can run commands on this Mac,** run the line from step 2 of [Install](#install).
  - Exit code `0`: the setup page is open in the person's browser. Tell the person to go on there with step 3 of [Install](#install).
  - Exit code `2`: this Mac isn't supported. Show the text to the person and stop.
  - Exit code `1`: the text says why. Solve that, then run the same line again. It goes on where it stopped.
- **If you can't run commands,** give the person steps 1 and 2 of [Install](#install), one at a time, and wait for the answer each time. Before the person pastes the line, tell them about the window "Possible malware, Paste blocked": why it can come, that they press **Paste Anyway** only for this exact line from this guide, and that they stop if that button is missing. Never suggest turning a protection of the Mac off.
- Opening the page agrees to nothing. Never type the consent, accept the license or sign in, and don't operate the setup page. Those are the person's own decisions.
- To check the result, run `zigmini status` in a new Terminal window. If the command isn't found, use `~/.bun/bin/zigmini`.

## Everyday use

Open **Zigmini** on the desktop. The web page opens in your browser. Its address is http://127.0.0.1:8700, and it works only on this Mac.

Zigmini starts by itself when you sign in to the Mac. If the page doesn't open, paste the line from [Install](#install) into Terminal again. It starts everything and opens the page.

The [user manual](manual.md) describes every screen.

## External access

The web screen opens only inside the Mac (`127.0.0.1`). The phone app connects to a separate port. With Tailscale or your own domain this is the app port (default 8701). With home Wi-Fi it is the encrypted port (default 8702), and the app port stays closed. Pick one of three ways to reach the Mac. The phone registration QR code contains the address you pick.

| Method | Where the phone works | Preparation |
|---|---|---|
| Tailscale | Anywhere | Install Tailscale on the Mac and the phone and log in with the same account. Turn on MagicDNS in the Tailscale admin console |
| Home Wi-Fi | On the same network as the Mac | None. It uses the private IP address of the Mac |
| Your own domain | Anywhere | An HTTPS reverse proxy that forwards to the app port. Only `https://` addresses are accepted |

Choose the method on the web page: open **Settings**, find **External access**, pick one and press **Change**. You can change it there later, too. If you change to home Wi-Fi, phones that you registered with Tailscale or your own domain can't connect until you register them again. If you pick nothing, the phone cannot connect.

## Phone registration

1. Choose how the phone connects, under [External access](#external-access) above.
2. Install the app and connect it: [The app on your Android phone](phone-app.md). That guide shows every window, from the first QR code to the number you compare on the phone and the Mac.

One app can register more than one gateway. The app stores the address and the credentials of each gateway separately and receives the notifications of all gateways. When you tap a notification, the app switches to that gateway. You can see the registered devices in "Registered devices" in the web screen settings.

Choose the app notification level in web settings or the app's work status screen (tap Zig in the header). "Inbox notifications only" is the default. "All reply notifications" also alerts for each completed agent reply, including replies from work sessions. Both screens change the same saved gateway setting. Other gateways keep their own values. Scheduled run notices and explicit notifications (`/api/notify`) are independent of this setting. Notifications remain vibration-only. This feature needs the updated gateway and app.

## App signing fingerprint

The Android app (APK) in the `zigmini` package is signed with only the certificate below. To check that an APK you received is genuine, read the SHA-256 fingerprint of the signing certificate from the APK file and compare it with the value below. For example: `certificate SHA-256 digest` in the output of `apksigner verify --print-certs zigmini.apk` from the Android SDK (it is printed in lower case without colons), or `SHA256` in the output of `keytool -printcert -jarfile zigmini.apk` from the JDK. If there is more than one certificate or the value is different, do not install the APK.

```text
F0:AB:B3:B2:DC:70:1A:45:19:85:69:7D:58:68:F5:FB:4F:AC:33:4F:D8:6A:68:DD:04:5C:53:B2:5C:94:77:8C
```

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

In a new installation, voice is off. To use speech recognition and speech synthesis, push the "Install voice" button at the top of the web screen on the Mac. The button shows the download size. The gateway downloads uv, a Python environment and the voice models (Whisper large-v3-turbo and Qwen3-TTS, run with MLX, about 8 GB) to `~/.zigmini/voice`. The chat shows the progress. If it fails, the same button starts again from the failed step. When the installation is done, push "Voice off" to turn voice on. You install voice and turn it on and off only in the web screen on the Mac. The app shows only the voice state. At the top of the web screen you can also turn on the wake word, clap detection (clap twice) and spoken replies.

## Security check

Before the gateway hands a message to the engine, it checks the message for values that would help someone reach or attack your Mac, servers or accounts: private keys, tokens and API keys, passwords, cookies and authorization values, home folder paths, internal IP addresses and host names, email addresses, phone numbers and device ids. The check covers every way user text reaches the engine: the web chat, the app, voice input, referenced messages and free-text answers in the inbox. It runs in gateway memory, with no network or disk access, in well under a millisecond for an ordinary message.

When it finds something, the gateway holds the message and does not send it. The gateway itself (not the engine) shows a "Security check result" card on the web and in the app. The card lists each value with its kind and its line and column in the message, and asks whether these values may be exposed. If you send, the gateway passes the original message to the engine unchanged. If you don't send, it drops the message, and the web puts the text back into the input box so you can fix it. The values never reach the engine, its session files, the conversation history or the logs. Held messages live only in gateway memory: a gateway restart drops them without sending them, and the web card then says so.

The check is on by default. Turn it off or on with the "Message check before the engine" switch in the web or app settings. The setting is stored in `~/.zigmini/data/security-check` and survives a restart. With the check off, messages go to the engine without a check. The list of kinds that the check finds is in [docs/security-check.md](security-check.md). Each setting shows a short summary; the info icon shows the full description (a tooltip on the web, a dialog in the app). Settings text follows the screen language picked under "Language" in settings (English by default).

Two more switches sit in the web settings. In the security check group, "Output check" (on by default) controls the check of work output: `zigmini scan` finds secret-like values and the values in the security baseline so they do not leak to GitHub or other outside places, and new main, work and agent sessions get the rule to run it before a merge. While on, the git security guard also checks every `git commit` and `git push` that a gateway main or work session runs, before it runs (see the manual, "Git security guard"). The engine's own memory store is left out of that check. Off lets those git commands pass without a check, makes `zigmini scan` stop without scanning (exit code 4) and removes that rule from new sessions. The check of messages to the engine has its own switch.

The "Main conversation" group has the "Automatic continuation (goal)" switch (on by default). On keeps today's behavior: main may set a goal with `create_goal`, and the engine then continues main turns without your input, up to its own limit. When off, main sets no new goal, and a goal that is still open no longer wakes main; long work goes to works. This applies to open sessions too: `create_goal` fails with `main_goal_disabled` from the next call, and main can still end an open goal with `update_goal`. Works keep their goals either way.

For developers: the same rules also check repositories. The gateway keeps one security baseline: terms you add under "Security baseline" in the web settings, plus this Mac's home path and account name, which it adds by itself. It exports the baseline to `~/.zigmini/secrets/security-baseline.json`. Run `zigmini scan` in a Git repository (or `zigmini scan <repo>`) to check its tracked files and the Git objects of the work branch and `dev`. Exit codes: 0 no findings, 1 findings, 2 input or run error, 3 baseline missing, empty or out of date, 4 output check turned off. A remembered value passes the repository scan only when "Also allowed in repository checks" is on for it. To move an old plain-text list into the baseline, run `zigmini security import-baseline` while the gateway runs. Details: [docs/security-check.md](security-check.md#보안-기준과-zigmini-scan).

## Update

When a new version is available, a new-version line appears at the top of the web screen, and a version notice appears in the app. To update, use the "Update" button in the web screen settings ("Check now" checks for a new version) or the "Update" button of the version notice in the app. (In a terminal, `zigmini update` does the same.)

The update backs up the DB, installs the new version, restarts and then checks the state. If the check fails, it goes back to the previous version automatically. If the update changes the permission notice or the engine license, the web settings and `zigmini update` show the new text and ask you to agree before anything is installed. If you don't agree, the version you have now keeps running. The app can't take this consent, so do such an update on the Mac.

The update does not start while a question waits for your answer in the inbox (main and works). Answer or delete the questions in the inbox first. `--force` does not override this.

When a new app version is available, the app shows "New app version" with a "Download" button. The button downloads the APK from the gateway. Android asks for the permission to install unknown apps.

If the new version supports a zero-downtime switch, you can update while work is running. Running work doesn't have to finish first: it moves to the new version and goes on by itself from where it was.

1. A new bridge and engine (a new runtime generation) start first on other ports and must pass a check. If the check fails, the update keeps the running ones and rolls back only the installation.
2. Only the gateway restarts. The web and the phone connect again after a few seconds.
3. The main conversation moves to the new generation first, and the update checks that it works there. If the check fails, the previous version comes back. Running work then simply goes on with the old engine, and the conversations of that time stay.
4. Works move next. Each one moves as soon as its current step ends (one model answer or one tool call). Shell commands it left running in the background aren't cut. The work gets their result in the new generation.
5. The previous generation usually ends within seconds or a few minutes, and after 15 minutes at the latest. A step that takes more than 10 minutes is cut, and so is an eval cell that still runs 2 minutes after the turn. The work is told what was cut and goes on. A tool permission card without an answer closes, and the work asks again in a new card. When the switch is complete, a one-line notice appears in the main chat.
6. While the previous generation is being cleaned up, the gateway does not accept the next update.

This needs engine `5.1.79-zgw.24` or later on the version you update from. Engines with their own version, from `0.0.3-beta` on, are newer than every engine with `zgw` in its name. The one update that starts on an older engine still waits for each turn to end, up to 6 hours if there is enough memory, otherwise up to 1 hour.

An update to a version that does not support the zero-downtime switch restarts the bridge and the gateway together, as before. In that case the update does not start while a turn is in progress. If it is acceptable to cut the turn, add `--force`.

Publishing a release doesn't change your Mac or phone. The Mac keeps its installed gateway and engine until you run "Update" or `zigmini update`, and the phone keeps its app until you install the new APK. The changes in each version are in [CHANGELOG.md](../CHANGELOG.md) and [docs/releases](releases/).

## Troubleshooting

**If the installation stopped or the page doesn't open,** paste the line from [Install](#install) into Terminal again. If the installation page shows a problem, do what it says and press **Try again**. If that doesn't help, open **Details** and show the text to the AI that helps you.

**Why there is no file to download instead of the line:** macOS blocks such a file and opens it only through System Settings, so the line is the shorter way.

The rest of this part is for that AI, and for people who know a terminal.

1. Look at the state.
   ```sh
   zigmini status
   ```
2. Check everything. The output shows the problems and what to do. The last line names every item with a warning, also when nothing is broken.
   ```sh
   zigmini doctor
   ```
3. If an agent has stopped, start it again. `--fix` starts again only the launchd agents that have a problem. It also repairs a tangled install list (it installs the same version again from the same registry) and removes slots an interrupted update left.
   ```sh
   zigmini doctor --fix
   ```
4. If this does not help, look at the log folder `~/.zigmini/logs`.

- If the gateway does not start and reports that there is no permission consent, run `zigmini consent`.

### Known installation problems

Use these workarounds.

- **The wizard shows only "no health response" in "Waiting for the gateway".** The gateway does not answer on the web port. The cause is not found yet. The wizard now shows the launchd state and the last log lines while it waits, and stops after 600 seconds. Run `zigmini status` and `zigmini doctor`, and read `~/.zigmini/logs/gateway.log` and `~/.zigmini/logs/bridge.log`. If the engine is missing or damaged, install it again as the next entry says.
- **The terminal says "OMO remains disconnected", or files of the engine are missing or damaged.** This installs the engine again. Your conversations, settings and sign-ins stay.
  1. Run this command. If it asks for the language, type 1 or 2. It shows the engine license if you haven't accepted it yet, and downloads all files of the engine again if one is damaged. This can take a few minutes.
     ```sh
     zigmini setup --engine-only
     ```
  2. Wait a minute, then run `zigmini doctor`. The gateway starts the new engine by itself.
  3. If the command says that the engine is running, it changed nothing. Wait until no work is running, because the next step cuts off running work. Then run `zigmini stop`, the command from step 1, and `zigmini start`.

  If the download fails, nothing changes either: check the internet connection and run the command again. Up to 4.0.1-beta the command could not repair a damaged engine. With such a version, install the latest update first. Or run `zigmini stop`, delete the folder `~/.zigmini/omo` and run `zigmini setup`.
- **The same update fails again with "The installed version is X (expected Y)".** A failed update of 2.1.0-beta or older put the previous version back in a way that left two lines for `zigmini` in Bun's global install list, so installing the same version again keeps the old one. Run `bun add -g zigmini@<current version>` (the version the web settings show), then update again. From 2.2.0-beta on, the update and `zigmini doctor --fix` repair the list themselves.
- **The phone cannot connect, or the QR codes are not available.** You did not pick an external access method, so the app port is off. Pick a method in "External access" in the web settings on the Mac (the gateway turns the app port on and restarts itself), or in the terminal. Then press **Create** under "Download the app" or "Device enrollment" in the web screen settings and scan the QR code:
  ```sh
  zigmini setup --access lan   # or tailscale, or domain --domain https://<domain>
  ```
- **After the installation the agent does not answer.** No model account is signed in (for example you pressed **Skip for now**), or an account needs a new sign-in. Open "Model accounts" in the web settings and sign in there. When no account is signed in at all, `zigmini doctor` also warns about it and shows the terminal command as an alternative; an account that only needs a new sign-in shows up in the web and the app, not in `zigmini doctor`.
- Old DB backups, unused engine versions, files left by updates, merged worktrees and old gateway Docker images appear in "Cleanup" in the web screen settings. Only the items you select are removed, and files go to the macOS Trash. The worktree of a work that merged and finished is removed on its own with `git worktree remove` when it has no changes, no new or evidence files and no process inside; its branch stays. See [Housekeeping](operator.md#housekeeping).

## Uninstall

This still needs commands. Give this text to an AI that can run commands on this Mac:

```text
Remove zigmini, an AI agent gateway, from this Mac.
Follow the part "Uninstall" in this guide: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
Ask me before step 3, because it deletes my conversations and settings for good.
```

The commands for that AI:

1. Stop the gateway and the bridge, and remove the start at sign-in and **Zigmini** on the desktop. If the command isn't found, use `~/.bun/bin/zigmini`.
   ```sh
   zigmini stop --uninstall
   ```
2. Remove the package. If `bun` isn't found, use `~/.bun/bin/bun`.
   ```sh
   bun remove -g zigmini
   ```
3. Only if the person doesn't want the conversations any more: remove the data. This deletes all conversation history, settings, engines, voice models and zigmini's own Git for good.
   ```sh
   rm -rf ~/.zigmini
   ```

Do not delete the shared agent folder `~/.omo/agent`, because other OMO installations also use it. Bun stays too.

## Commands

This part and everything below it are for people who know a terminal. You don't need them for everyday use.

| Command | What it does |
|---|---|
| `zigmini setup` | Installs through the setup page in the browser. `--non-interactive` installs in the terminal, `--engine-only` installs only the engine, `--access <method>` changes only the external access |
| `zigmini start` | Registers the gateway and the bridge with launchd and starts them |
| `zigmini stop` | Stops the gateway and the bridge |
| `zigmini stop --uninstall` | Stops them and removes all launchd plists of this package |
| `zigmini restart [gateway\|bridge]` | Restarts |
| `zigmini status` | Shows the launchd state, the health and the permission consent state |
| `zigmini doctor [--json] [--fix]` | Checks the whole state |
| `zigmini pair [--apk]` | Draws the phone registration QR code or the app download QR code |
| `zigmini consent` | Shows the permission notice and records the consent |
| `zigmini update [version] [--force]` | Updates |
| `zigmini rotate-main [--restart] [--wait <seconds>] [--foreground]` | Moves the main conversation to a fresh engine session, like "New session" in the web. Runs detached and logs to `~/.zigmini/logs/rotate-main.log`. `--restart` stops and starts the gateway first |
| `zigmini migrate` | Copies an old Docker installation (`~/.zigmini-gateway`) to the new layout. The old folder is not changed |
| `zigmini migrate-run` | Waits until idle, stops the old runtime, backs up, runs migrate and setup, then checks. If this fails, it goes back to the old runtime |
| `zigmini scan [<repo>] [--scope all\|tracked\|git] [--progress] [--json] [--out <file>]` | Checks a repository against the security baseline (exit 0 clean, 1 findings, 2 error, 3 baseline unusable, 4 output check turned off). `--progress` writes each phase and file or object count to stderr, so you can tell a long check of a large repository from a stuck one |
| `zigmini merge-check --tested <commit> [--branch HEAD] [--target origin/dev] [--repo <dir>]` | Tells whether the tree to merge differs from the tested commit (exit 0 no new test run needed, 1 code changed, 2 error, 3 conflict, 4 or 5 run only the printed commands) |
| `zigmini security import-baseline [--from <file>] [--dry-run]` | Adds the values of a plain-text list to the security baseline through the running gateway. Prints counts only |
| `zigmini rules [check]` | Lists the common rule items, or checks the items of `rules.md` (see "Agent rules") |
| `zigmini --version` | Prints the installed version |
| `zigmini --help` | Prints the help |

When you send `/usage` in the chat, the gateway replies at once with one line per signed-in model account of the agent folder's `auth.json`, and it asks each provider's usage API itself. A Claude account signed in through the Claude CLI has no token in `auth.json`, so the gateway reads the token the Claude CLI keeps for that account: the macOS Keychain item of the account's config folder, or its `.credentials.json` on other systems. The gateway only reads the token and never refreshes it. When a token has expired, the gateway asks the engine to renew it. The Claude CLI renews the token of a Claude CLI account, and the engine renews the others; no model request is sent. So an account you don't use, or one that hit its limit, still shows what's left. If the renewal fails, the line says why. For a sign-in that has ended, it tells you to sign in again. If a provider answers HTTP 429, the line keeps the last usage the gateway saw for that account, with "Limit reached (HTTP 429)" beside it; only when there is no earlier value does it say the lookup failed.
Send `/compact` in a gateway chat to summarize the conversation right away. Text after it, like `/compact focus on decisions`, becomes extra instructions for the summary. It's refused with a short notice, and not queued, while an answer, another summary, a model retry or a session replacement is running, or while the engine is disconnected.

### Phone connection in the terminal

`zigmini setup --access <method>` chooses the external access: `tailscale`, `lan`, or `domain --domain https://<domain>`.

The commands below draw the two QR codes of the web page in the terminal. Some terminal fonts break them. The gateway must be running, and an external access method must be picked first.
```sh
zigmini pair --apk   # app download QR code (valid for 10 minutes)
zigmini pair         # phone registration QR code (valid for 10 minutes, single use)
```

## Agent rules

The bridge adds three rule files to each main and work session.

- `assets/agent/gateway-rules.md` in the package: base rules common to all installations. They follow the role instructions. An update changes them.
- `assets/agent/gateway-request-rules.md` in the package: request rules common to all installations (for example the writing style of answers). They are added once to each answer request and are not stored in the conversation history. An update changes them.
- `~/.zigmini/rules.md`: rules only for this installation (for example the form of address, the language, accounts). You edit it yourself. When it conflicts with the common rules, this file wins.

Replacing a common rule item: each item in the common rules file has a fixed id in a comment (for example `<!--id:f2468e-->`). The id is set once when the item is made and stays the same when its text changes. The item numbers are only a reading order, not a priority. To replace a whole common item, put `<!--replaces:<id>-->` inside an item of `rules.md`. The gateway then leaves out that common item and uses your item. An item without `replaces` is a new rule and goes after the common rules, as before; `rules.md` still wins on a conflict. If an id no longer exists in the common rules (for example after an update), the item is added as a new rule and `zigmini doctor` shows a warning.

- `zigmini rules`: lists the common items with number, id and first line.
- `zigmini rules check`: shows each `rules.md` item as "replaces common N", "new rule" or "unknown id" (exit code 1 when an unknown id exists).

Sessions that open after a change use the new content. To apply it at once, run `zigmini restart bridge` while nothing is running.

The bridge also tells every session your profile nickname at each turn, so you don't need a rule for it. Main, work and agent sessions get it. Main also gets the default agent name, and each agent gets the name you gave it when you created or edited it. A changed nickname or name applies from the next turn. While the nickname is the default ("Me" or "나"), sessions are told that no nickname is set.

## Install with commands

The line under [Install](#install) does these steps for you. Do them one by one only if you want to see each of them.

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
   - Until `zigmini setup` (step 15) has finished, the other commands print `` 아직 설치를 마치지 않았습니다. 먼저 `zigmini setup`을 실행하세요. `` (the installation is not finished yet; run `zigmini setup` first) on the error output. `--version`, `--help`, `setup`, `consent`, `migrate` and `migrate-run` do not print it. `zigmini --help` also says to run setup first.
9. Check that the shell finds the `zigmini` command.
   ```sh
   zigmini --version
   ```
   - If the result is one version line that starts with a number (for example `2.1.0-beta`), go to step 15.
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
15. Start the setup.
    ```sh
    zigmini setup
    ```

`zigmini setup` prints the address of a setup page (`Finish setup in the browser page: <address>`) and opens it in the Mac's browser. The page runs only on `127.0.0.1` and only for this run. You can close the terminal window, because setup runs in a program of its own. Ctrl+C in that window stops setup. With `--detach` the command ends once the page is open. Over SSH, or when the browser didn't open, the terminal also shows how to forward the port (`ssh -L`) and how to set up without a browser. `--no-open` prints the address without opening it.

The steps of the page are under [Install](#install). Behind them, setup does this:

- **Language**: saves the choice in `~/.zigmini/language`. `zigmini setup --access`, `zigmini pair` and the ready wait of `zigmini start` and `restart` use it, too. `--lang en|ko` sets the page's first language.
- **Engine**: creates the home folder `~/.zigmini` (and an empty `~/.zigmini/rules.md` if it doesn't exist, see [Agent rules](#agent-rules)). If no Git works on the Mac, it puts one into `~/.zigmini/tools/git`. Then it downloads the pinned engine (omo-ai), checks its hash and checks that it runs. The package decides the version (`src/engine/compat.json`).
- **Start**: writes the service settings (`~/.zigmini/config.env`, permission preset `full-access`, voice off), registers the gateway and the bridge with launchd and starts them. It waits until the gateway is ready (up to 600 seconds). While it waits, the terminal shows the launchd state and the last log lines.

Then the browser moves on to http://127.0.0.1:8700/setup. API keys are checked before they're saved, and only their last four characters are shown again. A sign-in method marked **Terminal only (planned)** shows a device code that the gateway can't show yet. Press it to see the exact command of this Mac, with a **Copy the command** button.

If setup already has your consent, the license and the pinned engine, it doesn't show the setup page again. It finishes the remaining steps and opens http://127.0.0.1:8700/setup. You can run `zigmini setup` again at any time; it keeps the steps that are already done. Only one setup runs at a time. A second `zigmini setup` opens the page of the one that runs.

Terminal sign-in is still possible as an alternative, for example for a method marked **Terminal only (planned)**. A press on that method under "Model accounts" shows the command below with the exact paths of this Mac. Start the pinned engine with the agent folder, then type `/login` and pick the method:

```sh
env OMO_CODING_AGENT_DIR=~/.omo/agent SENPI_CODING_AGENT_DIR=~/.omo/agent bun ~/.zigmini/omo/current/node_modules/.bin/omo
```

With `--agent-dir`, use that folder in both variables. When no model account is signed in at all, `zigmini doctor` warns about it and prints this command with the exact paths of this Mac. The default agent folder is `~/.omo/agent`, and other OMO installations that use the same folder share its sign-ins.

### Install without the browser

`--non-interactive` runs everything in the terminal and asks nothing except the permission consent. Type `동의` when it asks. No option skips the consent. Without a question, the saved language is used, else the system language (`LANG`, `ko…` means Korean), else English. It doesn't sign in to a model account: when none is found, it prints the address of the gateway's `/setup` page and goes on.

To install without questions, use the options. You must still type the permission consent.
```sh
zigmini setup --non-interactive --accept-license --access lan
```

| Option | Meaning |
|---|---|
| `--lang <en\|ko>` | The language of the wizard and the CLI messages |
| `--non-interactive` | Runs in the terminal without the setup page and asks only for the permission consent |
| `--accept-license` | Agrees to the engine license. setup shows the whole text first |
| `--agent-dir <path>` | A dedicated agent folder to use instead of the shared `~/.omo/agent` |
| `--access <tailscale\|lan\|domain>`, `--domain <https://address>` | The external access method |
| `--engine-only` | Runs only the engine installation step, and replaces the engine if its files are damaged. It asks in the terminal for the language, and shows the engine license if you haven't accepted it yet |
| `--no-open` | Prints the setup page address without opening the browser |
| `--detach` | The command ends once the setup page is open. Setup goes on in a program of its own |
