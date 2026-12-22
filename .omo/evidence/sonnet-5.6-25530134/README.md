# Claude Sonnet 5.6 엔진 패치 증거 (개선 682, 작업 25530134, 2026-12-22)

엔진 패치 `omo-5.1.79-sonnet-5-6.patch`(매니페스트 판 23, `5.1.79-zgw.23`)의 확인 기록입니다.

## 1. 모델 확인: Claude Code 직접 실제 요청 (운영자 지시)

- 파일: `live-cc-2.1.321.json`, `live-cc-2.1.351.json`
- 시각: 2026-12-22 14:04:27~14:04:31 KST. 판마다 1번 보냈고 재시도는 없습니다.
- 방법: 배포 작업 cf5bd439의 격리 방식을 썼습니다. HOME과 TMPDIR을 권한 700 임시 폴더에 두고, PATH는 `/usr/bin:/bin:/usr/sbin:/sbin`만 썼습니다. 이 맥 Claude 로그인의 access token만 키체인에서 읽어 `CLAUDE_CODE_OAUTH_TOKEN`으로만 넘겼습니다. refresh token은 넘기지 않았습니다. 명령은 `-p "Reply with exactly the word OK and nothing else." --model claude-sonnet-5-6 --output-format json --no-session-persistence --tools "" --strict-mcp-config`입니다.
- 결과(확인됨):
  - 엔진에 든 Claude Code 2.1.321: `subtype: success`, `is_error: false`, 답 `OK`, `modelUsage`의 모델 `claude-sonnet-5-6`.
  - 브리지 PATH의 Claude Code 2.1.351: 같은 결과.
  - 두 판 모두 stderr에 클라이언트 경고 한 줄만 냈습니다: `[claude-code:unrecognized_model]`. API 거절은 없었습니다.
- 토큰: 출력과 임시 HOME 파일에서 토큰 문자열을 찾았고 0건입니다. 임시 HOME은 실행 뒤 지웠습니다.
- 실행 전후 비교: `~/.claude.json` 최상위 키 67개 중 바뀐 키 0개, 키체인 항목 수정 시각 같음, `~/.omo/agent/auth.json` 같음(확인됨). `~/.claude`에서는 게이트웨이 저장소 폴더의 세션 기록(.jsonl) 3개가 바뀌었습니다. 이 요청은 HOME과 작업 폴더를 임시 폴더로 두었으므로 그 폴더를 쓰지 않습니다(확인됨). 같은 시각에 돌던 다른 Claude 세션이 쓴 것으로 봅니다(추정).
- 결론: Claude Agent SDK와 Claude Code는 바꾸지 않습니다.

## 2. 고치기 전 실패, 고친 뒤 통과

- 파일: `guards-before.txt`, `guards-after.txt`
- 방법: 패치 폴더를 임시로 복사하고, 고치기 전은 sonnet-5-6 패치의 세 파일 구역에서 바뀐 줄을 모두 뺀 판(판 22 바이트 그대로)으로, 고친 뒤는 커밋한 패치로 `test/unit/engine-5179-sonnet-5-6.guards.ts`의 지킴 시험 5개를 돌렸습니다.
- 결과(확인됨): 고치기 전 5개 모두 실패, 고친 뒤 5개 모두 통과.
  - 등록부: 고치기 전 `claude-sonnet-5-6` 없음.
  - 프리셋: 고치기 전 `anthropic-subscription/claude-sonnet-5-6`이 프리셋 없음(`undefined`, 기본 동적 프롬프트).
  - 강제 도구 선택: 고치기 전 `claude-sonnet-5-6`을 가능 모델로 봄.
  - 매니페스트 묶음: 고치기 전 등록부 해시가 판 22 값.
- 같은 지킴 시험은 판 23 계약 시험 엔진에서 `bun test`로도 통과했습니다(opus-5-6 지킴, 357 패키지 지킴과 함께 19개 통과, 0개 실패).

## 3. 격리 게이트웨이 확인

- 파일: `gateway-before.json`, `gateway-after.json`
- 방법: 계약 시험 도구(`test/contract/harness.ts`)로 격리 홈의 브리지와 엔진을 띄우고, 게이트웨이 Hub로 main의 모델 선택 목록을 읽었습니다. Claude 구독 경로에는 가짜 토큰을 주고, Claude Agent SDK의 요청 함수만 바꿨습니다. 그래서 네트워크 요청은 없습니다. 바꾼 요청 함수가 받은 모델 ID와 시스템 프롬프트를 기록했습니다. 시험 파일은 저장소 밖 임시 폴더에 두었습니다(개선 681의 확인 방식과 같음).
- 프리셋 표시 문장: Sonnet 5.5 프리셋에는 "a check command that failed to start does not count"가 있습니다. 이 문장은 엔진의 프롬프트 중 Sonnet 5.5와 Haiku 5.5 프리셋에만 있고 기본 동적 프롬프트에는 없습니다. Opus 5.5 프리셋에만 있는 "Time spent is a cost"는 없어야 합니다.
- 결과(확인됨):
  - 판 22 엔진(2.7.0-beta): Claude 구독 경로 목록 16개에 Sonnet 5.6이 없음.
  - 판 23 엔진: 목록 17개, `claude-sonnet-5-6 (Claude Sonnet 5.6)`이 `claude-sonnet-5-5` 바로 뒤에 있음. 고르면 main 모델이 `anthropic-subscription/claude-sonnet-5-6`이 됨. 메시지 하나를 보내면 SDK에 모델 `claude-sonnet-5-6`이 가고, 시스템 프롬프트에 Sonnet 5.5 프리셋 문장이 있고 Opus 5.5 문장은 없음. 답이 게이트웨이까지 옴.
