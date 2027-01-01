# 합쳐진 화면의 ChatGPT 로그인 (작업 da756f76)

2027-01-01. 브랜치 `integration/next-da756f76`의 작업 폴더에서 `/setup`과 설정을 여섯 요금제로 보았습니다. 제품 코드와 시험은 고치지 않았습니다.

## 결과

- 로그인 순서는 여섯 요금제 모두 맞습니다. `free`와 `go`만 첫 로그인 뒤에 안내문과 **한 번 더 로그인**이 나옵니다. 두 번째 로그인 중에는 사라지고, 취소하면 돌아오고, 끝나면 없어집니다. 나머지 넷은 안내문 없이 바로 "로그인됐습니다"로 갑니다.
- 화면에는 입증된 결함이 네 가지 있습니다(아래 D1~D4). 취소한 뒤의 누름은 "After a cancel"에 따로 적었습니다.
- 잘린 글자, 가로로 넘친 화면, 없어진 선택 단계의 문구는 141장에 없습니다.

## 고친 뒤

D1~D4는 커밋 `c0add8885`에서 고쳤습니다. 아래의 표는 고치기 전의 기록입니다. 고친 화면의 결과는 `README.md`의 "합친 로그인 화면의 결함 네 가지"와 `sign-in-screens-fixed.json`(마지막 수정 뒤의 세 경우)에 있습니다.

## 방법

- `sign-in-screens.ts`가 `test/contract/chatgpt-sign-in.harness.ts`로 진짜 게이트웨이와 엔진 0.0.7-beta를 띄웠습니다. OpenAI는 `test/fixtures/fake-openai-login.ts`가 대신했습니다. 헤비슬롯(`test`)에서 시간 한도를 두고 돌렸습니다.
- 홈, 포트, launchd 접두사, Bun 폴더는 시작 전에 출력했고 모두 운영과 달랐습니다(`sign-in-screens.log`, `sign-in-screens-some.log`).
- 브라우저는 작업이 띄운 headless Chrome입니다(`--mute-audio`, 새 임시 프로필). 이 프로젝트의 순서는 Aside가 먼저지만, 다른 주소로 가는 요청을 막아야 해서 쓰지 않았습니다.
- 페이지에는 게이트웨이의 진짜 답을 주었습니다. 두 가지만 대신 답했습니다. 화면 언어, 그리고 "시작하는 중"을 찍는 동안의 로그인 상태 조회입니다. 이 상태는 1초도 안 되어 지나가서 처음 상태를 되풀이했습니다.
- 그림은 나란히 붙여 직접 모두 열어 보았습니다. 겹침과 잘림은 페이지에서 잰 값으로도 확인했습니다(`sign-in-screens.json`, `sign-in-screens-some.json`).
- 첫 실행은 17개 중 2개가 취소 뒤의 누름에서 멈췄습니다. 버튼이 켜진 뒤에 누르도록 스크립트를 고치고 `free` 390 영어, `go` 1440, `free` 설정을 다시 찍었습니다. 표의 그림은 다시 찍은 것입니다.

## 결함

