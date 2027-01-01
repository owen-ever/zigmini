English | [한국어](setup-windows.ko.md)

# zigmini setup guide for Windows

This guide explains how to install zigmini, a gateway for AI agents, on a Windows PC and how to run it. You don't have to be a developer. Give the link of this guide to an AI, and the AI runs the steps or tells them to you one by one. For a Mac, see the [Mac setup guide](setup.md). For an overview, see the [README](../README.md).

## Contents

1. [Text for your AI](#text-for-your-ai): copy it and paste it into the AI you use.
2. [Rules for the AI](#rules-for-the-ai): what the AI does and where it stops.
3. [Requirements](#requirements) and [Permission notice](#permission-notice): read them before you install.
4. [Install](#install): the steps, in order.
5. [Your part: consent and first start](#your-part-consent-and-first-start): the steps you do yourself.
6. [Everyday use](#everyday-use), [Phone](#phone) and [Update](#update).
7. [Not available on Windows yet](#not-available-on-windows-yet).
8. [Troubleshooting](#troubleshooting) and [Uninstall](#uninstall).

## Text for your AI

Copy this text and paste it into the AI you use, for example Claude Code, Codex, Gemini CLI or a chat AI:

```text
Install zigmini (the npm package "zigmini", an AI agent gateway) on this Windows PC. Follow this setup guide step by step: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
If you cannot run commands on this PC, tell me one command at a time. I will paste it into Windows PowerShell and send you the result.
Do not run `zigmini setup` yourself, because I must give the permission consent. When everything before it is done, tell me to open a new PowerShell window and run `zigmini setup`.
```

If the AI can't open the link, copy this whole page and paste it after the text.

To open PowerShell, press the Windows key, type `powershell` and press Enter. A normal window is enough. Don't choose "Run as administrator".

## Rules for the AI

This section is for the AI that follows the guide.

- Do steps 1 to 13 of [Install](#install). Step 14 is for the user. Never run `zigmini setup` or `zigmini consent`, and never type or click anything on the setup page. The consent is the user's own decision.
- Do one step at a time. Compare the result with the results listed under the step, then go where the step says. If the result isn't listed, stop and show it to the user.
- If you can't run commands on this PC, give the user one command at a time and wait until the user sends you the result.
- Every command is for Windows PowerShell. If your tool runs commands in Git Bash, call `powershell -NoProfile -Command '<command>'` with the command in single quotes, so that Git Bash doesn't change the `$` signs.
- A program that was already open doesn't see a PATH change, and neither do the windows it opens. If each of your commands runs in its own window, put this line in front of every `bun` command after step 6:
  ```powershell
  $env:Path = "$env:USERPROFILE\.bun\bin;$env:Path"
  ```
- Don't turn off the antivirus program, don't change the PowerShell execution policy, and don't delete files to get past an error.

## Requirements

- Windows 10 version 22H2 or Windows 11, on a PC with an x64 processor. The installation was tried on Windows 10 22H2. It hasn't been tried on Windows 11 yet. ARM PCs are not supported.
- About 3 GB of free disk space.
- [Bun](https://bun.sh) 1.4.0 or later. The steps below install it.
- [Git for Windows](https://git-scm.com/download/win). The agent runs its commands in Git Bash, which is part of it. The steps below install it.
- A subscription or an API key of a model provider, for example a Claude or ChatGPT subscription. You sign in on the gateway's web page.
- (Optional) An Android phone. The gateway serves the app itself.

You don't need administrator rights for the installation. Only the installer of Git for Windows may ask for them. Connecting a phone later needs an administrator's approval once.

## Permission notice

The gateway runs the agent with the permission preset `full-access`. The agent does not ask for approval each time it uses a tool. Shell commands run without a sandbox, with the permissions of this Windows account. The agent can read, change and delete all files of this account, including the desktop, documents and pictures. Requests that a registered phone app sends also run with the same permissions.

`zigmini setup` shows the full permission notice before it installs the engine. It goes on only when you type `동의` ("I agree") exactly. There is no option to skip the consent.

## Install

1. Check the Windows version.
   ```powershell
   [Environment]::OSVersion.Version.Build
   ```
   - If the result is `19045` or higher, go to step 2. `19045` is Windows 10 22H2, and `22000` or higher is Windows 11.
   - If the result is lower, stop. Update Windows in Windows Update first.
2. Check the processor.
   ```powershell
   $env:PROCESSOR_ARCHITECTURE
   ```
   - If the result is `AMD64`, go to step 3. Intel processors show `AMD64` too.
   - If the result is anything else, for example `ARM64`, stop. This PC is not supported.
3. Check the free space on drive C in GB.
   ```powershell
   [math]::Floor([IO.DriveInfo]::new('C').AvailableFreeSpace / 1GB)
   ```
   - If the result is `3` or more, go to step 4.
   - If the result is lower, stop and free some space first.
4. Check the Bun version.
   ```powershell
   bun --version
   ```
   - If the result is `1.4.0` or later (for example `1.4.2`), go to step 8.
   - If the result is lower than `1.4.0`, go to step 5.
   - If the result is an error that says `bun` is not recognized, go to step 6.
5. Upgrade Bun.
   ```powershell
   bun upgrade
   ```
   - Run the command of step 4 again. If the result is `1.4.0` or later, go to step 8.
   - If the result is still lower, go to step 6.
6. Install Bun with the official install script. It installs Bun in the folder `.bun\bin` of your user folder and adds that folder to your PATH.
   ```powershell
   powershell -c "irm bun.sh/install.ps1 | iex"
   ```
   - When the command ends without an error, go to step 7.
   - If an error appears, stop and show it to the user.
7. Make this window find Bun, and check the version. This changes only the current window. New windows find Bun by themselves.
   ```powershell
   $env:Path = "$env:USERPROFILE\.bun\bin;$env:Path"; bun --version
   ```
   - If the result is `1.4.0` or later, go to step 8.
   - If the result is an error, stop. Look for the error in the output of step 6.
8. Check whether Git for Windows is installed.
   ```powershell
   (Test-Path "$env:ProgramFiles\Git\bin\bash.exe") -or (Test-Path "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe")
   ```
   - If the result is `True`, go to step 11.
   - If the result is `False`, go to step 9. If you already tried step 9, go to step 10. If you already tried step 10, stop and ask the user which folder the installer used.
9. Install Git for Windows with winget. This command hasn't been tried with this guide yet, so step 10 has another way.
   ```powershell
   winget install --id Git.Git -e --source winget --scope user --accept-package-agreements --accept-source-agreements
   ```
   - When the command ends, run the command of step 8 again.
   - If the result is an error, for example that `winget` is not recognized, go to step 10.
10. Install Git for Windows from its web page. The user does this step.
    1. Open https://git-scm.com/download/win in the browser.
    2. Download the setup file for x64 and open it.
    3. Keep every setting as it is and press **Next** until the installation starts. Windows may ask for an administrator's approval.
    4. When the installation is finished, run the command of step 8 again.
11. Download zigmini. This step only downloads the files. It starts nothing.
    ```powershell
    bun add -g zigmini
    ```
    - When the command ends without a line that starts with `error:`, go to step 12.
    - If a line starts with `error:`, stop and show it to the user.
12. Make the `zigmini` command. Do this once. Bun also makes a `zigmini.exe`, but that one doesn't work in PowerShell.
    ```powershell
    bun "$(Split-Path (bun pm bin -g))\install\global\node_modules\zigmini\src\cli\main.ts" install-command
    ```
    - If the result has the text `command is ready in` and a folder that ends with `\.zigmini\bin`, go to step 13. The command puts this folder first on your PATH and changes nothing else.
    - If nothing appears, the command was already there. Go to step 13.
    - If the result is a list of commands after an error line, this version has no Windows support. Stop and tell the user.
    - If the result is another error, stop and show it to the user.
13. Check the new command. This line uses its full path, so it also works in the current window.
    ```powershell
    & "$env:USERPROFILE\.zigmini\bin\zigmini.cmd" --version
    ```
    - If the result is one version line that starts with a number, the AI's part is done. Go to step 14.
    - If the result is an error, stop. Run step 12 again and show its result to the user.
14. **The user does this step, not the AI.** Open a **new** PowerShell window and run this command. The window that is open now doesn't know the new command yet.
    ```powershell
    zigmini setup
    ```
    - A page opens in the browser. Go on with the next section.
    - If the result says that `zigmini` is not recognized, close every PowerShell window, open a new one and try again.
    - If the result says that Git for Windows is missing, go back to step 8.

## Your part: consent and first start

`zigmini setup` opens a setup page in the browser. If no page opens, copy the address after `Finish setup in the browser page:` from the PowerShell window into the browser. Keep the PowerShell window open until the gateway page appears.

1. **Language**: press **English** or **한국어**.
2. **Permission**: read the permission notice. If you agree, type `동의` into the field and press **Agree**. If you have no Korean keyboard, copy the word from this page and paste it. **Do not agree** ends the setup and installs nothing.
3. **License**: read the summary of the engine license. The full text is under **Read the full license**. Press **Accept**.
4. **Engine**: press **Install**. The page shows Download, License, Check and Ready. If it fails, press **Try again**. Check took about 25 seconds on the PC we tried, because Windows Defender scans the new files. The page shows the seconds.
5. **Start**: press **Start**. The page moves on by itself when the gateway is ready.

The whole setup took a little over two minutes on that PC. A slower PC or connection takes longer.

Then the gateway's own page opens, http://127.0.0.1:8700/setup (**Set up zigmini**):

1. **Model accounts**: sign in to Claude or ChatGPT. More providers are under **Other providers**. A sign-in opens the provider's page. If the page asks for a code or an address, paste it there.
2. The phone (optional): press **Skip for now** if you want to do it later. See [Phone](#phone).
3. **Done**: press **Start chatting**.

Write a first message. The very first answer took about 24 seconds on the PC we tried. Later answers took 5 to 6 seconds. The agent can't answer until you have signed in to a model account.

To check the installation, you or the AI can run this command in a new PowerShell window:

```powershell
zigmini status
```

It works when the lines `gateway` and `bridge` each show `pid` and a number, and the last line contains `HTTP 200` and `omo=ready`. Right after the start, `omo` can show another value. Wait a moment and run the command again.

## Everyday use

Press **Zigmini** in the Start menu, or open http://127.0.0.1:8700 in the browser on the PC. This address works only on the PC itself.

The gateway starts by itself, without a window, every time you sign in to Windows with the account that installed zigmini. After the PC restarts, sign in once. Before that, the gateway doesn't run and the phone can't reach it.

The gateway runs only while that account is signed in. If you sign out of Windows, the gateway and all agent work stop. The gateway starts again when you sign in with the same account. Signing in only with another account doesn't start it.

These commands work in PowerShell, in the Command Prompt and in Git Bash:

| Command | What it does |
|---|---|
| `zigmini status` | Shows whether the gateway runs |
| `zigmini stop` | Stops the gateway and all agent work. Commands that agents left running in the background end too, with every program they started. It starts again at the next sign-in |
| `zigmini start` | Starts it again |
| `zigmini restart` | Restarts it |
| `zigmini doctor` | Checks the installation. The last line names every item with a warning. With `--fix` it repairs only what is wrong |
| `zigmini update` | Installs the newest version |
| `zigmini --version` | Shows the installed version |

The [user manual](manual.md) describes every screen.

## Phone

You need an Android phone. With **Home Wi-Fi only**, the phone connects to the encrypted port (TCP 8702) of the PC. The other methods use the app port (TCP 8701). While the Windows firewall is on, the phone needs one firewall rule for that port, and an administrator has to approve it. Another method uses another port, so Windows may ask again after a change. The rule covers private and domain networks only. On public networks your phone connects [only if you allow it](#in-a-café-or-a-hotel). If the firewall is off, Windows asks nothing.

We checked this with the firewall on, on a test computer with Windows Server 2025. Without the rule the port stays closed. With it, another device on a private network connects. With **Home Wi-Fi only**, a new device connects after you allow it on the PC. We checked the switch for public networks on the same computer. When it's on, a device on the same network connects, and a device on another subnet is blocked. Its rule goes away when you turn the switch off or uninstall zigmini.

We haven't tried these on Windows yet: a real phone and its camera with **Home Wi-Fi only**, Windows 11, **Tailscale**, and choosing Yes or No in the approval window. The test computer approves without showing that window. If something looks different from these steps, stop and check the message on the web page.

1. If you want **Home Wi-Fi only**, or your proxy runs on another computer: check that Windows treats your home network as private. For **Tailscale**, go to step 2. Tailscale makes its own network private, so the PC's Wi-Fi may stay public. We read this in Tailscale's source and haven't tried it on Windows yet.
   ```powershell
   Get-NetConnectionProfile | Select-Object Name, NetworkCategory
   ```
   - If `NetworkCategory` is `Private` or `DomainAuthenticated`, go to step 2.
   - If it is `Public`, and this is your own home network, open the Windows settings, then the network settings, then the properties of this network, and choose the private network profile. Leave a network in a café or a hotel on public. If you want to use your phone there, see [In a café or a hotel](#in-a-café-or-a-hotel) below.
2. On the PC, open http://127.0.0.1:8700 and open **Settings**.
3. Find **External access**, pick one of the choices and press **Change**.
   - **Home Wi-Fi only**: the phone connects when it is on the same network as the PC. The connection is encrypted, and a new phone connects only after you allow it on the PC.
   - **Tailscale**: the phone connects from anywhere. First install [Tailscale](https://tailscale.com/download/windows) on the PC and on the phone, and log in with the same account.
   - **Your own domain (https)**: for people who already run an HTTPS reverse proxy.
4. If the firewall is on, Windows asks for an administrator's approval. Choose Yes. If the administrator account has no password, leave the password field empty. If you don't see the question, look at the taskbar.
   - You can take your time. The web page waits for your answer and then says what happened.
   - If you choose No, your choice is still saved, but the phone connection stays off. To see the question again, press **Ask again**.
   - Zigmini doesn't open the port before the approval.
   - At the first choice, the gateway restarts for a few seconds to turn on the app port.
5. Find **Download the app**. Scan the QR code with the phone's camera, download the app and install it. If Android asks to allow "unknown apps", allow it.
6. Find **Device enrollment**. In the app, press "Enroll with a QR code" and scan this QR code. It works once and for 10 minutes.
7. With **Home Wi-Fi only**, the web page on the PC then shows a request from the new phone. Check that the phone and the PC show the same number and click **Allow**. If the numbers differ, click **Deny**.

A sleeping PC can't answer the phone, and neither can a PC where you have signed out. If you want to use the phone while you are away, stay signed in and set the PC so that it doesn't go to sleep.

### In a café or a hotel

Windows treats the Wi-Fi of a café or a hotel as a public network. With **Home Wi-Fi only**, this is how your phone connects there, too:

1. On the web page of the PC, open **Settings** and find **External access**.
2. Turn on **Allow phones on public networks**. It's off at first.
3. When Windows asks for an administrator's approval, choose Yes. If you choose No, nothing changes and the switch stays off.
4. Turn the switch off when you're done there. Windows asks for approval again.

Good to know:

- Turning it on adds one more firewall rule, `zigmini-phone-public`. It opens only the encrypted port (TCP 8702), and only to devices on the same network (subnet). That includes other people's devices on the same Wi-Fi. A new phone still connects only after you allow it on the PC.
- The unencrypted app port (TCP 8701) is never opened on public networks, so you can't turn the switch on with another method. If you change the method and Windows allows the change, the rule is removed.
- In some places your phone can't connect even with the switch on. Some networks keep devices from reaching each other. It's the same if Windows is set to block all incoming connections on public networks.
- If your antivirus program has a firewall of its own, allow this port there, too.
- Turn the switch off before you go back to a version that doesn't have it. That version doesn't know the rule and leaves it behind when you uninstall.

### An old port that is still open

When you change the method, your phone uses another port. The old port can stay open in the firewall rule. This happens if you chose No in the approval window, if the firewall was off during the change, or if the rule already had the new port. Zigmini doesn't listen on the old port. But if another program uses it, other devices on your network can reach that program.

**External access** then shows **A port you don't use is still open**. `zigmini doctor` warns about it, too.

1. Press **Close the port**. Windows asks for an administrator's approval only after you press it.
2. Choose Yes. Only the port your phone uses now stays open. If you choose No, nothing changes, and the page says so.

Good to know:

- If your phone can't connect because its own port isn't allowed yet, press **Ask again** instead. That one approval opens the new port and closes the old one.
- The switch **Allow phones on public networks** stays as you set it.
- The page doesn't name a port that a phone still uses. For example, you may change from **Home Wi-Fi only** to your own domain. Then TCP 8702 stays open while a phone that you enrolled at home is registered.
- Zigmini changes only its own rules, `zigmini-phone` and `zigmini-phone-public`. Your own rules and those of other programs stay as they are.

## Update

When there is a new version, open **Settings** on the web page, find **Update** and press the **Update** button. **Check now** looks for a new version. This command does the same:

```powershell
zigmini update
```

You can update while an agent is writing. The answer is not cut off. If questions wait for your answer in the inbox, answer them first, because the update doesn't start before that. If the previous update is still cleaning up, the page asks you to try again when it's done, usually within a minute. If the permission notice or the engine license has changed, the page shows the new text, and you must agree to it yourself. If you don't agree, nothing is installed and the version you have now keeps running.

## Not available on Windows yet

- Voice. The voice button at the top of the page can't be pressed, and the **i** beside it says why.
- Attaching files from the computer. You can still tell the agent where a file is.
- Scheduled scripts. The form shows **Script** but doesn't let you choose it. A written instruction can be scheduled.

## Troubleshooting

- **PowerShell says that `zigmini` is not recognized.** The window was open before the command was made. Close it and open a new one. If the error stays, run step 12 of [Install](#install) again.
- **Windows Defender or another antivirus program asks about a file.** Look at the path in the message. `bun.exe` belongs in the folder `.bun\bin` of your user folder, and `zigmini-login.exe` in `.zigmini\bin`. Setup makes `zigmini-login.exe` on your PC, and it starts the gateway when you sign in. Allow the file only if the path matches. Then run `zigmini setup` again. On a company PC, ask the IT department.
- **A black window stays open.** The gateway should run without a window. Note the title of the window and report it in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).
- **PowerShell shows an error about the script policy (execution policy).** This error is about `.ps1` files on your PC. This guide uses none. Copy the command from this page again, and don't change the policy.
- **The setup stops at the engine check.** Press **Try again**. If an antivirus message is open, answer it first.
- **The page http://127.0.0.1:8700 doesn't open.** Check that you are signed in to Windows with the account that installed zigmini. Signing out stops the gateway, and another account doesn't start it. Then run `zigmini status`. If the gateway isn't running, run `zigmini start`.
- **PowerShell says "OMO remains disconnected", or an antivirus program deleted files of the engine.** Install the engine again. Your conversations, settings and sign-ins stay.
  1. Run this command. If it asks for the language, type 1 or 2. It can take a few minutes.
     ```powershell
     zigmini setup --engine-only --accept-license
     ```
  2. Wait a minute, then run `zigmini doctor`. The gateway starts the new engine by itself.
  3. If the command says that the engine is running, it changed nothing. Wait until no work is running, because the next step cuts off running work. Then run `zigmini stop`, the command from step 1, and `zigmini start`.
  4. If the command says that it couldn't download the files again, the engine you had is still there, unchanged. Check the internet connection and run the command from step 1 again.

  When a file is damaged, the command downloads all files of the engine again. It leaves Bun's download cache out, because the cache can hold the same damaged file. Up to 4.1.0-beta the command couldn't repair a file whose content had changed. With such a version, install the latest update first, then run the command.
- **The agent doesn't answer.** Open **Settings**, then **Model accounts**, and check that an account is signed in.
- **The phone can't connect.** Check that the PC is awake and that you are signed in to Windows with the account that installed zigmini. Signing out stops the gateway. For **Home Wi-Fi only**, check that the phone is on the same network and that Windows has the network set to private. Then press **Change** under **External access** again, and choose Yes when Windows asks.
- **Nothing helps.** The logs are in the folder `.zigmini\logs` of your user folder. This command opens it:
  ```powershell
  explorer "$env:USERPROFILE\.zigmini\logs"
  ```
  Logs can contain private values. Remove names, folder paths and tokens before you give them to anyone.

## Uninstall

An AI may do steps 1 and 2 when you ask it to. Decide about step 3 yourself, because it can't be undone.

1. Stop everything. This also removes the start at sign-in, the Start menu entry, the `zigmini` command and its PATH entry.
   ```powershell
   zigmini stop --uninstall
   ```
   - If you connected a phone, Windows asks for an administrator's approval to remove the firewall rule. Press "Yes". The rule for public networks is removed with it. If you press "No", everything else is still removed, and the command that removes the rule later appears on the screen.
2. Remove the package.
   ```powershell
   bun remove -g zigmini
   ```
3. (Only if you don't want your conversations any more) Delete the data. This deletes the conversations, the settings and the engine for good.
   ```powershell
   Remove-Item -Recurse -Force "$env:USERPROFILE\.zigmini"
   ```

The folder `.omo\agent` in your user folder stays. It holds the model sign-ins, and other OMO installations may use it. Bun and Git for Windows stay too. You can remove Git for Windows in the Windows settings if you don't need it.
