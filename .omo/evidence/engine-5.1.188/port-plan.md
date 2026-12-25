# 엔진 5.1.188로 옮기기: 패치 대조, 묶는 방법, 정할 것, 계획

작업: 「엔진 최신 버전 재검토」(2beb4aee), 2026-12-23(KST). 문서만 만들었습니다. 패치를 옮기거나 `src/engine/compat.json`을 바꾸지 않았습니다.
기준과 표기는 [`changelog-review.md`](changelog-review.md) 머리말과 같습니다. **확인됨**은 이 작업이 직접 연 줄이나 직접 잰 값입니다. **하위 작업 확인**은 읽기 전용 하위 작업이 확인했고, 이 작업은 인용한 파일과 줄이 있는지만 기계로 검사한 것입니다.

차례: 0 요약 · 1 패치 대조 표 · 2 가안 1의 방법 · 3 운영자가 정할 것 · 4 지금 버전에도 있는 위험 · 5 저장 형식 14→22 · 6 옮기는 계획 · 7 하지 않은 것

## 0. 요약

- **올릴 수 있습니다. 방법은 하나입니다.** 엔진 원본 소스(TypeScript)에 우리 수정을 다시 쓰고 직접 묶습니다(가안 1). 설치된 파일에 패치하는 지금 방식은 5.1.88부터 쓸 수 없습니다(`changelog-review.md` 2절).
- **옮길 자리는 모두 찾았습니다.** 패치 52개의 블록 묶음 758개를 5.1.188 소스와 대조했습니다. 그대로 옮김 406, 충돌 예상 240, 흡수 후보 94, 새로 써야 함 18입니다(1절).
- **통째로 빠질 수 있는 패치가 6개 있습니다(후보).** runtime-compat, detached-child-answer, opus-5-6, cli-login-url, table-model-missing, child-engine입니다. 시험으로 입증하기 전에는 빼지 않습니다.
- **가장 큰 걸림은 세 가지입니다.**
  1. upstream이 세션 기록 읽기를 비동기로 바꿨습니다. 압축 계열과 등록 에이전트 격리 계열 패치, 게이트웨이 확장 15곳이 함께 걸립니다.
  2. `core/agent-session.ts` 하나를 패치 24개가 고칩니다. 이 파일은 순서대로 옮겨야 해서 병렬로 나누기 어렵습니다.
  3. 업데이트 인계가 upstream에서 다시 짜였습니다. 새 엔진은 신호(SIGUSR1)만으로는 세션을 넘기지 않습니다. revision 24의 인계 패치와 게이트웨이의 무중단 업데이트를 함께 다시 맞춰야 합니다(5절).
- **5.1.188은 omo-ai도 직접 묶어야 합니다.** npm에 없기 때문입니다. omo-ai 안에는 배포 조건이 따로 붙은 독점 파일이 하나 있습니다(`runtime/bunshin-ts/sdk.js`). 묶은 엔진을 나눠 주는 방법을 정할 때 이 파일의 처리가 함께 정해져야 합니다(2.5절, 3절).
- **저장 형식 14→22는 되돌림을 막습니다.** 새 엔진이 한 번 뜨면 5.1.79는 공유 저장소를 열지 못합니다. 업데이트가 실패해 되돌려도 같습니다. 백업할 파일은 약 1.7 MB입니다(5절).
- **묶기 확인(실제 빌드) 3회가 모두 끝났습니다(2.2절, 확인됨).** 수정하지 않은 senpi 2026.12.23-4와 omo-ai 5.1.188이 이 맥에서 각각 76초와 120초에 묶입니다. 묶은 senpi는 묶는 폴더의 경로 한 가지만 빼면 npm 판과 같습니다. 묶은 omo-ai 5.1.188은 upstream이 저장소에 커밋해 둔 묶음 파일 84개와 바이트가 같습니다. 같은 바이트를 얻으려면 묶는 폴더의 경로와 Bun 버전(1.5.0)을 고정해야 합니다. 홈 폴더 아래에서 묶으면 홈 경로가 엔진 안에 남습니다.
- **운영자 결정(2026-12-23, main의 명령 23으로 전달받음):** 엔진을 5.1.188로 올립니다. 묶은 엔진은 우리가 만들어 나눠 줍니다(2.4절의 (가)). 옮기는 일은 작업 0d5f1d7d(수정: 엔진을 5.1.188로 올리기)가 합니다.
- **걸리는 시간(6.6절):** 잰 기록이 있는 단계는 패치 이식과 통합 확인뿐입니다. 그 둘의 에이전트 작업 시간은 25.7~81.7시간이고, 순서대로 이어지는 길만 보면 20.5~57.4시간입니다. 묶기 기반, 설치기 교체, 시험 전환, 저장 형식과 인계는 잰 기록이 없어 **모름**입니다. 전체가 며칠인지는 지금 말할 수 없습니다. 패치 6개를 먼저 옮겨 보면 폭을 좁힐 수 있습니다.

## 1. 패치 대조 표 (52개)

방법: 패치마다 블록을 "파일 + 함수" 묶음으로 나누고, 옛 소스(5.1.79가 쓰는 태그)와 5.1.188 소스에서 같은 함수를 찾아 비교했습니다. 하위 작업 11개가 나눠 했습니다. 묶음별 파일:줄은 `review/pm-*.md`에 있습니다.

판정 낱말:

- **그대로 옮김**: 고치는 함수가 5.1.188에서도 같습니다. JS 블록을 TS로 다시 쓰면 됩니다.
- **충돌 예상**: upstream이 같은 함수를 바꿨습니다. 뜻을 보고 다시 맞춰야 합니다.
- **흡수 후보**: 5.1.188이 이미 같은 일을 합니다. 시험으로 입증하면 뺍니다.
- **새로 써야 함**: 고치던 코드가 그 모양으로 남아 있지 않습니다.

검증 수준:

- 인용한 대상 줄 639곳이 모두 실제 파일의 범위 안에 있습니다(확인됨, 기계 검사).
- 459묶음은 인용 줄 근처에서 그 묶음이 말한 함수 이름을 찾았습니다(확인됨, 기계 검사). 나머지는 import 줄, 우리 패치가 넣은 코드, 긴 함수 안쪽이라 이름 대조가 안 되는 경우입니다.
- 흡수 후보 가운데 통째 흡수 6개와 주요 부분 흡수의 대상 줄은 직접 열었습니다(확인됨).
- 그 밖의 묶음별 판정은 **하위 작업의 주장**입니다. 옮기는 작업이 블록마다 다시 확인해야 합니다.

