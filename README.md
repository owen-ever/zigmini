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
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/flow-dark.en.svg">
    <img src="docs/images/flow-light.en.svg" alt="1: you ask Zig to plan a trip to Busan and to sort photos. 2: Zig hands the work out to three small minis. 3: a card asks which hotel to note down, and you pick one." width="100%">
  </picture>
</p>

## Get started

- **A computer:** a Mac with Apple Silicon (M chip), or an x64 PC with Windows 10 22H2 or Windows 11
- **An AI account:** a subscription such as Claude or ChatGPT
- **A phone (optional):** Android

> **Read this before you install.** Zig can do everything on this computer that your own account can do. It can change or delete your files. It doesn't ask you each time, and nothing keeps it inside a closed-off area. A request from a phone that you registered runs the same way. It installs only after you agree. [Permission notice](docs/setup.md#permission-notice)

**Mac:** paste this into Claude Code on that Mac.

```text
Install zigmini (the npm package "zigmini") on this Mac.
Follow this setup guide step by step:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.md
Do not run `zigmini setup` yourself, because I must give the permission consent.
When the package is installed, tell me to run `zigmini setup` in Terminal.
```

**Windows PC:** paste this into the AI you use. A chat AI that can't run commands works too.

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

To install it by hand, follow the [Mac guide](docs/setup.md) or the [Windows guide](docs/setup-windows.md).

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
    <img src="docs/images/states-light.en.svg" alt="Eight poses of Zig. Idle: the bolt lies on its head and the eyes are closed. Waiting: the bolt floats over its head. In progress: the bolt darts in a zigzag. Waiting for child tasks: two minis have the bolts. Waiting for input: Zig is upside down like an exclamation mark, and the bolt is the dot. Done: smiling eyes. Broken: the bolt is in two pieces. Not connected: Zig is gray and the bolt lies on the ground." width="100%">
  </picture>
</p>

## More

[User manual](docs/manual.md) · [Security check](docs/security-check.md) · [Android app](android/README.md) · [Operator guide](docs/operator.md) · [Reporting problems and contributing](docs/operator.md#reporting-problems-and-contributing) · [Changelog](CHANGELOG.md)

This software is under the [Apache License 2.0](LICENSE).<br>
The agent engine omo-ai has its own license: it may be passed on only free of charge and for non-commercial use ([NOTICE](NOTICE)).
