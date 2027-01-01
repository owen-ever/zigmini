English | [한국어](README.ko.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/hero-dark.svg">
    <img src="docs/images/hero-light.svg" alt="In space, stars gather and become Zig, the first i in the logo of zigmini." width="100%">
  </picture>
</p>

# zigmini: an AI agent on your own computer

**Ask Zig the way you'd ask a person. Zig does the work and only asks you about what's yours to decide.**

It works with the files and programs on your Mac or Windows PC. You talk with it in your browser or in the Android app. It runs on the AI subscription you already have, for example Claude or ChatGPT.

> I set my standards once, every task running in parallel works by them, and only the decisions that are mine come back to me as a card. So the only thing I spend time on is direction.

## How it goes

<p align="center">
  <img src="docs/images/intro.gif" alt="Zig in 21 seconds: you ask in the chat (&quot;Plan my trip to Busan.&quot;), Zig hands the work to three minis (Train, Hotel, Photos), your phone asks &quot;Which hotel?&quot;, you pick one, and everything is done." width="100%">
</p>

## Get started

- **A computer:** a PC with Windows 10 (22H2) or Windows 11 and an Intel or AMD processor, or a Mac with an Apple chip (M1 or newer) and macOS 13 or newer, with 3 GB of free space
- **An AI account:** a Claude or ChatGPT subscription, or an API key
- **A phone (optional):** Android. [How to install the app](docs/phone-app.md) shows every window

> **Read this before you install.** Zig can do everything on this computer that your own account can do. It can change or delete your files. It doesn't ask you each time, and nothing keeps it inside a closed-off area. A request from a phone that you registered runs the same way. It starts only after you agree. [Permission notice](docs/setup.md#permission-notice)

### Windows PC

1. **[Download the installation file](https://github.com/owen-ever/zigmini/releases/download/setup/zigmini-setup.cmd)**. If the browser says that the file could harm your device, press **Keep**.

   ![The browser asks about the downloaded file. Keep is marked as the button to press.](docs/images/setup-windows-download.en.svg)

2. Open the file and press **Run**. Windows asks because the file has no paid signature. **Cancel** is already selected, so don't press Enter.

   ![The window Open File - Security Warning. Run is marked as the button to press, and Cancel is already selected.](docs/images/setup-windows-warning.en.svg)

3. A window with text appears. Wait until your browser opens, and go on there.

We haven't checked this on Windows 11 yet. Every step is in the [Windows guide](docs/setup-windows.md).

### Mac

1. Press Command and Space together, type `Terminal` and press Return.
2. Paste this line and press Return:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash
   ```

   Your Mac may show a window that blocks the paste. The [Mac guide](docs/setup.md#install) says why, and what to do.

3. Wait until your browser opens, and go on there.

Every step is in the [Mac guide](docs/setup.md).

If anything stops, open the file or paste the line again. It goes on where it stopped.

### With the help of an AI

Paste this into the AI you use. A chat AI that can't run commands works, too.

```text
Help me install zigmini, an AI agent gateway, on my computer. I'm not a developer.
Follow the part "Rules for the AI" in the guide for my computer.
Windows: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
Mac: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
If you can run commands on this computer, run the installation command from that part yourself.
If you can't, tell me what to press, one window at a time.
On Windows, don't ask me to open PowerShell or any other window for commands.
The permission, the license and the sign-ins on the setup page are mine. Don't do them for me.
```

## What you can do

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-dark.en.webp">
    <img src="docs/images/screen-light.en.webp" alt="On the left, the Work status screen in the browser: Zig, made of stars, with the works around it. On the right, the Inbox on a phone: a card asks which hotel to note down." width="100%">
  </picture>
</p>

- **Hand over long jobs:** several works run at the same time. Click one to talk to it directly.
- **Answer with a card:** your phone tells you when something is yours to decide. Answer there or on the computer.
- **Start by the clock:** a work starts once, every day or on chosen weekdays.
- **Use your voice and files:** on a Mac, say "Hey Zig", or type `@` to attach a file.
- **Keep private values private:** your conversations stay on your computer and go to the AI company only to get an answer. A text with a password or a similar value in it is stopped first, and you're asked.

## Read Zig at a glance

On the work status screen, the bolt tells you how things stand.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/states-dark.en.svg">
    <img src="docs/images/states-light.en.svg" alt="Eight poses of Zig. Idle: the bolt lies on its head and the eyes are closed. Waiting: the bolt floats over its head. In progress: the bolt darts in a zigzag. Waiting for child tasks: two minis have the bolts. Waiting for input: Zig is upside down like an exclamation mark, and the bolt is the dot. Done: smiling eyes. Broken: the bolt is in two pieces. Disconnected: Zig is gray and the bolt lies on the ground." width="100%">
  </picture>
</p>

## More

[User manual](docs/manual.md) · [Security check](docs/security-check.md) · [Android app](android/README.md) · [Operator guide](docs/operator.md) · [Reporting problems and contributing](docs/operator.md#reporting-problems-and-contributing) · [Changelog](CHANGELOG.md)

This software is under the [Apache License 2.0](LICENSE).<br>
The agent engine omo-ai has its own license: it may be passed on only free of charge and for non-commercial use ([NOTICE](NOTICE)).
