# The guide of the first setup: every state of the installer page

Work 47ca2c5d. The list is `GUIDE.installer` in `web/setup-guide.js`, the texts are `web/i18n/setup-guide.js`. This table is made from both.
A line of the bubble reads: what kind of moment it is / the sentence of the state / what goes with the kind. The close button is named "Close this guide" / "안내 닫기".
The bubble keeps off every control that can be pressed or filled in (`CONTROLS` in `web/setup-guide.js`), and off what a state names besides ("bubble keeps off" below).

| State (name the page gives) | Kind | Shines on | English | Korean | Why no guide |
|---|---|---|---|---|---|
| `language` | none | | | | Two buttons, each in its own language, are the whole step, and before the choice the guide has no language to speak in. |
| `consent` | read | `#notice`<br>bubble keeps off: `#step-consent .head, #step-consent .field, #step-consent .foot` | Read this first / This is what zigmini may do on this computer. Below it you can agree or not agree. / Take your time. Nothing goes on until you answer. | 먼저 읽어 보세요 / 지그미니가 이 컴퓨터에서 할 수 있는 일입니다. 아래에서 동의하거나 동의하지 않을 수 있습니다. / 천천히 읽으세요. 답하기 전에는 아무것도 진행되지 않습니다. | |
| `license` | read | `#step-license .license`<br>bubble keeps off: `#step-license .head, #step-license .foot` | Read this first / This is the license of the engine that zigmini uses. Below it you can accept it or not accept it. / Take your time. Nothing goes on until you answer. | 먼저 읽어 보세요 / 지그미니가 쓰는 엔진의 라이선스입니다. 아래에서 동의하거나 동의하지 않을 수 있습니다. / 천천히 읽으세요. 답하기 전에는 아무것도 진행되지 않습니다. | |
| `install.begin` | wait | `#phases, #install-progress, #install-wait` | Please wait / The installation is starting. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 설치를 시작하고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.git` | wait | `#phases, #install-progress, #install-wait` | Please wait / Getting a helper program that zigmini needs. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 지그미니에 필요한 도우미 프로그램을 받고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.git` after 2 min | wait, longer than usual | same place | This is taking longer than usual / Getting a helper program that zigmini needs. / You still don't have to press anything. Keep this page open and check that this computer is connected to the internet. If your antivirus program asks about a file of zigmini or about bun.exe, allow it. | 평소보다 오래 걸리고 있습니다 / 지그미니에 필요한 도우미 프로그램을 받고 있습니다. / 아직 아무것도 누르지 않아도 됩니다. 이 화면을 열어 두고, 컴퓨터가 인터넷에 연결되어 있는지 확인하세요. 백신 프로그램이 지그미니의 파일이나 bun.exe에 대해 물으면 허용하세요. | |
| `install.download` | wait | `#phases, #install-progress, #install-wait` | Please wait / Downloading what zigmini needs to run. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 지그미니를 실행하는 데 필요한 것을 내려받고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.download` after 4 min | wait, longer than usual | same place | This is taking longer than usual / Downloading what zigmini needs to run. / You still don't have to press anything. Keep this page open and check that this computer is connected to the internet. | 평소보다 오래 걸리고 있습니다 / 지그미니를 실행하는 데 필요한 것을 내려받고 있습니다. / 아직 아무것도 누르지 않아도 됩니다. 이 화면을 열어 두고, 컴퓨터가 인터넷에 연결되어 있는지 확인하세요. | |
| `install.license` | wait | `#phases, #install-progress, #install-wait` | Please wait / Saving that you accepted the license. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 라이선스에 동의한 것을 기록하고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.check` | wait | `#phases, #install-progress, #install-wait` | Please wait / Checking that zigmini runs on this computer. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 이 컴퓨터에서 지그미니가 실행되는지 확인하고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.check` after 3 min | wait, longer than usual | same place | This is taking longer than usual / Checking that zigmini runs on this computer. / You still don't have to press anything. Keep this page open. If your antivirus program asks about a file of zigmini or about bun.exe, allow it. | 평소보다 오래 걸리고 있습니다 / 이 컴퓨터에서 지그미니가 실행되는지 확인하고 있습니다. / 아직 아무것도 누르지 않아도 됩니다. 이 화면을 열어 두세요. 백신 프로그램이 지그미니의 파일이나 bun.exe에 대해 물으면 허용하세요. | |
| `install.ready` | wait | `#phases, #install-progress, #install-wait` | Please wait / Finishing the installation. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 설치를 마무리하고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `install.failed.offline` | press | `#install-go`<br>bubble keeps off: `#install-error` | Press this button / It starts the download again. Press it when this computer is connected to the internet. | 이 버튼을 누르세요 / 내려받기를 다시 시작합니다. 컴퓨터가 인터넷에 연결된 뒤에 누르세요. | |
| `install.failed.disk` | press | `#install-go`<br>bubble keeps off: `#install-error` | Press this button / It starts the installation again. Press it after you made room on the disk. | 이 버튼을 누르세요 / 설치를 다시 시작합니다. 디스크에 빈 공간을 만든 뒤에 누르세요. | |
| `install.failed.blocked` | press | `#install-go`<br>bubble keeps off: `#install-error` | Press this button / It starts the installation again. Press it after you allowed the file of zigmini in your antivirus program. | 이 버튼을 누르세요 / 설치를 다시 시작합니다. 백신 프로그램에서 지그미니의 파일을 허용한 뒤에 누르세요. | |
| `install.failed.other` | press | `#install-go`<br>bubble keeps off: `#install-error` | Press this button / It starts the installation again. | 이 버튼을 누르세요 / 설치를 다시 시작합니다. | |
| `start.wait` | wait | `#start-wait` | Please wait / Starting zigmini. / You don't have to press anything. It goes on by itself. | 기다려 주세요 / 지그미니를 켜고 있습니다. / 아무것도 누르지 않아도 됩니다. 저절로 다음으로 넘어갑니다. | |
| `start.wait` after 2 min | wait, longer than usual | same place | This is taking longer than usual / Starting zigmini. / You still don't have to press anything. Keep this page open. If your antivirus program asks about a file of zigmini or about bun.exe, allow it. | 평소보다 오래 걸리고 있습니다 / 지그미니를 켜고 있습니다. / 아직 아무것도 누르지 않아도 됩니다. 이 화면을 열어 두세요. 백신 프로그램이 지그미니의 파일이나 bun.exe에 대해 물으면 허용하세요. | |
| `start.failed` | press | `#start-go`<br>bubble keeps off: `#start-error` | Press this button / It tries to start zigmini again. | 이 버튼을 누르세요 / 지그미니를 다시 켜 봅니다. | |
| `done` | done | `#start-wait` | Done / zigmini is installed and running. The next page opens by itself. | 끝났습니다 / 지그미니를 설치했고, 지금 켜져 있습니다. 다음 화면은 저절로 열립니다. | |
| `end.declined` | none | | | | The person said no. The page says in two lines that nothing happens, and a guide there would urge. |
| `end.license` | none | | | | The person said no. The page says in two lines how to go on later, and a guide there would urge. |
| `end.stopped` | read | `#end-body` | Nothing to press on this page / Do what the lit sentence says. You do it outside this browser window. | 이 화면에서 누를 것은 없습니다 / 밝게 표시된 문장대로 해 주세요. 이 브라우저 창 밖에서 하는 일입니다. | |

