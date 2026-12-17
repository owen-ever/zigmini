# 키체인 저장 조건: 운영 엔진과 시험용 게이트웨이 엔진 비교 (2026-12-17 14:0x KST, 작업 d561970e)

참고 사례는 운영 엔진(`~/.zigmini/omo/5.1.79-zgw.18`)의 Claude 로그인입니다. 운영 키체인에는 그 로그인이 만든 항목 `Claude Code-credentials-96138163`, `Claude Code-credentials-b09bfc84`가 있습니다. 두 이름의 끝 8자리는 운영 계정 폴더 경로(`~/.omo/agent/anthropic-subscription-claude/<dirId>`)의 sha256 앞 8자리와 같습니다(명령으로 계산해 두 항목 모두 일치).

| 조건 | 운영 엔진 프로세스(4개) | 시험용 엔진 프로세스(3개, http://localhost:62848) |
| --- | --- | --- |
| HOME | 실제 사용자 HOME | 실제 사용자 HOME (`ps -E`로 확인) |
| USER | 실제 사용자 | 같음 |
| 그 HOME의 기본 키체인 | `~/Library/Keychains/login.keychain-db` | 같음 (`security default-keychain`) |
| 계정 폴더 | 운영 agent 폴더 아래 | 임시 agent 폴더 아래 (항목 이름이 달라짐) |

- `security show-keychain-info ~/Library/Keychains/login.keychain-db`: `no-timeout`(자동 잠금 시간 없음).
- 첫 실제 로그인(13:48)의 시험용 엔진은 HOME이 임시 폴더였고, 그 HOME의 `security default-keychain`은 `A default keychain could not be found.`였습니다(`real-signin-attempt1-keychain.md`). 이 조건만 운영과 달랐습니다.
- 실제 저장(새 항목 생성)은 실제 로그인 때만 확인할 수 있습니다. 이 기록은 저장 조건이 운영과 같다는 것만 보입니다.