| 번호 | 무엇 | 위치 | 근거 | 입증 |
|---|---|---|---|---|
| D1 | 영어 폰 너비에서 말풍선이 "On the ChatGPT Free and Go plans, GPT answers only after you sign in once more…" 안내문을 거의 다 덮습니다. 첫 로그인 뒤와 취소 뒤 모두 그렇습니다. 버튼은 덮지 않습니다. 자리를 고르는 계산이 덮는 상자의 수만 세기 때문입니다. 안내문 하나를 덮는 자리가 버튼 여러 개를 덮는 자리보다 낫다고 나옵니다. | `web/spotlight.js:75-76`, `web/setup-guide.js:74`의 `clear` | `free-setup-390-en-light-4-end.png`, `free-setup-390-en-light-6-cancelled.png`. 말풍선 세로 457~551, 안내문 466~561 | 입증(그림과 잰 값) |
| D2 | 한 번 더 로그인해야 하는 계정인데 화면 위는 "쓸 수 있는 모델 계정이 있습니다."라고 하고 **다음**도 주 버튼으로 켜집니다. 바로 아래 안내문과 말풍선은 아직 GPT가 답하지 않는다고 합니다. **다음**으로 끝까지 가면 마지막 화면이 "zigmini를 쓸 준비가 됐습니다"라고 합니다. | `src/accounts/service.ts:299-302`(계정 상태가 추가 로그인을 보지 않음), `web/accounts.js:932`, `web/onboarding.js:119,126` | 표의 D2 칸, `free-probe-1440-ko-light-9-last-step.png` | 입증(끝까지 눌러 봄). GPT가 정말 답하지 않는지는 이 시험에서 확인하지 않음 |
| D3 | 두 번째 로그인을 취소하면 **한 번 더 로그인**과 **다시 로그인**이 둘 다 주 버튼으로 보입니다. **다시 로그인**은 전 방식으로 다시 로그인해서, 끝나도 **한 번 더 로그인**이 그대로 남습니다. 말풍선은 맞는 버튼을 가리킵니다. 설정에는 말풍선이 없어 어느 쪽인지 알 수 없습니다. | `web/accounts.js:787-789`(`oneMore` 없이 시작) | 표의 D3 칸, `free-probe-1440-ko-light-8-failed-button-end.png`. 그 실행의 로그인 방식 기록은 older, newer, older | 입증(눌러 봄) |
| D4 | 로그인 페이지를 여는 순간에 말풍선이 "로그인하는 방법"의 번호 단계 1~3을 덮습니다. 말풍선이 같은 내용을 말하므로 할 일은 알 수 있습니다. 1440에서는 오른쪽이 비어 있습니다. | `web/setup-guide.js:69`(`accounts.open`에 `clear`가 없음) | 표의 D4 칸 | 입증(그림과 잰 값) |

작은 점(FAIL로 세지 않음):

- N1: 시작, 시작하는 중, 기다림에서 말풍선이 요약 문장이나 제공자 이름을 덮습니다. 그때 누를 것과 기다릴 곳은 가리지 않습니다. `web/setup-guide.js:66,70,78`.
- N2: 폰 너비의 끝 화면에서 말풍선이 카드의 "로그인됨" 줄을 덮습니다. 말풍선이 "로그인됐습니다"라고 말합니다. `web/setup-guide.js:76`에 `clear`가 없습니다.
- `free`와 `go` 사용자도 카드 이름은 "ChatGPT Subscription (Plus/Pro)"로 봅니다. 엔진이 준 이름입니다. 무료 사용자가 자기 것이 아니라고 여길 수 있습니다(추정).

## After a cancel (취소한 뒤)

첫 실행의 두 번은 두 번째 로그인을 취소한 뒤 **한 번 더 로그인**을 눌렀는데 20초 안에 새 로그인이 시작되지 않아 멈췄습니다.

- `free-setup-390-en: Error: timeout waiting for the sign-in address`
- `go-setup-1440-ko: Error: timeout waiting for the sign-in address`

`sign-in-cancel.ts`로 그 단계만 되풀이했습니다. 로그인 페이지를 열고 돌아와 취소한 뒤 눌렀고, 취소하는 시점을 페이지의 1초 간격 읽기 안에서 옮겼습니다. 누르는 방법은 셋입니다. 나타나자마자 누르기, 나타나자마자 눌러 80ms 뒤에 떼기, 켜진 뒤 눌러 80ms 뒤에 떼기. 기록은 `sign-in-cancel.json`에 있습니다.

| 화면 | 버튼 | 390 | 1440 | 빠진 누름 |
|---|---|---|---|---|
| 합친 화면 | 한 번 더 로그인 | 15 | 15 | 0 |
| 합친 화면 | 취소 아래의 다시 로그인 | 6 | 6 | 0 |
| 합치기 전(`7ebfb0f48`의 `web`) | 한 번 더 로그인 | 8 | 8 | 0 |
| 합치기 전(`7ebfb0f48`의 `web`) | 계정 줄의 다시 로그인 | 4 | 4 | 0 |

물어본 네 가지에 대한 답입니다(66번).

| 가능한 원인 | 센 것 | 답 |
|---|---|---|
| 누르는 동안 목록이 다시 그려져 버튼이 바뀜 | 0 | 이 측정에서는 없음 |
| 바쁜 동안의 누름을 페이지가 버림(`web/accounts.js:382`) | click이 온 66번 모두 3ms 안에 요청을 보냄 | 이 측정에서는 없음 |
| 게이트웨이나 엔진이 취소 직후의 로그인을 거절하거나 잃음 | 66번 모두 200 | 이 측정에서는 없음 |
| 버튼이 꺼져 있을 때 누름 | 누를 때 꺼져 있던 것 0 | 이 측정에서는 없음. 첫 실행은 아래와 같음 |

