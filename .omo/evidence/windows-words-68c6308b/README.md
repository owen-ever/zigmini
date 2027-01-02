# 윈도우에서 보이는 맥의 글 (1072, 1073)

작업 68c6308b, 2027-01-02 KST. 브랜치 `fix/windows-words-68c6308b`, 시작 커밋 `efb903198`. 운영자가 확인함 카드 「윈도우의 맥 글」에서 두 가지를 모두 골랐습니다.

## 1072. 앱의 음성 줄

- **원인(확인됨, 코드와 재현):** 게이트웨이는 음성을 설치할 수 없으면 `GET /api/settings/voice/install`에 `installable: false`로 답합니다. 맥의 체크아웃과 Docker 실행은 맥의 스크립트가 음성을 설치해서 이렇게 답하고, 윈도우는 음성이 없어서 이렇게 답합니다. 앱은 둘을 나누지 않고 늘 맥의 것으로 읽었습니다.
- **기준:** 앱이 이미 아는 `onWindows`입니다(`GET /api/settings/language`의 `windows`, 1034). 윈도우이면서 `installable: false`일 때만 줄이 없습니다.
  - 이 값은 게이트웨이마다 저장됩니다. 그래서 앱을 다시 켠 첫 화면부터 맞고, 게이트웨이를 바꾸면 그 게이트웨이의 값이 됩니다.
  - `GET /api/settings/voice`의 `unsupported`를 읽으면 같은 것을 알려 주는 값이 둘이 됩니다. 이 값도 첫 답 전에는 알 수 없습니다.
  - 나중에 윈도우가 음성을 설치할 수 있게 되면 `installable: true`가 오고, 앱을 고치지 않아도 줄이 나옵니다.
- **첫 연결의 순서:** 음성의 답이 언어의 답보다 먼저 오면 줄이 나타났다가 없어질 수 있었습니다. `AppModel.loadVoiceInstall`이 언어의 답을 기다린 뒤에 음성의 답을 씁니다. 언어를 읽지 못하면 기다리지 않고, 마지막에 저장한 값을 씁니다.

| 경우 | 음성의 줄 | 확인한 시험 |
|---|---|---|
| 맥의 npm 설치: 설치 전, 설치 중, 설치됨 | 전과 같음 | `VoiceInstallStatusTest`, `VoiceInstallGuardTest` |
| 맥의 체크아웃이나 Docker 실행(`installable: false`) | 전과 같음("맥의 음성 구성") | `aHostManagedGatewayShowsOnlyOnOrOff`, `aWindowsGatewayShowsNoVoiceOnEitherScreenAndLeavesNoGap`의 맥 쪽 |
| 윈도우 | 없음. 제목, 안내, 빈 칸도 없음 | `aWindowsGatewayShowsNoVoiceOnEitherScreenAndLeavesNoGap` |
| 아직 답을 받지 못함 | 없음 | `theStatusWaitsForTheAnswerThatTellsTheComputer`, `theStatusIsAbsentWithoutAStatusAndOutsideTheConnectionScreen` |
| 윈도우와 맥의 지그미니를 바꿔 가며 씀 | 고른 게이트웨이를 따름 | `theVoiceRowComesAndGoesWithTheComputerOfTheChosenGateway` |

## 1073. 예약 실행의 오류 글과 매뉴얼

| 언어 | 윈도우에서 전 | 윈도우에서 뒤 |
|---|---|---|
| 한국어 | 내용에 비밀 값으로 보이는 글이 있어 저장하지 않았습니다. 비밀 값은 스크립트가 실행할 때 파일이나 키체인에서 읽게 하세요. | 내용에 비밀 값으로 보이는 글이 있어 저장하지 않았습니다. 지시문에서 비밀 값을 빼세요. 작업에 비밀 값이 필요하면 PC의 파일에 두고, 지시문에는 그 파일의 경로만 쓰세요. |
| 영어 | Not saved: the content looks like it holds a secret. Let the script read secrets from a file or the keychain when it runs. | Not saved: the content looks like it holds a secret. Take the secret out of the instruction. If the work needs it, keep it in a file on the PC and write only the path of that file in the instruction. |

