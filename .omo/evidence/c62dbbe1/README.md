# 작업 c62dbbe1: 앱에서 Claude·GPT 구독 로그인이 바로 실패함 (버그 617, 618)

조사만 했고 코드는 바꾸지 않았습니다. 2026-12-16 KST.

## 재현 방법

- 엔진: 운영과 같은 `~/.zigmini/omo/5.1.79-zgw.18`(omo 5.1.79).
- 홈: 계약 시험 장치(`test/contract/harness.ts`의 `startHarness`, `fakeAuth: true`)가 만든 임시 폴더. 운영 홈, 운영 계정, 키체인, 운영 auth.json은 쓰지 않았습니다.
- 계정: 임시 agent 폴더의 auth.json에 가짜 계정을 넣었습니다(값은 모두 가짜).
  - Claude: Claude CLI 계정 `default`, `signInRequired: "login_expired"`.
  - GPT: `siwc1`(Continue with ChatGPT 경로), `legacy1`(예전 경로), `signedout1`(로그아웃한 siwc 계정).
- 요청: 게이트웨이와 같은 연결(x-zgw-connection-id)로 `login_start`를 보냈습니다. 앱·웹의 "다시 로그인"은 `slotId`를 붙이고, "로그인"·"계정 추가"는 붙이지 않습니다.
- 주소가 나온 경우에는 바로 `login_cancel`로 끝냈습니다. 실제 OAuth 로그인은 끝내지 않았습니다.
- 명령: `bun run heavy test --clean-env -- bun test <시험 파일>`(두 번, 모두 종료 0).
- 시험 원본: `repro-claude-relogin.contract.test.ts.txt`, `repro-gpt-login.contract.test.ts.txt`. 출력: `repro-claude-relogin-output.txt`, `repro-gpt-login-output.txt`.

## 결과

| 경우 | 요청 | 엔진 결과 |
| --- | --- | --- |
| Claude 다시 로그인 | `slotId: "default"` | 2ms 뒤 `auth_login_end` 실패, `OAuth account not found: default` |
| Claude 계정 추가 | `slotId` 없음 | 이름 입력 창("type an existing name to refresh it") → `default` 입력 → 로그인 방식 선택 창까지 감. 그 뒤 취소 |
| GPT 새 로그인, Continue with ChatGPT | `slotId` 없음 | 경로 선택 뒤 바로 실패, `Sign in with ChatGPT requires a device ID (UUID) for this installation` |
| GPT 새 로그인, Legacy sign-in | `slotId` 없음 | 방식 선택 → Browser login → 로그인 주소 나옴. 그 뒤 취소 |
| GPT 다시 로그인, siwc 계정 | `slotId: "siwc1"` | 바로 실패, 기기 ID 문구 같음 |
| GPT 다시 로그인, 로그아웃한 siwc 계정 | `slotId: "signedout1"` | 바로 실패, 기기 ID 문구 같음 |
| GPT 다시 로그인, 예전 경로 계정 | `slotId: "legacy1"` | 방식 선택 → 로그인 주소 나옴. 취소하면 `The operation was aborted.` |

게이트웨이 `sanitizeProviderError`(실제 보안 기준)를 거쳐도 두 실패 문구는 그대로 남았습니다(`*_SANITIZED` 줄).

## 운영 로그

`~/.zigmini/logs/gateway.log`: 기기 859c8d9a39156a1f의 `anthropic-subscription` 로그인 `login_failed` 10번(122361~125742줄), `chatgpt-subscription` 1번(125745줄). 앞뒤 연결 영수증 시각은 13:14:02~13:17:01 KST입니다. 게이트웨이 로그에는 엔진 실패 문구가 남지 않습니다.
