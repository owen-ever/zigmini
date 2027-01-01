English | [한국어](setup-windows.ko.md)

# zigmini setup guide for Windows

This guide shows how to put zigmini, a gateway for AI agents, on a Windows PC. You don't have to be a developer. You open one file, and everything else happens in your browser. For a Mac, see the [Mac setup guide](setup.md). For an overview, see the [README](../README.md).

## Contents

1. [Requirements](#requirements) and [Permission notice](#permission-notice): read them before you start.
2. [Install](#install): what you see and what you press, in order.
3. [Text for your AI](#text-for-your-ai) and [Rules for the AI](#rules-for-the-ai): if you want an AI to help you.
4. [Everyday use](#everyday-use), [Phone](#phone) and [Update](#update).
5. [Not available on Windows yet](#not-available-on-windows-yet) and [Troubleshooting](#troubleshooting).
6. [Uninstall](#uninstall).
7. [Commands](#commands): only for people who know a terminal.

## Requirements

- A PC with Windows 10 (version 22H2) or Windows 11 and an Intel or AMD processor (x64). We haven't checked this installation on Windows 11 yet. PCs with an ARM processor don't work.
- 3 GB of free disk space.
- A Claude or ChatGPT subscription, or an API key of an AI company.
- If you want to use your phone, too: an Android phone.

You don't need an administrator for the installation. If you connect a phone later, Windows asks for an administrator's approval once.

## Permission notice

The agent can do everything on this PC that your own Windows account can do. It can read, change and delete all your files, including the desktop, documents and pictures. It doesn't ask you each time, and nothing keeps it inside a closed-off area. A request from a phone that you registered runs the same way. (The technical name of this setting is `full-access`.)

The setup page shows the full notice. The engine is installed and the agent starts only after you type `동의` ("I agree") there yourself. This step can't be skipped. Opening the file or the page agrees to nothing.

## Install

1. Press this link: **[Download the installation file](https://github.com/owen-ever/zigmini/releases/download/setup/zigmini-setup.cmd)**. The browser saves the file `zigmini-setup.cmd`.

   The browser may say that the file could harm your device. Press **Keep**. The words can differ a little from the picture. If you only see the warning, point at the file in the list of downloads, press the three dots and look for **Keep** there.

   ![The browser asks about the downloaded file. Keep is marked as the button to press.](images/setup-windows-download.en.svg)

2. Open the file. Press it in the list of downloads, or double-click it in your Downloads folder.

   Windows shows a small window, **Open File - Security Warning**. It appears because the file has no paid signature. Press **Run**. **Cancel** is already selected, so don't press Enter.

   ![The window Open File - Security Warning. Run is marked as the button to press, and Cancel is already selected.](images/setup-windows-warning.en.svg)

3. A window with text appears. You don't have to press anything there. After a minute or two your browser opens. Then you can close the window with the text.

   ![The window with text. There is nothing to press in it.](images/setup-windows-progress.en.svg)

4. Go on in the browser:
   1. **Language**: press **English** or **한국어**.
   2. **Permission**: read the notice. If you agree, type `동의` and press **Agree**. Without a Korean keyboard, copy the word from this guide and paste it.
   3. **License**: read the summary and press **Accept**.

   Now the installation runs by itself and then starts the program. This takes a few minutes, and you don't have to press anything. It goes on even if you close the window or the tab.

5. The page **Set up zigmini** opens:
   1. **Model accounts**: sign in to Claude or ChatGPT. Other companies and API keys are under **Other providers**.
   2. The phone: press **Skip for now** if you want to do it later. The steps are under [Phone](#phone).
   3. **Done**: press **Start chatting**.

Write your first message. The very first answer can take longer than the later ones.

**If anything stops, open the same file again.** It goes on where it stopped. If the page shows **Try again**, press that first.

If you press **Do not agree**, nothing starts, and Zigmini does nothing on this PC. The files that were downloaded before that page stay until you [uninstall](#uninstall) them.

What the installation puts on your PC:

- The program itself and Bun, which runs it. A Bun you already have stays if it's new enough.
- Git, a helper program, in zigmini's own folder. This happens only if the PC has none that works.
- **Zigmini** on the desktop and in the Start menu. Both open the web page.
- The start at sign-in, so that you don't have to start anything yourself.

## Text for your AI

Any AI can help you, also a chat AI that can't do anything on your PC. Copy this text and paste it there:

```text
Help me install zigmini, an AI agent gateway, on this Windows PC. I'm not a developer.
Follow the part "Rules for the AI" in this guide: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
If you can run commands on this PC, run the installation command from that part yourself.
If you can't, give me this link and tell me what to press, one window at a time: https://github.com/owen-ever/zigmini/releases/download/setup/zigmini-setup.cmd
Don't ask me to open PowerShell or any other window for commands.
The permission, the license and the sign-ins on the setup page are mine. Don't do them for me.
```

## Rules for the AI

This part is for the AI that helps. The person reads the parts above.

- **If you can run commands on this PC,** run this line in PowerShell:
  ```powershell
  curl.exe -fsSL -o "$env:TEMP\zigmini-setup.cmd" https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/windows/zigmini-setup.cmd; $env:ZIGMINI_NO_PAUSE = '1'; cmd.exe /c "$env:TEMP\zigmini-setup.cmd"
  ```
  - Exit code `0`: the setup page is open in the person's browser. Tell the person to go on there with step 4 of [Install](#install).
  - Exit code `2`: this PC isn't supported. Show the text to the person and stop.
  - Exit code `1`: the text says why. Solve that, then run the same line again. It goes on where it stopped.
- **If you can't run commands,** give the person the download link from step 1 of [Install](#install). Explain the windows of steps 1 to 3 one at a time and wait for the answer each time. Never let the person open PowerShell, the Command Prompt or Terminal.
- Opening the page agrees to nothing. Never type the consent, accept the license or sign in, and don't operate the setup page. Those are the person's own decisions.
- Don't turn off the antivirus program and don't delete files to get past an error.
- To check the result, run `zigmini status`. It works when `gateway` and `bridge` each show `pid` and a number, and the last line contains `HTTP 200` and `omo=ready`. Right after the start, `omo` can show another value for a moment.
- A window that was open before the installation doesn't know the command `zigmini` yet. This line always works: `& "$env:USERPROFILE\.zigmini\bin\zigmini.cmd" status`

## Everyday use

Open **Zigmini** on the desktop or in the Start menu. The web page opens in your browser. Its address is http://127.0.0.1:8700, and it works only on this PC.

Zigmini starts by itself, without a window, when you sign in to Windows with the account that installed it. It runs only while that account is signed in. If you sign out, it stops, and so does all agent work. It starts again when you sign in. Another account doesn't start it.

If the page doesn't open, open the installation file again. It starts everything and opens the page. If you don't have the file any more, [download it again](#install).

The [user manual](manual.md) describes every screen.

## Phone

You need an Android phone. With **Home Wi-Fi only**, the phone connects to the encrypted port (TCP 8702) of the PC. The other methods use the app port (TCP 8701). While the Windows firewall is on, the phone needs one firewall rule for that port, and an administrator has to approve it. Another method uses another port, so Windows may ask again after a change. The rule covers private and domain networks only. On public networks your phone connects [only if you allow it](#in-a-café-or-a-hotel). If the firewall is off, Windows asks nothing.

We checked this with the firewall on, on a test computer with Windows Server 2025. Without the rule the port stays closed. With it, another device on a private network connects. With **Home Wi-Fi only**, a new device connects after you allow it on the PC. We checked the switch for public networks on the same computer. When it's on, a device on the same network connects, and a device on another subnet is blocked. Its rule goes away when you turn the switch off or uninstall zigmini.

We haven't tried these on Windows yet: a real phone and its camera with **Home Wi-Fi only**, Windows 11, **Tailscale**, and choosing Yes or No in the approval window. The test computer approves without showing that window. If something looks different from these steps, stop and check the message on the web page.

1. If you want **Home Wi-Fi only**, or your proxy runs on another computer: check that Windows treats your home network as private. For **Tailscale**, go to step 2. Tailscale makes its own network private, so the PC's Wi-Fi may stay public. We read this in Tailscale's source and haven't tried it on Windows yet.
   - Open **Start**, then **Settings**, then **Network & internet**. Select **Wi-Fi** and then the network you're connected to. With a cable, select **Ethernet**.
   - Look under **Network profile type**. If **Private network** is selected, go to step 2.
   - If **Public network** is selected, and this is your own home network, select **Private network**. Other devices on this network can then find your PC, so do this only where you trust the people and the devices.
   - Leave a network in a café or a hotel on public. If you want to use your phone there, see [In a café or a hotel](#in-a-café-or-a-hotel) below.

   Microsoft describes these steps for Windows 10 and Windows 11: [Make a network public or private](https://support.microsoft.com/en-us/windows/experience/connectivity-networking/essential-network-settings-and-tasks-in-windows). On Windows 10 the words can differ a little.
2. On the PC, open http://127.0.0.1:8700 and open **Settings**.
3. Find **External access**, pick one of the choices and press **Change**.
   - **Home Wi-Fi only**: the phone connects when it is on the same network as the PC. The connection is encrypted, and a new phone connects only after you allow it on the PC.
   - **Tailscale**: the phone connects from anywhere. First install [Tailscale](https://tailscale.com/download/windows) on the PC and on the phone, and log in with the same account.
   - **Your own domain (https)**: for people who already run an HTTPS reverse proxy.
4. If the firewall is on, Windows asks for an administrator's approval. Choose Yes. If the administrator account has no password, leave the password field empty. If you don't see the question, look at the taskbar.
   - You can take your time. The web page waits for your answer and then says what happened.
   - If you choose No, your choice is still saved, but the phone connection stays off. To see the question again, press **Ask again**.
   - Zigmini doesn't open the port before the approval.
   - The first choice turns on the connection for your phone. For that, the program restarts for a few seconds.
5. Install the app and connect it: [The app on your Android phone](phone-app.md). That guide shows every window, from the first QR code to the number you compare on the phone and the PC.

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

When there is a new version, open **Settings** on the web page, find **Update** and press the **Update** button. **Check now** looks for a new version.

You can update while an agent is writing. The answer is not cut off. If questions wait for your answer in the inbox, answer them first, because the update doesn't start before that. If the previous update is still cleaning up, the page asks you to try again when it's done, usually within a minute. If the permission notice or the engine license has changed, the page shows the new text, and you must agree to it yourself. If you don't agree, nothing is installed and the version you have now keeps running.

## Not available on Windows yet

- Voice. The voice button at the top of the page can't be pressed, and the **i** beside it says why.
- Attaching files from the computer. You can still tell the agent where a file is.
- Scheduled scripts. The form shows **Script** but doesn't let you choose it. A written instruction can be scheduled.

## Troubleshooting

- **The installation stopped, or the page doesn't open.** Open the installation file again. It goes on where it stopped. If that doesn't help, restart the PC and open the file once more. Check that you're signed in to Windows with the account that installed zigmini.
- **The browser or Windows warns you about the file.** The file has no paid signature, so Windows can't name its publisher. Open it only if you got it from the link in this guide.
- **Windows Defender or another antivirus program asks about a file.** Look at where the file is. `bun.exe` belongs in the folder `.bun\bin` of your user folder, and `zigmini-login.exe` in `.zigmini\bin`. Setup makes `zigmini-login.exe` on your PC, and it starts the gateway when you sign in. Allow the file only if the place matches. Then press **Try again** on the page, or open the installation file again. On a company PC, ask the IT department.
- **The installation page shows a problem.** Do what it says and press **Try again**. If that doesn't help, open **Details** and show the text to the AI that helps you.
- **A black window stays open.** You may close the window of the installation once your browser has opened. At any other time Zigmini runs without a window. Note the title of the window and report it in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).
- **The agent doesn't answer.** Open **Settings**, then **Model accounts**, and check that an account is signed in.
- **The phone can't connect.** Check that the PC is awake and that you are signed in to Windows with the account that installed zigmini. Signing out stops the gateway. For **Home Wi-Fi only**, check that the phone is on the same network and that Windows has the network set to private. Then press **Change** under **External access** again, and choose Yes when Windows asks.
- **The web page stays disconnected for a long time, or an antivirus program deleted files of the engine.** The engine has to be installed again. Your conversations, settings and sign-ins stay. Give this text to an AI that can run commands on this PC:
  ```text
  Repair the engine of zigmini, an AI agent gateway, on this Windows PC.
  Follow the part "Repair the engine" in this guide: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
  ```
- **Nothing helps.** The records of what happened are in the folder `.zigmini\logs` of your user folder. To open it, open File Explorer, press the address line at the top, paste `%USERPROFILE%\.zigmini\logs` and press Enter. These files can contain private values. Remove names, folder names and keys before you give them to anyone.

### Repair the engine

This part is for the AI that helps, or for people who know a terminal.

1. Run this command. It asks for the language if you leave out `--lang`. If it asks about the engine license, let the person decide. It can take a few minutes.
   ```powershell
   zigmini setup --engine-only --lang en
   ```
2. Wait a minute, then run `zigmini doctor`. The gateway starts the new engine by itself.
3. If the command says that the engine is running, it changed nothing. Wait until no work is running, because the next step cuts off running work. Then run `zigmini stop`, the command from step 1, and `zigmini start`.
4. If the command says that it couldn't download the files again, the engine you had is still there, unchanged. Check the internet connection and run the command from step 1 again.

When a file is damaged, the command downloads all files of the engine again. It leaves Bun's download cache out, because the cache can hold the same damaged file. Up to 4.1.0-beta the command couldn't repair a file whose content had changed. With such a version, install the latest update first, then run the command.

## Uninstall

This still needs commands. Give this text to an AI that can run commands on this PC:

```text
Remove zigmini, an AI agent gateway, from this Windows PC.
Follow the part "Uninstall" in this guide: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.md
Ask me before step 3, because it deletes my conversations and settings for good.
```

The commands for that AI, in PowerShell:

1. Stop everything. This also removes the start at sign-in, **Zigmini** on the desktop and in the Start menu, and the command `zigmini`.
   ```powershell
   & "$env:USERPROFILE\.zigmini\bin\zigmini.cmd" stop --uninstall
   ```
   - If a phone was connected, Windows asks for an administrator's approval to remove the firewall rule. The person presses "Yes". The rule for public networks is removed with it. With "No", everything else is still removed, and the command that removes the rule later appears on the screen.
2. Remove the package. If Bun is installed in another place, use `bun remove -g zigmini`.
   ```powershell
   & "$env:USERPROFILE\.bun\bin\bun.exe" remove -g zigmini
   ```
3. Only if the person doesn't want the conversations any more: delete the data. This deletes the conversations, the settings, the engine and zigmini's own Git for good.
   ```powershell
   Remove-Item -Recurse -Force "$env:USERPROFILE\.zigmini"
   ```

The folder `.omo\agent` in the user folder stays. It holds the model sign-ins, and other OMO installations may use it. Bun stays too, and so does a Git that was on the PC before.

## Commands

This part is for people who know a terminal. You don't need it for everyday use. The commands work in PowerShell, in the Command Prompt and in Git Bash:

| Command | What it does |
|---|---|
| `zigmini setup` | Installs, or goes on with an installation that stopped. With `--detach` the command ends once the page is open |
| `zigmini status` | Shows whether the gateway runs |
| `zigmini stop` | Stops the gateway and all agent work. Commands that agents left running in the background end too, with every program they started. It starts again at the next sign-in |
| `zigmini start` | Starts it again |
| `zigmini restart` | Restarts it |
| `zigmini doctor` | Checks the installation. The last line names every item with a warning. With `--fix` it repairs only what is wrong |
| `zigmini update` | Installs the newest version |
| `zigmini --version` | Shows the installed version |

[More commands](setup.md#commands) and the [options of setup](setup.md#install-without-the-browser) are in the Mac setup guide. Most of them work the same on Windows.
