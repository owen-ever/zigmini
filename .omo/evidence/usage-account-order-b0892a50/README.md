# 버그 966: 구독 사용량의 계정 번호가 설정의 계정 순서와 다름 (작업 b0892a50)

계정, 토큰, 구독 회사의 답은 모두 지어낸 것입니다. 시험은 임시 홈에서 돌았고, 실제 계정과 운영 게이트웨이는 쓰지 않았습니다.

## 파일

| 파일 | 내용 |
| --- | --- |
| `red.txt` | 고치기 전 코드(origin/dev `488adc882`)에서 새 시험이 실패한 기록 |
| `green.txt` | 고친 코드에서 같은 시험과 관련 시험이 통과한 기록 |
| `web-order-check.ts` | 실제 게이트웨이, 브리지, 엔진을 띄우고 Aside의 두 탭으로 순서를 옮기는 도구 |
| `web-before.txt`, `web-after.txt` | 그 도구의 고치기 전과 뒤의 결과 |
| `run-app.sh`, `UsageOrderCaptureTest.kt` | 앱의 시험을 고치기 전과 뒤의 코드에서 돌리고 그림을 만드는 도구 |
| `app.txt` | 그 도구의 결과 |
| `../mutation/` | 바뀐 줄을 감시하는 뮤테이션의 시드와 결과 |

그림은 저장소에 올리지 않습니다(`.gitignore`). 웹 한 장과 앱 한 장이 `~/Documents/zigmini-output/usage-account-order-b0892a50/`에 있습니다(`usage-order-web.png`, `usage-order-app.png`).

## 원인의 재현

실제 엔진에서 `POST /api/accounts/order`로 순서를 옮겼습니다(`accounts-order.contract.test.ts`).

| 자리 | 옮긴 뒤 설정 | 고치기 전 사용량 | 고친 뒤 사용량 |
| --- | --- | --- | --- |
| Claude | 1 two, 2 one | 1 one, 2 two | 1 two, 2 one |
| ChatGPT | 1 third, 2 first, 3 second | 1 first, 2 second, 3 third | 1 third, 2 first, 3 second |

## 구독 회사에 물은 횟수

계정 두 개로 같은 순서를 밟아 센 요청 수입니다. 엔진이 시작할 때 스스로 묻는 2번은 뺐습니다.

| 때 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 페이지 두 개와 설정을 열 때 | 4 | 4 |
| 순서를 한 번 옮길 때 | 2 | 0 |
| `/usage`를 한 번 보낼 때 | 2 | 2 |

## 뮤테이션

감시하는 줄의 변이 후보를 모두 돌렸습니다. 살아남은 변이는 없습니다.

| 대상 | 시드 | 잡은 수 |
| --- | --- | --- |
| `src/usage.ts`, `src/usage-api.ts` | 689225782 | 76 / 76 |
| `web/usage.js`, `web/app.js`의 `refreshUsage` | 1338859691 | 165 / 165 |
| `web/accounts.js`와 함께 묶인 설정 화면 | 1394835286 | 325 / 325 |

새 시험 10개 가운데 7개가 이 감시에 들어갑니다. 나머지 3개는 실제 엔진 시험 1개와 앱 시험 2개입니다.

## 계정 번호가 보이는 자리

설정의 목록이 기준입니다. 나머지는 모두 `GET /api/usage`의 번호나 `/usage`의 순서를 그대로 씁니다. 둘은 `src/usage.ts`의 `inOrder`가 정합니다.

| 화면 | 자리 | 코드 |
| --- | --- | --- |
| 웹 | 설정 > 모델 계정(기준) | `web/accounts.js` `accountItem` |
| 웹 | 구독 사용량의 칸과 상세 보기 | `web/usage.js` `column`, `detail` |
| 웹 | 접은 오른쪽 칸의 사용량 설명 | `web/usage.js` `usageSummary` |
| 웹 | 채팅 위의 "다시 로그인" 줄 | `web/app.js` `renderSignInNotice` |
| 앱 | 더보기 > 모델 계정(기준) | `ui/AccountsSettings.kt` `AccountRow` |
| 앱 | 작업 현황과 넓은 화면의 오른쪽 칸, 상세 보기 | `ui/Usage.kt` `AccountCell` |
| 앱 | 접은 오른쪽 칸의 사용량 설명 | `ui/SideColumn.kt` `SideStrip` |
| 채팅 | `/usage`의 줄 순서와, 이름이 메일 주소인 계정의 "계정 N" | `src/usage.ts` `readAccounts`, `formatUsageReport` |

## 경계

| 경우 | 확인한 시험 |
| --- | --- |
| 계정이 하나 | `usage-api.guards.ts`의 기존 시험(번호 1, 그대로 통과) |
| 계정을 더하거나 지움 | `usage-api.guards.ts`, `accounts-order.contract.test.ts` |
| 조회가 일부만 성공 | `usage-api.guards.ts`(실패한 계정이 자기 번호를 지킴), 계약 시험의 Claude 계정 |
| 구독이 두 종류 | 계약 시험(Claude와 ChatGPT를 따로 옮김) |
| 게이트웨이를 다시 켬 | 계약 시험 |
| 읽는 중에 순서가 바뀜 | `usage-web.guards.ts`, `UsageWorkModelTest` |
| 앱의 사용량 칸과 열린 계정 화면 | `AccountsFlowTest`(시간이 지나지 않아도 바로 바뀜) |
| 보이지 않던 웹 페이지 | `usage-web.guards.ts`(다시 볼 때 바로 읽음) |
