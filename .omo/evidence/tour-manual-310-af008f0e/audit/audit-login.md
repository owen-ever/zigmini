# 모델 계정 매뉴얼 점검 (3.1.0-beta 코드 기준)

대상: `docs/manual.ko.md` 413-424, 772-792 / `docs/manual.md` 417-428, 776-796. 코드는 이 체크아웃만 봤습니다. 화면 그림(스크린샷)은 열어 보지 않았고 실행도 하지 않았습니다. 모든 근거는 코드와 시험 자료를 읽은 것입니다.

## 1. 틀림, 빠짐 표

| 매뉴얼 위치 (ko / en) | 매뉴얼이 말하는 것 | 실제 (파일:줄 근거) | 판정 | 고칠 문장 제안 (한국어 / English) |
| --- | --- | --- | --- | --- |
| ko 418 / en 422 | 로그인을 누르면 Claude는 두 방식(Browser, Copy code)을 고른다고만 씁니다. ChatGPT 선택지는 없습니다. | ChatGPT 로그인은 먼저 "Continue with ChatGPT" / "Legacy sign-in (existing users)"를 묻습니다 (`src/accounts/engine-methods.ts:25-28`). Legacy를 고르면 "Browser login (default)" / "Device code login (headless)"를 또 묻습니다 (`engine-methods.ts:31-34`). 화면 도움말은 `web/i18n/accounts.js:80,82`. 폰은 "Continue with ChatGPT"를 자동으로 고릅니다 (`src/accounts/api.ts:26-29,326-334`). | 빠짐 | ChatGPT는 "Continue with ChatGPT"를 고르면 브라우저에서 로그인합니다. 화면이 저절로 넘어가지 않으면 브라우저가 마지막에 연 주소를 붙여 넣습니다. "Legacy sign-in (existing users)"는 예전 사용자용입니다. / For ChatGPT, pick "Continue with ChatGPT" to sign in through the browser. If the page does not move on, paste the address the browser ends on. "Legacy sign-in (existing users)" is for existing users. |
| ko 418 / en 422 | 버튼 이름은 **로그인**뿐입니다. | 계정이 하나라도 있으면 그 제공자의 버튼은 **계정 추가**입니다 (`web/accounts.js:583`, `web/i18n/accounts.js:22`). 같은 제공자의 두 번째 Claude 계정은 먼저 이름을 묻습니다: "Name for this account (existing: ...". 비워 두면 제안된 이름을 씁니다 (`engine-methods.ts:18`, `web/accounts.js:139`, `web/i18n/accounts.js:79`). 앱은 이름 칸이 비어 있으면 **보내기**가 꺼져 있습니다 (`AccountsSettings.kt:698`). | 빠짐 | 이미 계정이 있으면 **계정 추가**를 누릅니다. Claude는 새 계정의 이름을 묻습니다. 웹에서는 비워 두어도 됩니다. / When an account already exists, press **Add an account**. Claude asks for a name for the new account. On the web you may leave it empty. |
| ko 420 / en 424 | **제거**는 같은 폴더를 쓰는 터미널에서도 로그인이 사라진다고 알려 줍니다. | 알림은 확인 상자이고 **제거**와 **그대로 두기**가 있습니다. 쓸 수 있는 마지막 계정이면 "쓸 수 있는 마지막 계정입니다. 다시 로그인할 때까지 zigmini가 답하지 못합니다."도 보입니다 (`web/accounts.js:130,515-523`, `web/i18n/accounts.js:52-54`). | 빠짐 | **제거**를 누르면 확인 상자가 나옵니다. **제거**로 확정하거나 **그대로 두기**로 돌아옵니다. 마지막 계정이면 그 경고도 나옵니다. / **Remove** opens a confirmation. Press **Remove** to confirm or **Keep** to go back. Removing the last usable account adds a warning. |
| ko 419 / en 423 | API 키는 **API 키 입력** 후 **확인하고 저장**만 씁니다. | 키가 있으면 버튼이 **키 바꾸기**와 **키 제거**로 바뀝니다 (`web/accounts.js:590-596`, `web/i18n/accounts.js:28-29`). 같은 제공자가 로그인과 키를 모두 가지면 한 줄에 둘 다 보입니다 (`web/accounts.js:64-83` providerRows). | 빠짐 | 저장한 키는 **키 바꾸기**로 바꾸고 **키 제거**로 지웁니다. / Replace a saved key with **Replace key**; delete it with **Remove key**. |
| ko 420 / en 424 | Claude 계정마다 **시험 (짧은 요청 1회 사용)**이 있습니다. | **시험**은 Claude의 "claude-cli" 저장소 계정에만 보입니다 (`web/accounts.js:112`, 사용 줄 `543`). 환경 변수 계정에는 단추가 하나도 없습니다 (`web/accounts.js:538`). **고정**은 "쓰지 않음" 계정에는 없습니다 (`web/accounts.js:548`). | 틀림 | Claude 계정 중 Claude 프로그램으로 로그인한 계정에만 **시험**이 보입니다. 환경 변수로 정한 계정에는 단추가 없습니다. / **Test** shows only on Claude accounts signed in through the Claude program. An account set by an environment variable has no buttons. |
| ko 420, 424 / en 424, 428 | 계정 줄 상태로 **다시 로그인 필요**만 말합니다. | 줄 상태는 **로그인됨**, **고정됨**, **다시 로그인 필요**, **차단됨 ({reason})**, **쓰지 않음**, **환경 변수에서 옴 (읽기 전용)**입니다 (`web/accounts.js:533-534`, `web/i18n/accounts.js:37-41`). | 빠짐 | 계정 줄에는 **차단됨**, **쓰지 않음** 같은 표시도 붙습니다. 차단됨의 이유는 괄호 안에 나옵니다. / A row may also show **Blocked**, **Not used** or **From an environment variable**. The reason of a block is in the brackets. |
| ko 421 / en 425 | **터미널 전용 (지원 예정)**은 "방식"에 붙는 표시라고만 씁니다. | 제공자 전체에 붙는 경우: github-copilot, kimi-coding, meta, xai (로그인 버튼 자리에 꺼진 단추, `engine-methods.ts:41,44-47`, `web/accounts.js:578-581`). ChatGPT는 방식 이름 "Device code login (headless)" 옆에 붙습니다 (`web/accounts.js:56`). | 빠짐 | 일부 제공자(GitHub Copilot 등)는 로그인 단추 대신 **터미널 전용 (지원 예정)**이 보입니다. ChatGPT의 "Device code login (headless)"에도 붙습니다. / Some providers show **Terminal only (planned)** instead of **Sign in**. ChatGPT's "Device code login (headless)" shows it too. |
| ko 418 / en 422 | 로그인은 15분 제한과 취소만 말합니다. | 한 번에 로그인 하나만 됩니다. 다른 화면이 로그인 중이면 "다른 화면에서 로그인을 진행하고 있습니다..."가 보입니다 (`web/i18n/accounts.js:89`). 게이트웨이나 엔진이 다시 시작되면 로그인이 중단됩니다 (`web/i18n/accounts.js:71`). | 빠짐 | 로그인은 한 번에 하나만 합니다. 다시 시작하면 처음부터 합니다. / Only one sign-in runs at a time. After a restart, start it again. |
| ko 776, 774 / en 780, 778 | 앱 로그인 방식을 문장으로만 설명하고 버튼 이름이 없습니다. | 앱 단추: **로그인**/**계정 추가**/**다시 로그인**, **로그인 페이지 열기**, 칸 안내 "여기에 붙여 넣기", **보내기**, 키는 **키 입력**/**키 저장**, 묶음 제목 **API 키**와 **다른 로그인 방식** (`AccountsStrings.kt:35-37,48-51,56-58,43-44`, `AccountsSettings.kt:573,722,734`). Claude 칸에는 코드를 붙입니다 (`AccountsStrings.kt:61-64`). | 빠짐 | 앱에서는 **로그인 페이지 열기**를 누르고, 나온 코드를 칸에 붙여 넣은 뒤 **보내기**를 누릅니다. / In the app, tap **Open the sign-in page**, paste the code in the field and tap **Send**. |
| ko 417-422 / en 421-426 | 엔진이 이 화면 로그인을 못 하는 경우를 말하지 않습니다. | 웹은 "설치된 엔진은 이 화면에서 로그인할 수 없습니다."를 보입니다 (`web/i18n/accounts.js:100`). 앱은 "이 게이트웨이의 엔진은 앱에서 로그인할 수 없습니다. 맥에서 로그인하세요." (`AccountsStrings.kt:19`). | 빠짐 | 엔진이 로그인을 지원하지 않으면 zigmini를 업데이트하거나 터미널에서 로그인합니다. / If the engine cannot sign in, update zigmini or sign in in the terminal. |

판정별 수: 틀림 1, 없어짐 0, 빠짐 9, 한영 다름 0.

## 2. 맞음을 확인한 것

- ko 417 / en 421 Claude, ChatGPT 먼저, 나머지는 기타 제공자: `web/accounts.js:88-93`, 라벨 `web/i18n/accounts.js:17`.
- 15분 제한: `src/accounts/service.ts:23`.
- **Browser login (default)** 승인 후 끝, 코드 칸은 **승인이 끝나지 않을 때만 쓰는 예비 칸**에 접힘: `web/accounts.js:155-162`, `web/i18n/accounts.js:61,63`.
- 거절된 키는 저장하지 않음(먼저 `verify_api_key`): `src/accounts/service.ts:313-317`.
- 첫 줄 문구와 같은 제공자 다른 계정이 쓸 수 있으면 첫 줄 그대로: `service.ts:129-131`, `web/i18n/accounts.js:14-15`.
- 원격 주소는 상태만 보이고 "맥이나 폰 앱에서 로그인하세요": `web/accounts.js:635`, `web/i18n/accounts.js:97`.
- 대화 화면 위쪽에 로그인 안내 없음, 다시 로그인 오류에는 단추: `web/app.js:800,5621`.
- 4.11 고정/고정 해제 단계, 환경 변수 계정에는 고정 없음: `AccountsSettings.kt:184-187`, `AccountsStrings.kt:38-41`.
- 4.11 제한 세 줄: `AccountsStrings.kt:23,76,80-81` (`key_needs_secure_link`, `mac_only_method`, `device_code_unsupported`). 키는 Tailscale 또는 https 주소에서만: `src/accounts/api.ts:78-82`.
- 4.11 폰 방식: Claude는 Copy code, ChatGPT는 주소 붙여 넣기: `api.ts:26-29`.
- 4.11 알림 문구 **모델 계정에 로그인하세요**, **다시 로그인 필요: <이름>**: `AccountsStrings.kt:29-30`.
- ko와 en은 두 절 모두 문단별로 같은 내용입니다. 라벨도 사전과 같습니다.

## 3. 계정 종류별 실제 순서

확인 표시: 코드 = 코드로 확인, 못함 = 확인 못 함. 모두 코드를 읽었고 그림은 열지 않았습니다.

### 3.1 Claude (웹)
1. 설정 > 모델 계정에서 Claude 카드를 찾습니다. 상태 "로그인 안 됨" (`web/i18n/accounts.js:18-20`). 코드
2. **로그인** 누름 (계정이 있으면 **계정 추가**). 코드 `web/accounts.js:583`
3. 계정이 이미 있으면 "Name for this account (existing: ..." 질문. 비워도 됨. 코드 `engine-methods.ts:18`, `i18n:79`
4. 엔진 선택: **Browser login (default)** 또는 **Copy code login (headless)**. 도움말 `i18n:76`. 코드 `engine-methods.ts:12-15`
5a. Browser: 주소를 눌러 승인. 화면은 저절로 넘어감. 예비 칸은 접힘. 코드 `i18n:61,63`
5b. Copy code: 주소를 열고 Claude 페이지의 코드를 붙여 넣고 **보내기**. 코드 `i18n:78,73`
6. "로그인했습니다." 뒤 목록이 새로 읽히고 상태 **로그인됨**. 확인 방법: 첫 줄 "쓸 수 있는 모델 계정이 있습니다."와 계정 줄. 코드 `i18n:14,18,64`
7. 취소는 **로그인 취소**. 코드 `i18n:72`
- 같은 제공자 두 번째 계정은 새 줄로 생깁니다. 이름은 3번에서 정합니다. **다시 로그인**은 이름을 정해 보내므로 이름 질문이 없습니다 (`service.ts:515-516`). 코드
- 폰: 방식을 앱이 **Copy code login (headless)**로 고르고(`api.ts:27,326-334`) **로그인 페이지 열기** > 붙여 넣기 > **보내기**. 이름 질문은 비면 보낼 수 없음 (`AccountsSettings.kt:698`). 코드. 폰에서 이름 질문이 실제로 나오는지는 못함.

### 3.2 ChatGPT (웹)
1. ChatGPT 카드에서 **로그인**/**계정 추가**. 코드
2. 엔진 선택: "Continue with ChatGPT" 또는 "Legacy sign-in (existing users)". 코드 `engine-methods.ts:25-28`
3a. Continue: 주소를 열어 로그인. 저절로 넘어가지 않으면 마지막 주소를 붙여 넣고 **보내기**. 코드 `i18n:80,82`
3b. Legacy: "Browser login (default)"는 3a와 같음. "Device code login (headless)"는 **터미널 전용 (지원 예정)** 표시가 붙은 꺼진 단추. 코드 `web/accounts.js:56,441-447`
4. 확인: **로그인됨** 표시. 두 번째 계정은 2번이 다시 나옴(`다시 로그인`에서만 건너뜀, `engine-methods.ts:22`). 코드
- 폰: 앱이 "Continue with ChatGPT"를 고르고 주소를 붙여 넣게 합니다 (`api.ts:28`, `AccountsStrings.kt:65-68`). 코드

