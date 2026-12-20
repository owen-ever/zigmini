# 버그 625 재현 기록 (작업 4bbda703, 2026-12-17 KST)

조사 작업 st_01a28372(anthropic-subscription/claude-opus-5-5). 제품 코드는 바꾸지 않았고, 최소 계약 시험(커밋하지 않음)을 두 트리에서 한 번씩 무거운 명령 슬롯으로 돌렸습니다.

| 트리 | 결과 | 거절 | 교체 전 health | 거절 직후 health | 복구 뒤 |
| --- | --- | --- | --- | --- | --- |
| origin/dev d5e82d48 (개선 477 코드 없음) | 종료 1, 재시작 없는 교체 통과, 재시작 뒤 교체 실패 | session_retirement_unconfirmed, closeAcknowledged true, rpc-2 | blocked false | session_close_unknown | outcome retained, blocked false |
| 개선 477 브랜치 632a0943 | 똑같음 | 똑같음 | 똑같음 | 똑같음 | 똑같음 |

- 세션 목록: 교체 전 rpc-2 open attachments 1 retain_on_disconnect true, 닫기 성공 뒤에도 open attachments 1. 재시작 없는 교체의 비교값: 교체 뒤 목록이 비었습니다.
- `src/hub.ts`는 d5e82d48과 632a0943 사이에 바뀐 줄이 없습니다.
- 정리: 시험 파일 2개 삭제, 고정 폴더 2개 없음, 포트 8개 비었음, 두 worktree `git status --short` 빈 결과, 운영 홈에는 무거운 명령 슬롯 말고 쓰지 않음.
- 원인과 고치는 방향은 `docs/patch-notes-next.md` 625를 보세요.