이보다 먼저 390에서만 한 24번(`sign-in-cancel-390.json`, 합친 화면 15번, 합치기 전 9번)도 모두 시작됐습니다. 그때는 로그인 페이지를 열지 않고 취소했습니다.

**첫 실행의 두 번에 대해 입증된 것:** `6-cancelled` 그림을 찍을 때 두 번 모두 로그인 버튼 두 개가 꺼져 있었습니다(`sign-in-screens.json`의 `mains`). 같은 실행에서 멈추지 않은 경우는 그때 모두 켜져 있었습니다. 누르기 직전 버튼 위를 덮은 것은 없었습니다. 켜진 것을 확인하고 누르게 고친 재실행은 모두 지나갔습니다.

**추정:** 스크립트가 버튼이 다시 켜지기 전에 눌렀습니다. 누른 순간의 상태는 그 실행이 기록하지 않아서 입증하지 못했습니다.

**버튼이 꺼진 채 보이는 시간:** 보통 0~4ms입니다. 66번 중 2번은 442ms와 381ms였습니다(합친 화면, 390과 1440에서 한 번씩, 둘 다 취소 시점 933ms). 그때 페이지의 `GET /login`이 취소의 답과 1ms 차이로 나갔고, "로그인을 취소했습니다."가 먼저 그려졌습니다. `poll`(`web/accounts.js:460`)은 `act`가 끝나지 않아도 화면을 다시 그리기 때문으로 보입니다. 두 번 모두 켜진 뒤 누르는 차례여서 누름은 빠지지 않았습니다. 꺼진 동안 누르면 아무 일도 없을 것으로 보지만 직접 눌러 보지는 않았습니다.

**합치기가 가져온 것인가:** 빠진 누름은 두 화면 모두 0이라 차이가 없습니다. 긴 꺼짐은 합친 화면에서만 나왔지만, 합치기 전 화면은 취소 시점을 875ms까지만 시험해서 비교할 수 없습니다. `act`와 `poll`의 해당 코드는 `7ebfb0f48`에도 같은 모양으로 있습니다.

`sign-in-cancel.ts`의 `edge`는 933ms 부근만 누르는 실행입니다. 줄에서 거두어져 돌지 않았습니다.

## 순간마다 할 일이 하나인가

| 순간 | 화면이 시키는 일 | 맞는가 |
|---|---|---|
| 시작 | 구독하는 쪽의 **로그인**을 누르기 | 맞음. 무료 사용자에게 "구독하고 있는 쪽"은 조금 어긋남 |
| 시작하는 중 | 기다리기 | 맞음 |
| 페이지 열기 | **로그인 페이지 열기**를 누르기 | 맞음. 번호 단계는 가려짐(D4) |
| 기다림 | 다른 탭에서 승인하고 기다리기 | 맞음 |
| 첫 로그인 끝, `free`와 `go` | **한 번 더 로그인**을 누르기 | 말풍선은 맞음. 요약과 **다음**이 다른 말을 함(D2) |
| 두 번째를 취소 | **한 번 더 로그인**을 누르기 | 말풍선은 맞음. 주 버튼이 둘(D3) |
| 끝 | **다음**을 누르기(설정에서는 할 일 없음) | 맞음 |

## 표

FAIL 뒤의 기호는 위의 결함 번호입니다. 설정에는 말풍선이 없습니다.

