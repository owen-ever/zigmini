English | [한국어](README.ko.md)

<p align="center"><img src="docs/images/zig-icon.png" alt="Zig, the agent icon of zigmini" width="96"></p>

# zigmini

**Your Mac's AI agent, wherever you are. Chat with it, hand it long work, and answer its questions from your phone.**

![zigmini, on the Mac web screen and on an Android phone: the work status board with Zig in the middle and work slots around it, next to the chat with Zig](docs/images/hero.png)

zigmini: a personal AI agent gateway that runs on your own Mac. It connects an AI agent engine to a web screen on the Mac and to an Android app. The agent signs in with the model account you already have (for example a Claude or ChatGPT subscription) and works with the files and tools on that Mac. launchd starts the gateway when you log in to macOS. Docker is not necessary. It also runs on a Windows PC, without voice, file attachments and scheduled scripts for now: see the [Windows setup guide](docs/setup-windows.md).

## Why zigmini

> I set my standards once, every task running in parallel works by them, and only the decisions that are mine come back to me as a card. So the only thing I spend time on is direction.

- **It runs on your Mac.** The gateway and the engine run on your Mac and keep their data there. The phone connects straight to the Mac over home Wi-Fi, Tailscale or your own HTTPS domain. The project runs no server of its own in between.
- **It uses the subscription you already have.** Sign in to Claude or ChatGPT on the gateway's setup page. The engine's other providers are there too.
- **It is made for work that takes a while.** The agent hands long tasks to background work sessions and asks you when it needs a decision. You answer when you have a moment, on the Mac or on the phone.

## Key features

### 1. Your Mac's agent, on your phone

![Three Android app screens: an inbox question card that waits for an answer, the chat with the model list open, and a memo above the message box](docs/images/feature-phone.png)

