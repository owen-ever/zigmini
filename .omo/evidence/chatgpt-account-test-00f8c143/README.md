# ChatGPT 계정의 연결 시험 (개선 889, 버그 906) 확인 기록

2026-12-30 KST, 작업 00f8c143. 브랜치 `feat/chatgpt-account-test-889-00f8c143`, 바탕 `bfa5caf28`(개선 903의 게이트웨이 커밋).
실제 ChatGPT 계정으로는 요청하지 않았습니다. 아래는 모두 가짜 서버와 지어낸 계정으로 확인한 것입니다.

## 새 엔진

| 것 | 값 |
| --- | --- |
| 번호 | `0.0.5-beta`, revision 6 |
| sha256 | `9e68c4ca8d1bd1d06672e3aac891731676226df9d3d0b959c6e41a37c2f48363` |
| 크기 | 39,475,462바이트 |
| 자리 | 이 맥의 공유 캐시 `zgw-engine-artifact/`. 발행하지 않았습니다 |
| `0.0.4-beta`와 다른 것 | 패치 `chatgpt-account-test` 하나가 더 있고, 우리 꾸러미의 번호와 해시가 다릅니다. 외부 꾸러미 232개는 같습니다 |

- 묶은 명령: `bun run heavy build --clean-env -- bun host/omo-check/source/build.ts --version 0.0.5-beta --out <폴더> --node <node 25.5.0> --npm <npm> --bun <bun 1.5.0>`
- PATCH로 올린 근거: `0.0.4-beta`(커밋 `af61c7d59`)가 버그 863과 개선 868을 PATCH로 올렸고, CHANGELOG 3.3.1-beta 절에 "이미 있는 기능의 개선은 PATCH"라는 운영자 결정이 있습니다.
- 처음 묶은 파일은 버렸습니다. 외부 꾸러미 `get-intrinsic`이 1.3.0에서 1.3.1로 바뀌어 있었습니다(버그 906). 캐시에서도 지웠습니다.

## 고치기 전과 후

| 확인 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 엔진 가드 `test/engine-source/chatgpt-account-test`의 새 동작 12개 | 12개 모두 실패(패치 없는 엔진) | 통과. 전체 28개 통과, 실패 0 |
| 게이트웨이 가드 "test: ..." 2개(`accounts-service.guards.ts`) | 2개 모두 실패(`bfa5caf28`의 코드) | 통과. 계정 단위 테스트 4개 파일 132개 통과, 실패 0 |
| 계약 테스트 `accounts-chatgpt-test` | 엔진 `0.0.4-beta`: 단추가 없고, 요청하면 409, 나간 요청 0개 | 엔진 `0.0.5-beta`: 고른 계정으로만 요청 1개, 한도에 걸린 계정은 `rate_limit` |
| 엔진을 묶을 때의 외부 꾸러미 | 같은 날짜인데 꾸러미 1개가 바뀌고 3개가 늘었음 | 232개 모두 같음 |

## 엔진 가드가 보는 것

- 요청은 한 번이고, 고정한 첫 계정이 아니라 고른 계정으로 갑니다. 주소, 헤더, 본문이 같은 계정의 대화 요청과 같습니다.
- "Continue with ChatGPT" 계정은 그 계정의 주소로 갑니다.
- 막힌 계정도 직접 묻습니다. 다른 계정으로 넘어가지 않고, 막힘 기록, 고정, 순서, 로그인이 그대로입니다.
- 401, 402, 429, 500, 503, 400과 네트워크 오류는 각각 시도 한 번과 자기 까닭으로 끝납니다. WebSocket은 쓰지 않습니다.
- 때가 된 토큰은 대화처럼 갱신하고 그 계정에만 저장합니다. 갱신이 거절되면 `needs_sign_in`이고 모델에 요청하지 않습니다.
- 60초 상한에서 끝나고 요청도 끊습니다. 갱신이 중단 신호를 듣지 않아도 끝납니다.
- 토큰, 계정 ID, 이메일, 제공자의 글이 답, 출력, 다른 파일에 없습니다.
- 값이 가장 낮고 그 계정의 한도에 걸리지 않은 모델을 고릅니다.

