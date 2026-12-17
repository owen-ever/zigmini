# 실제 Claude 로그인 1차 시도 실패 기록 (2026-12-17 13:48 KST, 작업 d561970e)

시험용 게이트웨이 http://localhost:62450 (19판 엔진, 임시 HOME). 운영자가 Claude default "다시 로그인"을 Browser login으로 진행했고, 로그인 승인 뒤 키체인에 저장할 수 없다는 문구가 보였다고 알렸습니다(main 지시 command_seq 11).

## 게이트웨이 기록 (accounts_change)

11:accounts_change {"surface":"mac","provider":"anthropic-subscription","action":"login","outcome":"cancelled"}
14:accounts_change {"surface":"mac","provider":"chatgpt-subscription","action":"login","outcome":"cancelled"}
28:accounts_change {"surface":"mac","provider":"anthropic-subscription","action":"login","outcome":"login_failed"}

- 1, 2번째 줄: 13:44 자동 확인 스크립트의 취소(Claude, ChatGPT).
- 3번째 줄: 운영자의 Claude 로그인 실패. ChatGPT 로그인 기록은 자동 확인의 취소 1건뿐입니다(운영자는 ChatGPT를 시도하지 않음).

## 로그인 상태 (GET /api/accounts/login, 주소의 쿼리는 지움)

- provider anthropic-subscription, phase failed, error login_failed, message "Claude sign-in failed (unexpected_exit)", url https://claude.com/cai/oauth/authorize?…
- 엔진은 Claude Code CLI(`claude auth login --claudeai`)의 출력을 기록하지 않습니다(oauth-login.js signInThroughCli 설명). 그래서 CLI의 오류 원문은 남지 않았습니다.

## 키체인 확인 (읽기만)

| 명령 | 실제 HOME | 시험용 임시 HOME |
| --- | --- | --- |
| security default-keychain | ~/Library/Keychains/login.keychain-db | security: SecKeychainCopyDefault: A default keychain could not be found. |
| security list-keychains | login.keychain-db, System.keychain | System.keychain만 |

임시 HOME에 `Library/Keychains`를 실제 `~/Library/Keychains`로 연결하면 기본 키체인이 login.keychain-db로 잡힙니다(같은 명령, 별도 임시 폴더에서 확인).

로그인 키체인의 "Claude Code" 항목은 3개이고, 이번 시도 시각(13:48 KST) 뒤에 만들거나 바뀐 항목은 없습니다(가장 최근 변경 13:42 KST). 시험용 임시 HOME 안에도 키체인 파일이 생기지 않았습니다(home/Library에는 Caches만 있음).