- 처음 확인에서는 등록부 항목을 Sonnet 5.5 앞에 넣어 목록에 5.6이 5.5보다 먼저 나왔습니다. 목록은 등록부 순서를 따릅니다. Opus 5.6처럼 5.5 뒤에 오도록 패치를 고쳤고, 지킴 시험에 순서 확인을 더한 뒤 다시 확인했습니다. 위 결과는 고친 패치의 결과입니다.

## 4. 판 23 엔진을 거친 실제 요청

- 파일: `live-engine-sonnet-5-6.json`
- 시각: 2026-12-22 14:21:03 KST, 5초. 요청 1번, 재시도 없음.
- 엔진: 이 브랜치 매니페스트(판 23, 패치 44개)로 만든 계약 시험 엔진 캐시. 패치 파일 178개의 해시를 저장소 `verifyHashes`로 확인했습니다.
- 명령: `omo.js -p --mode json --offline --model anthropic-subscription/claude-sonnet-5-6 --no-tools --no-skills --no-prompt-templates --no-context-files`
- 격리: HOME, 엔진 agent 폴더, 기억 폴더, 세션 폴더를 권한 700 임시 폴더에 두었습니다. 로그인은 1과 같이 access token만 `CLAUDE_CODE_OAUTH_TOKEN`으로 넘겼습니다. `CLAUDE_CODE_EXECUTABLE`에 기록용 감싸기 스크립트를 주고, 그 안에서 브리지 PATH의 Claude Code 2.1.351을 실행했습니다.
- 결과(확인됨):

| 확인 | 값 |
| --- | --- |
| 엔진 응답 | provider `anthropic-subscription`, model `claude-sonnet-5-6`, stopReason `stop`, 답 `OK` |
| Claude Code 시작 메시지 | model `claude-sonnet-5-6`, Claude Code 2.1.351 |
| Claude Code 답 메시지 | model `claude-sonnet-5-6` |
| Claude Code 결과 | `success`, `is_error: false`, modelUsage 키 `claude-sonnet-5-6` |
| Claude Code에 간 시스템 프롬프트 | Sonnet 5.5 프리셋 문장 있음, Opus 5.5 문장 없음 |

- 바뀌지 않은 것(확인됨): `~/.claude.json` 바뀐 키 0개, 키체인 항목 수정 시각 같음, `~/.omo/agent/auth.json` 같음. `~/.claude`에서는 게이트웨이 저장소 폴더의 세션 기록 1개가 바뀌었습니다. 1과 같은 이유로 다른 Claude 세션의 기록으로 봅니다(추정).
- 토큰 문자열은 기록과 임시 폴더 어디에도 없었습니다(0건). 기록 원본(세션 ID가 든 파일)은 저장소에 넣지 않았고 임시 폴더와 함께 지웠습니다.

## 5. 뮤테이션 (새 무작위 시드, 로컬, 트리 2e62d734a)

- 파일: `mutation-full-sweep-2e62d734.txt`, `mutation-2e62d734.txt`, `mutation/`
- 전체 후보: `ZGW_MUTATION_SLICE=1/1`로 `test/mutation/engine-5179-sonnet-5-6.test.ts`의 후보 32개를 모두 돌렸습니다. 시드 144261223, 32개 모두 잡힘, 살아남은 변이 0개(확인됨).
- 공식 실행: `bun run test:mutation`(무거운 명령 슬롯 mutation, 깨끗한 환경). 기준 origin/dev cb891beec 대비 바뀐 파일로 4개 시험 파일을 골랐습니다. 4개 통과, 0개 실패, 35초(확인됨).
  - `engine-5179-sonnet-5-6.test.ts`: 시드 427341803, 3개 중 3개 잡힘.
  - `required-question-resume.test.ts`(격리 후보 목록 파일을 봄): 시드 593177638, 15개 중 15개 잡힘.
  - `accounts-api.test.ts`(감시 대상 미상으로 선택): 시드 1241501833, 변이 133개, 살아남은 변이 0개.
  - `attachment-engine.test.ts`(격리 후보 목록 파일을 봄): 2개 통과, 0개 실패.
- 새 시험 8개(지킴 5, 뮤테이션 감시 3) 중 뮤테이션 감시는 3개(37.5%)입니다.
- 동등 변이로 뺀 것: 등록부 키(`chat:claude-sonnet-5-6`)는 변이하지 않습니다. 엔진은 키가 아니라 항목의 `id`로 모델을 만듭니다.

## 6. 정리

- 시험 게이트웨이·브리지·엔진은 시험 도구가 끝내며 정리했습니다. 작업 임시 폴더 `~/Documents/zigmini-output/tmp/sonnet56-25530134`는 작업이 끝나면 정리합니다.