| # | 패치 | 판정 | 묶음 | 그대로 | 충돌 | 흡수 | 새로 | 난이도 | 대표 위치(5.1.188) | 한 줄 이유 | 상세 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | rpc-port | 충돌 예상 | 36 | 18 | 16 | 2 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:169` | 입력, 권한, 세션 열기 함수가 바뀜. 새 명령 표와 새 질문 답변 방식에 맞춰야 함 | pm-rpc |
| 2 | compaction-port | 충돌 예상 | 60 | 31 | 28 | 1 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2665` | 모델 선택과 실패 처리가 upstream의 대체 모델 순환, 비동기 구조와 겹침 | pm-compaction-port |
| 3 | provider-port | 충돌 예상 | 25 | 17 | 5 | 2 | 1 | 중 | `senpi-188:packages/coding-agent/src/core/auth-storage.ts:741` | 요청 훅과 frames 시드의 계약을 다시 정해야 함. omo-ai 쪽 한 블록은 직접 묶으면 필요 없음 | pm-provider, pm-omo |
| 4 | runtime-compat | 흡수 후보 | 3 | 0 | 0 | 3 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/compaction/speculative-summary.ts:214` | 세 곳 모두 대상이 같은 일을 함 | pm-rpc |
| 5 | compaction-recovery | 충돌 예상 | 40 | 21 | 19 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:13013` | compaction-port 다음. 요약 대체 모델 루프(#9320)와 비동기 읽기에 맞춰야 함 | pm-compaction-recovery |
| 6 | provider-failover | 충돌 예상 | 2 | 0 | 2 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/errors.ts:147` | 조건 한 줄과 요약 요청의 ID 두 필드 | pm-provider |
| 7 | compaction-long-context | 충돌 예상 | 3 | 1 | 2 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2665` | upstream의 지정 대체 사슬과 후보 순서 규칙을 합쳐야 함 | pm-compaction-recovery |
| 8 | memory-receipts | 그대로 옮김 | 1 | 1 | 0 | 0 | 0 | 하 | `omo-188:packages/omo-senpi/src/components/memory/status.ts:268` | 함수가 같음. 한 줄 | pm-omo |
| 9 | agent-tool-authority | 충돌 예상 | 12 | 6 | 6 | 0 | 0 | 중 | `senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:95` | 추가 코드가 대부분. 권한 확인 순서와 RPC 타입을 맞춰야 함. upstream의 `persona.grants`는 다른 기능이라 흡수 아님 | pm-session |
| 10 | thinking-scope | 충돌 예상 | 10 | 9 | 1 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:12297` | 열 곳 중 아홉 곳이 같음 | pm-session |
| 11 | compaction-original | 충돌 예상 | 60 | 33 | 21 | 5 | 1 | 상 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:7449` | 세션 읽기가 비동기가 되어 저장 검사와 비활성 압축 거르기를 새로 짜야 함 | pm-compaction-original |
| 12 | compaction-original-payload | 충돌 예상 | 14 | 8 | 6 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/session-stream.ts:145` | 검사 지점은 남았지만 Claude SDK 경로와 OpenAI 재생이 다시 짜임 | pm-compaction-original |
| 13 | settle-order | 충돌 예상 | 1 | 0 | 1 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:4164` | 한 함수. upstream 순서는 여전히 반대 | pm-session |
| 14 | restart-contract | 충돌 예상 | 7 | 3 | 4 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/modes/rpc/host-gc.ts:173` | 재개 경로가 새 파일과 세 호출 경로로 나뉨 | pm-session |
| 15 | init-deep-advisor | 충돌 예상 | 1 | 0 | 1 | 0 | 0 | 상 | `omo-188:packages/omo-senpi/src/components/init-deep-advisor/component.ts:37` | 권유 시점과 안내 문장이 바뀜. 실행 잠금을 새 소스로 옮겨야 함 | pm-omo |
| 16 | compile-cache-env | 그대로 옮김 | 1 | 1 | 0 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:35` | 한 줄 추가 | pm-rpc |
| 17 | resume-release-barrier | 충돌 예상 | 7 | 6 | 1 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:9305` | Resume 요청 종류가 늘어 대기 조건을 다시 정해야 함 | pm-session |
| 18 | account-hold-recheck | 충돌 예상 | 2 | 1 | 1 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:7634` | 계정 보류 검사가 별도 메서드로 나감 | pm-provider |
| 19 | review-policy | 충돌 예상 | 5 | 3 | 2 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/parsers.ts:336` | senpi 쪽은 그대로. omo-ai 쪽은 주변 옵션만 늘어남 | pm-rpc, pm-omo |
| 20 | git-guard-env | 그대로 옮김 | 3 | 3 | 0 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:108` | 새 함수 하나와 두 줄 | pm-rpc |
| 21 | required-question-safe-point | 충돌 예상 | 15 | 8 | 6 | 1 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:174` | 드레인이 비동기가 되고 인계 전 재확인 조건이 바뀜 | pm-session |
| 22 | session-held-reopen | 충돌 예상 | 4 | 3 | 1 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:316` | 조건은 한 줄. 바로 앞에 새 판정 두 개가 들어옴 | pm-session |
| 23 | git-master-original | 그대로 옮김 | 2 | 2 | 0 | 0 | 0 | 하 | `omo-188:packages/omo-senpi/src/components/git-master/index.ts:68` | 두 함수가 같음 | pm-omo |
| 24 | agent-isolation-t02 | 충돌 예상 | 10 | 7 | 3 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2960` | 패치 9 위에 얹음. 비동기 읽기와 createRuntime 변경 | pm-iso-a |
| 25 | agent-isolation-t03 | 충돌 예상 | 6 | 2 | 4 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2960` | 모든 변경이 비동기 읽기와 나뉜 실행 경로 위에 있음 | pm-iso-a |
| 26 | agent-isolation-t05 | 충돌 예상 | 10 | 9 | 1 | 0 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:153` | 한 곳만 맞춤 | pm-iso-a |
| 27 | agent-isolation-t07 | 충돌 예상 | 16 | 10 | 6 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/tools/bash.ts:80` | 터미널 spawn과 eval 요청 경로가 바뀜 | pm-iso-a |
| 28 | agent-isolation-t08 | 충돌 예상 | 16 | 11 | 5 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:3` | MCP 자원 도구가 나뉘고 새 템플릿 도구가 생김 | pm-iso-a |
| 29 | agent-isolation-t09 | 충돌 예상 | 41 | 29 | 2 | 10 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:199` | 공급자 요청 거절 계약(#8465)에 맞춰야 함. 10묶음은 흡수 후보 | pm-iso-b |
| 30 | agent-isolation-t11 | 충돌 예상 | 12 | 10 | 2 | 0 | 0 | 중 | `omo-188:packages/omo-senpi/src/components/memory/session-binding.ts:109` | 대부분 같음. 두 곳만 다시 맞춤 | pm-omo |
| 31 | agent-isolation-t10 | 충돌 예상 | 11 | 7 | 2 | 1 | 1 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:63` | omo-ai 쪽에서 senpi 권한 함수를 부를 새 길이 필요 | pm-iso-a, pm-omo |
| 32 | agent-isolation-t13 | 충돌 예상 | 29 | 24 | 5 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/kill-bash.ts:41` | 변화는 전체 종료, 복원 시작과 종료, 경로 검사 다섯 곳 | pm-iso-b |
| 33 | agent-isolation-t12 | 충돌 예상 | 20 | 16 | 4 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:199` | html-render 두 함수와 read_video | pm-iso-b |
| 34 | agent-isolation-t14 | 충돌 예상 | 26 | 18 | 8 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2943` | senpi 쪽 변경은 세 곳. omo-ai 쪽 자식 세션 열기에 단계가 늘어남 | pm-iso-c, pm-omo |
| 35 | agent-isolation-t15 | 충돌 예상 | 7 | 6 | 1 | 0 | 0 | 중 | `omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:43` | t14와 합쳐 옮김 | pm-omo |
| 36 | agent-isolation-t16 | 충돌 예상(일부 새로) | 22 | 5 | 10 | 2 | 5 | 상 | `omo-188:packages/omo-senpi/src/components/thread/sdk-core/session/execution.ts:80` | thread 도구가 SDK 구조로 다시 쓰였고 중계 도구가 없어짐 | pm-iso-a, pm-omo |
| 37 | agent-isolation-t17 | 충돌 예상 | 34 | 24 | 10 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:200` | 파일이 많고 비동기 읽기가 승인 흐름 전체에 걸림 | pm-iso-c |
| 38 | agent-isolation-t18 | 충돌 예상 | 21 | 2 | 12 | 7 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/run-background-jobs.ts:37` | 7묶음은 흡수 후보. 정지의 뜻(보류와 완전 정지)이 달라 설계 확인 필요 | pm-iso-c, pm-omo |
| 39 | agent-isolation-t19 | 충돌 예상(작음) | 21 | 19 | 2 | 0 | 0 | 하 | `senpi-188:packages/senpi-codemode/src/tool/run-eval-cell.ts:15` | vendor 파일은 upstream 변화 0줄. 충돌은 두 곳 | pm-iso-c, pm-omo |
| 40 | rpc-login | 충돌 예상 | 6 | 3 | 1 | 2 | 0 | 중 | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1380` | 기기 ID 전달은 흡수 후보. Claude CLI 재로그인은 옮겨야 함 | pm-rpc |
| 41 | detached-child-answer | 흡수 후보 | 1 | 0 | 0 | 1 | 0 | 하 | `omo-188:packages/senpi-task/src/manager/interrupted-turn.ts:19` | 건너뛸 기록 세 종류가 이미 있음(확인됨) | pm-omo |
| 42 | fallback-restore | 일부 흡수 후보 | 2 | 0 | 1 | 1 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/agent-session.ts:12297` | 턴 단위 복귀가 한 묶음을 대신함. thinking level 묶음은 남음 | pm-provider |
| 43 | opus-5-6 | 흡수 후보 | 4 | 0 | 0 | 4 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:85` | 네 묶음이 모두 대상에 있음(확인됨). 지시문은 5.6 전용으로 바뀜 | pm-provider |
| 44 | sonnet-5-6 | 일부 흡수 후보 | 3 | 1 | 0 | 2 | 0 | 하 | `senpi-188:packages/ai/src/utils/prompt-cache-ttl.ts:73` | 지시문 한 줄만 남음 | pm-provider |
| 45 | cli-login-url | 흡수 후보 | 1 | 0 | 0 | 1 | 0 | 하 | `senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/claude-cli-auth.ts:44` | 대상 정규식이 우리 패치와 같음(확인됨) | pm-rpc |
| 46 | extra-usage-release | 충돌 예상 | 13 | 5 | 8 | 0 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/subscription-limits/usage-poller.ts:146` | 대상에 같은 기능이 없고 사용량 저장 코드가 바뀜 | pm-provider |
| 47 | category-models | 일부 흡수 후보 | 32 | 0 | 4 | 20 | 8 | 하 | `omo-188:packages/senpi-task/src/category/fallback-chains.ts:108` | Opus 5.6은 들어 있음. Sonnet 5.6 부분 4묶음이 남음. 8묶음은 삭제된 종류라 옮길 것이 없음 | pm-omo |
| 48 | table-model-missing | 흡수 후보 | 27 | 0 | 0 | 27 | 0 | 하 | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | upstream의 `modelConfigFallback`이 같은 문제를 풂(확인됨) | pm-provider, pm-omo |
| 49 | child-engine | 흡수 후보 | 1 | 0 | 0 | 1 | 0 | 하 | `omo-188:packages/omo-native/bin/lib/engine-environment.js:117` | 실행 파일과 자식이 같은 묶음을 씀 | pm-omo |
| 50 | update-background (rev 24) | 충돌 예상(일부 새로) | 27 | 12 | 13 | 0 | 2 | 상 | `senpi-188:packages/coding-agent/src/core/lifecycle-session-binding.ts:395` | upstream의 턴 단위 인계와 자동 재개가 우리 단계 인계와 겹침. 드레인과 재전송은 새로 설계 | pm-rev24 |
| 51 | run-resume-repeat (rev 24) | 충돌 예상 | 9 | 6 | 2 | 1 | 0 | 중 | `senpi-188:packages/coding-agent/src/core/run-holds.ts:123` | 재개 답 반복은 upstream에 없어 옮겨야 함. 늦은 중단 표시는 upstream이 고침 | pm-rev24, pm-omo |
| 52 | command-keeper (rev 24) | 충돌 예상 | 16 | 5 | 11 | 0 | 0 | 상 | `senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:893` | 같은 기능이 없고 명령 시작, 생성자, 종료 순서가 모두 바뀜 | pm-rev24 |
| 합계 | | | 758 | 406 | 240 | 94 | 18 | 상 14, 중 20, 하 18 | | | `maps/patch-verdicts.json` |

묶음에 걸친 공통 발견(하위 작업 확인, 첫 항목의 대상 줄은 확인됨):

- **세션 읽기 비동기화.** `getEntry`, `getEntries`, `getBranch`가 Promise를 돌려줍니다(`senpi-188:packages/coding-agent/src/core/session-manager.ts:3321`, `:3589`). 패치 9, 11, 24, 25, 37과 압축 계열이 동기 읽기에 기대고 있습니다.
- **옮기는 순서.** 압축은 2 → 5 → 11 → 12 → 7 순서입니다. 격리는 9 → 24 → 25 → 26 → 27 → 28 → 31 → 36(senpi) 다음에 29, 32, 33, 34, 37, 38, 39입니다(`host/omo-check/patches/README.md`의 후보 순서와 같음). revision 24의 세 패치는 맨 뒤입니다.
- **omo-ai 파일 10개는 소스를 고칩니다.** 압축 묶음이 아니라 `packages/omo-senpi/src`, `packages/senpi-task/src`, `packages/omo-native/bin/lib`를 고치고 `bun run build:omo-native`로 묶습니다. 블록 120개 가운데 소스를 못 찾은 것은 없습니다(`review/pm-omo.md`).
- **upstream에 비슷한 기능이 생겼지만 흡수가 아닌 것.** `open_session.persona`(도구 상한, grants)는 우리 격리의 일부만 덮습니다. 호출별 보류, 설치와 활성화 울타리, 자원 grant, 제한 실행은 upstream에 없습니다.

## 2. 가안 1의 방법: 원본 소스에 다시 써서 직접 묶기

### 2.1 소스에서 묶는 절차 (upstream 발행 작업을 읽은 결과)

| 조각 | 명령(upstream 발행 순서) | 필요한 도구 | 받는 것 | 근거 |
|---|---|---|---|---|
| senpi와 형제 꾸러미 | `npm install --ignore-scripts --no-audit --no-fund` → `npm run build` → `node scripts/publish.mjs --pack-dir=<폴더>` | Node 24 이상, npm, Bun 1.5.0(upstream CI 기준) | senpi 저장소 태그, npm 개발 의존성 | 확인됨: `senpi-188:.github/workflows/publish-npm.yml`의 설치와 빌드 단계, `senpi-188:scripts/build-all.mjs:29-37`, `senpi-188:scripts/publish.mjs:35-41` |
| senpi 네이티브 파일 | 묶지 않음. npm의 같은 버전 꾸러미에서 가져옴 | tar | `@code-yeongyu/senpi@2026.12.23-4` | 하위 작업 확인. 직접 컴파일하면 Rust가 필요하고 빌드한 기계의 경로가 파일에 남음 |
| omo-ai 꾸러미 | `bun install --frozen-lockfile --ignore-scripts` → `bun run build:omo-native` → `npm pack --ignore-scripts` | Bun 1.5.0, Node 24, npm, git | OMO 저장소 태그, npm 의존성, git 하위 모듈 3개 | 확인됨: `omo-188:.github/workflows/publish.yml`의 "Install dependencies"와 "Build omo-ai payload" 단계, `omo-188:script/build-omo-native.ts:103-115`, `omo-188:.gitmodules` |
| macOS 키체인 도우미 | 묶지 않음. 릴리스 파일 `omo-keychain-darwin-universal`을 sha256으로 확인해 씀 | | GitHub 릴리스 | 확인됨: 같은 workflow의 "Restore keychain helper" 단계. 직접 만들면 Apple 서명이 없음 |
| 둘의 연결 | omo-ai는 `dependencies`, senpi와 형제 꾸러미는 `overrides`에 로컬 tgz로 | Bun | npm 실행 의존성 | 하위 작업 확인: `senpi-188:scripts/local-release.mjs:235-268`. 이 모양 그대로의 선례는 없어 시험 필요(추정) |

지킬 점(하위 작업 확인):

- senpi 하나만 바꾸면 안 됩니다. 형제 꾸러미 7개가 같은 버전 이름으로 npm에서 내려와 섞입니다. 발행 이름은 `@code-yeongyu/senpi-ai`, `-agent-core`, `-tui`, `-pty`, `-telemetry`, `-realm-registry`, `-codemode`이고, senpi의 `package.json`은 `@earendil-works/pi-*` 이름을 `npm:` 별칭으로 이 꾸러미에 묶습니다(확인됨: 2.2절에서 묶은 꾸러미).
- `npm run build` 뒤에 바로 `npm pack`을 하면 npm 판과 다릅니다. 발행 준비가 `vendor/`를 넣고 의존성 이름을 바꿉니다(`senpi-188:scripts/prepare-senpi-bundled-workspaces.mjs:9-12`).
- senpi 묶기 도구는 고지 주석을 지웁니다(`senpi-188:scripts/build-coding-agent-bundle.mjs:116`, 확인됨). npm의 senpi 폴더에는 LICENSE와 NOTICE가 없습니다(확인됨). 우리가 배포하면 직접 넣어야 합니다.
- 우리 수정본에는 다른 버전 이름을 붙입니다. 같은 이름이면 npm 판과 구별할 수 없습니다(추정).
- **직접 묶은 OMO가 공유 저장소 올리기를 거부할 수 있습니다(확인됨).** 꾸러미의 `package.json`에 `omoBuild.command` 표식이 있거나 소스에서 바로 실행하면, 새 엔진은 공유 저장소를 올리지 않고 `gateway_migration_failed`를 냅니다(`omo-188:packages/omo-senpi/src/components/thread/gateway/store-ops.ts:526-539`, omo-188의 `dev-build-runtime.ts` 16-28행, `packages/omo-senpi/src/components/` 아래의 에이전트 폴더 구성요소). 묶은 결과에 이 표식이 없는지 확인해야 합니다.
- 실행할 때 필요한 Bun은 그대로 1.4.0 이상입니다(`senpi-188:packages/coding-agent/src/bun-runtime.ts:36`, 게이트웨이 `src/cli/setup.ts:34`, 확인됨). Bun 1.5.0은 묶을 때만 필요합니다.

upstream이 릴리스에 올리는 단일 실행 파일(`omo-darwin-arm64` 등, 약 230 MB)은 대신 쓸 수 없습니다. 우리 수정이 들어 있지 않고, 게이트웨이의 실행 방식(`bun omo.js`), 버전 줄 검사, 데몬 찾기와 맞지 않습니다(하위 작업 확인, `review/method-upstream.md` 4절).

### 2.2 묶기 확인 결과

2026-12-23 22:59~23:31(KST)에 세 번을 한 번씩 돌렸습니다(main의 명령 4와 23). 수정하지 않은 소스를 꾸러미로 만드는 데까지 했고, 우리 패치는 넣지 않았습니다. 임시 폴더의 격리 홈에서, 무거운 명령 슬롯(`bun run heavy build --clean-env --limit 15`)으로 한 번에 하나씩 돌렸습니다. 도구는 Node 25.5.0, npm 11.11.1, Bun 1.5.0입니다. 그동안 이 맥의 부하 평균은 15~27이었습니다. 이 절의 값은 이 작업이 직접 잰 것입니다(확인됨). 추정은 따로 표시했습니다. 원자료와 스크립트는 `bundle-check/`에 있습니다.

#### 묶기가 끝나는가, 걸린 시간, 크기

| 묶기 | 끝났는가 | 줄에서 기다린 시간 | 묶는 시간(단계별) | 산출물 |
|---|---|---|---|---|
| senpi 2026.12.23-4와 형제 꾸러미 | 종료 코드 0 | 1,159초 | 76초: `npm install` 5초(꾸러미 434개), `npm run build` 23초, 꾸러미 만들기 48초 | 꾸러미 8개, 합계 27,603,366바이트. senpi 꾸러미는 24,096,622바이트, 파일 3,698개 |
| OMO 5.1.188의 omo-ai | 종료 코드 0 | 340초 | 120초: `bun install` 10초, `build:omo-native` 105초, `npm pack` 5초 | `omo-ai-5.1.188.tgz` 9,403,847바이트, 파일 1,409개, 풀면 29.9 MB |
| OMO 5.1.164의 omo-ai | 종료 코드 0 | 58초 | 149초: `bun install` 4초, `build:omo-native` 141초, `npm pack` 4초 | `omo-ai-5.1.164.tgz` 9,418,616바이트, 파일 1,404개, 풀면 30.5 MB |

- senpi를 묶은 순서: `npm install --ignore-scripts --no-audit --no-fund` → npm의 같은 버전 senpi 꾸러미에서 `native/` 아래 파일 8개(grep 6개, 소켓 2개)를 `packages/coding-agent/native/`에 넣음 → `npm run build` → 생성 파일 두 개를 git으로 되돌림(upstream 순서) → `node scripts/publish.mjs --pack-dir=<폴더>`.
- omo-ai를 묶은 순서: `bun install --frozen-lockfile --ignore-scripts` → `bun run build:omo-native` → `packages/omo-native`에서 `npm pack --ignore-scripts`. 하위 모듈 3개는 묶기가 스스로 받았습니다.
- upstream CI의 시간(하위 작업 확인: 12-23 릴리스의 CI 기록)은 senpi 설치·빌드·묶기 2분 9초, OMO 발행 작업 전체 4분 18초입니다.

#### npm 판과 같은가

| 견준 것 | 결과 | 다른 점과 원인 |
|---|---|---|
| 묶은 senpi 2026.12.23-4 대 npm의 같은 버전(24,096,004바이트) | 파일 수가 같음(3,698개). 바이트가 같은 파일 3,629개. 이름은 같고 내용이 다른 파일 14개. 이름이 다른 조각 파일이 양쪽에 55개씩 | 원인은 하나(확인됨). `dist/bundle/chunks/session-worker.js`에 묶은 폴더의 절대 경로가 3번 들어감(자산 식별자 `senpi-bundle-file-asset:<절대 경로>`). npm 판에는 CI의 경로가 들어 있음. 경로가 달라서 내용 해시로 짓는 조각 파일 이름과 `runtime-manifest.json`의 `buildId`가 연달아 달라짐. 묶은 경로, `buildId`, 파일 이름의 8자 해시를 지우고 다시 견주면 다른 파일 69개가 모두 같음. 크기 차이 210바이트는 경로 길이 차이 70자의 3배 |
| 묶은 omo-ai 5.1.188 대 npm | 견줄 npm 판이 없음 | 대신 upstream이 저장소에 커밋해 둔 묶음 파일(`packages/omo-senpi/plugin/extensions`와 `plugin/runtime`의 84개)과 견줌. 84개 모두 바이트가 같음(확인됨) |
| 묶은 omo-ai 5.1.164 대 npm의 5.1.164(9,470,976바이트, 파일 1,405개) | 바이트가 같은 파일 1,351개. 이름은 같고 내용이 다른 파일 30개. 이름이 다른 조각 파일이 양쪽에 23개씩. npm에만 있는 파일 1개 | 아래 네 가지 |

묶은 omo-ai 5.1.164가 npm 판과 다른 점:

1. **Bun 버전(원인은 추정, 근거는 확인됨).** upstream은 5.1.164를 Bun 1.4.4로 묶었습니다(`omo-164:.github/workflows/publish.yml`의 `bun-version`). 이 확인은 5.1.188이 쓰는 1.5.0으로 묶었습니다. 내용이 다른 30개 가운데 27개(확장 14개, `runtime/omo-sdk`의 8개, `bunshin-ts/sdk.js`, `category-coverage`, `task-config`, `thread-sdk`, `omowright/index.js`)와 이름이 다른 조각 23개가 묶음 파일입니다. 근거: `omo.js` 첫 줄의 입력 해시는 양쪽이 같고 출력 해시만 다릅니다. `category-coverage/index.js`의 차이는 같은 코드를 다르게 줄인 모양입니다. npm 판은 커밋된 묶음 파일 84개와 같고, 같은 Bun 1.5.0으로 묶은 5.1.188은 커밋된 파일과 같습니다. Bun 1.4.4로 다시 묶어 확인하지는 않았습니다.
2. **묶은 시각.** `plugin/runtime/ast-grep-mcp/manifest.json`의 `stagedAtUtc`에 묶은 시각이 들어갑니다(확인됨).
3. **해시 목록 2개.** `runtime/omo-sdk/stamp.json`(조각 파일 이름 목록)과 `skills/browser/runtime/omowright/manifest.json`(`index.js`의 해시)은 1번을 따라 달라집니다(확인됨).
4. **서명된 키체인 도우미.** npm에만 있는 파일은 `bin/darwin/omo-keychain`입니다. upstream은 따로 서명한 파일을 넣습니다(확인됨).

#### 이 확인으로 알게 된 것 (모두 확인됨)

- **senpi를 묶는 폴더의 절대 경로가 엔진 안에 남습니다.** 홈 폴더 아래에서 묶으면 홈 경로와 계정 이름이 나눠 주는 엔진에 들어갑니다. 고정된 중립 경로에서 묶어야 합니다. 경로가 같아야 결과 바이트도 같습니다. senpi 2026.12.19-12(5.1.164가 쓰는 버전)의 npm 설치본에는 이런 경로가 없습니다. 그 뒤 버전에서 생겼습니다. omo-ai 묶음에는 묶은 폴더의 경로가 없습니다(5.1.188과 5.1.164 모두 검색 0건).
- **omo-ai 5.1.188은 Bun 1.5.0으로 묶으면 upstream이 커밋한 묶음 파일과 같은 바이트가 나옵니다.** Bun 버전이 다르면 묶음 파일의 대부분이 달라집니다(5.1.164의 경우). 동작이 달라지는지는 확인하지 않았습니다.
- **꾸러미 전체의 해시는 묶을 때마다 다릅니다.** 묶은 시각이 한 파일에 들어가기 때문입니다. "해시로 고정"(2.4절의 (가))은 우리가 한 번 묶은 산출물의 해시를 적어 두는 방식이어야 합니다.
- **묶은 omo-ai 5.1.188의 `package.json`에 `omoBuild` 표식이 없습니다.** 2.1절의 "공유 저장소 올리기 거부" 조건에 걸리지 않습니다.
- **독점 파일 `plugin/runtime/bunshin-ts/sdk.js`는 묶기가 스스로 만들어 넣습니다.** vendor의 컴파일된 라이브러리를 다시 묶은 결과입니다. 5.1.188을 Bun 1.5.0으로 묶은 파일은 커밋된 파일과 바이트가 같습니다(2.6절).
- **senpi 꾸러미에는 LICENSE와 NOTICE 파일이 없습니다**(npm 판도 같음). omo-ai 꾸러미에는 `plugin/LICENSE`와 `plugin/NOTICE`가 들어 있습니다.
- **형제 꾸러미의 발행 이름**은 `@code-yeongyu/senpi-ai`, `-agent-core`, `-tui`, `-pty`, `-telemetry`, `-realm-registry`, `-codemode`입니다. senpi의 `package.json`은 `@earendil-works/pi-*` 이름을 `npm:` 별칭으로 이 꾸러미에 묶습니다. omo-ai는 `@code-yeongyu/senpi`를 정확한 버전 하나로 고정합니다.
- **묶은 pty 꾸러미의 네이티브 파일은 darwin-arm64 하나뿐입니다.** 다른 플랫폼 것은 npm의 같은 버전에서 가져와야 합니다. grep과 소켓 네이티브 파일을 npm의 senpi 꾸러미에서 가져다 넣는 방법은 됐습니다(결과가 npm 판과 같음).
- **CI 밖에서 맞지 않는 두 가지.** `scripts/assert-bun-toolchain.sh`는 CI 환경 변수가 없어 실패합니다(묶기에는 필요 없음). `publish.mjs`의 `--require-native-prebuilds`는 모든 플랫폼의 PTY 파일이 있어야 통과하므로 주지 않았습니다.
- **묶은 뒤 소스 폴더의 변화.** senpi는 `packages/coding-agent/package.json` 한 파일이 바뀐 채 남습니다(꾸러미 만들기가 고침). omo-ai는 추적 파일의 변화가 없습니다.

#### 하지 않은 것

- 묶은 엔진을 설치하거나 띄워 보지 않았습니다. senpi와 omo-ai를 로컬 꾸러미로 잇는 설치(2.1절의 "둘의 연결")도 시험하지 않았습니다.
- 우리 패치를 넣은 묶기는 하지 않았습니다.
- 묶은 결과는 임시 폴더 안에만 있습니다. 밖에 올리지 않았고 운영 엔진에 넣지 않았습니다.

### 2.3 게이트웨이 코드에서 바꿀 곳

지금 흐름(확인됨): `installEngine`(`src/engine/install.ts:426-461`)이 `installStock`으로 npm에서 순정 엔진을 받고(`:153-174`, 162행의 `bun add ... omo-ai@<버전>`), `buildPatched`로 복사본에 패치합니다. `check.ts`도 같은 두 함수를 부릅니다(`host/omo-check/check.ts:216-219`).

| 가정 | 위치 | 바꿀 것 | 확인 |
|---|---|---|---|
| 순정을 받고 복사본에 패치 | `src/engine/install.ts:441-443` | 순정 단계와 패치 적용을 없애고, 완성된 엔진 폴더를 받아 해시로 확인하는 함수 하나로 | 확인됨 |
| 파일마다 원본·패치 해시 | 매니페스트, `src/engine/install.ts:92-98` | 산출물 해시와 설치 파일 목록 해시로. `originalSha256`은 없앰 | 하위 작업 확인 |
| 인증 모듈 경로 | `src/engine/rpc-socket.ts:15` | 공개 경로 `@code-yeongyu/senpi/rpc-protocol`로. 고정 엔진에서 모듈이 없으면 실패로 | 확인됨 |
| 저장 형식 값을 압축 코드에서 정규식으로 셈 | `src/engine/thread-schema.ts:37-47` | 묶을 때 값을 매니페스트에 적음. 읽지 못하면 설치를 거부 | 확인됨(5.1.164에서 실패 재현) |
| 데몬 자식 이름 `cli-main.js` | `host/omo-bridge/rpc-host-gc.ts:52` | `bundle/chunks/cli-main-<해시>.js`도 인식 | 확인됨(코드), 영향은 추정 |
| 업데이트 판정이 옛 매니페스트 경로를 읽음 | `src/update/target.ts:100` | 옛 게이트웨이가 새 꾸러미를 읽으므로, 옛 경로에 `revision`이 든 작은 매니페스트를 계속 둠 | 확인됨(코드) |
| `check.ts`가 npm 버전을 찾음 | `host/omo-check/check.ts:209-214` | 입력을 산출물이나 로컬 빌드 폴더로 | 확인됨 |
| `check.ts --accept`가 고정 정보를 지움 | `host/omo-check/check.ts:236-241` | `threadSchema`, `capabilities`를 보존 | 확인됨(4절 위험 5) |
| 새 버전 알림이 npm `latest`를 봄 | `src/engine/omo-ai.ts:12`, `host/omo-check/scheduler.ts:75` | GitHub 릴리스를 봄 | 하위 작업 확인 |
| 확장의 동기 세션 읽기 | `host/omo-bridge`의 15곳(`changelog-review.md` 4.1) | `await` | 확인됨 |
| 저장 형식 고정값 | `src/engine/compat.json:4` | 22 | 확인됨 |
| 시험과 고정 자료 | 매니페스트나 패치 파일 이름이 든 시험 61개(unit 30, mutation 18, fixtures 12, contract 1) | 새 매니페스트와 소스 기준으로 전환. 뮤테이션은 패치의 `+` 줄 대신 TS 소스를 변이 | 하위 작업 확인 |

- 폴더 모양(`omo/<버전>-zgw.<N>/node_modules/omo-ai/bin/omo.js`)과 후보 이름 규칙은 유지할 수 있습니다. 그러면 실행기, 버전 읽기, 정리 규칙은 그대로입니다(하위 작업 확인).
- 상세: `review/method-gateway.md` 3절.

### 2.4 묶은 엔진을 나눠 주는 방법

| 항목 | (가) 릴리스마다 우리가 한 번 묶어 해시로 고정 | (나) 설치하는 컴퓨터에서 묶기 |
|---|---|---|
| 사용자 컴퓨터에 필요한 것 | Bun과 네트워크(지금과 같음, `docs/setup.md:34`) | Bun에 더해 git, Node 24 이상, npm, Bun 1.5.0. 저장소 두 개와 개발 의존성, 하위 모듈 3개를 받음 |
| 일반 사용자(개발자가 아님) | 됩니다 | 어렵습니다. "Bun만 있으면 된다"는 설치 약속이 깨지고, 실패할 곳이 컴퓨터마다 늘어남 |
| 윈도우(개선 700) | 됩니다(추정). 산출물에 win32 x64 네이티브 파일을 넣어야 함. 윈도우 작업 브랜치의 폴더 이동, 정션 도구를 그대로 씀 | 권하지 않습니다. 긴 경로, 백신, 도구 버전이 실패 지점 |
| 검증 | 받은 산출물의 sha256을 꾸러미 안 매니페스트와 대조 | 결과 바이트가 컴퓨터마다 다름(확인됨, 2.2절): senpi 묶음에는 묶는 폴더의 절대 경로가 들어가고, omo-ai 묶음은 Bun 버전에 따라 달라짐. 입력(소스, 수정)만 검증 가능 |
| 설치 시간과 실패 | 받기만 함 | 설치와 묶기. 지금 명령 제한은 120초(`src/engine/install.ts:144`) |
| npm이 omo-ai를 내려도 되는가 | 됩니다. omo-ai와 senpi를 npm에서 받지 않음. 외부 의존만 npm에서 받음 | 소스는 GitHub에서 받으므로 omo-ai의 npm 상태와 무관. 개발 의존성은 npm에서 받음 |
| 라이선스 | 수정본을 우리가 직접 배포하게 됨(2.5절) | 수정본을 배포하지 않음. 지금 방식과 같은 위치 |
| 배포 부담 | 산출물을 둘 곳이 필요 | 없음 |

(가)에서 산출물을 둘 곳(하위 작업 확인, `review/method-gateway.md` 4.3):

| 장소 | 좋은 점 | 문제 |
|---|---|---|
| zigmini 꾸러미 안 | 새 주소가 필요 없음 | 지금 18.0 MB에 엔진 약 38.9 MB를 더하면 약 56.9 MB로 꾸러미 한도(60 MiB)에 가까움. 엔진이 그대로인 업데이트도 매번 다 받음 |
| 우리 이름의 둘째 npm 꾸러미 | 엔진이 바뀔 때만 받음 | npm이 이 꾸러미도 멈출 수 있음(추정) |
| GitHub 릴리스 파일 | npm과 무관. 공개 저장소라 로그인 없이 받음 | 새 주소. 태그나 파일을 지우면 옛 버전 설치가 깨짐 |

하위 작업의 권장(추정): (가). 둘째 npm 꾸러미를 첫 주소, GitHub 릴리스를 둘째 주소로 두고 같은 바이트를 둡니다. 운영자가 정할 일입니다(3절).

### 2.5 라이선스 (인용문은 확인됨, 해석은 추정이며 법률 자문이 아님)

| 대상 | 조건 | 근거 |
|---|---|---|
| senpi(MIT) | 수정본 배포 허용. 저작권 줄과 허가문을 모든 사본에 넣어야 함 | `senpi-188:LICENSE` |
| OMO(Sustainable Use License 1.0) | 수정은 자기 업무, 비상업, 개인 용도에만. 배포는 무료이고 비상업 목적일 때만. 고지를 바꾸거나 지우면 안 됨. 받는 사람에게 이 조건의 사본을 줘야 함. 수정본에는 수정했다는 눈에 띄는 고지를 넣어야 함 | `omo-188:LICENSE.md`의 Limitations, Notices 절(직접 읽음) |
| omo-ai 안의 독점 파일 `plugin/runtime/bunshin-ts/sdk.js`(204 KB) | "OmO Device Service End-User License Agreement". 배포는 omo-ai와 omo-senpi 꾸러미의 빌드 결과물 안, 그 꾸러미와 소스 저장소 안에서만 허용. 공식 설치기와 get.omo.dev 밖의 재배포 금지. 수정과 파생물 금지 | `omo-188:packages/omo-senpi/vendor/bunshin-ts/LICENSE`(직접 읽음), `omo-188:packages/omo-senpi/plugin/NOTICE:7` |

- 지금 방식(사용자 컴퓨터가 npm에서 순정을 받고 그 자리에서 고침)은 수정본을 배포하지 않습니다. 게이트웨이는 고친 파일 목록과 라이선스를 `ZIGMINI-MODIFIED.md`에 씁니다(`src/engine/install.ts:137-141`).
- (가)는 수정한 senpi와 수정한 OMO 내용물을 우리가 배포합니다. senpi는 MIT라 고지만 넣으면 됩니다. OMO는 "무료, 비상업" 조건과 수정 고지가 필요합니다. 지그미니가 이 조건에 맞는지는 운영자가 판단할 일입니다.
- 독점 파일은 우리 패치가 고치는 10개 파일에 없습니다(확인됨, `maps/filemap.json`). 하지만 우리가 묶은 omo-ai 안에 이 파일이 들어가면, 허용 문장("omo-ai 꾸러미의 빌드 결과물 안")이 우리가 다시 묶은 꾸러미에도 적용되는지 문장만으로는 정하기 어렵습니다(추정).
- upstream의 필수 파일 검사는 이 파일을 요구합니다(`omo-188:script/verify-omo-ai-payload.mjs`의 필수 목록, 확인됨). 빼면 그 검사는 실패합니다. 이 파일을 무엇이 쓰는지는 2.6절에 있습니다.

### 2.6 독점 파일 `plugin/runtime/bunshin-ts/sdk.js`의 사실 (법률 판단 없이 원문과 코드만)

모두 이 작업이 원문과 코드를 직접 열어 확인했습니다.

| 물음 | 사실 | 근거 |
|---|---|---|
| 무엇인가 | 같은 계정으로 로그인한 **다른 기기**에서 명령과 파일 작업을 하게 해 주는 클라이언트("fleet client")와 중계(relay) 전송 코드를 한 파일로 묶은 것 | `omo-188:packages/omo-senpi/vendor/bunshin-ts/README.md`, `omo-188:packages/omo-senpi/src/components/remote/bunshin-ts/bunshin-ts-sdk.ts:1-4` |
| 어떤 기능이 쓰는가 | `omo-relay` 스킬. JS eval 셀이 환경 변수 `OMO_BUNSHIN_TS_SDK_ROOT`의 폴더에서 이 파일을 불러와 다른 기기를 다룸 | `omo-188:packages/omo-senpi/src/extension/sdk-root-provisioning.ts:7-21`, `omo-188:packages/omo-senpi/skills/omo-relay/SKILL.md` 머리말 |
| 지금 엔진에도 있는가 | 있음. 순정 5.1.79 설치본에 같은 경로로 222,401바이트, 순정 5.1.164에 204,110바이트. 두 파일 모두 안에 라이선스 글이 주석으로 들어 있음. 즉 지금도 사용자 컴퓨터는 이 파일을 npm의 공식 꾸러미에서 받음 | 임시 폴더의 순정 설치본 두 개(크기와 `grep`) |
| 5.1.79에서 이 기능을 안내하는가 | 안내하지 않음. 5.1.79의 스킬 목록에 `omo-relay`가 없고 5.1.164의 목록에는 있음 | 두 설치본의 `plugin/skills` 목록 |
| 파일이 없으면 엔진이 뜨는가 | 뜹니다(코드로 확인, 실제로 빼고 띄워 보지는 않음). 엔진은 시작할 때 이 폴더가 있으면 환경 변수를 넣고, 없으면 아무것도 하지 않고 넘어감. 실행기(`packages/omo-native/bin`)에는 이 파일을 확인하는 코드가 없음 | `sdk-root-provisioning.ts`의 `if (!existsSync(baseDir)) return`, `omo-188:packages/omo-senpi/src/extension/compose.ts:104-113`, 실행기 폴더 검색 0건 |
| 파일이 없으면 무엇이 안 되는가 | (1) `omo-relay` 스킬로 다른 기기를 다루는 일. (2) upstream의 플러그인 설치 검사("Packed omo-senpi plugin is missing required runtime artifacts")와 발행 검사. 두 검사는 게이트웨이의 설치 경로가 부르지 않음 | `omo-188:packages/omo-senpi/src/install/plugin-artifacts.ts:81`, `:136-138`(부르는 곳은 `install-senpi.ts`), `omo-188:script/verify-omo-ai-payload.mjs` |
| 지그미니가 이 기능을 쓰는가 | 게이트웨이 코드는 쓰지 않음. `src`와 `host`에 이 SDK, relay, 다른 기기를 다루는 도구의 참조가 없고, 등록 에이전트의 도구 목록에도 없음. 다만 main이나 작업 세션이 eval 셀에서 이 스킬을 직접 쓰는 것을 막는 코드도 없음 | `grep`(`src`, `host`) 0건, `src/agent/tool-catalog.ts` |
| 5.1.164의 파일을 5.1.188에 그대로 쓸 수 있는가 | 같은 파일이 아님. 두 태그 사이에 이 라이브러리의 컴파일된 파일 9개가 바뀜(+35/-570줄) | `git diff --stat v5.1.164 v5.1.188 -- packages/omo-senpi/vendor/bunshin-ts packages/omo-senpi/vendor/bunshin-ts-relay` |
| 우리가 묶으면 이 파일이 바뀌는가 | 묶기가 vendor의 컴파일된 라이브러리를 다시 묶어 이 파일을 만듦. 5.1.188을 Bun 1.5.0으로 묶은 파일은 upstream이 저장소에 커밋한 파일과 바이트가 같음. 5.1.164를 Bun 1.5.0으로 묶은 파일은 npm 판과 다름(204,030바이트 대 204,110바이트) | 2.2절의 묶기 확인 |
| 원문이 허용하는 배포 | "the compiled bunshin-ts and bunshin-ts-relay client libraries built from this software may be distributed with this agreement attached, as built or bundled into the build output of the omo-ai and omo-senpi packages, inside those packages and their source repositories; this permission covers only those copies and grants no other right." | `omo-188:packages/omo-senpi/vendor/bunshin-ts/LICENSE` 3항 |
| 원문이 금지하는 것 | "copy, publish, distribute, sublicense, sell, or otherwise redistribute the software or any artifact built from it separately from an official OmO installer or get.omo.dev", "modify, merge, adapt, translate, or create derivative works of the software" | 같은 파일의 End-User License 1항, 2항 |

공식 경로에서 사용자가 직접 받는 길(사실만):

- **npm의 공식 `omo-ai` 꾸러미.** 지금 게이트웨이가 하는 방식입니다. 사용자 컴퓨터가 꾸러미를 받고, 그 안에 이 파일이 들어 있습니다. 우리가 나눠 주는 묶음에는 우리가 고친 파일만 넣고, 이 파일은 공식 꾸러미의 것을 그대로 두는 설치 방식이 기술로는 가능합니다(추정, 만들어 보지 않음).
- **그 길이 지금 되는 버전.** npm에 있는 5.1.164까지입니다. 5.1.188은 npm에 없어서 이 길로 받을 수 없습니다.
- **npm이 복구되면.** upstream이 5.1.188 뒤의 `omo-ai`를 다시 npm에 올리면, 그 버전부터는 위의 길이 다시 열립니다. upstream은 복구 목표를 12-27로 적었고, 될지와 언제 될지는 모릅니다. 복구 뒤에 5.1.188 자체가 올라올지도 모릅니다(이슈에는 "완성되지 않은 5.1.165는 승격하지 않는다"만 있음).
- **다른 공식 위치.** upstream의 공개 소스 저장소(태그 v5.1.188의 `packages/omo-senpi/vendor/bunshin-ts`)와 공식 설치기의 단일 실행 파일 안에 있습니다. 사용자 컴퓨터가 소스 저장소에서 직접 받게 하는 것은 2.4절의 (나)와 같은 부담이 있습니다.

## 3. 운영자가 정할 것 (후보)

각 항목은 서로 따로 정하는 결정입니다. 둘로 나눴습니다.

**운영자 결정(2026-12-23, main의 명령 23으로 전달받음):** 아래 "가"의 두 가지가 정해졌습니다. 엔진을 5.1.188로 올립니다. 묶은 엔진은 우리가 만들어 나눠 줍니다(2.4절의 (가)). 독점 파일의 처리, 산출물을 둘 장소, "나"의 여덟 가지가 어떻게 정해졌는지는 이 작업이 전달받지 못했습니다. 이 절의 나머지 글은 결정 전에 쓴 기록입니다.

**가. 운영자만 정할 수 있는 것 (2가지)**

| # | 정할 것 | 왜 운영자만 정할 수 있는가 | 상세 |
|---|---|---|---|
| 1 | 묶은 엔진을 누가 묶어 어디서 나눠 주는가. omo-ai 안의 독점 파일을 어떻게 할지도 여기에 들어감 | 고친 엔진을 지그미니가 직접 배포하게 되는지가 갈림. 라이선스 조건(무료, 비상업)에 맞는지와 upstream 소유자에게 허락을 물을지는 운영자의 판단 | 3.2, 3.3, 2.4~2.6절 |
| 2 | 지금 5.1.188로 준비를 시작할지, npm 복구(upstream 목표 12-27)를 보고 정할지 | 일정과 방향의 결정. npm이 복구되면 1번의 선택지가 늘어남(공식 꾸러미를 사용자 컴퓨터가 직접 받는 길) | 3.1절 |

**나. 안전한 기본값으로 main이 정해도 되는 것 (8가지)**

기본값은 모두 "지금 동작이 그대로 유지되는 쪽"입니다.

| # | 정할 것 | 추천 기본값 | 까닭 | 상세 |
|---|---|---|---|---|
| 3 | GPT 한도 때 Claude로 넘어가는 새 기본 동작 | 끔. 게이트웨이가 세션을 열 때 대체 순서를 지금과 같게 정해 줌 | 지금은 GPT 한도에서 그 턴이 끝남. 말하지 않은 공급자의 사용량이 쓰이지 않게 함 | 3.4절 |
| 4 | 30일 넘은 증거 폴더의 자동 삭제 | 끔(0). 우리가 묶는 엔진의 기본값을 0으로 둠 | 지금은 지우지 않음. 커밋하지 않은 증거는 되살릴 수 없음. 사용자 설정 파일을 고치지 않아도 됨 | 3.5절 |
| 5 | 질문이 열린 동안 보낸 글이 그 질문의 답이 되는 동작 | 막음. 게이트웨이가 보낸 입력은 답으로 삼지 않음 | 지금은 답이 확인함 카드로만 들어감. main의 지시가 작업의 필수 질문 답이 되는 일을 막음 | 3.6절 |
| 6 | 하위 작업 모델 표의 Sonnet | Sonnet 5.6 부분만 남겨 옮김 | 지금과 같은 모델이 쓰임 | 3.7절 |
| 7 | 하위 작업 종류 이름 변경의 안내 | 엔진을 올리는 배포와 같은 때에 규칙 문서와 시험을 맞춤 | 옛 이름은 새 이름으로 읽혀서 그 전에는 바꿀 것이 없음 | 3.8절 |
| 8 | 되돌림 방법 | 백업 복원. 새 엔진을 처음 띄우기 전에 저장소를 복사해 둠(약 1.7 MB) | 지금처럼 되돌릴 수 있음. "옛 엔진을 먼저 고침"은 배포가 한 번 더 필요해서 그때 따로 허가를 받음 | 3.9절 |
| 9 | 프로젝트 신뢰 | 아무것도 넣지 않음(2026-12-23 고침) | 두 엔진의 판정이 같아 지금처럼 프로젝트의 훅과 MCP가 동작함 | 3.10절 |
| 10 | Anthropic 기본 모델이 Opus 5.6으로 바뀌는 것 | 받음(바꿀 것 없음). 게이트웨이가 저장한 모델이 있으면 그 모델을 씀 | 우리 패치가 이미 Opus 5.6을 넣어 두었음. 저장한 모델이 없는 새 세션만 달라짐(추정) | `changelog-review.md` 5.2절 |

아래 3.1~3.10은 항목별 상세입니다(지금 동작, 바뀌는 동작, 선택지와 결과).

### 3.1 대상 버전을 5.1.188로 고정할지, npm 복구를 기다릴지

- 지금: 5.1.79. main이 대상을 5.1.188로 정했습니다(명령 2).
- 알아 둘 것: upstream은 npm 복구 목표를 12-27로 적었습니다. 복구되면 5.1.188 뒤의 omo-ai가 다시 npm에 올라옵니다.
- 선택지와 결과:
  - 5.1.188로 지금 준비: omo-ai도 직접 묶어야 하고, 3.2와 3.3을 정해야 합니다.
  - 5.1.164로: omo-ai는 npm에서 받을 수 있습니다. Opus 5.6 관련 패치 3개를 그대로 옮겨야 하고 12-20 뒤의 수정을 받지 못합니다. senpi 소스에 다시 쓰는 일의 대부분(162개 파일)은 같습니다.
  - npm 복구 뒤의 최신으로: omo-ai를 npm에서 받는 길이 다시 열립니다. 복구가 될지, 언제 될지는 모릅니다.

### 3.2 묶은 엔진을 나눠 주는 방법

- 지금: 설치하는 컴퓨터가 npm에서 순정 엔진을 받고 그 자리에서 패치합니다.
- 바뀌는 것: 패치할 파일이 없어져서, 묶은 엔진을 어디선가 받아야 합니다.
- 선택지와 결과: 2.4절의 (가)와 (나), 그리고 (가)의 장소 세 곳. (가)는 일반 사용자와 윈도우에서 되고 npm의 omo-ai 상태와 무관합니다. 대신 수정본을 우리가 배포합니다. (나)는 수정본을 배포하지 않지만 일반 사용자에게 어렵습니다.
- 섞는 길도 있습니다(추정): senpi는 (가), OMO 내용물만 (나). 독점 파일 문제를 피하지만 사용자 컴퓨터에 git, Node, Bun 1.5.0이 필요합니다.

### 3.3 omo-ai 안의 독점 파일을 어떻게 할지 (3.2에서 (가)를 고를 때)

- 선택지와 결과:
  - 저작권자(upstream 소유자)에게 허락을 받음: 가장 분명합니다. 답을 기다려야 합니다.
  - 이 파일을 뺀 꾸러미를 배포: 허락이 필요 없습니다. 이 파일을 쓰는 기능(기기 서비스 SDK)이 안 됩니다. 게이트웨이가 그 기능을 쓰는지는 확인하지 않았습니다.
  - OMO 내용물만 사용자 컴퓨터에서 묶음: 3.2의 섞는 길입니다.
  - 그대로 넣어 배포: 허용 문장의 해석에 기댑니다. 권하지 않습니다(추정).

### 3.4 GPT 한도가 차면 Claude로 넘어가는 기본 동작

- 지금(5.1.79): GPT 모델용 대체 순서가 없습니다. 한도가 차면 그 턴이 끝납니다.
- 바뀌는 동작: `gpt-6.3-astra`는 `gpt-6.2-astra` 다음에 Claude Opus 5.6, 5.5로 넘어갑니다. `gpt-6.2-astra`는 바로 Claude로 넘어갑니다(`senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:89-90`, 확인됨).
- 선택지와 결과:
  - 그대로 받음: GPT 세션이 한도에 걸려도 일이 이어집니다. 대신 말하지 않은 공급자(Claude 구독)의 사용량이 쓰입니다.
  - 게이트웨이가 세션을 열 때 대체 순서를 직접 정함: 엔진에 그 자리가 있습니다(`open_session`의 `retryFallback`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-host-command-types.ts:143`, 확인됨). 세션이 정한 순서가 있으면 기본 순서와 합치지 않습니다. 게이트웨이 코드 변경이 필요합니다.
  - 끔: 지금과 같은 동작입니다.