### `free`

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `free-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 어둡게 | 시작 | PASS (N1) | `free-setup-1440-ko-dark-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `free-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 어둡게 | 시작하는 중 | PASS (N1) | `free-setup-1440-ko-dark-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `free-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 어둡게 | 페이지 열기 | FAIL D4 | `free-setup-1440-ko-dark-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `free-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 어둡게 | 기다림 | PASS (N1) | `free-setup-1440-ko-dark-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | FAIL D2 | `free-setup-1440-ko-light-4-end.png` |
| /setup 1440 한국어 어둡게 | 첫 로그인 끝 | FAIL D2 | `free-setup-1440-ko-dark-4-end.png` |
| /setup 1440 한국어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-1440-ko-light-5-again-open.png` |
| /setup 1440 한국어 어둡게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-1440-ko-dark-5-again-open.png` |
| /setup 1440 한국어 밝게 | 두 번째: 기다림 | PASS (N1) | `free-setup-1440-ko-light-5-again-waiting.png` |
| /setup 1440 한국어 어둡게 | 두 번째: 기다림 | PASS (N1) | `free-setup-1440-ko-dark-5-again-waiting.png` |
| /setup 1440 한국어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `free-setup-1440-ko-light-6-cancelled.png` |
| /setup 1440 한국어 어둡게 | 두 번째를 취소 | FAIL D2, D3 | `free-setup-1440-ko-dark-6-cancelled.png` |
| /setup 1440 한국어 밝게 | 두 번째 끝 | PASS | `free-setup-1440-ko-light-7-again-end.png` |
| /setup 1440 한국어 어둡게 | 두 번째 끝 | PASS | `free-setup-1440-ko-dark-7-again-end.png` |
| /setup 1440 영어 밝게 | 시작 | PASS (N1) | `free-setup-1440-en-light-1-start.png` |
| /setup 1440 영어 밝게 | 시작하는 중 | PASS (N1) | `free-setup-1440-en-light-2-starting.png` |
| /setup 1440 영어 밝게 | 페이지 열기 | FAIL D4 | `free-setup-1440-en-light-3-open.png` |
| /setup 1440 영어 밝게 | 기다림 | PASS (N1) | `free-setup-1440-en-light-3-waiting.png` |
| /setup 1440 영어 밝게 | 첫 로그인 끝 | FAIL D2 | `free-setup-1440-en-light-4-end.png` |
| /setup 1440 영어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-1440-en-light-5-again-open.png` |
| /setup 1440 영어 밝게 | 두 번째: 기다림 | PASS (N1) | `free-setup-1440-en-light-5-again-waiting.png` |
| /setup 1440 영어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `free-setup-1440-en-light-6-cancelled.png` |
| /setup 1440 영어 밝게 | 두 번째 끝 | PASS | `free-setup-1440-en-light-7-again-end.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `free-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 어둡게 | 시작 | PASS (N1) | `free-setup-390-ko-dark-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `free-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 어둡게 | 시작하는 중 | PASS (N1) | `free-setup-390-ko-dark-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `free-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 어둡게 | 페이지 열기 | FAIL D4 | `free-setup-390-ko-dark-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `free-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 어둡게 | 기다림 | PASS (N1) | `free-setup-390-ko-dark-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | FAIL D2 | `free-setup-390-ko-light-4-end.png` |
| /setup 390 한국어 어둡게 | 첫 로그인 끝 | FAIL D2 | `free-setup-390-ko-dark-4-end.png` |
| /setup 390 한국어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-390-ko-light-5-again-open.png` |
| /setup 390 한국어 어둡게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-390-ko-dark-5-again-open.png` |
| /setup 390 한국어 밝게 | 두 번째: 기다림 | PASS (N1) | `free-setup-390-ko-light-5-again-waiting.png` |
| /setup 390 한국어 어둡게 | 두 번째: 기다림 | PASS (N1) | `free-setup-390-ko-dark-5-again-waiting.png` |
| /setup 390 한국어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `free-setup-390-ko-light-6-cancelled.png` |
| /setup 390 한국어 어둡게 | 두 번째를 취소 | FAIL D2, D3 | `free-setup-390-ko-dark-6-cancelled.png` |
| /setup 390 한국어 밝게 | 두 번째 끝 | PASS (N2) | `free-setup-390-ko-light-7-again-end.png` |
| /setup 390 한국어 어둡게 | 두 번째 끝 | PASS (N2) | `free-setup-390-ko-dark-7-again-end.png` |
| /setup 390 영어 밝게 | 시작 | PASS (N1) | `free-setup-390-en-light-1-start.png` |
| /setup 390 영어 밝게 | 시작하는 중 | PASS (N1) | `free-setup-390-en-light-2-starting.png` |
| /setup 390 영어 밝게 | 페이지 열기 | FAIL D4 | `free-setup-390-en-light-3-open.png` |
| /setup 390 영어 밝게 | 기다림 | PASS (N1) | `free-setup-390-en-light-3-waiting.png` |
| /setup 390 영어 밝게 | 첫 로그인 끝 | FAIL D1, D2 | `free-setup-390-en-light-4-end.png` |
| /setup 390 영어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `free-setup-390-en-light-5-again-open.png` |
| /setup 390 영어 밝게 | 두 번째: 기다림 | PASS (N1) | `free-setup-390-en-light-5-again-waiting.png` |
| /setup 390 영어 밝게 | 두 번째를 취소 | FAIL D1, D2, D3 | `free-setup-390-en-light-6-cancelled.png` |
| 설정 1440 한국어 밝게 | 시작 | PASS | `free-settings-1440-ko-light-1-start.png` |
| 설정 1440 한국어 밝게 | 시작하는 중 | PASS | `free-settings-1440-ko-light-2-starting.png` |
| 설정 1440 한국어 밝게 | 페이지 열기 | PASS | `free-settings-1440-ko-light-3-open.png` |
| 설정 1440 한국어 밝게 | 기다림 | PASS | `free-settings-1440-ko-light-3-waiting.png` |
| 설정 1440 한국어 밝게 | 첫 로그인 끝 | FAIL D2 | `free-settings-1440-ko-light-4-end.png` |
| 설정 1440 한국어 밝게 | 두 번째: 페이지 열기 | PASS | `free-settings-1440-ko-light-5-again-open.png` |
| 설정 1440 한국어 밝게 | 두 번째: 기다림 | PASS | `free-settings-1440-ko-light-5-again-waiting.png` |
| 설정 1440 한국어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `free-settings-1440-ko-light-6-cancelled.png` |
| 설정 1440 한국어 밝게 | 두 번째 끝 | PASS | `free-settings-1440-ko-light-7-again-end.png` |
| /setup 390 영어 밝게 | 두 번째 끝 | PASS (N2) | `free-setup-390-en-light-7-again-end.png` |

