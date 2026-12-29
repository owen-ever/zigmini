# 앱의 모델 계정 화면에 연결 시험 단추 넣기 (개선 903, 작업 fc498d7f, 2026-12-30 KST)

기준은 `test/kit-20261229`의 `5c4acf903`입니다. 커밋은 둘입니다.

1. 게이트웨이와 웹: `bfa5caf28`
2. 앱, 매뉴얼, 패치 노트: 이 문서가 들어 있는 커밋

## 시험할 수 있는 계정이 정해지는 길

- `src/accounts/service.ts`의 `accountCanTest` 한 함수가 정합니다. 목록의 `canTest`와 시험의 거절이 이 함수를 함께 씁니다.
- 웹(`web/accounts.js` accountRows)과 앱(`AccountsSettings.kt` accountEntryOf)은 `canTest`만 봅니다. 제공자 이름을 보지 않습니다.
- 지금은 Claude Code에 로그인한 Claude 계정만 참입니다. 엔진의 시험(`testClaudeCliAccount`, 엔진 `0.0.4-beta`)이 Claude Code 프로그램을 실행해서
  그 계정의 로그인으로 짧은 요청을 보내기 때문입니다. ChatGPT 계정은 개선 889가 더합니다.

## 시험의 답에 들어 있는 것 (엔진 코드로 확인)

- 게이트웨이가 내보내는 값은 `model`, `outcome`, `reason`, `status`, `at`뿐입니다(`src/accounts/api.ts` checkView).
- `reason`은 엔진이 분류한 짧은 값입니다(예: `timeout`, `no_result`). 제공자가 보낸 글은 `message`에만 있고, 게이트웨이가 뺍니다. 테스트는 `message`에
  이메일 모양의 글을 넣고 폰의 답에 없는 것을 봅니다.
- 엔진의 시간 제한은 60초이고 앱의 읽기 제한은 90초입니다. 앱이 먼저 끊지 않습니다.
- 다시 로그인해야 하는 계정은 엔진이 시험을 거절합니다(`needs_sign_in`). 그러면 앱은 그 계정 아래에 거절한 까닭을 보여 줍니다.

## 테스트

| 확인 | 결과 |
| --- | --- |
| 계정 단위 테스트(api, service, web, sign-in-language) | 134개 통과, 실패 0 |
| 같은 테스트를 고치기 전 소스(`5c4acf903`)에서 | 5개 실패: 폰의 시험 요청이 404, `canTest`가 없음, 웹이 스스로 정함 |
| 타입 검사 | 통과 |
| 매뉴얼, 문서 링크, 소개, 웹 글 테스트 | 68개 통과, 실패 0 |
| 계약 테스트 `accounts-api.contract.test.ts`(격리한 엔진, 가짜 계정) | 7개 통과, 실패 0 |
| 앱 테스트(`Accounts*`, `MorePagesGuardTest`) | 69개 통과, 실패 0 |
| 같은 앱 테스트를 기능을 뺀 코드에서 | 66개 가운데 7개 실패: 요청(1), 규칙(2), 모델(2), 화면(1), 좁은 화면(1) |

"기능을 뺀 코드"는 앱에서 `canTest`를 읽는 곳, 단추, 결과 줄, 요청을 보내는 곳만 막은 것입니다. 기준 커밋의 앱에는 새 함수가 없어서 새 테스트가
컴파일되지 않습니다. 그래서 이렇게 확인했습니다.

새 테스트는 게이트웨이 3개(모두 뮤테이션 감시)와 앱 6개(2개가 뮤테이션 감시)입니다. 9개 가운데 5개가 감시 테스트입니다.

## 뮤테이션

| 대상 | 시드 | 결과 |
| --- | --- | --- |
| `src/accounts/service.ts` (accountCanTest, accountView, providers, test) | 1064529779 | 17개 모두 잡음 |
| `web/accounts.js` | 1064529779 | 30개 모두 잡음 |
| `src/accounts/api.ts` (경로 표, listing, checkView) | 1064529779 | 26개 가운데 5개가 살아남음 |
| `AccountsSettings.kt`의 규칙 | 1981138733985 | 40개 모두 잡음 |