- 같이 볼 것: Claude 쪽 기본 순서도 바뀝니다. Fable 5.2 → Opus 5.6 → Opus 5.5 → Opus 5이고, Opus 5.6 → Fable 5.2(medium) → Kimi K3.1 Pro입니다. 요약이 실패하면 대체 모델로 요약합니다(#9320).

### 3.5 30일 넘은 증거 폴더의 자동 삭제

- 지금: 엔진이 `.omo/evidence`를 지우지 않습니다.
- 바뀌는 동작: 세션을 시작할 때마다, 그 프로젝트의 `.omo/evidence/` 안에서 가장 새 파일이 30일 넘은 폴더를 지웁니다(`omo-188:packages/omo-senpi/src/components/evidence-retention/index.ts:24-47`, 확인됨). 설정 `evidence.retention_days`로 기간을 바꾸고 0이면 끕니다. 설정을 읽지 못하면 지우지 않습니다.
- 영향: 커밋한 증거는 git에 남습니다. 커밋하지 않은 이 맥 전용 증거는 되살릴 수 없습니다. 게이트웨이가 일하는 모든 프로젝트에 적용됩니다.
- 선택지와 결과:
  - 0으로 끔: 지금과 같습니다. 어디에 넣을지 정해야 합니다(운영자의 `~/.omo/omo.jsonc` 또는 프로젝트의 `.omo` 설정). 설치마다 자동으로 넣으려면 게이트웨이 설치 코드가 사용자 설정을 고치게 됩니다.
  - 기간을 늘림(예: 180일): 오래된 증거가 정리됩니다.
  - 그대로(30일): 디스크는 줄지만 커밋하지 않은 증거가 사라집니다.

### 3.6 질문이 열린 동안 보낸 글이 그 질문의 답이 되는 동작

- 지금: 작업이 필수 질문을 열면, 그 세션에 들어온 다른 입력은 따로 처리되고 질문은 열린 채 남습니다.
- 바뀌는 동작: 막는 질문이 열려 있으면, `/`나 `!`로 시작하지 않는 입력이 그 질문의 답으로 들어갑니다. RPC로 보낸 입력도 해당합니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/extension.ts:77-84`, 확인됨).
- 영향(추정): main이 작업에 보낸 지시나 운영자의 채팅이, 그 작업이 열어 둔 필수 질문의 답이 될 수 있습니다. 확인함 카드로 답한다는 게이트웨이 규칙과 어긋납니다.
- 선택지와 결과:
  - 그대로 받음: 채팅으로도 질문에 답할 수 있습니다. 의도하지 않은 글이 답이 될 수 있습니다.
  - 게이트웨이가 막음: 필수 질문이 열린 세션에는 입력을 보내지 않고 기다리게 합니다. 게이트웨이 코드 변경과 계약 시험이 필요합니다.
  - 엔진 수정으로 막음: 게이트웨이가 보낸 입력은 답으로 삼지 않게 합니다. 패치가 하나 늘어납니다.

### 3.7 하위 작업 모델 표의 Sonnet

- 지금: 우리 패치(category-models)가 하위 작업 종류 `unspecified-low`의 맨 앞에 Sonnet 5.6을 두고 5.5를 다음 후보로 둡니다(`host/omo-check/patches/README.md`의 revision 23 절).
- 바뀌는 동작: upstream 표는 Opus는 5.6을 먼저 쓰지만 Sonnet은 5.5입니다(`omo-188:packages/model-core/src/latest-models.ts:13-14`, 확인됨). 공급자 목록에 5.6이 있으면 5.6을 고르는데, 그때 5.5가 다음 후보로 남지 않습니다(하위 작업 확인).
- 선택지와 결과: Sonnet 5.6 부분만 남겨 옮김(지금과 같은 모델) / upstream 표를 그대로 씀(패치가 통째로 빠짐, 모델 선택이 upstream 판단을 따름).

### 3.8 하위 작업 종류 이름 변경 (알림, 고를 것은 안내 문구)

- 바뀌는 동작: `artistry`, `git`, `writing`, `ultrabrain`이 없어지고 `deep-low`, `deep-high`가 `deep`이 됩니다. librarian은 explore에 합쳐집니다. 옛 이름으로 부르면 새 이름으로 읽습니다. 엔진이 `~/.omo/omo.jsonc`의 종류 이름을 고쳐 쓰고 백업 사본을 남깁니다(하위 작업 확인).
- 할 일: 작업 지시문과 규칙의 종류 안내, 계약 시험 두 곳을 맞춥니다. 운영자가 정할 것은 새 종류 이름을 규칙 문서에 언제 반영할지입니다.

### 3.9 되돌림 방법 (5절)

- 선택지와 결과:
  - 백업 복원: 새 엔진을 처음 띄우기 전에 저장소 파일을 복사해 둡니다. 되돌릴 때 OMO를 모두 멈추고 복원합니다. 백업 뒤의 thread 배달 기록은 사라집니다.
  - 옛 엔진을 먼저 고침: 5.1.79의 새 개정판이 새 저장소를 읽을 수 있게 한 뒤에 새 엔진을 냅니다. 겹침과 되돌림이 함께 풀립니다. 배포가 한 번 더 필요합니다(추정, 하위 작업 권장).
  - 되돌림 없이 앞으로만: 가장 단순합니다. 새 엔진에 문제가 있으면 고쳐서 다시 내야 합니다.

### 3.10 프로젝트 신뢰 (12-19 문서에서 이어짐)

- **2026-12-23 고침:** 아래 두 줄은 옛 엔진에 신뢰 판정이 없다는 틀린 전제로 썼습니다. 옛 엔진에도 같은 판정이 있습니다(`core/project-trust.ts`의 `presetTrustsProject`). 게이트웨이는 메인과 작업을 권한 `full-access`로 열고(`src/hub.ts`, `src/work.ts`), 두 엔진 모두 그런 세션의 폴더를 신뢰합니다. "신뢰하지 않음"으로 저장한 폴더만 뺍니다. 그래서 운영자의 답("지금처럼")은 아무것도 넣지 않아야 지켜집니다.
- (고치기 전 글) 바뀌는 동작: 신뢰 결정이 없는 세션은 프로젝트의 훅과 MCP를 쓰지 않습니다. 게이트웨이는 신뢰를 정하는 명령을 부르지 않습니다.
- 선택지와 결과: 게이트웨이가 작업 폴더를 신뢰로 표시(지금처럼 프로젝트 훅과 MCP가 동작) / 그대로(다른 프로젝트에서 일하는 작업이 그 프로젝트의 훅과 MCP를 잃을 수 있음, 추정).

## 4. 지금 버전의 사용자에게도 있는 위험 (버그·개선 후보)

번호는 붙이지 않았습니다. main에 후보로 보고했고, 패치 예정 노트에는 따로 시작한 기록 작업이 적습니다(main 명령 8). 이 작업은 노트를 고치지 않았습니다.

| # | 종류 | 내용 | 영향 | 근거 | 막는 방법 |
|---|---|---|---|---|---|
| 1 | 개선 후보 | npm이 `omo-ai@5.1.79`를 내리면 새 설치가 멈춥니다. 엔진을 받는 곳이 npm 하나이고 대체 주소가 없습니다 | 새 설치는 "엔진 설치 실패"로 끝납니다. 순정 폴더(`omo/5.1.79`)가 있는 컴퓨터의 업데이트는 영향이 없습니다. 순정 폴더가 없으면 엔진이 바뀌는 업데이트가 실패하고 되돌아갑니다. 지금은 npm이 5.1.79를 내려 줍니다(확인됨: 오늘 설치) | 확인됨: `src/engine/install.ts:153-174`, `:441-443`. 실패 때의 `bun add` 종료 코드는 추정 | 묶은 엔진을 우리가 직접 나눠 주기(2.4의 (가)). 그 전에는 받을 주소를 둘 이상 두기 |
| 2 | 버그 후보 | 설정의 정리 기능이 순정 폴더를 정리 후보로 올립니다. 현재 엔진, 직전 엔진, 실행 중인 엔진만 남깁니다 | 운영자가 정리하면 1번의 "순정 폴더가 있는 경우"가 "없는 경우"로 바뀝니다 | 확인됨: `src/housekeeping/collectors/omo-version.ts:14-28` | 고정 버전의 순정 폴더를 후보에서 뺌 |
| 3 | 버그 후보 | 엔진 설치 명령이 실패한 이유를 버립니다. 404, 시간 초과, 디스크 부족이 모두 `engine_command_failed:<코드>`가 됩니다 | 설치 실패의 원인을 알 수 없습니다 | 확인됨: `src/engine/install.ts:143-149` | 오류에 stderr 끝부분을 넣음 |
| 4 | 버그 후보 | 저장 형식 검사가 엔진의 지원 값을 읽지 못하면 검사 없이 시작합니다 | 지금 엔진(5.1.79)에서는 읽습니다. 묶음 형태의 엔진에서는 보호가 조용히 꺼집니다 | 확인됨: `src/engine/install.ts:396-405`, `src/engine/schema-guard.ts`의 "검사 없이 시작" 분기, 5.1.164에서 실패 재현 | 고정 엔진은 읽지 못하면 거부 |
| 5 | 버그 후보 | `check-omo --accept`가 `compat.json`을 다시 쓸 때 `threadSchema`와 `capabilities`를 지웁니다 | 그 파일을 그대로 커밋하면 기능 확인 목록이 비고 받기 전 저장 형식 검사가 꺼집니다 | 확인됨: `host/omo-check/check.ts:236-241` | 기존 값을 보존 |
| 6 | 개선 후보 | 인증 모듈이 없으면 이유 없이 인증 없는 연결로 넘어갑니다 | 엔진이 연결을 거절하면 다른 오류로 보입니다(추정) | 확인됨: `src/engine/rpc-socket.ts:16`, `:27` | 고정 엔진에서는 실패로 |
| 7 | 개선 후보 | 엔진 내려받기 전체에 120초 제한이 있습니다. 순정 설치 크기는 약 630 MB입니다 | 느린 회선에서 실패할 수 있습니다(실패 사례는 확인하지 않음) | 확인됨: `src/engine/install.ts:144`, 설치 크기는 오늘 측정 | 단계별 제한 |
| 8 | 이미 열린 버그 637 | check-omo가 격리 기반 엔진을 만들지 않아 단위 시험 119건이 늘 실패합니다 | 엔진 사전 검증의 판정이 늘 실패가 됩니다 | `docs/patch-notes-next.md`의 637번 항목: 미착수, 미배정(확인됨, origin/dev `925037c84`) | 6.3절 |

상세: `review/method-gateway.md` 2절과 5절.

## 5. 저장 형식 14 → 22 (큰 위험)

상세와 인용 줄: `review/schema-risk.md`. 아래에서 "확인됨"은 이 작업이 그 줄을 직접 연 것입니다. 실제로 엔진을 띄워 본 결과는 없습니다.

### 5.1 새 엔진이 옛 기록을 여는가

- **세션 파일(대화 기록)은 그대로 엽니다(확인됨).** 형식 번호가 양쪽 모두 3입니다(`senpi-old:packages/coding-agent/src/core/session-manager.ts:220`, `senpi-188:...:246`). 형식 3인 파일은 열 때 다시 쓰지 않습니다(하위 작업 확인).
- **공유 저장소는 처음 쓸 때 22로 올립니다(하위 작업 확인).** 엔진을 띄울 때가 아니라 첫 세션을 열 때입니다. 8단계 가운데 기존 행을 옮겨 쓰는 것은 v15 하나이고 값은 그대로입니다. v19는 영수증 표에 쓰기 제한 트리거를 답니다(`omo-188:packages/omo-senpi/src/components/thread/gateway/receipt-schema.ts:21-31`, 확인됨).
- 실패하면 그 단계만 되돌리고 앞 단계는 남습니다. 예를 들어 17에서 멈출 수 있습니다(하위 작업 확인).

### 5.2 바꾼 뒤 옛 엔진으로 되돌릴 수 있는가

- **저장소 백업 없이는 안 됩니다(확인됨).** 5.1.79는 저장소 번호가 자기 단계 수(14)보다 크면 바로 오류를 냅니다(`omo-old:packages/omo-senpi/src/components/thread/gateway/store-ops.ts:352-357`). 새 저장소의 "읽어도 되는 가장 옛 버전" 값(14)은 5.1.82부터 읽습니다. 5.1.79는 읽지 않습니다.
- 게이트웨이 브리지도 시작 전에 막습니다(`host/omo-bridge/bridge.ts:47-51`, 확인됨). 그러면 대화 자체를 할 수 없습니다.
- 세션 파일은 옛 엔진이 읽을 수 있습니다. 다만 새 엔진에서 압축한 대화는, 되돌린 뒤 첫 요청 원문이 모델에 보내는 내용에서 빠질 수 있습니다(하위 작업 확인).

### 5.3 업데이트 때 옛 엔진과 새 엔진이 겹치는 문제

- **겹칩니다(확인됨).** 게이트웨이는 새 세대를 띄워 확인한 뒤 바꾸고, 그다음 옛 세대의 세션을 넘깁니다. 겹침은 최대 1시간 또는 6시간입니다(`src/runtime/overlap-policy.ts:9-10`).
- **새 세대 확인이 저장소를 올릴 수 있습니다(확인됨, 코드).** 확인은 진짜 에이전트 폴더로 임시 세션을 엽니다(`src/update/handoff-system.ts:91-101`). 이 확인이 실패하면 게이트웨이는 "실행 중인 것은 그대로"로 되돌립니다(`src/update/handoff.ts:157-160`). 그런데 저장소는 이미 22일 수 있습니다. 그 뒤 브리지가 다시 시작하면 뜨지 않습니다.
- **그동안 5.1.79에서 생기는 일(하위 작업 확인).** 5.1.79는 저장소를 열 때만 번호를 봅니다. 이미 연 연결은 잠시 계속 씁니다. 60초 쉬면 닫히고, 다시 열 때 실패합니다. 모델 턴 자체는 이어지지만 thread 도구, 받은 배달, 새 세션 등록이 멈춥니다. 5.1.79가 쓰는 글자 키 영수증(`call:<호출 ID>`, `omo-old:packages/omo-senpi/src/components/thread/tools.ts:176`, 확인됨)은 v19 트리거에 걸립니다.
- **두 번째 업데이트부터의 문제(확인됨).** 새 엔진은 요청 기록이 없는 SIGUSR1을 무시하고 계속 일합니다(`senpi-188:packages/coding-agent/src/modes/rpc/host-drain-channels.ts:75-84`). 브리지는 SIGUSR1만 보냅니다(`host/omo-bridge/bridge.ts:486`). 5.1.79에서 나가는 첫 업데이트는 됩니다(옛 엔진은 SIGUSR1로 세션을 넘김). 그다음 업데이트부터는 마감까지 기다렸다가 강제로 끝납니다. revision 24의 인계 패치도 나머지 세션에 SIGUSR1을 씁니다. 옮길 때 함께 고쳐야 합니다.
- 윈도우에서는 엔진이 세대 인계 자체를 거절합니다(`upgrade_unsupported`, `senpi-188:packages/coding-agent/src/modes/rpc/host-handoff.ts:34-35`, 확인됨).
- **같은 맥의 다른 OMO.** 저장소가 22가 되면 5.1.81 이하의 OMO는 다시 열 때 거부됩니다. 반대로 운영자가 쓰는 전역 OMO가 먼저 22로 올리면 게이트웨이의 5.1.79가 멈춥니다(버그 73과 같은 종류, 하위 작업 확인).

### 5.4 백업이 필요한 것과 크기

파일을 열지 않고 `stat`, `du`로만 쟀습니다(2026-12-23 20:17 KST, 이 맥).

| 경로 | 크기 | 까닭 |
|---|---|---|
| `~/.omo/agent/gateway/gateway.sqlite`와 `-wal`, `-shm` | 1.65 MB + 32 KB | **필수.** 첫 세션에서 22로 올라가고 5.1.79가 거부함. 세 파일을 한 묶음으로 |
| `~/.omo/agent/gateway/inbox/` | 내용 0(폴더 항목만) | 저장소의 배달 행과 짝인 표시 파일 |
| `~/.omo/agent/auth.json` | 1.3 KB | 새 엔진이 계정 연결을 고칠 때 다시 씀. 자동 복원은 하지 않음(갱신된 토큰을 옛 값으로 덮을 수 있음) |
| `~/.omo/omo.jsonc` | 398 바이트 | 하위 작업 종류 이름을 고쳐 씀 |
| `~/.omo/agent/settings.json` | 429 바이트 | 조건이 맞을 때만 고침 |
| 세션 파일(이 맥은 `~/.zigmini-gateway/omo-agent/sessions`) | 3.8 GiB | 되돌림에는 필요 없음. 옛 엔진이 읽을 수 있고, 복원하면 새 대화가 사라짐 |

- 되돌림에 꼭 필요한 백업은 약 1.7 MB입니다. 디스크 여유는 96 GiB입니다.
- 지금 업데이트는 게이트웨이 자신의 DB만 백업합니다(`src/update/request.ts:187-190`, 확인됨). 위 파일은 하나도 백업하지 않습니다.
- 5.1.79가 도는 동안 다른 SQLite 프로그램으로 저장소를 열면 안 됩니다. 닫을 때 살아 있는 엔진의 `-wal`, `-shm`을 지울 수 있습니다(upstream이 5.1.84에서 고친 결함, 하위 작업 확인). 백업과 복원은 이 폴더를 쓰는 OMO를 모두 멈추고 합니다.

### 5.5 게이트웨이의 저장 형식 검사에서 고칠 것

1. 지원 값을 묶음 파일에서 정규식으로 읽지 않습니다. 묶을 때 매니페스트에 적습니다.
2. 고정 엔진의 값을 읽지 못하면 설치와 시작을 거부합니다.
3. 저장소의 "읽어도 되는 가장 옛 버전" 값을 함께 읽습니다. 지금 비교는 새 엔진끼리도 불필요하게 막습니다.
4. 새 세대를 시작하기 전에 저장소 사본을 만듭니다. 실패 처리에 "저장소가 이미 올랐는가" 확인을 넣습니다.
5. `src/engine/compat.json`의 `threadSchema`를 22로 바꿉니다.

## 6. 옮기는 계획

### 6.1 단계

| 단계 | 하는 일 | 끝난 것으로 보는 기준 | 앞 단계 |
|---|---|---|---|
| 0 | 선행 수정(6.3절): 버그 637, 4절의 2~5번 | 게이트웨이 전체 시험 통과. `check-omo.sh 5.1.79`의 단위 시험이 격리 기반 엔진 때문에 실패하지 않음 | 없음 |
| 1 | 묶기 기반: 수정 없는 태그를 묶는 스크립트, npm 판과의 비교, 산출물 매니페스트 형식 | 수정 없는 senpi와 OMO를 묶은 결과가 npm 판과 같거나, 다른 점이 설명됨. 묶은 엔진이 게이트웨이의 시험 실행(smoke)을 통과 | 운영자 결정 3.1, 3.2 |
| 2 | 설치기 교체: `install.ts`, `check.ts`, 매니페스트, 저장 형식 검사, 인증 경로, 자식 이름 | 수정 없는 묶음 엔진으로 격리 홈 새 설치와 업데이트가 됨 | 1 |
| 3 | 패치 이식: 소스에 다시 쓰기(6.2절의 묶음) | 묶음마다 그 패치의 단위 시험과 계약 시험 통과 | 1 |
| 4 | 게이트웨이 코드: 확장의 비동기 읽기 15곳, 질문 중 입력(3.6), thread 오류 이름, 종류 이름, `session_id_in_use` | 계약 시험 통과 | 3과 함께 |
| 5 | 시험 전환: 매니페스트·패치 이름이 든 시험 61개, 뮤테이션 18개를 소스 기준으로 | `test:all`과 뮤테이션(새 시드) 통과. 흡수 후보는 패치 없이 그 시험이 통과할 때만 뺌 | 3, 4 |
| 6 | 저장 형식과 인계: 5.5의 다섯 가지, 백업, 두 번째 업데이트의 인계 명령 | 5.3과 5.4의 경우를 격리 홈 시험으로 통과(6.4절) | 2, 3(패치 50) |
| 7 | 통합 확인과 배포 준비: 발행 전 새 설치 검사, 업데이트 검사, 문서, 라이선스 고지 | 운영자 허가 단계로 넘김 | 전부 |

### 6.2 병렬로 나눌 수 있는 묶음

오늘 대조에 쓴 묶음이 그대로 이식 묶음이 됩니다. 같은 파일을 고치는 묶음은 순서대로 해야 합니다.

| 묶음 | 패치 | 병렬 여부 |
|---|---|---|
| A 압축 | 2 → 5 → 11 → 12 → 7, 6 | 안에서 순서대로. `agent-session.ts`를 쓰는 다른 묶음과는 차례를 정해야 함 |
| B RPC와 세션 | 1, 13, 14, 17, 21, 22, 10 | `agent-session.ts`, `session-router-*`를 A, E와 나눠 씀. 순서대로 |
| C 공급자와 모델 | 3, 18, 42, 46, 40 | `agent-session.ts` 일부(18, 42)만 A 뒤. 나머지는 병렬 가능 |
| D 등록 에이전트 격리 | 9 → 24 → 25 → 26 → 27 → 28 → 31 → 36 → 29, 32, 33, 34, 35, 37, 38, 39, 30 | 안에서 순서대로. `dispatch.ts`를 12개 패치가 씀 |
| E 업데이트 인계(revision 24) | 50, 51, 52 | 맨 뒤. 14, 21, 22와 같은 영역이라 B 다음 |
| F omo-ai 소스 | 8, 15, 19(omo), 23, 30, 35, 36(omo), 47의 Sonnet 부분 | senpi 묶음과 저장소가 달라 병렬 가능 |
| G 흡수 확인 | 4, 41, 43, 44, 45, 48, 49 | 패치 없이 그 시험을 돌려 확인. 병렬 가능 |
| H 작은 그대로 옮김 | 16, 20, 19(senpi) | 병렬 가능 |

- 동시에 돌릴 수 있는 것: F, G, H와 C의 대부분, 그리고 A·B·D 가운데 하나. 실제 병렬 폭은 3~4입니다(추정). `agent-session.ts`가 병목입니다.
- 게이트웨이 쪽 2, 4, 6단계는 엔진 묶음과 병렬로 갈 수 있습니다.

### 6.3 먼저 고칠 것

1. **버그 637(check-omo가 격리 기반 엔진을 만들지 않아 단위 시험 119건이 늘 실패).** 아직 열려 있습니다(origin/dev `925037c84`의 `docs/patch-notes-next.md`: 미착수, 미배정, 확인됨). 엔진 후보의 판정 도구가 늘 실패를 내면 이식 결과를 믿을 수 없습니다. 고칠 방향은 그 항목에 두 가지가 적혀 있습니다.
2. **저장 형식 검사가 조용히 꺼지는 문제(4절 4번).** 새 엔진을 시험 설치하기 전에 고쳐야 공유 저장소를 지킵니다.
3. **`check-omo --accept`의 고정 정보 삭제(4절 5번).**
4. **정리 후보에서 순정 폴더 빼기와 설치 오류에 이유 넣기(4절 2, 3번).** 작고, npm 상태와 관계없이 도움이 됩니다.
5. **운영자 결정 3.1, 3.2, 3.3.** 1단계의 산출물 모양이 여기에 달려 있습니다.

### 6.4 시험 범위

| 범주 | 대상 | 통과 기준 |
|---|---|---|
| 패치별 단위 시험과 가드 | 이식한 패치마다 기존 `test/unit/engine-5179-*`, `agent-isolation-*`에 해당하는 시험을 소스 기준으로 | 통과. 이식 전 코드에서는 실패하는 시험이어야 함 |
| 계약 시험(엔진을 띄움) | `test/contract` 전체. 특히 질문·권한 카드, 압축, 계정, 재시작과 인계, 등록 에이전트 | 통과. 12-19 문서와 `changelog-review.md` 4절의 계약 변화마다 사례 하나 이상 |
| 새 계약 사례 | 질문이 열린 동안의 입력(3.6), `session_id_in_use`, 멈춘 처리기 건너뛰기와 도구 제한, 종류 이름, librarian | 정한 동작대로 |
| 저장 형식 | 지원 값 22 읽기, 읽지 못하면 거부, 5.1.79로 만든 세션 사본을 새 엔진으로 열기(압축한 대화 포함), 14 저장소를 22로 올리고 행 대조, 중간 단계에서 끊고 다시 열기 | `review/schema-risk.md` 7절의 8가지 |
| 되돌림 | 백업 → 새 엔진 한 번 → 전체 정지 → 복원 → 5.1.79에서 새 대화, 이어진 대화, thread 도구 | 통과. 복원 없이는 거부되는 것도 확인 |
| 두 세대 겹침 | 옛 엔진 세션을 연 채 올림. 60초 휴지 전과 후, 승격 전 확인 실패, 두 번째 업데이트의 인계 | 정한 동작대로 |
| 묶음 확인 | 묶은 엔진에 `omoBuild` 표식이 없음, 형제 꾸러미가 하나씩, 고지 파일이 들어 있음 | 통과 |
| 전체 | `bun run test:all`, `bun run test:mutation`(새 시드, 바뀐 줄을 보는 시험), `check-omo.sh <후보>`, 발행 전 새 설치와 업데이트 검사 | 통과 |
| 윈도우 | 윈도우 작업 브랜치와 합친 뒤 설치기 시험 | 그 작업의 기준 |

- 모든 시험은 격리 홈(`ZIGMINI_HOME`, `ZGW_HOME`을 임시 폴더로)과 무거운 명령 슬롯으로 돌립니다. 운영 엔진과 운영 홈은 쓰지 않습니다.
- 새 시험의 20% 이상은 뮤테이션 감시로 둡니다(전역 규칙).

### 6.5 위험과 되돌리는 방법

| 위험 | 가능성과 영향 | 줄이는 방법 |
|---|---|---|
| 옮긴 패치가 겉으로는 붙지만 뜻이 달라짐(충돌 240묶음) | 높음. 운영에서만 드러나는 결함 | 묶음마다 계약 시험. 흡수 후보는 시험으로만 인정 |
| `agent-session.ts` 병목으로 일정이 밀림 | 높음 | 이 파일을 쓰는 패치의 순서를 먼저 고정. 다른 묶음을 병렬로 |
| 저장 형식이 오른 뒤 되돌릴 수 없음 | 영향 큼 | 5.5의 다섯 가지와 백업. 3.9의 결정 |
| 두 번째 업데이트에서 세션이 넘어가지 않음 | 확실(코드로 확인됨) | 인계 명령을 새 엔진의 방식으로 이식(6단계) |
| 직접 묶은 엔진이 저장소 올리기를 거부 | 표식이 들어가면 확실. 2.2절에서 묶은 omo-ai 5.1.188에는 표식이 없음(확인됨) | 묶음 확인 시험 |
| 묶는 도구와 묶는 폴더에 따라 결과 바이트가 다름 | 확인됨(2.2절). omo-ai는 Bun 버전, senpi는 묶는 폴더의 경로에 따라 달라짐. 홈 폴더 아래에서 묶으면 홈 경로와 계정 이름이 엔진에 들어감 | upstream과 같은 Bun 버전(5.1.188은 1.5.0)으로, 고정된 중립 경로에서 묶음. 산출물에 개인정보 검사를 돌림 |
| 라이선스(독점 파일, 수정본 배포) | 영향 큼 | 3.2, 3.3의 결정을 먼저 |
| upstream이 계속 바뀜(하루 5~10 릴리스) | 확실 | 대상을 5.1.188로 고정. 다음 올리기는 소스 기준이라 git으로 다시 맞춤 |
| 운영 동작 변화를 모르고 받음 | 중간 | `changelog-review.md` 5절을 배포 노트에 옮김 |

되돌리는 방법:

- **이식 작업 중:** 모두 브랜치와 격리 홈에서 합니다. dev에는 묶음 전체가 통과한 뒤 한 번에 넣습니다. 그 전에는 지울 것이 브랜치뿐입니다.
- **배포 뒤, 새 엔진이 아직 저장소를 올리지 않았을 때:** 게이트웨이의 기존 업데이트 되돌림 그대로입니다(패키지, 엔진 링크, 동의를 되돌림).
- **배포 뒤, 저장소가 22로 오른 뒤:** OMO를 모두 멈추고 5.4의 백업을 복원한 다음 옛 엔진으로 돌아갑니다. 3.9에서 "옛 엔진을 먼저 고침"을 고르면 복원 없이 돌아갈 수 있습니다.
- 세션 파일은 되돌릴 때 복원하지 않습니다.

### 6.6 걸리는 시간: 아는 것과 모르는 것

이 절은 잰 기록이 있는 단계만 시간으로 적습니다. 기록이 없는 단계는 "모름"으로 두고, 무엇을 먼저 해 보면 알 수 있는지를 적습니다.

#### 쓴 기록 (확인됨: 저장소의 브랜치 기록과 커밋 시각, 에이전트가 실제로 일한 시간)

| 기록 | 값 | 여기서 쓰는 이름 |
|---|---|---|
| 5.1.51 → 5.1.79 이식(작업 383c012a, 패치 14개, 526블록)의 앞쪽 구간 | 브랜치 생성 11-21 03:06 → 이식 커밋 12:58. 9시간 52분. 블록당 1.13분 | 속도 ㄱ |
| 같은 이식의 뒤쪽 구간 | 이식 커밋 12:58 → dev 머지 18:34. 5시간 36분. 전체 시험 2회, 뮤테이션, dev 합치기 2회, 게이트웨이 재시작 대기가 들어 있음 | 통합 확인 1회 |
| 작은 엔진 개정(작업 9f98efb3, revision 23, 패치 3개와 그 시험·증거) | 브랜치 생성 12-22 18:49 → 마지막 증거 커밋 22:56. 4시간 7분. 패치당 82분 | 속도 ㄴ |
| 오늘: 패치 52개 대조(읽기만) | 하위 작업 11개, 19:56 → 20:12. 16분 | |
| 오늘: 무거운 명령 기록(이 맥, 11:00~20:33) | 10분 넘는 test 실행 12건이 11~88분. 어느 것이 전체 시험인지는 기록에 명령이 없어 모름 | |

- 속도 ㄱ은 설치된 JS에 3-way 병합을 하던 때의 값입니다. 자동으로 붙은 블록이 많았습니다. 이번에는 모든 블록을 TypeScript로 다시 써야 하므로 **하한**으로만 씁니다.
- 속도 ㄴ은 새 패치를 시험과 함께 쓰던 때의 값입니다. 이미 시험이 있는 패치를 다시 맞추는 일보다 큽니다. 충돌이 있는 패치의 **상한**에 씁니다.

#### (가) 잰 근거가 있는 단계

패치 52개를 두 무리로 나눴습니다(확인됨, `maps/patch-verdicts.json`과 `maps/filemap.json`으로 계산).

- **순서대로 해야 하는 길:** `core/agent-session.ts`나 `permission-system/dispatch.ts`를 고치는 패치 28개입니다. 795블록, 묶음 556개(그대로 314, 충돌과 새로 187, 흡수 후보 55)이고 충돌이 있는 패치가 27개입니다. 두 파일을 여러 패치가 차례로 고치므로 나란히 할 수 없습니다.
- **함께 할 수 있는 일:** 나머지 패치 24개입니다. 277블록, 묶음 202개(그대로 92, 충돌과 새로 71, 흡수 후보 39)이고 충돌이 있는 패치가 14개입니다.

| 단계 | 계산 | 에이전트 작업 시간 |
|---|---|---|
| 3 패치 이식, 순서대로 해야 하는 길 | 하한: 795블록 × 1.13분 = 14.9시간. 상한: 하한 + 충돌 패치 27개 × 82분(36.9시간) = 51.8시간 | 14.9~51.8시간 |
| 3 패치 이식, 함께 할 수 있는 일 | 하한: 277블록 × 1.13분 = 5.2시간. 상한: 하한 + 충돌 패치 14개 × 82분(19.1시간) = 24.3시간 | 5.2~24.3시간 |
| 7 통합 확인 | 5시간 36분 × 반복 횟수 | 1회에 5.6시간. 반복 횟수는 모름 |
| 합(일한 시간) | 14.9 + 5.2 + 5.6 ~ 51.8 + 24.3 + 5.6 | 25.7~81.7시간 |
| 합(순서대로 이어지는 길만) | 순서 길 + 통합 확인 1회. 함께 할 수 있는 일은 이 시간 안에 나란히 감 | 20.5~57.4시간 |

- 이 값은 3단계와 7단계만의 값입니다. 아래 (나)의 단계는 들어 있지 않습니다. 그래서 **전체가 며칠인지는 지금 말할 수 없습니다.**
- 폭이 넓은 까닭은 충돌 한 건을 다시 맞추는 실제 시간을 잰 적이 없기 때문입니다. (라)의 시험 이식으로 좁힙니다.

#### (나) 잰 근거가 없는 단계: 모름

| 단계 | 왜 모르는가 | 먼저 해 볼 것 | 그 확인에 걸리는 시간 |
|---|---|---|---|
| 0 선행 수정 5건(6.3절) | 이 종류의 게이트웨이 수정을 잰 기록을 이 검토에서 확보하지 못함 | 버그 637 하나를 먼저 고치면서 시간을 잼 | 모름. 고치면서 잼 |
| 1 묶기 기반 | 수정하지 않은 엔진을 묶는 시간은 쟀음(2.2절: senpi 76초, omo-ai 120초, 합 196초). 우리 수정을 넣어 묶는 스크립트, 산출물 매니페스트, senpi와 omo-ai를 로컬 꾸러미로 잇는 설치는 해 본 기록이 없음 | 2.2절의 두 꾸러미 묶음을 격리 홈에 설치해 `omo --version`과 게이트웨이의 엔진 시험 실행(`smokeEngine`)이 되는지 봄 | 모름. 만들면서 잼 |
| 2 설치기 교체 | 설치기를 바꾼 기록이 없음 | 수정하지 않은 묶음 엔진을 격리 홈에 넣고, 게이트웨이의 엔진 시험 실행(`smokeEngine`)이 통과하는 가장 작은 변경을 만들어 봄 | 모름. 만들면서 잼 |
| 4~5 게이트웨이 코드와 시험 전환 | 패치의 `+` 줄을 변이시키는 뮤테이션 시험을 소스 기준으로 바꾼 기록이 없음. 대상은 시험 61개 | 패치 고정 시험 1개와 뮤테이션 시험 1개를 소스 기준으로 바꿔 봄 | 모름. 파일당 시간을 재서 61개에 곱함 |
| 6 저장 형식과 인계 | 저장 형식 되돌림과 두 번째 업데이트의 인계를 시험한 기록이 없음. 있는 것은 7 → 10 전환 계약 시험 하나 | 격리 홈에서 순정 5.1.79로 저장소를 만들고, 순정 5.1.164로 열어 22로 올린 뒤, 5.1.79로 다시 엶. 두 버전 모두 npm에 있어 묶기 없이 됨 | 모름. 엔진을 띄우는 계약 시험 1건 크기 |
| 7의 반복 횟수 | 통합 확인에서 실패가 몇 번 나올지 모름 | 3단계의 묶음마다 계약 시험을 먼저 통과시키면 줄어듦 | 미리 알 수 없음 |

- 운영자 결정(3절의 두 가지)을 기다리는 시간, 무거운 시험 줄에서 기다리는 시간, upstream의 답을 기다리는 시간은 어느 쪽에도 넣지 않았습니다.

#### (다) 순서대로 해야 하는 길과 함께 할 수 있는 일

순서대로 이어지는 길:

1. 1단계 묶기 기반(모름).
2. 3단계의 순서 길: 압축(패치 2 → 5 → 11 → 7) → 세션과 입력(13, 17, 18, 10, 42, 46) → 등록 에이전트 격리(9 → 24 → 25 → 26 → 27 → 28 → 31 → 36 → 29, 32, 33, 34, 37, 38, 39) → 업데이트 인계(50, 51). 패치 48은 이 길의 파일을 고치지만 통째 흡수 후보라 확인만 합니다. 14.9~51.8시간.
3. 7단계 통합 확인. 1회에 5.6시간.

그 길과 나란히 할 수 있는 일:

- 0단계 선행 수정(엔진 묶음과 다른 파일).
- 2단계 설치기 교체(게이트웨이 코드).
- 3단계의 나머지 패치 24개: RPC(1, 40), 공급자(3, 6), 압축의 payload(12), 재시작과 질문(14, 21, 22), omo-ai 소스(8, 15, 19, 23, 30, 35, 47), 명령 유지(52), 작은 것(16, 20), 흡수 확인(4, 41, 43, 44, 45, 49). 5.2~24.3시간.
- 4~5단계 가운데 설치기 쪽 시험. 패치 쪽 시험은 그 패치를 옮긴 뒤.
- 6단계의 저장 형식 검사와 백업. 인계 부분은 패치 50을 옮긴 뒤.

#### (라) 폭을 좁히는 방법: 패치 6개를 먼저 옮겨 본다

- 고를 패치: compile-cache-env(1묶음), git-guard-env(3), thinking-scope(10), settle-order(1), restart-contract(7), account-hold-recheck(2). 모두 24묶음이고 그대로 옮김 17, 충돌 7입니다.
- 까닭: 세 종류가 다 들어 있습니다. 그대로만 있는 것(앞의 둘), 충돌이 작은 것(가운데 둘), 충돌이 큰 것(뒤의 둘)입니다. `agent-session.ts`를 고치는 패치가 셋이고, 모두 작아서 시험이 빨리 돕니다.
- 재는 값: 그대로 옮김 한 묶음의 시간(a)과 충돌 한 묶음의 시간(b). 그러면 전체는 406 × a + 258 × b로 다시 계산합니다. 흡수 후보 94묶음은 패치 없이 그 시험을 돌리는 시간으로 따로 잽니다.
- 이 시험 이식에 걸리는 시간: 23블록 × 1.13분 = 0.4시간(하한)에서 6개 × 82분 = 8.2시간(상한) 사이입니다. 1단계(묶기 기반)가 먼저 있어야 합니다.

#### 12-19 문서의 값과의 관계

- 12-19 문서는 패치 40개 기준으로 15~24 작업일로 봤습니다. 그 값도 잰 기록에서 계산한 것이 아닙니다.
- 이번 대조로 새로 안 것은 크기입니다. 758묶음 가운데 406묶음이 그대로 옮김이고 94묶음이 흡수 후보입니다. 시간으로 바꾸려면 (라)의 시험 이식이 필요합니다.
- 5.1.164를 고르면: senpi 소스 이식(162개 파일)은 같습니다. Opus 5.6 관련 흡수 후보가 이식 대상이 됩니다. omo-ai를 npm에서 받아도 omo-ai 파일의 수정은 다시 맞춰야 합니다. 얼마나 줄어드는지는 모릅니다.

## 7. 하지 않은 것

- 패치 이식, 게이트웨이 코드 수정, `compat.json` 변경, 엔진을 띄우는 시험.
- 묶은 엔진을 설치해 띄워 보기, 우리 패치를 넣은 묶기, senpi와 omo-ai를 로컬 꾸러미로 잇는 설치 시험. 묶기 확인(2.2절)은 수정하지 않은 소스를 꾸러미로 만드는 데까지 했습니다. 묶은 결과는 밖에 올리지 않았고 운영 엔진에 넣지 않았습니다.
- 운영 설정(`~/.omo`)의 내용 확인. 크기만 `stat`으로 쟀습니다.
- 버그·개선 번호 배정과 `docs/patch-notes-next.md` 수정. 4절은 main에 후보로 보고합니다.
- 운영 엔진, 운영 게이트웨이, 운영 DB, 운영 세션 파일은 건드리거나 열지 않았습니다.

## 증거

- `review/pm-*.md`(패치 대조 11개), `maps/patch-verdicts.json`(1절 표의 원본).
- `review/method-upstream.md`(묶는 방법, 라이선스 인용), `review/method-gateway.md`(게이트웨이 설치 코드), `review/schema-risk.md`(저장 형식).
- `maps/filemap.json`, `maps/per-patch.json`(측정), `dryrun/`(패치 적용 측정).
- `bundle-check/`(2.2절의 묶기 확인): `results.json`(세 번의 시간, 크기, 견준 결과), `driver.txt`와 `*.steps.txt`(실행 기록의 요점), `senpi-188-tarballs.json`(묶은 꾸러미 8개의 sha256), `senpi-188-vs-npm.txt`와 `omo-164-vs-npm.txt`(다른 파일 목록), `scripts/`(묶기와 비교 스크립트).
- 시간 근거: 브랜치 `feat/engine-5.1.79-383c012a`, `feat/category-models-9f98efb3`의 기록과 dev 머지 커밋 `1562eb52e`, `4c19d27c5`.