### `go`

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `go-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `go-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `go-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `go-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | FAIL D2 | `go-setup-1440-ko-light-4-end.png` |
| /setup 1440 한국어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `go-setup-1440-ko-light-5-again-open.png` |
| /setup 1440 한국어 밝게 | 두 번째: 기다림 | PASS (N1) | `go-setup-1440-ko-light-5-again-waiting.png` |
| /setup 1440 한국어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `go-setup-1440-ko-light-6-cancelled.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `go-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `go-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `go-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `go-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | FAIL D2 | `go-setup-390-ko-light-4-end.png` |
| /setup 390 한국어 밝게 | 두 번째: 페이지 열기 | FAIL D4 | `go-setup-390-ko-light-5-again-open.png` |
| /setup 390 한국어 밝게 | 두 번째: 기다림 | PASS (N1) | `go-setup-390-ko-light-5-again-waiting.png` |
| /setup 390 한국어 밝게 | 두 번째를 취소 | FAIL D2, D3 | `go-setup-390-ko-light-6-cancelled.png` |
| /setup 390 한국어 밝게 | 두 번째 끝 | PASS (N2) | `go-setup-390-ko-light-7-again-end.png` |
| /setup 1440 한국어 밝게 | 두 번째 끝 | PASS | `go-setup-1440-ko-light-7-again-end.png` |

### `plus`

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `plus-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 어둡게 | 시작 | PASS (N1) | `plus-setup-1440-ko-dark-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `plus-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 어둡게 | 시작하는 중 | PASS (N1) | `plus-setup-1440-ko-dark-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `plus-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 어둡게 | 페이지 열기 | FAIL D4 | `plus-setup-1440-ko-dark-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `plus-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 어둡게 | 기다림 | PASS (N1) | `plus-setup-1440-ko-dark-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | PASS | `plus-setup-1440-ko-light-4-end.png` |
| /setup 1440 한국어 어둡게 | 첫 로그인 끝 | PASS | `plus-setup-1440-ko-dark-4-end.png` |
| /setup 1440 영어 밝게 | 시작 | PASS (N1) | `plus-setup-1440-en-light-1-start.png` |
| /setup 1440 영어 밝게 | 시작하는 중 | PASS (N1) | `plus-setup-1440-en-light-2-starting.png` |
| /setup 1440 영어 밝게 | 페이지 열기 | FAIL D4 | `plus-setup-1440-en-light-3-open.png` |
| /setup 1440 영어 밝게 | 기다림 | PASS (N1) | `plus-setup-1440-en-light-3-waiting.png` |
| /setup 1440 영어 밝게 | 첫 로그인 끝 | PASS | `plus-setup-1440-en-light-4-end.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `plus-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 어둡게 | 시작 | PASS (N1) | `plus-setup-390-ko-dark-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `plus-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 어둡게 | 시작하는 중 | PASS (N1) | `plus-setup-390-ko-dark-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `plus-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 어둡게 | 페이지 열기 | FAIL D4 | `plus-setup-390-ko-dark-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `plus-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 어둡게 | 기다림 | PASS (N1) | `plus-setup-390-ko-dark-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | PASS (N2) | `plus-setup-390-ko-light-4-end.png` |
| /setup 390 한국어 어둡게 | 첫 로그인 끝 | PASS (N2) | `plus-setup-390-ko-dark-4-end.png` |
| /setup 390 영어 밝게 | 시작 | PASS (N1) | `plus-setup-390-en-light-1-start.png` |
| /setup 390 영어 밝게 | 시작하는 중 | PASS (N1) | `plus-setup-390-en-light-2-starting.png` |
| /setup 390 영어 밝게 | 페이지 열기 | FAIL D4 | `plus-setup-390-en-light-3-open.png` |
| /setup 390 영어 밝게 | 기다림 | PASS (N1) | `plus-setup-390-en-light-3-waiting.png` |
| /setup 390 영어 밝게 | 첫 로그인 끝 | PASS (N2) | `plus-setup-390-en-light-4-end.png` |