## Layout
Layout: the guide over the installer page - one layer over the whole page that frames one place and takes no press or key -> an overlay in one fixed layer (pattern page not fetched: time first); scroll owner: `main` of the page, unchanged, the layer itself never scrolls; anti-patterns: a shade that takes presses, a bubble over what it shines on, over a control or over the title and the answers of a step to read, a second scroll container.

## States of the guide itself
| State, and what decides it | The person sees | Next action offered | Must not show |
|---|---|---|---|
| Unknown: the page has named no state yet (first answer of the setup server pending) | the page alone | none | a guide of any step |
| No guide: the state's kind is "none", or the list does not hold the name | the page alone | what the page offers | a guide |
| Shown: press, wait, read or done | the page dimmed around one place, a ring on it, the bubble beside it | press: the one button; wait and done: nothing; read: the answers of the step | a bubble over the place or over the answers; a mark that turns for anything but a wait |
| Longer than usual: a wait has passed its limit (git 2 min, download 4 min, check 3 min, start 2 min) | the same place, the first line says it takes longer than usual, the last says what to do | nothing to press | an expected time |
| Closed: the close button or Escape, kept for this tab | the page alone, which goes on | what the page offers | the guide again for the same step while it asks for the same kind of thing |
| The place is not on the page (a button that comes after a failure is not drawn yet) | the page alone | none | a ring on nothing |