### 3.3 API 키 제공자
1. 제공자 줄에서 **API 키 입력** (키가 있으면 **키 바꾸기**, **키 제거**). 코드 `web/accounts.js:590-596`
2. 키 칸(가려짐)에 입력, **확인하고 저장**. 코드 `i18n:31`
3. 저장하면 "저장했습니다. 키 끝자리는 {hint}입니다." 거절이면 "제공자가 이 키를 거절했습니다...". 코드 `i18n:33`, `service.ts:317`
4. 확인: 상태 줄의 "끝자리 {hint} 키". 코드 `web/accounts.js:576`
- 폰: 제한 "API 키는 Tailscale이나 https 주소로 연결했을 때만". 허용되면 **키 입력** > **키 저장**. 코드 `api.ts:78-82`, `AccountsStrings.kt:48-51`

### 3.4 기타 제공자
1. **기타 제공자 (N)** 접힘 목록을 엽니다. 코드 `web/accounts.js:88-93`, `i18n:17`
2. 제공자별로 3.1 또는 3.3과 같은 단추. 방식 질문은 엔진이 준 영어 그대로 나옵니다. 질문 종류를 화면이 모르면 "이 화면에서는 이런 질문에 답할 수 없습니다. 취소한 뒤 터미널에서 로그인하세요." 코드
- 폰: 로그인은 "이 방식은 맥에서 해야 합니다". 고정만 폰에서 가능. 코드 `api.ts:283`, `AccountsSettings.kt:734-748`