## 그 밖의 테스트

| 테스트 | 결과 |
| --- | --- |
| 엔진의 계정과 ChatGPT에 닿는 가드 14개 파일 | 249개 통과, 실패 0 |
| 새 엔진으로 돌린 계약 테스트(`accounts-chatgpt-test`, `accounts-api`, `accounts-service`, `accounts-rpc`, `provider-accounts`, `accounts-partial-block`) | 31개 통과, 1개 건너뜀(옛 엔진용), 실패 0 |
| 엔진 단위 테스트(번호, 묶기, 파일, 꾸러미, 로그인 방법, 계약 엔진) | 105개 통과, 실패 0 |
| `engine-handoff-chain`(`0.0.4-beta`에서 `0.0.5-beta`로 넘어감) | 2개 통과, 실패 0 |
| 격리된 홈에서 `0.0.4-beta` → `0.0.5-beta` | 대화의 앞뒤 글이 남고, 두 계정의 로그인, 고정, 순서가 `auth.json`에 그대로 |
| 업스트림의 Claude 계정 시험 테스트(4436) | 통과. Claude 시험은 전과 같음 |

업스트림의 다른 계정 테스트 4개 파일에서 2개가 실패합니다. 업스트림 테스트는 고치지 않고 엔진에도 들어가지 않습니다.

- `1495-account-display-names`: 계정 목록을 글자 그대로 견주는데 새 칸 `testable`이 늘었습니다. 의도한 변화입니다.
- `4600-gpt-account-unblock`: 옛 패치 `provider-port`가 부르는 `storage.list()`가 그 테스트의 가짜 저장소에 없습니다. 이번 변경과 관계없습니다.

## 뮤테이션

2026-12-30 05:30~05:33 KST, 패키지와 같은 코드(`5eeaf558b`)에서 새 시드 `339598127`로 돌렸습니다. 변이 55개를 모두 잡았고 살아남은 변이는 없습니다. 제외한 동등 변이도 없습니다.

| 대상 | 변이 | 잡음 | 기록 |
| --- | --- | --- | --- |
| 엔진 패치 `chatgpt-account-test`의 더한 줄 | 41(만들 수 있는 것 모두, 두 조각) | 41 | `mutation/engine-patch-1-of-2/`, `mutation/engine-patch-2-of-2/` |
| `lockPackages`, `lockCommand` | 4 | 4 | `mutation/engine-build/` |
| `accountCanTest`와 `service.test` | 10(만들 수 있는 것 모두) | 10 | `mutation/can-test/` |

- `lockPackages`는 처음에 만들 수 있는 변이가 0개였습니다. 기본 변이 규칙이 그 두 줄의 모양을 다루지 않았습니다. `test/unit/engine-build.guards.ts`에 줄을 지우는 규칙 2개를 더하고, 앞 엔진에 없던 꾸러미도 날짜 상한으로 잠기는지 보게 했습니다.
- 다시 돌리기: `ZGW_MUTATION_SEED=339598127 ZGW_MUTATION_SLICE=1/2 bun run test:mutation engine-source-chatgpt-account-test`(둘째 조각은 `2/2`).
- 같은 명령에서 `engine-build` 단위 테스트 35개, 문서를 읽는 테스트 38개, 형식 검사가 통과했습니다.
- 엔진 파일과 제품 코드는 바꾸지 않았습니다.

## 하지 않은 것

- 실제 ChatGPT 계정으로 누르기. 운영자가 테스트 패키지에서 봅니다.
- 전체 테스트와 엔진 전체 테스트. 모두 합친 코드에서 한 번 돌립니다.