### `pro`

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `pro-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `pro-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `pro-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `pro-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | PASS | `pro-setup-1440-ko-light-4-end.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `pro-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `pro-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `pro-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `pro-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | PASS (N2) | `pro-setup-390-ko-light-4-end.png` |

### 모르는 이름

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `unknown-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `unknown-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `unknown-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `unknown-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | PASS | `unknown-setup-1440-ko-light-4-end.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `unknown-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `unknown-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `unknown-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `unknown-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | PASS (N2) | `unknown-setup-390-ko-light-4-end.png` |

### 이름 없음

| 화면 | 순간 | 판정 | 그림 |
|---|---|---|---|
| /setup 1440 한국어 밝게 | 시작 | PASS (N1) | `none-setup-1440-ko-light-1-start.png` |
| /setup 1440 한국어 밝게 | 시작하는 중 | PASS (N1) | `none-setup-1440-ko-light-2-starting.png` |
| /setup 1440 한국어 밝게 | 페이지 열기 | FAIL D4 | `none-setup-1440-ko-light-3-open.png` |
| /setup 1440 한국어 밝게 | 기다림 | PASS (N1) | `none-setup-1440-ko-light-3-waiting.png` |
| /setup 1440 한국어 밝게 | 첫 로그인 끝 | PASS | `none-setup-1440-ko-light-4-end.png` |
| /setup 390 한국어 밝게 | 시작 | PASS (N1) | `none-setup-390-ko-light-1-start.png` |
| /setup 390 한국어 밝게 | 시작하는 중 | PASS (N1) | `none-setup-390-ko-light-2-starting.png` |
| /setup 390 한국어 밝게 | 페이지 열기 | FAIL D4 | `none-setup-390-ko-light-3-open.png` |
| /setup 390 한국어 밝게 | 기다림 | PASS (N1) | `none-setup-390-ko-light-3-waiting.png` |
| /setup 390 한국어 밝게 | 첫 로그인 끝 | PASS (N2) | `none-setup-390-ko-light-4-end.png` |

## 확인하지 않은 것

- 진짜 ChatGPT 계정과 진짜 OpenAI 페이지. 승인은 스크립트가 엔진의 돌아오는 주소를 불러 대신했습니다.
- 설정 화면의 폰 너비, 어두운 화면, 영어, 그리고 `free` 말고 다른 요금제.
- `go`, `pro`, 모르는 이름, 이름 없음의 어두운 화면과 영어. 영어의 어두운 화면.
- 엔진 0.0.8-beta, 윈도우, 진짜 폰, 화면 읽기 프로그램, 여러 계정이 있는 경우.
- 첫 실행에서 연결을 29번 살폈을 때 Chrome이 8.8.8.8:53으로 연 UDP 소켓이 한 번 보였습니다. Chromium이 인터넷 연결을 살필 때 여는 소켓으로 보이고, 이때 보내는 것은 없다고 알고 있습니다(추정, 패킷은 잡아 보지 않음). 다른 실행의 12번에서는 없었습니다. 로그인 주소는 이름을 찾지 못하게 막혀 열리지 않았습니다.

## 정리

- 작업이 띄운 게이트웨이, 엔진, Chrome은 모두 끝났고 `zda756f76`이 붙은 임시 폴더는 모두 지웠습니다.
- 대화나 토큰 사용량 기록은 생기지 않았습니다. 지운 임시 폴더에는 지어낸 계정의 사용량 캐시(`subscription-usage.json`, 309바이트)와 빈 세션 파일만 있었습니다.
- `*.log`와 그림은 `.gitignore`에 걸려 저장소에 올라가지 않습니다. 작업 폴더에는 있습니다.
