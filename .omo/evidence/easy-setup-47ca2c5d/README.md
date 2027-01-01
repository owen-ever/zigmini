# Work 47ca2c5d: an installation that a person who is not a developer gets through

Improvements 1026 to 1035 of `docs/patch-notes-next.md`. This page compares before (dev 8de3a14ff) and after, and says where each proof is.

## What the person does, from nothing to the setup page of the gateway

Counted after the guides (`docs/setup-windows.md`, `docs/setup.md`) for a person whose AI can only talk. A key that only ends a typed line is not counted apart.

| | Windows before | Windows after | Mac before | Mac after |
|---|---|---|---|---|
| Commands typed or pasted | 13 | 0 | up to 14 | 1 |
| PowerShell or Terminal windows the person opens | 2 | 0 | 1 | 1 |
| Before the page opens | open PowerShell, 12 commands, open it again, `zigmini setup` | press the link, **Keep**, open the file, **Run** | open Terminal, all commands | open Terminal (3 keys), paste, Return; **Paste Anyway** where macOS asks |
| In the page | language, type the consent, Agree, license, Install, Start | language, type the consent, Agree, license | the same six | the same four |
| Together | 21 | 8 | up to 21 | 9 (10 with the question of macOS) |
| With an AI that runs commands | the AI did 13 steps, the person opened PowerShell for step 14 | the person does the four things in the page | the same | the same |
| Window closed in the middle | setup ended within 5.15 s; the next start asked the language and the license again | the installation goes on | setup ended within 0.17 s; the next start began at the language | the installation goes on |
| Setup killed in the middle (as by a power cut) | starts over | opened again, it goes on at the same step | starts over | opened again, it goes on at the same step |

## Time of the machine on a fast line

Without the time a person needs to read, type and decide.

| | Before | After |
|---|---|---|
| Windows (GitHub runner, no Git, no Bun): from the first step to the first page | 75 s | 6 to 7 s |
| Windows: from the first step to the gateway's page | 164 s | 95, 108, 97 and 112 s in four runs; 106, 112, 105 and 106 s with a kill in the middle |
| Mac (GitHub runner, no developer tools, no Bun): to the first page | not measured | 7 to 10 s in four runs |
| Mac: to the gateway's page | not measured | 81, 85, 84 and 74 s |

## When something is in the way

What a person is told, and what happens next. Every sentence is in both languages.

| | Before | After |
|---|---|---|
| Slow line, 6 Mbit/s (225 MB to load) | the published version failed after 176 s (one run; its limit of 120 s for this step is in the code, note 728) | finished in 326 s |
| Slow line, 2 Mbit/s | not measured | finished in 920 s |
| The line breaks | not measured | 9 s later: check the connection, press Try again; that finishes it |
| The line is there and brings nothing | not measured | 182 s later: the same; that finishes it |
| No room on the disk | found out while it loaded | before it loads: free 3 GB, press Try again |
| No internet at the start, a wrong or blocked file, a PC or Mac that zigmini does not run on, an old Bun | an error of the program | one sentence and what to do (`after/windows-10-entry-file.txt`, `after/mac-entry-file.txt`) |
| zigmini, Bun or Git is there already | the guide asked the person to check | it is used as it is; a Bun that is too old is renewed |

## Where the proofs are

| What | File |
|---|---|
| Before: every step of the old Windows guide, the close of the window | `before/windows-baseline.txt`, `before/mac-window-close.txt` |
| What Windows shows for a downloaded file (.cmd, .exe, .zip) | `before/windows-entry.txt`, `before/windows-open-cmd.txt` |
| After, a clean Windows from the double click to the uninstall, and with a kill | `after/windows-runner.txt`, `after/windows-runner-interrupted.txt` |
| After, a real Windows 10: session ended, no internet, wrong file, ARM, old Bun | `after/windows-10-setup.txt`, `after/windows-10-entry-file.txt` |
| After, a clean Mac, and the messages of the line | `after/mac-runner.txt`, `after/mac-entry-file.txt` |
| After, setup killed in the middle on a Mac and started again | `after/mac-kill.txt` |
| All three clean computers once more, with everything of this work joined | `after/joined-tree.txt` |
| A slow, a broken and a dead line, and a full disk | `after/mac-limits.txt` |
| The line of the Mac against a downloaded file | `after/mac-paste-and-file.txt` |
| Why the pictures of the Mac runner show pages without words | `after/mac-safari.txt` |
| Tests, types, mutants and each commit on its own | `joined-checks.txt`, `android-recheck.txt` |
| An update from an old version does not break on the new files | `after/names-during-an-update.txt` |
| Sign-in panel | `login/README.md` |
| Guide of the first setup, every state | `guide/states.md`, `guide/states-setup.md`, `guide/setup-play.json` |
| Phone app: windows of a real installation, screens | `phone/emulator/windows.md`, `phone/research.md`, `phone/screens/README.md` |
| Attached files on Windows | `attach/report.md` |
| Thinking level | `reasoning/contract.md`, `reasoning/android/report.md` |

Pictures are not in the repository.

## Not checked

- Windows 11, and a PC where SmartScreen has never seen the file (the runner showed the small security window, not the blue one).
- A Mac at home that never had developer tools, and the question of macOS 26.4 about pasted text. The picture of it follows Apple's page.
- A Samsung phone, and Android older than 17. The windows were read on an emulator with Android 17.
- A sign-in with a real account. The sign-in ran on the gateway with a fake provider.
- How the pages look in Safari. The Mac of GitHub draws no words on any page, so the pictures are of Chrome. Safari has the words of the pages.
- A thinking level picked in a new session before its first message, when the engine starts again in between. Only a restart of the gateway was tested.
