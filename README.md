English | [한국어](README.ko.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/hero-dark.svg">
    <img src="docs/images/hero-light.svg" alt="The logo of zigmini, in space. Stars gather and become Zig, a small purple character with a yellow bolt over its head. Zig is the first i of the name." width="100%">
  </picture>
</p>

# zigmini: an AI agent on your own computer

**Ask Zig the way you'd ask a person. Zig does the work and only asks you about what's yours to decide.**

It's a personal AI agent for your Mac or Windows PC. It works with the files and programs on that computer. You talk with it in your browser or in the Android app. It runs on the AI subscription you already have, for example Claude or ChatGPT.

**[Get started](#get-started)** · [What you can do](#what-you-can-do) · [User manual](docs/manual.md)

## How it goes

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/flow-dark.en.svg">
    <img src="docs/images/flow-light.en.svg" alt="Three steps. 1: you ask Zig to plan a trip to Busan and to sort old photos. 2: Zig throws a bolt to each of three small helpers, for train times, hotels and photos. 3: a card asks which hotel to note down, and you pick one." width="100%">
  </picture>
</p>

1. **You say it.** Write to Zig in the chat, in your own words.
2. **Zig hands it out.** A long job becomes a separate work. Several works run at the same time, and one screen shows how they're going. In our pictures, a work is a mini. It wakes up when Zig throws it a bolt.
3. **You decide.** When a decision is yours, it comes to you as a card. You answer it on the computer or on your phone when you have a moment.

> I set my standards once, every task running in parallel works by them, and only the decisions that are mine come back to me as a card. So the only thing I spend time on is direction.

## Get started

### What you need

| You need | Which one |
| --- | --- |
| **A computer** | A Mac with Apple Silicon (M chip), or a PC with an x64 processor and Windows 10 22H2 or Windows 11 |
| **An AI account** | For example a Claude or ChatGPT subscription. You sign in during the setup |
| **A phone** (optional) | An Android phone, for the app |

Intel Macs, ARM PCs and Linux are not supported. We haven't tried Windows 11 yet. On Windows, voice, file attachments and scheduled scripts don't work yet.

### Let an AI install it

You don't have to know the technical steps. Copy the text for your computer and give it to an AI. The AI follows our setup guide step by step. The last step is yours, because it asks for your consent.

> **Read this before you install.** Zig and the works can do everything on this computer that your own account can do. They can read, change and delete your files, and they can run commands. They don't ask you each time, and nothing keeps them inside a closed-off area. A request from a phone that you registered runs the same way. The setup page shows you all of this and installs only after you agree. The exact terms are in the [Permission notice](docs/setup.md#permission-notice) (permission preset `full-access`, no sandbox).

**On a Mac**, paste this into Claude Code on that Mac:

```text
Install zigmini (the npm package "zigmini") on this Mac.
Follow this setup guide step by step:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
Do not run `zigmini setup` yourself, because I must give the permission consent.
When the package is installed, tell me to run `zigmini setup` in Terminal.
```

**On a Windows PC**, paste this into the AI you use. A chat AI that can't run commands works too:

```text
Install zigmini (the npm package "zigmini", an AI agent gateway) on this Windows PC.
Follow this setup guide step by step:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
If you cannot run commands on this PC, tell me one command at a time.
I will paste it into Windows PowerShell and send you the result.
Do not run `zigmini setup` yourself, because I must give the permission consent.
When everything before it is done, tell me to open a new PowerShell window
and run `zigmini setup`.
```

When the AI tells you to, run `zigmini setup`. A page opens in your browser. It shows what you agree to, installs the engine and lets you sign in to your AI account. Then press **Start chatting**.

### Install it by hand

The setup guides list every step in order.

- Mac: **[docs/setup.md](docs/setup.md)** ([한국어](docs/setup.ko.md))
- Windows: **[docs/setup-windows.md](docs/setup-windows.md)** ([한국어](docs/setup-windows.ko.md))

You need [Bun](https://bun.sh) 1.4.0 or later and, on Windows, [Git for Windows](https://git-scm.com/download/win). The guides show how to install both. You don't need Node.js, npm or Docker.

## What you can do

### Hand over long jobs

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-work-dark.en.webp">
    <img src="docs/images/screen-work-light.en.webp" alt="The Work status screen in the browser. Zig, made of stars, stands in the middle. Around it are the works, each with a mini, a title, a state and a model." width="100%">
  </picture>
</p>

- Each work has a slot on the **Work status** screen, with its title, its state and the AI model it uses.
- Click a slot to open the conversation of that work. You can [write to the work yourself](docs/manual.md#talk-to-a-work-directly).
- If a work breaks, you get a "Broken work" card. Choose **Cancel**, **Send a new instruction** or **Keep waiting**.

### Answer in one place

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-inbox-dark.en.webp">
    <img src="docs/images/screen-inbox-light.en.webp" alt="The Inbox in the browser. A question card of the work 'Find a hotel in Busan' asks which hotel to note down. It offers two choices, a field for an answer of your own and one for a note." width="100%">
  </picture>
</p>

- A question shows as a card in the chat and in the **Inbox**, and your phone gets a notification. Answer it in either place.
- Your answer goes to the work that asked.

### Take it with you

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-phone-dark.en.webp">
    <img src="docs/images/screen-phone-light.en.webp" alt="Three screens of the Android app: the chat with Zig about a trip, a question card in the Inbox, and the Work screen with Zig and three works." width="100%">
  </picture>
</p>

- The Android app has the chat, the inbox and the work status, too.
- Scan one QR code in the settings on the computer to get the app, and another one to register the phone.
- At home, the phone connects over the same Wi-Fi. To use it elsewhere, connect with Tailscale or your own domain (https).
- With **Home Wi-Fi only**, the connection is encrypted, the phone checks that it is your computer, and you allow each new phone on the computer. The app download then comes from GitHub.
- One app can hold several computers and gets the notifications of all of them. Notifications only vibrate.

### Keep private values private

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-security-dark.en.webp">
    <img src="docs/images/screen-security-light.en.webp" alt="A security check card in the Inbox. It holds a message because it has a made-up password and a made-up email address in it, and asks whether to send it." width="100%">
  </picture>
</p>

- If your text has a password, an email address, a phone number or a similar value in it, it's stopped before it goes to the AI, and you're asked.
- If you don't send it, the value doesn't go to the AI and doesn't stay in the conversation history. This check runs only on your computer.
- When Zig or a work puts code into a repository, a value that looks secret stops it too, and you're asked.

### And more

- **Start work by the clock.** A [scheduled run](docs/manual.md#scheduled-runs) starts a work once, every day or on chosen weekdays.
- **Add a file.** Type `@` to attach an HTML, Markdown, text or PDF file from the Mac. See [Files on this Mac](docs/manual.md#files-on-this-mac).
- **Say "Hey Zig".** On a Mac, speak instead of typing, and have the answers read aloud. Clap twice to start listening for "Hey Zig", and twice again to stop. In the app, tap **Tap to talk**. Turning speech into text, and text into speech, happens on that Mac. You install voice separately with one button on the web screen (about 8 GB).
- **Share the computer.** Work that needs a lot of the computer can wait its turn instead of running all at once.

## Read Zig at a glance

Look at the bolt, and you know how things stand. Zig takes these poses on the work status screen.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/states-dark.en.svg">
    <img src="docs/images/states-light.en.svg" alt="Eight poses of Zig. Idle: the bolt lies on its head and the eyes are closed. Waiting: the bolt floats over its head. Running: the bolt darts in a zigzag. Waiting for child tasks: two minis have the bolts. Waiting for input: Zig is upside down like an exclamation mark, and the bolt is the dot. Completed: smiling eyes. Broken: the bolt is in two pieces. Not connected: Zig is gray and the bolt lies on the ground." width="100%">
  </picture>
</p>

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/works-dark.en.svg">
    <img src="docs/images/works-light.en.svg" alt="The parts of zigmini. The browser and the Android app connect to the gateway on your computer. The gateway connects to the bridge, and the bridge to the engine, where Zig and the works run. The engine connects to the AI company outside your computer." width="100%">
  </picture>
</p>

- The **gateway** serves the web screen at http://127.0.0.1:8700 on the computer and an app port (default 8701) for the phone. With home Wi-Fi only, the phone uses an encrypted port (default 8702).
- The **bridge** starts the engine and connects it to the gateway.
- The **engine** is omo-ai (oh-my-openagent) with a few changes in its source. `zigmini setup` downloads the finished build, checks it and installs it. The conversation with Zig and each work run as separate engine sessions.
- Everything starts by itself when you log in to macOS or sign in to Windows. On a Mac, launchd starts the gateway and the bridge.
- **Your data:** conversations and work records stay on your computer. To write an answer, the engine sends the conversation to the AI company that you signed in to. This project runs no server in between.

## For developers

- **What the security check finds.** Private keys, tokens and API keys, passwords, cookies, home folder paths, internal addresses and host names, email addresses, phone numbers and device ids. The gateway checks a message in its memory before the message goes to the engine, with no network or disk access. A value that you don't send never reaches the engine, its session files, the conversation history or the logs.
- **Git security guard.** [This guard](docs/manual.md#git-security-guard) checks every `git commit` and `git push` that Zig and the works run. A finding stops git and puts a card in the inbox.
- **Repository check.** `zigmini scan` checks a repository for secret-like values and for the terms in your security baseline.
- **Heavy slots.** Agents run full tests, builds and other heavy commands through `zigmini heavy`. Turn on [Heavy slot auto-sizing](docs/manual.md#heavy-slots) in the settings, and these commands wait their turn. The gateway sets how many run at once from the CPU, memory and disk. A new installation has it off.
- **Scripts for scheduled runs.** On a Mac, a script can write the instruction of a work. If the script prints nothing, no work starts.
- **Voice models.** Whisper large-v3-turbo and Qwen3-TTS, on MLX.

## Guides and documents

| Document | What is in it |
| --- | --- |
| Setup guide: [Mac](docs/setup.md) ([한국어](docs/setup.ko.md)), [Windows](docs/setup-windows.md) ([한국어](docs/setup-windows.ko.md)) | Installation, the phone, updates, troubleshooting and uninstallation. The Mac guide also has voice, the security check and the commands |
| [User manual](docs/manual.md) ([한국어](docs/manual.ko.md)) | Every screen of the web and the app. It also opens from the **Manual** button in the web settings and in the app |
| [Security check](docs/security-check.md) | The kinds of values that the security check finds |
| [Android app](android/README.md) ([한국어](android/README.ko.md)) | The features of the app and how to build it |
| [Operator guide](docs/operator.md) ([한국어](docs/operator.ko.md)) | For the operators and developers of this repository: deployment, the bridge, the branch and release rules, and the tests |
| [CHANGELOG.md](CHANGELOG.md) and [release notes](docs/releases/) | The changes in each version |

## Project status

This project is in beta. Version numbers end in `-beta`.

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
