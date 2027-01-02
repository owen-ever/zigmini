# 잠깐 보이는 마이크 버튼과 Git이 없는 윈도우의 명령 (1074, 1076, 1077)

작업 96123455, 2027-01-02 KST. 브랜치 `fix/mic-and-git-96123455`, 시작 커밋 `6b8e39644`. 운영자가 확인함 카드 「새로 찾은 것」에서 1번(1074)과 3번(1077)을 골랐습니다. 1076은 답이 분명해서 함께 고쳤습니다.

## 1074. 잠깐 보이는 마이크 버튼

- **원인(확인됨, 코드와 재현):** 앱은 게이트웨이의 답을 받기 전에 음성이 켜진 것으로 봅니다. 마지막 답을 저장하지 않아서, 켤 때마다 다시 모릅니다.
- **고친 것:** 마지막 답을 게이트웨이마다 저장하고 다음 처음 값으로 씁니다. `windows`를 저장하는 자리와 방법을 그대로 따랐습니다.
- **함께 고쳐야 했던 것 둘:**
  - 답을 읽지 못하면 전에는 "켜짐"이 됐습니다. 그대로 두면 처음 값이 맞아도 버튼이 다시 나옵니다. 이제는 마지막 답을 씁니다.
  - 게이트웨이를 바꾼 뒤에 늦게 온 답을 버립니다. 그러지 않으면 다른 게이트웨이의 값으로 저장됩니다.

| 경우 | 마이크 버튼과 "음성 답변" | 확인한 시험(`VoiceStartTest`) |
|---|---|---|
| 음성 켜짐 | 처음부터 끝까지 나옴. 사라지는 순간 없음 | `onAnsweredShowsVoiceAtEveryMomentOfTheNextStart` |
| 음성 꺼짐 | 다음에 켤 때 처음부터 없음 | `offAnsweredOnceHidesVoiceFromTheFirstMomentOfTheNextStart` |
| 윈도우(늘 꺼짐이라고 답함) | 같음 | `eachSwitchShowsTheValueOfTheChosenGatewayAndALateAnswerOfTheOtherChangesNothing` |
| 게이트웨이를 바꿈 | 고른 게이트웨이의 마지막 답. 늦게 온 답은 버림 | 같은 시험 |
| 연결이 안 됨 | 마지막 답을 그대로 씀 | `offAnsweredOnce…`, `aFrameIsKeptForTheNextStartAndAFailedReadKeepsTheLastAnswer` |
| 웹에서 켜거나 끔(`voice.updated`) | 바로 바뀌고, 다음에 켤 때도 그 값 | `aFrameIsKept…` |
| 지우고 다시 등록함 | 모르는 것으로 돌아가 버튼이 나옴(전과 같음) | `aGatewayRemovedAndEnrolledAgainBeginsAsUnknown` |
| 한 번도 답을 받지 않음 | 버튼이 나옴(전과 같음) | `offAnsweredOnce…`의 첫 부분 |

- **남는 것:** 앱이 꺼진 동안 웹에서 음성을 켜면, 다음에 켰을 때 한 번은 첫 답이 온 뒤에 버튼이 나옵니다. 앱은 그 전에 알 수 없습니다.

## 1077. Git이 없는 윈도우의 터미널 명령

**재현됐습니다.** 진짜 윈도우 10(22H2, ko-KR)에 따로 만든 폴더에서 했습니다.

- 홈, 사용자 폴더, 임시 폴더, 포트, 등록 이름, Bun 폴더를 모두 나눴습니다. 실행할 때마다 값을 출력했습니다. 그 컴퓨터의 지그미니, PATH, 레지스트리, 설치된 프로그램은 바꾸지 않았습니다.
- 지그미니의 Git은 제품의 설치 코드(`ensureGit`)가 받았고, `zigmini.cmd`도 제품의 코드(`commandFiles`)가 만들었습니다.
- 그다음 `person.ps1`이 사람이 치는 것처럼 PowerShell에서 명령을 하나씩 실행했습니다.

| PowerShell에 친 명령 | Git이 없는 터미널, 고치기 전 | Git이 없는 터미널, 고친 뒤 | PC의 Git이 PATH에 있을 때(전과 뒤 같음) |
|---|---|---|---|
| `zigmini scan . --scope tracked` | `scan_input_failed`, 종료 코드 2 | 검사함, 0건, 종료 코드 0 | 검사함, 종료 코드 0 |
| `zigmini scan . --scope git` | 같음 | 검사함, 0건, 종료 코드 0 | 검사함, 종료 코드 0 |
| `zigmini merge-check --tested HEAD --target dev` | `Executable not found in $PATH: "git"`, 종료 코드 2 | `same`, 종료 코드 0 | `same`, 종료 코드 0 |
| `zigmini heavy test -- where.exe git` | 찾지 못함, 종료 코드 1 | 지그미니의 Git을 찾음 | PC의 Git을 찾음 |
| `zigmini --version`, `zigmini status` | 됨 | 됨 | 됨 |