- Chat on the Mac's web screen or in the Android app. Both have the chat with Zig, the inbox (확인함) and the work status board.
- The gateway serves the app itself. In the web settings, scan one QR code to download the app and another to register the phone. With home Wi-Fi only, the connection is encrypted, the phone checks that it is your computer, and the app download comes from GitHub. You allow each new phone on the computer.
- One app can register several gateways. It gets the notifications of all of them, and notifications only vibrate.
- Type `@` to attach a file from the Mac: HTML, Markdown, text or PDF. See [Files on this Mac](docs/manual.md#files-on-this-mac).

### 2. Hand off long work

![The Mac web screen: the work status board with Zig in the middle and work slots with title, state and model, next to the chat with Zig](docs/images/feature-work.png)

- Tell Zig, the default agent, what you need. Zig gives long work to separate work sessions. Each work shows as a slot on the work status board, with its title, state and model.
- When Zig or a work needs a decision, the question shows as a card in the chat and in the inbox, and the phone gets a notification. Answer in either place.
- If a work breaks, the inbox gets a "Broken work" card. You choose to cancel it, send a new instruction or keep waiting.
- [Scheduled runs](docs/manual.md#scheduled-runs) start a work at set times: once, every day or on chosen weekdays. A script can write the instruction, and a run with no script output starts nothing.
- Agents run full tests, builds and mutation tests through `zigmini heavy`, so heavy commands wait their turn instead of loading the computer all at once. With [Heavy slot auto-sizing](docs/manual.md#heavy-slots) on in the settings, the gateway sets how many run at once from the computer's CPU, memory and disk. It works on a Mac and on a Windows PC.

### 3. Built-in security checks

![A security check card that holds a message with a made-up token and home folder path, next to the inbox card from the git security guard](docs/images/feature-security.png)

- Before a message goes to the engine, the gateway checks it for private keys, tokens and API keys, passwords, cookies, home folder paths, internal addresses and host names, email addresses, phone numbers and device ids. The check runs in gateway memory, with no network or disk access.
- When it finds something, the gateway holds the message and shows a "Security check result" card. You choose to send it or not. If you don't send it, the values never reach the engine, its session files, the conversation history or the logs.
- The [git security guard](docs/manual.md#git-security-guard) checks every `git commit` and `git push` that the gateway's main and work sessions run. A finding stops git and puts a card in the inbox.
- `zigmini scan` checks a repository for secret-like values and the terms in your security baseline, so they don't leak to GitHub.

### 4. Talk to it

<!-- IMAGE: feature-voice | The web header with the voice buttons on, the "Waiting for Hey Zig" state, and the spoken words filling the input box. A short GIF also works. | 1200x750 PNG or GIF -->

- Say "Hey Zig" and speak. Your words fill the input box and are sent after a few seconds. Clap twice to turn wake-word listening on or off.
- Turn on spoken answers to hear the replies. On the phone, tap the mic button and speak.
- Speech recognition and speech synthesis run on the Mac with local models (Whisper large-v3-turbo and Qwen3-TTS, on MLX). Voice is off until you install it with one button on the Mac's web screen (about 8 GB).

## How it works

![How zigmini's parts work: on the Mac, launchd starts the gateway and the bridge. The browser and the Android app connect to the gateway, the gateway to the bridge and the engine, and the engine to the model provider outside the Mac](docs/images/architecture.svg)

- The **gateway** serves the web screen at http://127.0.0.1:8700 on the Mac and an app port (default 8701) for the phone. With home Wi-Fi only, the phone uses an encrypted port (default 8702).
- The **bridge** starts the engine and connects it to the gateway. The main conversation with Zig and each work run as separate engine sessions.
- The **engine** is omo-ai (oh-my-openagent) with a few changes in its source. `zigmini setup` downloads the finished build, checks it and installs it on the Mac.
- launchd starts the gateway and the bridge when you log in to macOS.

## Requirements

- A Mac with Apple Silicon (M chip) and macOS, or an x64 PC with Windows 10 22H2 or Windows 11 (not tried on Windows 11 yet). Intel Macs, ARM PCs and Linux are not supported.
- [Bun](https://bun.sh) 1.4.0 or later. Node.js and npm are not necessary.
- On Windows, also [Git for Windows](https://git-scm.com/download/win).
- A model account for the agent, for example a Claude or ChatGPT subscription.
- (Optional) An Android phone for the app.

## Install

> **Before you install:** the gateway runs the agent with the permission preset `full-access`. The agent does not ask for approval each time it uses a tool. Shell commands run without a sandbox, with the permissions of your macOS or Windows user account. Requests that a registered phone app sends also run with the same permissions. `zigmini setup` shows the full permission notice and installs only after you agree. Read the [Permission notice](docs/setup.md#permission-notice) first.

The installation steps are in the setup guides. They list every step in order, so a person or an AI agent such as Claude Code can follow them.

- Mac: **[docs/setup.md](docs/setup.md)** ([한국어](docs/setup.ko.md))
- Windows: **[docs/setup-windows.md](docs/setup-windows.md)** ([한국어](docs/setup-windows.ko.md))

To let Claude Code on the Mac prepare the installation, paste this request:

```text
Install zigmini (the npm package "zigmini") on this Mac. Follow this setup guide step by step: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
Do not run `zigmini setup` yourself, because I must give the permission consent. When the package is installed, tell me to run `zigmini setup` in Terminal.
```

On a Windows PC, paste this request into the AI you use. A chat AI that can't run commands works too:

```text
Install zigmini (the npm package "zigmini", an AI agent gateway) on this Windows PC. Follow this setup guide step by step: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
If you cannot run commands on this PC, tell me one command at a time. I will paste it into Windows PowerShell and send you the result.
Do not run `zigmini setup` yourself, because I must give the permission consent. When everything before it is done, tell me to open a new PowerShell window and run `zigmini setup`.
```

## Documentation

- [Setup guide](docs/setup.md) ([한국어](docs/setup.ko.md)): installation, the phone, voice, the security check, updates, commands, troubleshooting and uninstallation.
- [Windows setup guide](docs/setup-windows.md) ([한국어](docs/setup-windows.ko.md)): installation on a Windows PC, the phone, updates, troubleshooting and uninstallation.
- User manual ([English](docs/manual.md), [한국어](docs/manual.ko.md)): every screen of the web and the app. It also opens from the "Manual" button at the top of the web settings dialog, and in the app from the "Manual" button on the connection screen that a short press on the header status tag opens.
- [Security check](docs/security-check.md): the kinds of values that the security check finds.
- [Operator guide](docs/operator.md) ([한국어](docs/operator.ko.md)): deployment, the bridge, the branch and release rules, and the tests, for the operators and developers of this repository.
- [Android app](android/README.md) ([한국어](android/README.ko.md)): the app's features and how to build it.
- [CHANGELOG.md](CHANGELOG.md) and [release notes](docs/releases/): the changes in each version.

## Project status

The project is in beta. Version numbers end in `-beta`.

## Contributing

- Report bugs and suggest improvements in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).
- For an installation problem, add what `zigmini doctor` prints. Remove tokens, home folder paths and other private values first.
- For code changes, the [operator guide](docs/operator.md) describes the branches, the tests and the release steps.

## Reporting security problems

Report a security problem as a [GitHub issue](https://github.com/owen-ever/zigmini/issues) with a short description. Issues are public, and this repository has no private reporting channel. Leave out exploit details, tokens and other secret values.

## License

This software is distributed under the [Apache License 2.0](LICENSE). You can use, change and share it, also for commercial purposes, under the terms of that license.

The agent engine omo-ai (oh-my-openagent) has its own license, the Sustainable Use License 1.0. It allows passing the engine on only free of charge and for non-commercial use. The engine is not part of this package: `zigmini setup` downloads it and asks you to accept the engine license. The engine changes in this repository (`host/omo-check/source/` and `host/omo-check/patches/`) and the engine source snapshots that the tests use stay under the engine license. [NOTICE](NOTICE) lists every such part.

The licenses of the engine and of the bundled libraries are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The installed engine is a modified version of omo-ai.
