# 버그 769 재현 (commit a12e735cc, OMO 5.1.188 / senpi 2026.12.23-4)

## 1. 판정: REPRODUCED (일부 요소는 NOT_REPRODUCED)

양방향(ko->en, en->ko)의 결과가 같습니다. 근거는 before.txt의 STAYS 줄입니다.

| 로그인 패널의 요소 | 판정 |
|---|---|
| 질문의 도움말 (prompt-helper: Claude, ChatGPT) | REPRODUCED |
| 보내기 버튼 (answer) | REPRODUCED |
| 취소 버튼 (cancel-login) | REPRODUCED. 끝난 뒤 새로 시작한 로그인에서도 옛 언어 |
| 정보 아이콘의 설명(data-tip)과 이름(aria-label), ChatGPT 기기 코드 선택지 | REPRODUCED |
| Browser 로그인의 접힌 칸 제목 (summary) | REPRODUCED |
| "이 화면에서는 답할 수 없습니다" 글 (prompt-unsupported) | REPRODUCED. 지금 엔진의 로그인은 input/select만 보내서 실제로 나올 길은 없음 (확인됨(코드): senpi modes/rpc/login-prompts.ts) |
| 상태 줄 (login-line) | NOT_REPRODUCED (새 언어로 바뀜) |
| 터미널 전용 버튼 글, 터미널 도움말, 명령 복사 버튼 | NOT_REPRODUCED (바뀜) |
| 로그인 주소 (login-link) | 언어와 무관 |

### 엔진이 직접 보내는 글 (번역이 없음, 전환 전후와 새 화면이 모두 같음)

질문 제목, 질문의 message, placeholder, 선택지 이름, 진행 글(progress), 입력칸의 aria-label(=제목)입니다.
엔진은 영어 고정 문자열을 보내고 언어 값을 받지 않습니다. 확인됨(코드). 이것은 버그 769가 아닙니다.
ChatGPT 도움말 안의 "Continue with ChatGPT", "Device code login"은 선택지 이름을 그대로 인용한 것입니다.

### 패널 밖, 같은 섹션 (같은 종류의 결함)

| 요소 | 판정 |
|---|---|
| 제공자 아래 결과 줄 (답 거절, 로그인 취소) | REPRODUCED |
| 열린 API 키 폼의 저장, 취소 버튼과 입력칸 이름 | REPRODUCED |
| 섹션의 나머지 (안내, 요약, 계정 버튼 등, 질문이 열린 상태) | NOT_REPRODUCED |

### 입력했지만 보내지 않은 값

남습니다. 코드 칸과 계정 이름 칸 모두 같은 입력 노드이고 값이 그대로입니다. 확인됨(재현).

## 2. 순서

1. 설정의 모델 계정에서 로그인을 시작합니다. 질문이 열립니다.
2. 설정의 언어 선택을 바꿉니다 (web/app.js saveUiLanguage -> applyUiLanguage -> setLanguage).
3. 상태 줄은 새 언어가 됩니다. 도움말, 보내기, 취소는 옛 언어로 남습니다.
4. 다음 폴링 뒤에도 그대로입니다.
5. 취소하고 다시 로그인해도 취소 버튼은 옛 언어입니다. 페이지를 새로 열 때까지 남습니다.

## 3. 원인

- 확인됨(재현): web/accounts.js:769 언어 변경은 render()를 부릅니다. 하지만 web/accounts.js:583-589 loginView()는 dialogId가 바뀔 때만 질문 노드를 새로 만듭니다.
- 확인됨(재현): web/accounts.js:590-591 취소 버튼은 페이지에서 한 번만 만들고 글을 다시 쓰지 않습니다.
- 확인됨(재현): 만들 때 t() 결과를 넣고 끝나는 곳: web/accounts.js:547(보내기), 563(도움말), 566(답할 수 없음), 570(접힌 제목), 513과 239(정보 아이콘).
- 확인됨(재현): web/accounts.js:269, 321 결과 줄을 번역된 문자열로 저장합니다. 424, 426 키 폼 버튼은 openKey()에서 한 번만 만듭니다.
- 확인됨(코드): accounts.js의 노드에는 data-i18n이 없습니다. 그래서 web/i18n.js applyI18n()도 다시 그리지 못합니다. web/app.js rerenderLanguage()는 이 섹션을 그리지 않습니다.

## 4. 엔진 업그레이드의 영향

없습니다. 원인은 웹 코드입니다. web/accounts.js의 최근 변경(55194830f, 개선 762)은 이 원인을 바꾸지 않았습니다(재현이 이 트리에서 됨). 엔진 글은 5.1.188에서도 영어 고정입니다. 확인됨(코드).

## 5. 권장 수정 (web/accounts.js만)

- loginView(): 매번 login.cancel의 글을 t("accounts.login.cancel")로 씁니다. 떼어 둔 버튼은 applyI18n이 닿지 않아서 이 방법이 필요합니다.
- promptForm(), promptNodes(): 보내기, 도움말, 접힌 제목, 답할 수 없음 글에 data-i18n을 답니다.
- infoTip() 또는 terminalOnly(): data-i18n-tip="accounts.terminalOnly.tip", data-i18n-attr="aria-label:accounts.details".
- openKey(): 버튼에 data-i18n. 입력칸 이름은 {name}이 있으므로 providerItem()에서 매번 다시 씁니다.
- note()와 호출부(loginReply, changed, saveKey, remove, test, acceptLogin): 문자열 대신 글을 만드는 함수를 저장하고 providerItem()에서 부릅니다.

약해지면 안 되는 것:
- 입력 노드를 새로 만들지 않습니다. 보내지 않은 값, 접힌 칸의 열림, 터미널 도움말의 열림이 남아야 합니다.
- 입력한 값은 속성이나 글 노드에 쓰지 않습니다. 가림 입력(password)은 그대로입니다.
- 엔진 글은 그대로 보여 줍니다.

버린 대안:
- login.shown에 언어를 섞어 질문을 다시 만들기: 입력한 값이 사라지고 취소 버튼과 결과 줄은 안 고쳐집니다.
- 섹션 전체를 다시 mount하거나 reload(): 진행 상태와 입력이 사라집니다.
- app.js rerenderLanguage()에서 고치기: 상태가 accounts.js 안에 있습니다.

참고: 고칠 때 web/accounts.js를 겨냥한 뮤테이션 감시(accounts-web)의 기준 줄이 맞는지 확인해야 합니다.

## 6. 작업 7a5c98a4와 겹침

없습니다. 권장 수정은 web/accounts.js뿐입니다.

## 7. 확인하지 못한 것

- 실제 브라우저: 띄우지 않았습니다. 가짜 DOM에서 실제 렌더 함수로 충분했습니다. 포커스와 커서 위치, 툴팁이 떠 있는 모습은 확인하지 않았습니다.
- 실제 엔진 실행: 가짜 게이트웨이 응답을 썼습니다. 질문 문구는 엔진 문구를 본뜬 값입니다.
- 섹션의 읽기 실패 줄(s.failure, fail())도 문자열로 저장합니다. 확인됨(코드), 재현하지 않았습니다.
- Android 앱의 계정 화면은 보지 않았습니다.
- 타입검사(tsc --noEmit): 새 시험 파일의 오류는 없습니다. 다른 작업의 test/engine-source/person-stop-kept.guards.ts:29에서 오류 2건이 나서 전체는 실패했습니다.
- 첫 실행은 시험의 언어 전환이 applyI18n을 건너뛰었습니다. 고친 뒤 다시 돌렸고 STAYS 목록이 같았습니다. before.txt는 두 번째 실행입니다.
