# Claude Opus 5.6 엔진 패치 증거 (개선 681, 작업 774903f7, 2026-12-22)

엔진 패치 `omo-5.1.79-opus-5-6.patch`(매니페스트 판 22, `5.1.79-zgw.22`)의 확인 기록입니다. 조사 보고는 작업 785fed38의 증거입니다(저장소에 넣지 않음).

## 1. 실제 요청 (운영자 허가 받음)

- 파일: `live-cc-2.1.321.json`, `live-cc-2.1.351.json`
- 시각: 2026-12-22 10:27:11~10:27:15 KST. 버전마다 1번 보냈습니다.
- 방법: Claude Code CLI를 `env -i` 깨끗한 환경에서 바로 실행했습니다. `-p "Reply with exactly the word OK and nothing else." --model claude-opus-5-6 --output-format json --no-session-persistence --tools "" --strict-mcp-config`. 이 맥의 기존 Claude 로그인을 그대로 썼습니다.
- 결과(확인됨):
  - 엔진에 든 Claude Code 2.1.321: `subtype: success`, `is_error: false`, 답 `OK`, `modelUsage`의 모델 `claude-opus-5-6`.
  - 이 맥 PATH의 Claude Code 2.1.351: 같은 결과.
  - 두 판 모두 stderr에 클라이언트 경고 한 줄만 냈습니다: `[claude-code:unrecognized_model] {"model":"claude-opus-5-6","query_source":"sdk"}`. API 거절은 없었습니다.
- 결론: Claude Agent SDK와 Claude Code는 바꾸지 않습니다.
- 부수 효과(확인됨): Claude Code가 스스로 `~/.claude.json`의 캐시 키(기능 플래그, 모델 비용 캐시 등)와 `sonnet46PickMoveDone`을 고쳤습니다. 실행 직전 Claude Code 자체 백업이 `~/.claude/backups/`에 있습니다. 로그인·계정 키와 `~/.claude/settings.json`은 바뀌지 않았습니다. 실행 폴더용으로 생긴 빈 프로젝트 폴더는 휴지통으로 옮겼습니다.

## 2. 고치기 전 실패, 고친 뒤 통과

- 파일: `guards-before.txt`, `guards-after.txt`
- 방법: 패치 폴더를 임시로 복사하고, 고치기 전은 같은 네 파일 구역에서 바뀐 줄을 모두 뺀 판(재고 5.1.79 그대로)으로, 고친 뒤는 커밋한 패치로 `test/unit/engine-5179-opus-5-6.guards.ts`의 지킴 시험 6개를 돌렸습니다.
- 결과(확인됨): 고치기 전 6개 모두 실패, 고친 뒤 6개 모두 통과.
  - 등록부: 고치기 전 `claude-opus-5-6` 없음.
  - 프리셋: 고치기 전 `anthropic-subscription/claude-opus-5-6`이 `claude-opus-5`(Opus 5 프롬프트)를 받음.
  - 대체 순서: 고치기 전 `claude-opus-5-6` 순서 없음.
  - 강제 도구 선택: 고치기 전 `claude-opus-5-6`을 가능 모델로 봄.

## 3. 격리 게이트웨이 확인

- 파일: `gateway-before.json`, `gateway-after.json`
- 방법: 계약 시험 도구(`test/contract/harness.ts`)로 격리 홈의 브리지와 엔진을 띄우고, 게이트웨이 Hub로 main의 모델 선택 목록을 읽었습니다. Claude 구독 경로에는 가짜 토큰을 주고, Claude Agent SDK의 요청 함수만 바꿨습니다. 그래서 네트워크 요청은 없습니다. 바꾼 요청 함수가 받은 모델 ID와 시스템 프롬프트를 기록했습니다. 시험 파일은 저장소 밖 임시 폴더에 두었습니다.
- 결과(확인됨):
  - revision 21 엔진: Claude 구독 경로 목록 15개에 Opus 5.6이 없음.
  - revision 22 엔진: 목록에 `claude-opus-5-6 (Claude Opus 5.6)`이 있음. 고르면 main 모델이 `anthropic-subscription/claude-opus-5-6`이 됨. 메시지 하나를 보내면 SDK에 모델 `claude-opus-5-6`이 가고, 시스템 프롬프트에 Opus 5.5 프리셋 문장("Time spent is a cost")이 있고 Opus 5 프리셋 문장은 없음. 답이 게이트웨이까지 옴.
- 하지 않은 것: 패치 엔진을 거친 실제 Opus 5.6 요청. 격리 도구는 홈을 따로 쓰므로 이 맥의 Claude 로그인을 쓰려면 실제 홈이나 토큰을 엔진에 줘야 합니다. 로그인 자료를 읽거나 바꾸지 않으려고 하지 않았습니다. 1의 실제 요청(두 Claude Code 판)과 3의 SDK 직전 확인(모델 ID와 프리셋)을 합쳐서 봅니다. 그 사이의 SDK→Claude Code 실행 경로는 Opus 5.5와 같은 코드이고 이 패치가 바꾸지 않습니다.

## 4. 정리

- 시험 게이트웨이·브리지·엔진은 시험 도구가 끝내며 정리했습니다. 이 작업의 임시 폴더 `~/Documents/zigmini-output/tmp/opus56-774903f7`은 작업이 끝나면 휴지통으로 옮깁니다.