살아남은 5개는 감시 범위에 새로 넣은 폰 경로 표의 기존 줄입니다(폰 목록, 로그인, 키). 이번에 바꾼 줄은 아닙니다. 이 줄을 지키는 테스트가 다른 묶음에
있어서 이 묶음에서는 잡히지 않았습니다. 폰 경로 표 전체를 지키는 테스트를 `bfa5caf28`에 더했습니다. 다시 돌린 결과는 아래에 있습니다.

## 합친 코드에서 다시 확인 (`5eeaf558b`, 테스트 패키지의 코드)

| 대상 | 시드 | 결과 | 기록 |
| --- | --- | --- | --- |
| `src/accounts/api.ts` (경로 표, listing, checkView) | 1064529779 | 후보 26개 모두 잡음 | `merged-mutation-api-seed1064529779.json` |
| 같은 대상 | 277917944 | 후보 26개 모두 잡음 | `merged-mutation-api-seed277917944.json` |
| `src/accounts/service.ts` (accountView, providers) | 277917944 | 8개 모두 잡음 | `merged-mutation-service-view-seed277917944.json` |
| `web/accounts.js` | 277917944 | 30개 모두 잡음 | `merged-mutation-web-seed277917944.json` |
| `AccountsSettings.kt`의 규칙 | 2711819197688 | 후보 195개 모두 잡음(동등 변이 45개는 뺌) | `merged-mutation-app-accounts-seed2711819197688.txt` |
| `Pages.kt`의 화면을 떠나는 길, 합쳤을 때의 시험 | 2607634783808 | 22개 가운데 1개가 살아남음: `closed@45:keeps test` | `merged-mutation-app-leaving-before-seed2607634783808.txt` |
| 같은 대상, 고친 시험 | 2714244213105 | 22개 모두 잡음 | `merged-mutation-app-leaving-after-seed2714244213105.txt` |

- 처음 살아남은 API 변이 5개는 두 시드에서 모두 잡혔습니다. 잡은 것은 폰 경로 표 전체를 지키는 테스트입니다.
- `accountCanTest`가 든 묶음(service의 `test`)은 작업 00f8c143이 돌립니다. 여기서는 돌리지 않았습니다.
- 화면을 떠나면 시험 결과를 지우는 `test = null`은 합친 코드에 있습니다(`Pages.kt:117`). 동작은 `AccountsModelTest`가 지킵니다. 그런데 이 길의 뮤테이션
  시험(`MoreFirstScreenGuardTest`)은 준비 상태에 시험 결과가 없어서, `test = null`을 빼는 변이를 잡지 못했습니다. 준비 상태에 시험 결과를 넣었습니다.
  앱 코드는 바꾸지 않았습니다.
- 고친 뒤 `MoreFirstScreen*`과 `Accounts*` 앱 테스트는 77개가 모두 통과했습니다(실패 0).

## 화면

`AccountTestCaptureTest.kt`를 앱 테스트 폴더에 잠시 넣어 찍었습니다. 폰(390x844dp)과 폴드8을 펼친 크기(805x967dp), 밝은 화면과 어두운 화면,
한국어와 영어, 다섯 상태(누르기 전, 도는 중, 성공, 실패, 거절)로 40장입니다. 계정 이름은 지어낸 것입니다. ChatGPT 계정에도 `canTest`를 참으로 두고
같은 단추와 결과가 나오는 것을 봤습니다.

## 확인하지 못한 것

- 실제 모델 계정으로는 시험하지 않았습니다. 지어낸 답으로만 확인했습니다.
- 실제 폰에서 눌러 보지 않았습니다.

## 그 밖의 기록

- Git 보호 장치가 훅 설정을 읽는 줄이 든 명령을 한 번 막았습니다. 필요 없는 읽기여서 그 줄만 빼고 나머지를 돌렸습니다.
