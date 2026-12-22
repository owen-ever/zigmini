# 2.7.0-beta 발행 전 실제 Opus 5.6 요청 (작업 cf5bd439)

패치한 엔진 `5.1.79-zgw.22`를 거쳐 실제 Claude 계정으로 `claude-opus-5-6`에 요청 1번을 보낸 기록입니다. 개선 681(작업 774903f7)은 Claude Code 직접 실행과 가짜 SDK 격리 시험만 했으므로, 발행 전에 이 경로를 확인했습니다.

## 방법

- 시각: 2026-12-22 13:31:24 KST, 6초. 요청 1번, 재시도 없음.
- 엔진: origin/dev 07d5b1369의 매니페스트(판 22, 패치 43개)로 만든 계약 시험 엔진 캐시. 패치 파일 178개의 해시를 저장소 `verifyHashes`로 확인했습니다.
- 명령: `omo.js -p --mode json --offline --model anthropic-subscription/claude-opus-5-6 --no-tools --no-skills --no-prompt-templates --no-context-files "Reply with exactly the word OK and nothing else."`
- 격리: HOME, 엔진 agent 폴더, 기억 폴더, 세션 폴더를 권한 700 임시 폴더에 두었습니다. 운영 게이트웨이, 운영 엔진, 운영 DB, 운영 홈은 쓰지 않았습니다.
- 로그인: 이 맥 Claude 로그인의 access token만 키체인에서 읽어 `CLAUDE_CODE_OAUTH_TOKEN` 환경 변수로만 넘겼습니다. refresh token은 넘기지 않았으므로 토큰 갱신이 생길 수 없습니다. 토큰은 파일에 쓰지 않았고, 기록 파일 어디에도 없음을 확인했습니다. 엔진은 이 토큰을 토큰 경로(oauth-slots)로 씁니다. 게이트웨이가 관리하는 계정(claude-cli 저장소)은 쓰지 않았습니다.
- Claude Code: `CLAUDE_CODE_EXECUTABLE`에 기록용 감싸기 스크립트를 주고, 그 안에서 브리지가 쓰는 PATH의 Claude Code 2.1.351을 실행했습니다. 인자, 입력, 출력을 임시 폴더에 기록했습니다.

## 결과 (확인됨)

| 확인 | 값 |
| --- | --- |
| 엔진 응답 | provider `anthropic-subscription`, model `claude-opus-5-6`, stopReason `stop`, 답 `OK` |
| Claude Code 시작 메시지 | model `claude-opus-5-6`, Claude Code 2.1.351 |
| Claude Code 답 메시지 | model `claude-opus-5-6` |
| Claude Code 결과 | `success`, `is_error: false`, modelUsage 키 `claude-opus-5-6` |
| Claude Code에 간 시스템 프롬프트 | Opus 5.5 프리셋 문장 "Time spent is a cost" 있음, Opus 5 프리셋 고유 문장 "proceed without asking. Pause only when the" 없음 |

## 바뀌지 않은 것 (실행 전후 비교)

- `~/.claude.json`: 최상위 키 67개 중 값이 바뀐 키 0개.
- 키체인 항목 `Claude Code-credentials`의 수정 시각: 같음.
- `~/.claude` 폴더 항목과 수정 시각: 같음.
- `~/.omo/agent/auth.json`의 수정 시각과 크기: 같음.

## 정리

임시 폴더는 경로를 확인한 뒤 지웠습니다. 남은 프로세스는 없었습니다. 기록 파일(세션 ID가 든 원본)은 저장소에 넣지 않았습니다.