- **`git`을 부르는 다른 명령:** 명령줄에서는 `scan`, `merge-check`, `heavy`가 부릅니다. 셋의 원인이 같아서 한 곳(`src/cli/main.ts`의 `runSystem`)에서 고쳤습니다. 모든 `zigmini` 명령이 이곳을 지나므로 나중에 생기는 명령도 같습니다.
- **Git이 이미 있는 컴퓨터:** 터미널이 `git`을 찾으면 아무것도 바꾸지 않습니다. 위 표의 마지막 칸이 그 확인입니다.
- **맥:** `/usr/bin/git`이 늘 있으므로 그대로입니다. 그래서 개발자 도구가 없는 맥의 같은 문제는 남습니다. 1078에 적었습니다.
- 출력은 `windows/before.txt`와 `windows/after.txt`, 시험 도구는 `windows/tools/`에 있습니다. 계정 이름은 지웠습니다.

## 시험

| 무엇 | 결과 | 기록 |
|---|---|---|
| 앱, 고치기 전 코드(`6b8e39644`) | 새 시험 5개 가운데 4개와 기대를 바꾼 시험 2개만 실패. 나머지 1개는 "음성이 켜져 있으면 늘 보임"이라 전과 뒤가 같아야 함 | `app/app-runs.txt` |
| 앱, 고친 코드 | 21개 묶음, 233개, 실패 0개. 음성, 게이트웨이 바꾸기와 등록, 더보기, 입력칸을 봄 | `app/app-runs.txt` |
| 앱의 뮤테이션(새 시드 1722803115, 음성 규칙의 모든 변이) | 39개를 모두 잡음, 살아남은 것 0개. 전부터 같은 동작으로 뺀 것 7개(까닭은 기록에 있음) | `mutation/` |
| 명령줄, 고치기 전 코드 | 새 시험 1개만 실패. 오류가 진짜 윈도우에서 본 것과 같음 | `command-line/test-runs.txt` |
| 명령줄, 고친 코드 | 39개 파일, 919개 통과, 실패 0개, 건너뜀 7개(윈도우에서만 도는 시험). 타입 검사 오류 0개. 노트를 고친 뒤 문서의 링크 시험 4개도 통과 | `command-line/test-runs.txt` |
| 명령줄의 뮤테이션(새 시드 598648177, `own-git`의 모든 변이) | 14개를 모두 잡음, 살아남은 것 0개. 바뀐 줄(`src/cli/main.ts:229`)의 변이도 그 안에 있음 | `mutation/` |
| 뮤테이션 고르기 | 바뀐 줄을 보는 시험은 609개 가운데 1개. 모든 시험이 대상 코드를 아직 찾음(6,044곳, 못 찾음 0) | `mutation/` |

- 새 시험은 7개이고, 그가운데 2개가 뮤테이션 감시 시험입니다(29%): `anAnswerWinsAndWithoutOneTheLastValueStays`, `own-git.guards.ts`의 터미널 시험.
- 기대를 바꾼 옛 시험은 `anUnknownOrFailedVoiceSettingReadKeepsVoiceOn`입니다. "읽지 못하면 켜짐"을 "읽지 못하면 마지막 답"으로 바꿨고, 켜짐과 꺼짐을 모두 봅니다.
- `AppModel.kt`와 `GatewayStore.kt`의 바뀐 줄은 변이 도구가 보지 않습니다. 이 줄이 없는 고치기 전 코드에서 위의 시험 6개가 실패하는 것으로 확인했습니다.
- 그림: `~/Documents/zigmini-output/mic-and-git-96123455/app-mic-before-after.png`. 앱의 진짜 상태를 Robolectric으로 그렸습니다.
- Git 보호 장치가 윈도우용 시험 도구를 만드는 명령을 한 번 막았습니다. 배치 파일에 넣은 Git 환경 변수 비우기 줄 때문이었고, 필요 없는 줄이라 빼고 진행했습니다.

## 확인하지 못한 것

- 진짜 폰의 화면. 에뮬레이터도 켜지 않았습니다.
- Git을 정말 설치한 적 없는 윈도우. 그 컴퓨터에는 Git이 있어서, PATH에서 Git을 뺀 환경으로 했습니다. 윈도우 11도 보지 않았습니다.
- 자동 조절을 켠 헤비슬롯의 `zigmini heavy`(윈도우). 꺼진 상태(기본값)만 봤습니다.
- `test:all`과 앱 전체 테스트. 다음 버전을 합칠 때 한 번에 돌립니다.

## 1076. 영어 안내서의 화면 이름

`docs/setup.md:64`, `docs/setup-windows.md:57`, `docs/second-mac-check.md:178`의 "Set up zigmini"를 화면의 글 "zigmini setup"(`web/i18n/accounts.js`의 `setup.group.setup`)으로 고쳤습니다. 저장소 전체에서 대소문자 구별 없이 찾았고, 이 화면을 옛 이름으로 부르는 곳은 남지 않았습니다. 한국어 안내서는 "zigmini 설정"으로 이미 맞습니다.