- 맥의 글은 그대로입니다. 웹의 윈도우용 글은 모두 "PC"라고 쓰므로 이 글도 따릅니다.
- **놓친 까닭(확인됨):** 윈도우에서 맥의 낱말이 나오면 실패하는 시험(`test/unit/ui-language.test.ts`)이 있었지만, 낱말 목록 `MAC_WORDS`에 "키체인"이 없었습니다.
- **매뉴얼:** 40줄 가운데 21줄을 바꾸고 19줄을 그대로 두었습니다. 줄마다의 전과 뒤, 까닭은 `manual-lines.md`에 있습니다. 목록 밖의 줄은 바뀌지 않았습니다.

## 시험

| 무엇 | 결과 | 기록 |
|---|---|---|
| 앱, 고치기 전 코드(`efb903198`) | `VoiceInstallStatusTest` 11개 가운데 새 시험 2개만 실패. 하나는 윈도우의 화면에 줄이 있어서, 하나는 컴퓨터를 알기 전에 음성의 답을 써서 실패함 | `app/app-runs.txt` |
| 앱, 고친 코드 | 23개 묶음에서 실패 0개. 음성, 윈도우, 더보기 화면, 게이트웨이 바꾸기, 앱의 글을 봄 | `app/app-runs.txt` |
| 앱의 뮤테이션(새 시드 2258095135, `VoiceInstall.kt`의 모든 변이) | 82개를 모두 잡음, 살아남은 것 0개, 같은 동작이라 도구가 뺀 것 19개 | `mutation/` |
| 웹, 고치기 전 | 새 기대 2개가 실패(통과 72) | `web/web-runs.txt` |
| 웹과 매뉴얼, 고친 뒤 | 15개 파일, 258개 통과, 실패 0개. 타입 검사 오류 0개 | `web/web-runs.txt` |
| 웹의 뮤테이션 고르기(`scripts/mutation-run.ts --list`) | 바뀐 것이 글뿐이라 돌릴 시험 0개(609개 가운데). 모든 시험이 대상 코드를 아직 찾음(6043곳, 못 찾음 0) | `mutation/web-select.json` |

- 새 시험은 5개이고, 그가운데 1개(`aWindowsGatewayHasARowOnlyOnceItCanInstallVoice`)가 뮤테이션 감시 시험입니다(20%).
- `AppModel.kt`의 바뀐 줄(언어의 답을 기다림)은 변이 도구가 보지 않습니다. 이 줄이 없는 고치기 전 코드에서 `theStatusWaitsForTheAnswerThatTellsTheComputer`가 실패하는 것으로 확인했습니다.
- 그림: `~/Documents/zigmini-output/windows-words-68c6308b/`의 `앱-음성-줄-전과-뒤.png`와 `앱-음성-줄-어두운-테마와-맥.png`. 맥의 두 화면은 전과 뒤의 그림 파일이 완전히 같습니다.
- git 보호 장치가 첫 명령을 한 번 막았습니다. 확인용으로 넣은 훅 설정 읽기 줄 때문이었고, 필요 없는 줄이라 빼고 진행했습니다.

## 윈도우에서 음성과 상관있는 앱의 다른 곳

- 마이크 버튼과 더보기의 "음성 답변" 스위치: 게이트웨이의 음성 설정이 꺼져 있으면 없습니다. 윈도우는 늘 꺼짐이라고 답하므로 답을 받은 뒤에는 없습니다. 첫 답을 받기 전에는 보입니다. 원인이 달라 고치지 않고 1074에 적었습니다.
- 음성의 오류 글 4개(`AppStrings.kt`)와 "음성" 표시(`screens.tag.voice`)는 음성을 쓴 뒤에만 나옵니다.

## 찾았지만 고치지 않은 것

`docs/patch-notes-next.md`의 1074(첫 답 전의 마이크 버튼), 1075(윈도우에서 Aside를 권할지), 1076(영어 설치 안내서의 화면 이름), 1077(윈도우의 터미널에서 지그미니의 Git을 쓰지 않는 명령)입니다.

## 확인하지 못한 것

- 진짜 폰과 윈도우 컴퓨터의 화면. 앱은 Robolectric으로, 윈도우의 동작은 코드로만 확인했습니다.
- `test:all`과 앱 전체 테스트. 다음 버전을 합칠 때 한 번에 돌립니다.
