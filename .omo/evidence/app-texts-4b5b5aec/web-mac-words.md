# 웹 화면의 Mac 전용 문구와 Windows 표시 여부

대상: app-texts-4b5b5aec 작업 트리, 커밋 9c8e54a16. 코드 읽기만 했고 Windows에서 실행해 확인하지는 않았습니다. 문구 1건은 번역 키 1개, 서버 문장 1개, 설명서 줄(한·영 짝) 1개입니다.

이 목록을 만든 뒤에 개선 1071이 설명서의 4줄을 고쳤습니다(`docs/manual.ko.md` 1230, 1231, 1232, 1240행과 그 영어 짝). 그래서 지금 남은 것은 웹의 글 1건과 설명서 40줄이고, 노트 1073에 적었습니다.

## 건수

| 묶음 | 전체 | Windows에서 보이고 틀림 | 문제없음 |
|---|---|---|---|
| web/i18n/*.js 번역 키 | 25 | 1 | 24 |
| 그 밖의 web 코드 | 2 | 0 | 2 |
| 서버가 웹에 보내는 문장 | 20 | 0 | 20 |
| 설명서(설정 > 매뉴얼) | 54 | 44 | 10 |
| 합계 | 101 | 45 | 56 |

## 1. Windows에서 보이고 틀린 문구 (45건)

근거 **M**: 설명서 버튼에는 조건이 없고(web/index.html:225,345), 서버는 OS 구분 없이 docs/manual*.md를 그대로 보내며(src/manual.ts:34-48), web/manual.js:13-19에도 단어 치환이나 Windows 분기가 없습니다. 설명서 줄은 해당 부분만 잘라 적었습니다.

| 파일:행 · 키 | 한국어 | 영어 | 보이는 곳 | Windows에서 보이는 근거 |
|---|---|---|---|---|
| web/i18n/schedules.js:98,211 `schedules.error.secret_in_script` | 내용에 비밀 값으로 보이는 글이 있어 저장하지 않았습니다. 비밀 값은 스크립트가 실행할 때 파일이나 키체인에서 읽게 하세요. | Not saved: the content looks like it holds a secret. Let the script read secrets from a file or the keychain when it runs. | 설정 > 예약 실행의 저장 오류(글 지시문에 비밀 값이 있을 때) | 글 지시문도 검사함(src/schedule/api.ts:86-87), Windows 분기 없이 표시(web/schedules.js:144-148, web/i18n/schedules.js에 @windows 없음) |
| docs/manual.ko.md:7 / manual.md:7 | zigmini는 맥에서 도는 개인 AI 에이전트 게이트웨이입니다. 사용자는 에이전트와 대화하고, 작업을 맡기고, 알림을 받습니… | …ent gateway that runs on your Mac. You talk with the agent, give it work, and ge… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:13 / manual.md:13 | 웹 화면 \| 맥의 브라우저에서 엽니다. 대화, 확인함, 작업 상태, 설정을 모두 씁니다. \| | …\| Open it in a browser on the Mac. It has chat, the inbox, work status and setti… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:18 / manual.md:18 | 설치가 끝나면 맥의 브라우저에 "zigmini 설정" 화면이 열립니다. 아래 순서대로 하면 바로 쓸 수 있습니다. | …up zigmini" page opens in the Mac's browser. Follow these steps and you're ready… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:215 / manual.md:215 | `/기기` \| 등록된 기기 목록을 보여 줍니다. 맥에서만 됩니다. \| | `/기기` \| Lists registered devices. Mac only. \| | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:216 / manual.md:216 | `/기기 삭제 <번호>` \| 그 번호의 등록된 기기를 삭제합니다. 맥에서만 됩니다. \| | `/기기 삭제 <number>` \| Deletes the registered device with that number. Mac only. \| | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:314 / manual.md:318 | 이 Mac의 파일 | Files on this Mac | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345. 파일 첨부 자체가 Windows에 없음(src/main.ts:304) |
| docs/manual.ko.md:316 / manual.md:320 | …`를 입력합니다. 파일용 버튼은 따로 없습니다. "이 Mac의 파일" 창은 게이트웨이가 실행되는 Mac의 파일을 보여 줍니다.… | …or files. The **Files on this Mac** picker lists files on the Mac that runs the … | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345. 파일 첨부 자체가 Windows에 없음(src/main.ts:304) |
| docs/manual.ko.md:336 / manual.md:340 | … 이 도구는 해당 대화에 허용된 파일만 열고 경로를 받지 않습니다. 따라서 에이전트가 이 도구로 Mac을 둘러볼 수 없습니다. | … conversation. It can't take a path, so an agent can't use it to browse the Mac. | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:344 / manual.md:348 | 텍스트 전용 모델 \| 페이지 텍스트와 이 Mac에서 수행한 OCR 결과 \| "OCR 텍스트" \| | Text-only model \| Page text plus OCR on this Mac \| **OCR text** \| | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:348 / manual.md:352 | …지울 수 없습니다. 정리는 직접 요청할 때만 진행하며 파일을 macOS 휴지통으로 옮깁니다. 자동으로 삭제하는 일은 없습니다. | …for it and moves the files to the macOS Trash. Nothing is deleted automatically. | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:350 / manual.md:354 | "Mac 접근 권한이 없습니다."가 보이면 macOS 개인정보 보호가 그 위치를 막은 것입니다. 다른 위치는 그대로 쓸 수 있… | If a row or chip says **Mac access denied**, macOS privacy protection blocked th… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:352 / manual.md:356 | 구형 게이트웨이에서는 "이 게이트웨이는 Mac 파일 첨부를 지원하지 않습니다."가 보입니다. 구형 앱은 받은 파일의 이름을 `… | …This gateway does not support Mac file attachments.** An older app that receives… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:368 / manual.md:372 | …채 단어를 골라 바꿀 수 있습니다. 키보드로 고른 글(Cmd+A, Shift+방향키)과 API 키처럼 가려진 칸의 글은 어디서… | …you select with the keyboard (Cmd+A, Shift with an arrow key) and text in hidden… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:606 / manual.md:610 | …니다. 스위치를 켠 값만 `zigmini scan`을 통과합니다. 이 맥의 홈 경로나 계정 이름과 같은 값은 켤 수 없습니다. | … scan`. A value equal to this Mac's home path or account name can't be switched … | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:607 / manual.md:611 | …Android에서 확인을 거쳐 지울 수 있습니다. 이 맥의 홈 경로와 계정 이름 행은 자동 항목이며 고칠 수 없습니다. 상태 … | …a confirmation. Rows for this Mac's home path and account name are automatic and… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:621 / manual.md:625 | …문이 보입니다. 입력란에 동의를 입력해야 진행합니다. 맥 자체의 웹 화면에서만 됩니다. 원격 주소로 연 화면에서는 답할 수 없… | …s only in the web page on the Mac itself; a page opened through a remote address… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:622 / manual.md:626 | 공유 데이터 형식 변경 \| 변경 내용을 보여 주고, 맥 자체의 웹 화면에서 확인을 받습니다. \| | …The changes are shown and you confirm them, in the web page on the Mac itself. \| | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:639 / manual.md:643 | …setup`)의 첫 단계도 이 항목입니다. 계정은 이 맥의 엔진 에이전트 폴더(기본 `~/.omo/agent`)에 저장됩니다. | …ts are stored in the engine's agent folder on this Mac (default `~/.omo/agent`). | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:690 / manual.md:694 | …이는 아직 그 코드를 보여 주지 못합니다. 이 방식은 맥의 터미널 앱에서 합니다. 이 표시가 붙은 버튼을 누르면 이 맥에서 쓸… | …teway can't show yet. Use the Terminal app on the Mac for it. Click the button w… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:691 / manual.md:695 | 로그인, 키 입력, 계정 변경은 맥 자체의 이 웹 화면(`http://127.0.0.1`)과, 4.11의 제한 안에서 폰 앱에… | … only in this web page on the Mac itself (http://127.0.0.1) and, with the limits… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:727 / manual.md:731 | …방식을 고릅니다. 폰을 등록하기 전에 먼저 고르세요. 맥에서 연 웹 화면(`http://127.0.0.1`)에서만 바꿀 수 있… | … can change it only in the web page opened on the Mac itself (http://127.0.0.1). | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:732 / manual.md:736 | Tailscale \| 맥과 폰에 Tailscale을 설치하고 같은 계정으로 로그인합니다. \| | …le \| Install Tailscale on the Mac and the phone, logged in to the same account. … | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:776 / manual.md:780 | …르고 "선택한 항목 정리"를 누릅니다. 파일과 폴더는 macOS 휴지통으로 갑니다. 머지하고 끝난 작업의 worktree는 게… | …. Files and folders go to the macOS Trash. The gateway removes the worktree of a… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:782 / manual.md:786 | …문은 그 글이 그대로 작업의 지시가 되고, 스크립트는 맥에서 실행되어 그 출력이 지시가 됩니다. 새로 설치하면 예약이 하나도 … | …r a Script, which runs on the Mac and whose output becomes the instruction. A ne… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:792 / manual.md:796 | 그 시각에 게이트웨이가 꺼져 있거나 맥이 잠들어 있었다면, 30분 안으로 늦은 실행은 그대로 돕니다. 그보다 늦으면 놓침으로 … | If the gateway was off or asleep at the set time, a run that is at most 30 minut… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:830 / manual.md:834 | 스크립트는 이 맥 사용자 권한으로 사람 없이 실행됩니다. 비밀 값은 스크립트에 쓰지 말고 실행할 때 파일이나 키체인에서 읽게 … | A script runs with this Mac user's permissions and nobody watches it. Don't writ… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:923 / manual.md:927 | …설정의 **정리**에 후보로 보이고, 거기서 확인해야 macOS 휴지통으로 옮겨집니다. 교체 버튼은 없습니다. 옛 파일을 지우… | …candidate, and it goes to the macOS Trash only after you confirm there. There's … | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:925 / manual.md:929 | …에 30일 둡니다. 그 뒤에는 설정의 **정리**에서 macOS 휴지통으로 옮길 수 있습니다. 진행 중인 턴이나 열린 질문이 … | … Settings offers them for the macOS Trash. You can't delete during a running tur… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:981 / manual.md:985 | … 확인.** **요청 취소**와 **내려받기**는 이 맥의 웹 화면이나 승인된 기기에서만 동작합니다. 웹 화면은 에이전트 도구… | …nly from the web page on this Mac or from an approved device. The page proves it… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1178 / manual.md:1182 | 음성 설치와 켜기, 끄기는 맥의 웹 화면에서 합니다. | Install voice and turn it on or off from the Mac's web screen. | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345. 음성 자체가 Windows에 없음(src/runtime/platform.ts:38) |
| docs/manual.ko.md:1184 / manual.md:1188 | Mac 파일 | Mac files | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345. 파일 첨부 자체가 Windows에 없음(src/main.ts:304) |
| docs/manual.ko.md:1186 / manual.md:1190 | 입력창에 `@`를 입력하면 "현재 게이트웨이 Mac 파일" 시트가 열립니다. 클립 버튼의 메뉴에서도 열 수 있습니다. 이 시트… | … open **Files on this gateway Mac**, or open it from the clip button's menu. Thi… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1188 / manual.md:1192 | Mac에서 폰 등록을 취소하면 그 폰은 목록, 선택, 상태 확인, 내려받기, 보내기를 바로 쓸 수 없습니다. 이미 보낸 파일은… | …a phone's registration on the Mac, that phone immediately loses listing, selecti… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1230 / manual.md:1234 | 순서 바꾸기와 API 키 제거는 맥에서 합니다**. | Change the order or remove an API key on the Mac**. | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1231 / manual.md:1235 | …I 키는 폰이 Tailscale이나 자기 도메인으로 연결했을 때만 받습니다. **집 Wi-Fi만**을 쓰면 맥에서 입력하세요. | …ailscale or your own domain. With **Home Wi-Fi only**, enter the key on the Mac. | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1232 / manual.md:1236 | 맥의 브라우저가 필요한 방식에는 **이 방식은 맥에서 해야 합니다**가, 기기 코드 로그인에는 **기기 코드 로그인은 지원할 … | Methods that need the Mac's browser show **This method needs the Mac**. Device c… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1240 / manual.md:1244 | 클립 버튼은 메뉴를 엽니다. 폰의 사진, Mac의 파일, 메시지 참조, 스킬과 명령을 고릅니다. 글에 `@`나 `/`를 써도 … | … from the phone, files on the Mac, a reference to a message, and skills and comm… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1279 / manual.md:1283 | 맥 터미널: `zigmini update`를 실행합니다. 버전을 정하려면 `zigmini update <버전>`을 씁니다. | Mac terminal: run `zigmini update`. For a given version, run `zigmini update <ve… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1291 / manual.md:1295 | 연결이 끊겼습니다. \| 맥에서 `zigmini status`로 상태를 봅니다. `zigmini doctor`로 점검하고, `z… | … connection dropped. \| On the Mac, check with `zigmini status`. Run `zigmini doc… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1293 / manual.md:1297 | 게이트웨이가 시작하지 않고 권한 동의가 없다고 나옵니다. \| 맥 터미널에서 `zigmini consent`를 실행합니다. \| | …tart and says consent is missing. \| Run `zigmini consent` in the Mac terminal. \| | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1295 / manual.md:1302 | Mac 파일에 "Mac 접근 권한이 없습니다."가 보입니다. \| macOS 개인정보 보호가 게이트웨이의 접근을 막고 있습니다.… | A Mac file shows **Mac access denied**. \| macOS privacy protection is blocking t… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1302 / manual.md:1306 | … 누르기, 글 넣기)을 맡기려면 zigmini가 도는 맥에 Aside를 설치해 쓰기를 추천합니다. Aside는 사람과 에이전트… | …mmend installing Aside on the Mac that runs zigmini. Aside is a browser that peo… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1313 / manual.md:1317 | zigmini가 도는 맥에서 [aside.com/download](https://aside.com/download)를 엽니다.… | On the Mac that runs zigmini, open [aside.com/download](https://aside.com/downlo… | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |
| docs/manual.ko.md:1328 / manual.md:1332 | 맥 터미널에서 쓰는 주요 명령입니다. | Main commands for the Mac terminal: | 설정 > 매뉴얼 | M: src/manual.ts:41-48, web/index.html:345 |

## 2. 문제없는 문구 (56건)

| 파일:행 · 키 | 한국어 | 영어 | 이유 · 근거 |
|---|---|---|---|
| web/i18n/accounts.js:11 `accounts.intro` | zigmini가 답하려면 모델 계정에 로그인해야 합니다. 계정 정보는 이 맥에 저장됩니다. | Sign in so zigmini can answer. The account details are stored on this Mac. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. accounts.js:12 |
| web/i18n/accounts.js:30 `accounts.terminal.steps` | 이 맥에서 터미널 앱을 열고, 아래 명령을 붙여 넣은 뒤 Return 키를 누르세요. 화면이 열리면 /login을 입력하고 로그인할 계정을 고르세요. 화면에 코드… | Open the Terminal app on this Mac, paste the command below and press Return. When the scre… | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. accounts.js:32 |
| web/i18n/accounts.js:35 `accounts.terminal.copied` | 복사했습니다. 터미널 앱에 붙여 넣으세요. | Copied. Paste it into the Terminal app. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. accounts.js:36 |
| web/i18n/accounts.js:128 `accounts.frontHost` | 맥이나 폰 앱에서 로그인하세요 | Sign in on the Mac or in the phone app | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. accounts.js:129 |
| web/i18n/accounts.js:130 `accounts.frontHost.tip` | …소로 열려 있습니다. 로그인, 키 입력, 계정 변경은 맥 자체의 게이트웨이 웹 화면(http://127.0.0.1)이나 폰 앱에서만 받습니다. 중간 경로에서 읽히… | …n the gateway web page on the Mac itself (http://127.0.0.1) or in the phone app, so that n… | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. accounts.js:132 |
| web/i18n/app-download.js:12,30 `appDownload.accessUrlUnknown` | 접속 주소를 알 수 없습니다. 맥을 Wi-Fi에 연결한 뒤 생성을 다시 누르세요. | The access address is unknown. Connect the Mac to Wi-Fi, then press Create again. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. app-download.js:13,31 |
| web/i18n/attachments.js:3,40 `documents.title` | 이 Mac의 파일 | Files on this Mac | 안 보임: 파일 창은 supported일 때만 열림(web/attachments.js:333). Windows는 helper 없음(src/main.ts:304,314,914) |
| web/i18n/attachments.js:4,41 `documents.unsupported` | 이 게이트웨이는 Mac 파일 첨부를 지원하지 않습니다. | This gateway does not support Mac file attachments. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. attachments.js:5,42 |
| web/i18n/attachments.js:18,55 `documents.host_access_denied` | Mac 접근 권한이 없습니다. | Mac access denied | 안 보임: 위 파일 창 안의 오류(web/attachments.js:333, src/main.ts:304,914) |
| web/i18n/attachments.js:27,64 `documents.entry.host_access_denied` | Mac 접근 권한이 없습니다. | Mac access denied | 안 보임: 위 파일 창의 항목 오류(web/attachments.js:333, src/main.ts:304,914) |
| web/i18n/enroll.js:17,43 `enroll.error.access_url_unknown` | 접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인한 뒤 생성을 다시 누르세요. | The connection address is unknown. Connect your Mac to Wi-Fi, then press Create again. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. enroll.js:18,44 |
| web/i18n/gc.js:97,231 `gc.reason.no_macos_trash` | macOS 휴지통을 쓸 수 없습니다 | The macOS Trash is not available | 안 생김: Windows는 휴지통 처리 전에 recycle로 빠짐(src/housekeeping/trash.ts:99, 이 코드는 103·105에서만) |
| web/i18n/main.js:113 `head.voiceInstall.tip` | 음성 서버(uv, Python 환경, 음성 모델)를 이 맥의 zigmini 폴더에 내려받아 설치합니다 | … voice servers (uv, a Python environment, the voice models) into this Mac's zigmini folder | 안 보임: 설치기가 null(src/main.ts:251) → installable:false(src/voice-api.ts:71) → 구역 숨김(web/voice.js:158, web/app.js:4643) |
| web/i18n/main.js:246 `composer.input.tip` | Enter 전송, Shift+Enter 줄바꿈, Cmd 또는 Ctrl+Enter 울트라 전송, Option 또는 Alt+Enter 스웜 전송 | …nds, Shift+Enter adds a line, Cmd or Ctrl+Enter is Ultra send, Option or Alt+Enter is Swar… | 맞음: Cmd와 Ctrl, Option과 Alt를 함께 적음(web/index.html:131) |
| web/i18n/main.js:451 `device.macOnly` | 기기 관리는 맥에서만 할 수 있습니다 | Devices can be managed only on the Mac | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. main.js:452 |
| web/i18n/main.js:562 `settings.formal.toolSummary.tla-tlc` | 동시 실행 설계의 모든 실행 순서를 검사합니다. 설치하면 Homebrew openjdk@21과 tla2tools.jar를 추가합니다. | …execution order of concurrent designs. Install adds Homebrew openjdk@21 and tla2tools.jar. | 안 보임: 정식 검증 구역 숨김(web/app.js:4236,4376) |
| web/i18n/main.js:564 `settings.formal.tool.tla-tlc.detail` | …설치된 도구를 검사에 쓸지만 정합니다. 설치를 누르면 Homebrew openjdk@21과 tla2tools.jar 1.7.4를 추가하고, 시스템 기본 java는… | …it is installed. Install adds Homebrew openjdk@21 and tla2tools.jar 1.7.4; the system defa… | 안 보임: 정식 검증 구역 숨김(web/app.js:4236,4376) |
| web/i18n/schedules.js:6,119 `schedules.note` | 시각은 이 맥의 시간대({tz})를 따릅니다. 스크립트는 이 맥 사용자 권한으로 사람 없이 실행됩니다. 출력이 있으면 그 글로 작업을 하나 만들고, 출력이 없으면… | Times follow this Mac's time zone ({tz}). A script runs with this Mac user's permissions a… | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. schedules.js:7,120 |
| web/i18n/schedules.js:74,187 `schedules.field.scriptNote` | …트가 낸 글이 새 작업의 지시가 됩니다. 아무것도 내지 않으면 그 회차를 건너뜁니다. 비밀 값은 스크립트에 쓰지 말고 실행할 때 파일이나 키체인에서 읽게 하세요. | …ot write secrets in the script; let it read them from a file or the keychain when it runs. | 안 보임: 스크립트 선택 불가(web/schedules.js:456,478, src/schedule/api.ts:176-183) |
| web/i18n/schedules.js:100,213 `schedules.error.cwd_not_directory` | 작업 폴더가 없거나 폴더가 아닙니다. 맥에 있는 폴더의 전체 경로를 입력하세요. | …work folder does not exist or is not a folder. Enter the full path of a folder on the Mac. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. schedules.js:101,214 |
| web/i18n/schedules.js:112,225 `schedules.error.forbidden` | 게이트웨이가 이 요청을 거절했습니다 ({code}). 예약 실행은 맥에서 연 게이트웨이 웹 화면에서 다룹니다. 페이지를 새로 고친 뒤 다시 시도하세요. | …re managed from the gateway's web screen opened on the Mac. Reload the page and try again. | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. schedules.js:113,226 |
| web/i18n/slash.js:13,33 `slash.devices` | 등록된 기기 목록 (맥에서만) | List registered devices (Mac only) | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. slash.js:14,34 |
| web/i18n/slash.js:15,35 `slash.deviceDelete` | 번호로 등록된 기기 삭제, 예: /기기 삭제 2 (맥에서만) | Remove a registered device by number, e.g. /기기 삭제 2 (Mac only) | Windows 문구(`키@windows`)로 바뀜: web/i18n.js:54, web/boot.js:10, src/ui-language.ts:28. slash.js:16,36 |
| web/i18n/tour.js:19,56 `tour.step.aside` | 웹에서 할 일도 맡길 수 있습니다. 그때는 zigmini가 도는 맥에 Aside 브라우저를 설치해 쓰기를 추천합니다. | …bs on the web, too. For those we recommend the Aside browser on the Mac that runs zigmini. | 안 보임: macOnly 단계(web/tour.js:56,250). 참고: 설명서는 Aside가 Windows에서도 된다고 씀(docs/manual.ko.md:1322) |
| web/onboarding-bootstrap/app.js:33,72 `start.body` | 앞으로 이 맥에 로그인할 때마다 저절로 켜집니다 | …whenever you sign in to this Mac | 맞음: Windows는 start.bodyWindows로 교체(web/onboarding-bootstrap/app.js:221, src/cli/setup.ts:467) |
| web/sendmode.js:11 `SHORTCUTS` | ⌘↵ / ⌥↵ (Windows 브라우저는 Ctrl ↵ / Alt ↵) | ⌘↵ / ⌥↵ | 맞음: 브라우저가 Mac·iPad일 때만 ⌘·⌥(web/sendmode.js:124, web/app.js:3419) |
| src/accounts/api.ts:36 `device_code_unsupported` | 맥의 터미널에서만 끝낼 수 있습니다 | only the terminal on the Mac | Windows 문구 있음(같은 파일:38, src/server-text.ts:36) |
| src/accounts/api.ts:43 `mac_only_method` | 맥의 게이트웨이 웹 화면에서만 됩니다 | needs the gateway web page on the Mac | Windows 문구 있음(같은 파일:44) |
| src/accounts/api.ts:51 `key_needs_secure_link` | …맥에서 입력하세요 | …enter the key on the Mac | Windows 문구 있음(같은 파일:53) |
| src/owner-guard.ts:17 | 맥 자체의 게이트웨이 웹 화면에서만 받습니다 | only accepted … on the Mac itself | Windows 문구 있음(같은 파일:18) |
| src/server-text.ts:53 `restored.note` | (한국어에는 Mac 단어 없음) | macOS had lost the registration | 안 생김: 감시 등록은 XPC_SERVICE_NAME이 있을 때만(src/cli/launchd.ts:787, src/main.ts:1821) |
| src/server-text.ts:141 `SCHEDULE_PROPOSAL_WARNING.script` | 이 맥 사용자 권한으로 실행됩니다 | with this Mac user's permissions | 안 생김: 제안도 Windows에서 스크립트 거절(src/schedule/proposals.ts:151, src/schedule/api.ts:78-79) |
| src/update/helper.ts:42 | 맥이 인터넷에 연결된 때… | When the Mac is online | Windows 문구 있음(같은 파일:44) |
| src/update/request.ts:21 | 맥에서 새 권한 안내에 동의해야 합니다 | agree … on the Mac | Windows 문구 있음(같은 파일:22) |
| src/update/request.ts:23 | 권한 동의는 맥에서만 받습니다 | only accepted on the Mac | Windows 문구 있음(같은 파일:24) |
| src/update/request.ts:50 | 맥의 웹 설정에서 업데이트하세요 | on the Mac. Update there | Windows 문구 있음(같은 파일:51) |
| src/formal-verification.ts:36-37 | Homebrew openjdk@21 … 설치합니다 | Installs Homebrew openjdk@21 | 웹에서 안 보임: 구역 숨김(web/app.js:4236,4376) |
| src/formal-verification.ts:68 `brew_missing` | Homebrew(brew)를 찾지 못했습니다 | Homebrew (brew) was not found | 웹에서 안 보임: 구역 숨김(web/app.js:4236,4376) |
| src/formal-verification.ts:69 `brew_failed` | brew install이 실패했습니다 | brew install failed | 웹에서 안 보임: 구역 숨김(web/app.js:4236,4376) |
| src/cli/messages.ts:89 `tailscaleHost` | 이 맥의 MagicDNS 이름… | this Mac's MagicDNS name | Windows는 tailscaleHostWindows(src/cli/access.ts:75) |
| src/cli/messages.ts:91 `tailscaleGuide` | 이 맥에 Tailscale… | Tailscale is not installed on this Mac | Windows는 tailscaleGuideWindows(src/cli/access.ts:97) |
| src/cli/messages.ts:93 `proxyIntro` | 이 맥의 앱 포트로… | to this Mac's app port | Windows는 proxyIntroWindows(src/cli/access.ts:134) |
| src/cli/messages.ts:126 `restartNoAgent` | launchd 에이전트로 시작하지 않았습니다 | this package's launchd agent | 안 생김: Windows는 먼저 반환(src/cli/launchd.ts:798) |
| src/update/handoff-system.ts:40 `LAUNCHCTL_CODE` | launchctl 종료 코드 | launchctl exit code | 안 생김: Windows는 먼저 반환(src/update/handoff-system.ts:208,242) |
| src/voice/agents.ts:15 `AGENT_FOREIGN` | 이 패키지의 plist가 아니라… | not a plist of this package | 안 생김: Windows는 음성 설치·켜기 없음(src/main.ts:243,251) |
| assets/permission-notice.json:3 | …macOS 사용자 계정 … launchd | (한국어 안내문만) | Windows는 permission-notice.windows.json(src/consent/consent.ts:55) |
| docs/manual.ko.md:162 / manual.md:162 | 단축키 \| Cmd+Enter 또는 Ctrl+Enter \| Option+Enter 또는 Alt+Enter \| | Shortcut \| Cmd+Enter or Ctrl+Enter \| Option+Enter or Alt+Enter \| | 맞음: Cmd·Ctrl, Option·Alt를 함께 적음 |
| docs/manual.ko.md:384 / manual.md:388 | Ctrl, Cmd, Alt, Shift를 함께 누르면 동작하지 않습니다. | With Ctrl, Cmd, Alt or Shift held, it does nothing. | 맞음: Cmd를 Ctrl·Alt·Shift와 함께 나열 |
| docs/manual.ko.md:743 / manual.md:747 | …에서도 폰 접속 허용" 스위치가 있습니다. 처음에는 꺼져 있습니다. 맥에는 이 스위치가 없고, 폰의 앱에서는 켤 수 없습니다. | …works**. It's off at first. A Mac doesn't have it, and the phone app can't turn … | 맞음: 윈도우 설명이며 Mac과 구분함 |
| docs/manual.ko.md:846 / manual.md:850 | …테이션 실행이 한꺼번에 컴퓨터를 누르지 않게 합니다. 맥과 윈도우 PC에서 똑같이 동작합니다. 에이전트는 이런 명령을 `zig… | …once. They work the same on a Mac and on a Windows PC. An agent starts such a co… | 맞음: 맥과 윈도우를 함께 적음 |
| docs/manual.ko.md:862 / manual.md:866 | …호(PID)를 적어 어떤 명령이든 멈출 수 있습니다. 맥에서는 멈춘 명령이 스스로 끝낼 시간을 최대 10초 줍니다. 윈도우에는… | …and by its number (PID). On a Mac a stopped command gets up to 10 seconds to fin… | 맞음: 맥과 윈도우 동작을 나란히 적음 |
| docs/manual.ko.md:994 / manual.md:998 | Cmd+Enter, Ctrl+Enter \| 입력창 \| 울트라 전송으로 보냅니다. \| | Cmd+Enter, Ctrl+Enter \| Input box \| Ultra send. \| | 맞음: Cmd+Enter와 Ctrl+Enter 병기 |
| docs/manual.ko.md:995 / manual.md:999 | Option+Enter, Alt+Enter \| 입력창 \| 스웜 전송으로 보냅니다. \| | Option+Enter, Alt+Enter \| Input box \| Swarm send. \| | 맞음: Option+Enter와 Alt+Enter 병기 |
| docs/manual.ko.md:1026 / manual.md:1030 | Ctrl 단축키는 Cmd, Alt, Shift와 함께 누르면 동작하지 않습니다. 한글 자판에서도 같은 키 위치로 동작합니다. | …trl shortcuts do nothing with Cmd, Alt or Shift held. They match by key position… | 맞음: Cmd를 Alt·Shift와 함께 나열 |
| docs/manual.ko.md:1116 / manual.md:1120 | …가 켜져 있는지 확인하세요. 세는 방법이 달라서 활성 상태 보기, Finder, 작업 관리자의 숫자와 조금 다를 수 있습니다. | …little from Activity Monitor, Finder and Task Manager, because those count in an… | 맞음: 활성 상태 보기·Finder·작업 관리자 병기 |
| docs/manual.ko.md:1322 / manual.md:1326 | Aside는 macOS 15 이상과 Windows 10(22H2 이상), Windows 11에서 돕니다. 그보다 낮은 macO… | Aside runs on macOS 15 or later, Windows 10 (22H2 or later) and Windows 11. It d… | 맞음: macOS와 Windows를 함께 적음 |

## 3. 검색 방법

정규식(전 검색 공통, 주석 줄 제외. "문맥"·"맥락"은 제외):

```
(?<!문)맥(?!락)|\bMac\b|\bMacs\b|Mac(?=[가-힣])|macOS|⌘|⌥|\bCmd\b|\bOption\b(?!\()|Command key|커맨드|Finder|파인더|Launchpad|런치패드|Homebrew|\bbrew\b|launchd|launchctl|Keychain|keychain|키체인|\bReturn\b|리턴|Spotlight|Terminal app|터미널 앱|System Settings|시스템 설정|Gatekeeper|\bDock\b|Apple|애플|\bplist\b
```

- 번역 키: `web/i18n/*.js` 38개를 Bun으로 import해 `en`·`ko` 값에 정규식 적용 → 25키 (`키@windows` 값에는 해당 없음).
- 그 밖의 web: `web/*.{js,html}`, `web/onboarding-bootstrap/*`의 주석 아닌 줄. `new Option(`, 코드 식(web/app.js:3419), vendor의 일반 단어는 문구가 아니라서 제외.
- 서버: `src/**`, `host/**`, `assets/**`의 주석 아닌 줄(시험·패치 제외). 웹 화면에 닿는 문장만 셈.
- 설명서: 같은 정규식을 줄마다 적용, `docs/manual.ko.md` 54줄, `docs/manual.md` 53줄 (792행의 영어 짝 796행에는 Mac 단어가 없음).
- 보충 검색: `grep -rn '@windows' web`, `grep -rniE 'windows|win32|onWindows|platform' web src`, `grep -nE '활성 상태|Activity Monitor|메뉴 막대|LaunchAgent|Touch ID|응용 프로그램' docs/manual*.md web/i18n/*.js`.

셈에서 뺀 것(웹 화면 문구가 아님): 터미널 전용 CLI 출력(src/cli/messages.ts의 나머지 줄, launchd.ts, migrate.ts, doctor.ts, src/consent/consent.ts:159(Windows 분기 :158), src/runtime/platform.ts:37), plist 틀·로그·코드 식별자, 에이전트 지시문(assets/agent/introduction*.md).
