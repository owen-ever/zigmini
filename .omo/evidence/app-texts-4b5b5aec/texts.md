# 앱이 컴퓨터를 "맥"이라고 부르는 글 (개선 1071, 작업 4b5b5aec)

앱의 모든 글을 한국어와 영어로 찾았습니다. 찾은 곳은 core `strings/`의 사전 전부, `app/src/main`과 `core/src/main`의 Kotlin 코드에 바로 적은 글, Android 리소스(xml)입니다.
찾은 말은 맥, Mac, macOS, Finder, 키체인, Homebrew, launchd, ⌘, Return 키, Launchpad, Apple입니다. 리소스에는 없었습니다.

## 바꾼 글 (10개)

| 열쇠 | 전 | 뒤 | 영어(뒤) | 윈도우에서 보이는 까닭 |
| --- | --- | --- | --- | --- |
| `app.scanPrompt` | 맥의 기기 등록 QR을 비추세요 | 컴퓨터의 기기 등록 QR을 비추세요 | Point the camera at the device registration QR code on your computer | 등록은 윈도우에서도 됨 |
| `accounts.unsupported` | … 맥에서 로그인하세요. | … 컴퓨터에서 로그인하세요. | … Sign in on the computer. | 모델 계정은 윈도우에서도 됨 |
| `accounts.help.manage` | 순서 바꾸기와 API 키 제거는 맥에서 합니다 | 순서 바꾸기와 API 키 제거는 컴퓨터에서 합니다 | Change the order or remove an API key on the computer | 위와 같음. 웹의 모델 계정에 ↑·↓와 "키 제거"가 있음 |
| `accounts.error.key_needs_secure_link` | … 집 Wi-Fi만을 쓰면 맥에서 입력하세요. | … 집 Wi-Fi만을 쓰면 컴퓨터에서 입력하세요. | … enter the key on the computer. | 게이트웨이도 이 글의 윈도우용을 따로 가짐(`src/accounts/api.ts`) |
| `accounts.error.mac_only_method` | 이 방식은 맥에서 해야 합니다 | 이 방식은 컴퓨터에서 해야 합니다 | This method works only on the computer | 위와 같음 |
| `accounts.error.login_in_progress` | 맥이나 다른 폰에서 로그인이 진행 중입니다. … | 컴퓨터나 다른 폰에서 로그인이 진행 중입니다. … | Another sign-in is running on the computer or on another phone. … | 모델 계정은 윈도우에서도 됨 |
| `update.consentOnMac` | 맥의 웹 설정에서 새 안내문에 동의한 뒤 업데이트하세요. | 컴퓨터의 웹 설정에서 새 안내문에 동의한 뒤 업데이트하세요. | Agree to the new notice in the web settings on the computer, then update. | 업데이트는 윈도우에서도 됨. 웹 설정의 "업데이트"에서 동의함 |
| `settings.error.forbidden` | 이 설정은 맥의 웹 설정에서만 바꿀 수 있습니다. | 이 설정은 컴퓨터의 웹 설정에서만 바꿀 수 있습니다. | The gateway lets only the web settings on the computer change this setting. | 설정의 거절은 컴퓨터와 관계없음 |
| `settings.outputCheck.detail` | 검사는 맥, 서버, 계정에 접근하는 데 … | 검사는 컴퓨터, 서버, 계정에 접근하는 데 … | … reach your computer, servers or accounts. | 결과물 검사는 윈도우에서도 됨 |
| `chatPage.clip.file` | Mac 파일 첨부 | 컴퓨터의 파일 첨부 | Attach a file of the computer | 윈도우에서는 첨부가 안 되지만, 이 줄은 흐리게 보임. 웹의 같은 줄은 "이 컴퓨터의 파일 첨부" |

## 그대로 둔 글

| 글 | 까닭 |
| --- | --- |
| `more.voice.mac` "맥의 음성", `screens.voiceStatus.hint` "음성 설치와 켜기·끄기는 맥의 웹 설정에서 합니다.", `.hostOn` "켜짐 · 맥의 음성 구성", `.hostOff` "꺼짐 · 맥의 음성 구성" | 음성은 맥에서만 됩니다(`src/runtime/platform.ts`의 `WINDOWS_UNSUPPORTED.voice`). "컴퓨터"로 바꾸면 윈도우에서 설치할 수 있다는 틀린 말이 됩니다. 윈도우에서 이 줄이 보이는 것은 글이 아니라 조건의 문제라서 버그 1072로 적었습니다. |
| 파일 창의 제목 "현재 게이트웨이 Mac 파일" (`ui/HostDocuments.kt`) | 파일 첨부를 지원하는 게이트웨이에서만 열립니다. 지금은 맥뿐입니다. |
| `settings.formal.tool.tla-tlc`의 "Homebrew" | 형식 검증 화면을 숨겨 두어 보이지 않습니다(`FORMAL_SETTINGS_SHOWN = false`, 버그 377). Homebrew로 설치하는 것도 맥뿐입니다. |
| `accounts.remove.shared`의 "터미널" | 윈도우에도 터미널이 있습니다. |

## 지운 글

| 글 | 까닭 |
| --- | --- |
| `app.unenrolled` "이 기기의 등록이 해제됐습니다. 맥에서 새 등록 QR을 만들어 다시 등록하세요." | 버그 464의 수정(`357cf67cb`) 뒤로 쓰는 곳이 없습니다. 노트 1071은 이 글이 화면에 나온다고 적었지만 틀렸습니다. |

## 새로 쓴 글 (버그 1067)

| 열쇠 | 한국어 | 영어 | 나오는 때 |
| --- | --- | --- | --- |
| `chatPage.clip.file.waiting` | 게이트웨이에 연결하는 중입니다. 연결된 뒤 다시 누르세요. | Still connecting to the gateway. Try again once it is connected. | 지원하는지 아직 모를 때 흐린 파일 줄을 누르면 |
| `chatPage.clip.file.unsupported` | 이 게이트웨이는 컴퓨터의 파일 첨부를 지원하지 않습니다. 사진은 첨부할 수 있습니다. | This gateway cannot attach files of the computer. You can still attach photos. | 지원하지 않는다고 답한 게이트웨이에서 흐린 파일 줄을 누르면 |

두 글이 대신하는 옛 글: "이 게이트웨이는 Mac 문서 첨부를 지원하지 않습니다. 폰 이미지는 (계속) 첨부할 수 있습니다." (`ui/Composer.kt`와 `AppModel.kt`에 하나씩)

## 안내서

같은 이름을 인용하는 곳을 함께 고쳤습니다: `docs/manual.md`, `docs/manual.ko.md`, `android/README.md`, `android/README.ko.md`, `android/DESIGN.md`. 안내서의 그림에는 바꾼 글이 없습니다.