### 3.5 터미널에서만 끝나는 계정
1. 제공자: github-copilot, kimi-coding, meta, xai. 코드 `engine-methods.ts:41`
2. 웹은 꺼진 단추 **터미널 전용 (지원 예정)**과 i 아이콘 안내(omo 실행 뒤 /login). 코드 `web/accounts.js:578-581`, `i18n:23-24`
3. 폰은 "기기 코드 로그인은 지원할 예정입니다". 코드 `api.ts:282`, `AccountsStrings.kt:81`
4. 터미널에서 로그인한 뒤 설정을 다시 열면 목록을 새로 읽어 상태가 보입니다. 코드 `web/accounts.js:400`

## 4. 확인하지 못한 것

- 화면 그림(`.omo/evidence/web-onboarding-login/task-7-web-onboarding-login/*.png`)은 열지 않았습니다. 화면 모양은 코드와 사전으로만 봤습니다.
- 실제 엔진 질문 문구는 시험 기록(`.omo/evidence/web-onboarding-login/task-1-web-onboarding-login.md:62-66`)과 코드 상수로만 확인했습니다. 실행하지 않았습니다.
- 저장한 키가 "끝 4자리"인지(ko 419): 엔진이 `keyHint`를 줍니다 (`service.ts:321`). 자릿수는 엔진 값이라 확인 못 함.
- 같은 제공자에 계정이 둘일 때 "고정은 제공자마다 하나"(ko 784): 엔진 동작이라 확인 못 함.
- 폰에서 새 Claude 계정의 이름 질문 표시: 코드 경로는 있으나 실제 화면은 확인 못 함.
- 2.8 절의 설치 안내서 `docs/setup.ko.md` '설치' 절 내용은 내 범위 밖이라 보지 않았습니다.
