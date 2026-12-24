# 엔진 5.1.188로 옮기기: 진행 표

작업: 「엔진을 5.1.188로 올리기」(0d5f1d7d). 계획은 [`port-plan.md`](port-plan.md)입니다. 이 표는 일이 멈춰도 이어 갈 수 있게 적습니다.
마지막 갱신: 2026-12-24 05:15 KST. 무거운 명령(검사, 시험, 묶기)은 명령 99와 100대로 멈춰 있습니다. 06:15가 지나고 704112bc의 전수 시험이 끝나면 하나씩 시작합니다.

상태 낱말: **끝남**은 시험까지 통과한 것입니다. **코드 씀**은 코드와 시험을 썼고 이 작업이 아직 시험을 돌리지 않은 것입니다. **하는 중**은 하위 작업이 쓰고 있는 것입니다. **남음**은 시작하지 않은 것입니다.

## 1. 운영자가 정한 동작 (2026-12-23)

| # | 동작 | 받음 또는 막음 | 만든 수정 | 확인한 시험 |
|---|---|---|---|---|
| 1 | GPT 한도가 차면 Claude로 넘어감. 메인과 작업에는 새로 생기는 길이고, 하위 작업의 quick과 unspecified-low는 옛 엔진에서도 넘어갔음(확인됨: omo v5.1.79 `category/fallback-chains.ts:132-138, 165-178`) | 받음 | 없음 | 고치지 않은 새 엔진 소스의 시험 14개(대체 순서와 로그인) 통과. 저장소에 남길 시험은 `upstream-fallback-login` 3개로 02:48에 씀. 돌리지 않음 |
| 2 | ChatGPT 요금제 한도가 차면 크레딧을 씀(senpi #9180) | 받음 | 없음 | 같은 파일을 고치는 우리 수정(`extra-usage-release`)의 시험 "ChatGPT credits still cover a full plan meter" **통과**. 요금 안내는 CHANGELOG에 있음 |
| 3 | 꼭 필요한 요약이 실패하면 다른 모델이 요약함(senpi #9320) | 받음 | 없음. 압축 수정을 옮길 때 막지 않게 함 | 로그인도 키도 없는 회사로 가지 않음: 1번과 같은 시험에서 통과. 저장소에 남길 시험은 `summary-fallback-login` 3개로 02:48에 씀. 돌리지 않음 |
| 4 | 다른 모델로 넘어갈 때 API 키도 로그인으로 봄. 옛 엔진도 같음(확인됨: `agent-session.ts` 옛 2102줄, 새 2426줄) | 받음 | 없음. CHANGELOG에는 "API 키를 쓰는 것은 전과 같고, GPT에서 Claude로 넘어가는 길이 새로 생겨 Claude API 키로 요금이 나올 수 있음"이라는 뜻으로 적음 | 1번과 같음 |
| 5 | 질문 카드가 열린 동안 온 글이 그 질문의 답이 됨(senpi #3774, #3786). 게이트웨이의 채팅, 다른 접속, 다른 대화의 글(명령 29) | 막음 | question-chat-input. 새 엔진에서 글을 답으로 받는 처리기를 통째로 뺌. 출처를 하나씩 빼는 방법과 견줌: 새 출처가 생겨도 카드의 답만 질문을 끝내고, 고치는 파일이 4개에서 1개로 줄어듦 | `question-chat-input` 시험. 빼기만 하는 패치라 변이할 줄이 없음. **통과**(01:17). 엔진의 자체 시험 issue-3774와 issue-3786은 이 결정 때문에 실패하는 것이 맞음 |
| 6 | 끊긴 일을 엔진이 스스로 다시 시작함(senpi #8501) | 막음 | restart-contract | 시험 35개 **통과**. 버그 32, 69의 필수 질문은 required-question-safe-point의 시험도 통과. **진짜 엔진에서 문제를 찾아 고침**(01:49): 필수 질문을 기다리는 대화가 새 엔진으로 넘어가지 않았음. 새 엔진은 도는 대화를 시작한 글의 표시를 끝까지 남기는데, 옮긴 판정이 그것을 '처리할 글이 남음'으로 봄. 가짜 대화의 시험에는 그 표시가 없어 놓쳤음. 판정과 시험을 고쳤고 다시 묶어 돌림. 704의 이어 가기는 작업 704112bc 뒤 |
| 7 | 30일 넘은 증거 폴더를 지움 | 받음. git에 올린 파일이 든 폴더와 대화·토큰 기록이 든 폴더는 건너뜀. 판정하지 못하면 지우지 않음 | evidence-keep-records | 시험 37개 **통과**(이 작업이 01:27에 돌림). 뮤테이션은 남음 |
| 8 | 프로젝트 신뢰(명령 18, 26) | 아무것도 넣지 않음. 두 엔진의 판정이 같음: 메인과 작업은 권한 `full-access`로 열려 저장한 답이 없어도 신뢰하고, "신뢰하지 않음"으로 저장한 폴더만 뺌 | 없음 | **확인함**(2026-12-24 00:25, `batch/trust-probe.ts`): 두 엔진을 진짜로 띄워 견줌. `full-access`로 연 메인과 작업에서 프로젝트의 확장, 설정, MCP, 훅이 모두 켜짐. "신뢰하지 않음"으로 저장한 폴더와 `read-only` 세션에서는 모두 꺼짐. 두 엔진의 결과 6가지가 같음. 하위 작업의 세션은 코드로 확인함(부모의 판정을 물려받음, 두 엔진 같음) |
| 9 | 하위 작업 모델 표 | 새 엔진의 표를 받음. category-models의 Sonnet 부분은 옮기지 않음 | 없음 | 새 엔진 표를 보는 시험 **통과**. 주제가 없어진 옛 시험: `engine-5179-category-models.guards.ts`의 Sonnet 부분(파일별 순서, `unspecified-low` 기본값, 구독·키·5.6 없음·사용자 설정의 경우, 재발 확인) |
| 10 | 되돌리기 | 새 엔진이 저장소를 처음 열기 전에 사본을 만들고, 되돌릴 때 저장소가 올랐으면 사본을 되돌려 놓음 | `src/update/engine-store.ts` | 단위 시험 20개 **통과**. **진짜 엔진 두 개로 확인함**(01:53, `engine-store-rollback` 계약 시험): 저장소가 14에서 22로 오름 → 사본 없이는 옛 엔진이 켜지기를 거절함 → 사본을 되돌리면 14로 돌아가고, 옛 엔진이 이어진 대화와 새 대화에 답함. 대화 파일과 사본 앞의 전달 기록은 그대로 |
| 11 | 멈춘 처리기를 건너뜀(senpi #9477) | 건너뛰는 것은 받음. 지시문을 넣지 못한 차례는 답 대신 오류로 끝냄 | `src/agent-request-rules.ts`의 `TurnInstructions`. 메인, 작업, 등록 에이전트에 모두 씀 | 새 엔진의 동작은 시험 13개로 확인. 금지한 도구는 계속 막힘(코드로 읽음): 도구 호출 훅은 기다리는 시간에 상한이 없고, 차례가 멈추면 도구를 막음(`extensions/runner.ts`의 `emitToolCall`). 시험 `upstream-stalled-hooks` 2개를 03:00에 씀. 돌리지 않음 |
| 12 | 깨진 settings.json이 있으면 새 대화의 도구를 모두 막음(senpi #6556) | 받음. 안내가 화면에 보이지 않아 게이트웨이가 알림을 띄움(명령 25) | `src/settings-refusal.ts`와 `src/hub.ts`, `src/main.ts`. 엔진이 오류 코드를 주지 않아 오류 글의 고정된 앞부분에 기댐. 그 글이 바뀌면 실패하는 시험을 둠 | 단위 시험 **통과**. 묶은 엔진을 켜서 확인함(01:22, 01:37): 이미 열린 메인과 작업의 도구는 파일이 깨져도 계속 됨. 깨진 동안 새로 연 대화만 막힘. 파일을 고치면 막혔던 대화도 약 5초 뒤 저절로 풀림. 등록 에이전트는 잠겨 있어 확인하지 않음 |
| 13 | 이미 답한 예전 그림을 다시 보냄(명령 22) | 받음. 새 방법(frames)에서는 버그 150이 생기지 않음. 새 엔진이 가끔 쓰는 옛 방법(flat)에서는 생기므로 막음 | provider-port의 `cold-seed-images.ts`를 flat에만 남김 | **확인함**(2026-12-24 00:20, `batch/image-replay-probe.ts`, 진짜 Claude Code와 가짜 서버, 엔진 네 가지). 다시 보내는 양: 예전 그림 2장이면 0장(3KB)에서 2장(416KB), 15장이면 0장에서 15장(3.1MB), 30장이면 14장(2.9MB). flat은 합친 엔진에서 0장 |
| 14 | 하위 작업에 고른 모델이 없으면 다음 모델로 감(명령 22) | 받음 | 없음. table-model-missing은 옮기지 않음 | `upstream-table-model-missing` **통과**. 주제가 없어진 옛 시험: 표 표시, 사용자가 고른 모델은 표시하지 않음, 검토자 표시, 작업 기록의 `table` 칸, `tableModels` 목록 확인(새 엔진에는 표시가 없음) |
| 15 | 뒤에서 도는 명령을 기다리다가 끊긴 하위 작업의 중간 글을 최종 답으로 보지 않음(명령 22, 29) | 받음. 끊긴 하위 작업을 엔진이 다시 잇는 것은 옛 엔진도 같으므로 막지 않음 | child-cut-twice. 다시 잇는 도중에 또 끊긴 하위 작업을 "끊겼음" 오류로 끝내고 알림을 보냄 | **재현함**: 고치지 않은 새 엔진에서 여섯 경우 모두 예전 글이 "완료"의 답이 됨. 고친 뒤 시험 49개 통과 |
| 16 | Opus 5.6의 전용 지시문(명령 23) | 받음 | 없음. opus-5-6은 옮기지 않음 | `upstream-opus-5-6` **통과** |
| 17 | Sonnet 5.6의 공통 지시문(명령 23) | 받음 | 옮겨 둔 sonnet-5-6 패치를 뺌 | `upstream-sonnet-5-6` **통과**. 빠진 옛 시험: "Sonnet 5.6이 Sonnet 5.5의 지시문을 받음"(결정이 반대가 됨) |
| 18 | API 키로 쓸 때 서버가 대신 답하게 해도 되는 모델(명령 23) | 받음. 모델 목록은 새 엔진 그대로 | 없음 | `engine-source-upstream-opus-5-6`이 Opus 5.6의 목록을 확인 |
| 19 | 요약할 내용이 너무 클 때(명령 28) | 그림만 빼고 다시 요약하는 것은 받음. 글을 줄여 가며 다시 하는 것은 막음. 그래도 크면 지금 엔진과 같음: 직접 시킨 요약은 실패, 자동 요약은 정해진 틀로 대화를 줄여 이어 감(main에 바로잡아 알림) | compaction-recovery, compaction-original | 시험 **통과**: 그림을 빼고 성공, 빼도 커서 실패, 그림 없이 커서 실패, 글이 그대로임, 기록의 그림이 그대로임, 너무 큰 요약은 정해진 틀로 감 |
| 20 | 형식을 고친 요약이 중간에 끊겼을 때 그 요약을 씀(명령 28) | 막음 | compaction-port | compaction-port의 시험은 **통과**. 원격 요약, 다른 모델이 대신 하는 요약, 미리 하는 요약, 갈라진 대화의 요약을 보는 시험을 02:48에 씀(`summary-cut-off` 8개, `compaction-port` 3개). 돌리지 않음 |
| 21 | 워크플로에서 다시 잇지 못한 하위 작업을 처음부터 다시 띄움(명령 30) | 받음. 최대 2번, 두 번 모두 안 되면 실패로 표시 | 없음. 막으려고 만든 child-no-self-restart는 뺌. 엔진의 상한이 이미 같음(코드로 읽음: omo `dag/infrastructure-retry.ts`의 `MAX_INFRASTRUCTURE_RETRIES = 2`. 처음 실행은 세지 않고, 수를 워크플로 기록에서 다시 읽음) | `upstream-workflow-restart` **통과** |
| 22 | 워크플로에서 시작도 못 한 하위 작업을 새로 띄움(명령 30) | 받음 | 없음 | 21번과 같음 |
| 23 | 재시작 뒤에 다시 잇는 중인 하위 작업을 기다림(명령 30) | 받음 | 없음 | 21번과 같음 |
| 24 | 갑자기 꺼진 뒤 "도는 중"으로 남은 워크플로를 넘겨받음(명령 30) | 받음 | 없음 | 21번과 같음. 게이트웨이가 열지 않은 대화를 엔진이 먼저 열지 않는지도 봄 |
| 25 | Opus 5.6에게 느린 명령을 나눠 함께 돌리라고 알림(명령 45) | **받되 고침**(명령 110): 켜고, 헤비슬롯에 넣을 명령인지 먼저 판단하게 함. 헤비슬롯이 꺼진 설치와 등록 에이전트에는 원래 글을 보냄 | `senpi/slow-command-reminder`(내용을 바꿈), `host/omo-bridge/bridge.ts`가 `ZGW_HEAVY_SLOTS_DIR`을 줌. 하위 작업 프로세스에도 넘어감 | `test/engine-source/slow-command-reminder` 14개 **통과**(07:56). 새로 묶은 뒤 진짜 엔진 확인이 남음 |
| 26 | 모델이 부르는 모두 멈춤 도구 `stop_session`과 `/stop all`(명령 45) | **받되 고침**(명령 110): 하위 작업, 묶음(workflow), 일 나눠 주기(workpool)도 멈춤. 닿는 범위는 그 대화 하나 | `omo/stop-session-work`(세 파일) | `test/engine-source/omo-stop-session-work`를 씀(돌릴 차례). 진짜 엔진의 계약 시험을 쓸 것. 고치기 전의 동작은 01:22, 01:37에 확인함(하위 작업이 멈추지 않음) |
| 27 | 저장된 요약이 손상된 대화를 다시 열 때(명령 46) | **받음**(명령 111): 오류로 끝냄 | compaction-original-reopen, 게이트웨이의 안내 글(`HUB_TEXT.summaryDamaged`) | `accounts-attention`에서 안내 글 통과. 작업과 등록 에이전트에서 보이는지는 확인이 남음 |
| 28 | 모델이 안전 규칙으로 답을 거절했을 때(senpi #7989, #8003, 명령 49) | **받되 고침**(명령 118): 다른 모델로 보내지 않고 끝냄. 첫 거절은 마지막으로 받아들여진 요청 뒤만 빼고, 이어진 거절은 그 차례 전체를 뺌. 빠진 자리에 안내 | `senpi/refusal-narrow`(하위 작업 st_01a2a51f가 쓰는 중) | 여섯 경우의 시험을 쓰는 중 |
| 29 | 넘어간 모델을 언제까지 쓰는지(senpi #7989, 명령 49) | **지금처럼 둠**(명령 118): 한도가 풀릴 때까지 바뀐 모델로 이어 감 | fallback-revert-policy | 엔진 원본 시험에서 통과(앞 기록) |
| 30 | GPT 모델의 첫 글에서 할 일 목록을 꼭 만들게 함(`todo.firstTurnPlan`) | **지금처럼 둠**(명령 117, 115를 취소함): GPT도 첫 글에서 할 일 목록을 먼저 만듦 | `senpi/first-turn-plan` | `test/engine-source/first-turn-plan` 8개 **통과**(07:56). 지시 글의 문장은 새 엔진 것(도구를 함께 써도 된다고 적음). 옛 글은 "계속하기 전에 먼저 부르라"였음. main에 알릴 것 |
| 31 | 기본 조수(explore 등)를 부를 때 모델을 직접 적으면 거절함(omo#14367, 검토 표에 없던 것) | **받음**(명령 113): 거절하고 `omo.json`에서 바꾸라고 알려 줌 | 없음 | `continuity-ownership`, `sub-task-rules` 통과 |
| 33 | 긴 명령을 기다리는 셀도 60초가 지나거나 새 글이 오면 뒤로 넘김(senpi#9412) | 받음(명령 135) | 없음 | 계약 시험 `update-step-handoff` |
| 34 | AI가 만든 HTML 페이지를 "보여 주었다"가 아니라 "저장했고 이 화면에는 보여 주지 않았다"고 답함(senpi#7345) | 받음(명령 138) | 없음 | 계약 시험 `agent-skill-registry` 59개 통과 |
| 35 | 도는 차례에 끼어든 글이 차례의 끝과 겹치면 스스로 새 차례를 시작함. 게이트웨이의 "대기열에 있음" 안내가 나오지 않을 때가 있음(senpi#8007) | 받음(명령 166) | 없음. 계약 시험이 안내가 있을 때와 없을 때를 모두 보게 고침 | 두 엔진에서 8번씩: 5.1.79는 안내 8번, 5.1.188은 3번. 글은 16번 모두 한 번만 처리됨 |
| 36 | 풀리는 시각이 있는 한도에서, 줄에 선 글을 줄에서 빼고 거절함. 글이 AI의 대화에 들어가지 않음(senpi#6868) | 막음: 지금처럼 글을 남김(명령 167) | 엔진 수정 `held-queued-input` | 두 엔진에서 두 번씩 재현함. 엔진 시험 `held-queued-input` |
| 37 | 확장의 도구 결과 처리를 120초까지만 기다림. 막힌 커밋의 카드에 늦게 답하면 답이 버려짐(omo#14354) | 막음: 지금처럼 답을 기다림(명령 167) | 브리지가 상한을 끄는 값을 줌(`host/omo-bridge/bridge.ts`) | 상한 2초로 재현함: 새 엔진 실패, 상한을 끄면 통과, 5.1.79 통과. 계약 시험 `git-guard-work` |
| 38 | 홈 폴더에서 시작한 `find` 도구가 문서, 내려받기, 데스크탑 폴더 등을 건너뜀. 건너뛴 것을 알리지 않음(senpi#7562) | 받되 건너뛴 폴더를 AI에게 알림(명령 167) | 엔진 수정 `find-unsearched` | 설치된 두 엔진에서 실행함. `grep` 도구와 bash는 건너뛰지 않음. 엔진 시험 `find-unsearched` |
| 39 | 압축 전에 "마무리하라"는 안내가 없어짐(senpi#7114) | 받음(명령 167) | 없음 | 코드로 확인 |
| 40 | 차례를 멈추면 그 명령이 띄운 자식까지 끝냄(senpi#7864) | 받음(명령 167) | 없음 | 코드로 확인 |
| 41 | 도구를 쓰지 않은 답이 이어지면 감시를 멈추지 않고 간격을 늘림(senpi#7685) | 막음: 지금처럼 다섯 번 뒤에 멈춤(명령 167) | 엔진 수정 `monitor-wake-pause` | 엔진 시험 `monitor-wake-pause` |
| 42 | 로그인이 거절되면 같은 로그인을 쓰는 다른 모델은 건너뜀(senpi#7834) | 받음(명령 167) | 없음 | 코드로 확인 |
| 43 | GPT-6.2, Opus 5.5, Fable 5.2의 기본 지시문이 바뀜(senpi#7110, #7114, #7275) | 받음(명령 167) | 없음 | 변경 기록으로 확인 |
| 44 | 멈춘 대화에 다른 대화가 보낸 글은 64개까지만 쌓임(senpi#7588) | 받음(명령 168) | 없음 | 코드로 확인: 상한은 `core/external-admission.ts:272` 한 곳. 게이트웨이의 글, 작업 지시, 보고, 완료 알림에는 걸리지 않음 |

### 1.1 답을 기다렸던 것 (2026-12-24 07:58에 모두 정해짐, 답은 위의 결정 표)

모든 답을 받았습니다(명령 110부터 119까지). 아래는 답이 오기 전에 적은 상태와 조사 기록입니다:

- 느린 명령 알림: **막아 둠**. Opus 5.6 대화에서 명령이 15초를 넘으면 엔진이 모델에게만 보이는 글을 넣어, 느린 명령을 나눠 함께 돌리라고 권함(`builtin/slow-command-reminder`). 헤비슬롯 규칙과 부딪침. 패치 `slow-command-reminder` 하나로 따로 두었으므로, 받기로 정하면 `series.json`에서 그 줄과 패치, 시험을 뺌.
- 모두 멈춤 도구: **새 엔진 그대로**. 모델이 `stop_session`으로 그 대화의 목표, 감시, 뒤에서 도는 명령을 한 번에 끝냄(`builtin/stop`). 하위 작업은 멈추지 않음. 까닭(확인됨, 코드와 실행): 도구는 `session_stop` 신호를 보내고 각 주인이 답하는데, omo-ai 5.1.188의 하위 작업 쪽에는 답하는 코드가 없음(답하는 곳은 senpi의 터미널과 목표 두 곳뿐). 하위 작업도 멈추게 할 때 드는 일(명령 55, 아직 고치지 않음):
  - 고칠 곳: omo의 `packages/omo-senpi/src/components/task/event-bridge.ts` 한 파일, 10줄 안팎. 우리 agent-isolation-t18이 이미 넣은 `stopOwnedTasks`(그 대화의 하위 작업을 모두 취소하고, 멈춘 것과 못 멈춘 것을 나눠 돌려줌)를 `session_stop`에서도 부름. 시험과 뮤테이션을 더함.
  - 워크플로의 하위 작업: 같은 목록에 들어 있어 도는 것은 취소됨(확인됨, 코드: `dag/scheduler-start.ts:24`, `manager/manager.ts:1090`). 다만 워크플로 자체는 취소되지 않아 다음 단계를 새로 띄울 수 있음(추정). 워크플로까지 끝내려면 `dag`의 `cancelRun`도 불러야 하고 10~20줄이 더 듦(추정).
  - 등록 에이전트: 부른 대화의 하위 작업만 다루므로 다른 에이전트에는 닿지 않음(코드로 읽음). 등록 에이전트가 이 도구를 부르면 자기 하위 작업이 멈춤.
  - 못 멈춘 것: 도구의 답이 이미 "Could not stop N item(s)"로 이름과 까닭을 적음(`builtin/stop/index.ts`). 주인이 돌려준 목록을 그대로 쓰므로 따로 고칠 것이 없음.

- 업데이트가 실패해 돌아갈 때의 `~/.omo/omo.jsonc`: **그대로 둠**(02:43에 main에 여쭘). 새 엔진은 이 파일의 하위 작업 종류 이름을 합쳐 고쳐 씀(고치기 전 파일은 `omo.jsonc.bak.<번호>`). 옛 엔진은 `deep`을 `deep-low`로만 읽어, 되돌린 뒤 `deep-high`, `ultrabrain`, `artistry`, `git`, `writing`에 정한 모델이 적용되지 않음(코드로 읽음). 함께 되돌리기로 정하면 `src/update/engine-store.ts`에 파일 하나를 더함.

- 업데이트가 겹치는 동안의 옛 세션의 스레드 도구: **받음**(명령 74). 새 엔진이 저장소를 22로 올리면, 아직 5.1.79에 남은 대화의 스레드 도구(다른 대화에 글 보내기, 목록 보기)가 오류로 답함. 새 엔진이 옛 엔진의 쓰기를 일부러 막음(`gateway/receipt-schema.ts` 19단계). 5.1.79는 이미 나간 버전이라 고칠 수 없음. 5.1.79에서 나가는 첫 업데이트에만 해당함.
- 그동안 사용자의 글, main의 지시, 작업의 보고(명령 74): 코드로 읽은 범위에서는 **거절되지 않음**. 글과 지시는 게이트웨이가 옛 senpi에 `prompt`로 보내고, 그 길에는 공유 저장소가 없음. 영수증을 쓰는 곳은 스레드 도구의 세 곳뿐임(옛 `gateway/store-ops.ts:759`, `store-relay-ops.ts:229`, `:297`). 차례 시작과 끝에 저장소에 상태를 적는 훅은 오류를 삼키고 0.25초까지만 기다림(`thread/component.ts:41, 666-683`). 시험 두 개를 씀(`engine-store-raise`의 사용자 글, `engine-store-raise-works`의 지시와 보고. 쉬는 때와 도는 때, 저장소가 열린 때와 닫힌 뒤). 돌리지 않음. 무거운 명령이 풀리면 먼저 돌림.
- 끊긴 요약(명령 28의 2번): 차례가 요약을 기다리다 끊긴 요약을 받으면, 끊긴 글은 버리고 모델 글이 없는 요약 지점을 남김. 지금 엔진도 같음(`omo-5.1.79-compaction-original.patch:447`과 조건이 같음). 새 충돌이 아님.

기본값 전체도 견줬습니다(명령 49, 2026-12-24 01:15): 설정 문서의 기본값 127개와 149개, 소스 상수 본체 2,796개와 하위 작업 쪽 1,198개, 설정 묶음과 권한 규칙. 바뀐 것은 28~30번과 알리기만 한 네 가지(응답 없는 연결을 60초 뒤 다시 시도, MCP 답 기다림 30초에서 60초, 추천 모델에 GPT-6.3 Astra, 추론 단계 persistent)입니다. 코드 흐름으로만 바뀐 동작은 이 방법으로 찾지 못합니다.

두 엔진의 기본 확장 목록 전체(`core/extensions/builtin/index.ts`)를 견줬습니다: 53개에서 57개. 없어진 것 0개, 순서가 바뀐 것 0개, 새 것 4개. 위 두 개와 `session-liveness`(엔진 안에서만 씀), `google-per-user-quota`(환경 변수로 켜기 전에는 아무것도 등록하지 않음)입니다. 여쭐 것은 위 두 건뿐입니다.

### 1.2 하위 작업의 종류가 합쳐지는 것(명령 71)

새 엔진의 값은 02:50에 고르기 함수(`resolveCategory`)를 그대로 불러 확인했습니다(`engine-src-0d5f1d7d/batch/category-pick.ts`, 명령 72). 처음 표에 Sonnet 5.5라고 적은 것은 틀렸습니다. 표에 적힌 5.5는 아래쪽 한계이고, 제공자의 모델 목록에 같은 계열의 더 새 정식 모델이 있으면 그것을 고릅니다(`model-core/src/model-family-matchers.ts:57-79`). 지금 값은 코드로 읽은 것입니다. 근거: 옛 엔진 `old-src/omo`의 `senpi-task/src/category/fallback-chains.ts`에 우리 수정 687을 더한 순서, 새 엔진의 같은 파일과 `omo-config-core/src/schema/legacy-category-names.ts:8-15`. "추론"은 모델이 생각하는 깊이입니다.

| 지금 종류 | 지금 모델(Claude만) | 지금 모델(ChatGPT도) | 새 종류 | 새 모델(Claude만) | 새 모델(ChatGPT도) | 달라지는 점 |
|---|---|---|---|---|---|---|
| visual-engineering | Fable 5.2, max | 같음 | 그대로 | Fable 5.2, max | 같음 | 없음 |
| architect | Fable 5.2, xhigh | 같음 | 그대로 | Fable 5.2, xhigh | 같음 | 없음 |
| unspecified-high | Opus 5.6, medium | 같음 | 그대로 | Opus 5.6, medium | 같음 | 없음 |
| unspecified-low | Sonnet 5.6, medium | 같음 | 그대로 | Sonnet 5.6, medium | 같음 | 첫 모델은 같음. 5.6이 안 되면 5.5가 아니라 다음 모델로 감(Claude만: Sonnet 5, ChatGPT도: GPT-6.2 Sol) |
| quick | Haiku 5.5, medium | GPT-6 Luna Fast, low | 그대로 | Haiku 5.5, medium | GPT-6 Luna Fast, low | 없음 |
| artistry | Fable 5.2, max | 같음 | visual-engineering | Fable 5.2, max | 같음 | 모델은 같고, 화면 작업용 지시문을 받음 |
| writing | Opus 5.6, low | 같음 | unspecified-low | **Sonnet 5.6**, medium | 같음 | **낮아짐**: Opus에서 Sonnet으로. 추론은 한 단계 올라감 |
| git | 옛 엔진에 없는 이름 | 같음 | quick | Haiku 5.5, medium | GPT-6 Luna Fast, low | 지금도 쓸 수 없는 이름이라 달라질 것이 없음 |
| deep-low | 쓸 수 없음 | GPT-6.2 Sol, medium | deep | 쓸 수 없음 | GPT-6.3 Astra, medium | 올라감 |
| deep-high | 쓸 수 없음 | GPT-6.2 Astra, high | deep | 쓸 수 없음 | GPT-6.3 Astra, **medium** | 모델은 올라가고 **추론은 낮아짐** |
| ultrabrain | 쓸 수 없음 | GPT-6.2 Astra, max | deep | 쓸 수 없음 | GPT-6.3 Astra, **medium** | 모델은 올라가고 **추론은 두 단계 넘게 낮아짐** |

- 새 모델: Opus, Fable, Haiku, Sonnet, GPT Astra, Sol, Luna Fast는 엔진의 모델 목록에 더 새 정식 모델이 들어오면 저절로 올라갑니다(불러서 확인). 한계: 종류의 기본 모델이 올라가면 `visual-engineering`, `quick`, `deep`은 다음 모델이 비게 됩니다(불러서 확인, `senpi-task/src/model-chain.ts:95-115`). 지금 있는 모델에서는 생기지 않습니다. 엔진 원본의 문제이고 고치지 않았습니다.
- 지금처럼 두려면: writing은 `legacy-category-names.ts:14`의 값 하나(`unspecified-high`). deep-high와 ultrabrain의 추론은 두 종류를 다시 만들거나, 사용자 설정 `categories.deep.variant`로 정함(deep 전체에 적용). 답을 기다립니다.
- 옛 이름을 쓰는 곳(단어 단위로 찾음): 게이트웨이 코드, 공통 규칙, 전역 규칙, 오버라이드 규칙, `~/.agents/skills`에는 없습니다.
- 설정 파일: 새 엔진은 사용자의 `~/.omo/omo.jsonc`(없으면 `omo.json`)를 고쳐 쓰고, 하위 작업이 프로젝트 폴더에서 켜질 때 그 폴더와 위 폴더들의 `.omo/omo.jsonc`도 고쳐 씁니다(`omo-opencode/src/config-migration/migration-plans.ts`, `senpi-task/src/runners/rpc/spawn.ts:293`). 옛 엔진도 같은 방법으로 같은 파일들을 고쳐 씁니다. 옛 엔진은 `deep`을 `deep-low`로 바꾸므로, 옛 OMO와 새 OMO가 같은 프로젝트를 쓰면 이름이 서로 바뀝니다. 심볼릭 링크는 링크가 가리키는 파일을 고칩니다.
- 되돌리기: `src/update/engine-store.ts`가 사용자의 파일을 저장소와 함께 복사하고 되돌립니다(코드 씀, 시험 5개와 계약 시험을 씀, 돌리지 않음). 사용자가 그 뒤에 고친 파일은 덮어쓰지 않고 안내합니다. 프로젝트 파일은 되돌리지 않습니다. 업데이트가 실패로 정해지기 전에는 새 엔진이 프로젝트 폴더에서 하위 작업을 켜지 않기 때문입니다(코드로 읽음). 엔진이 `.bak` 사본을 남깁니다.
- 옛 이름으로 부르면 오류가 나지 않고 새 이름으로 읽습니다(`senpi-task/src/tools/task/validation.ts:126`, `category/resolver.ts:91`).

### 1.3 아주 드문 경우로 남긴 것

704112bc의 묶음을 옮기며 본 것이고, 지금 엔진도 같습니다. 고치지 않았습니다.

- 쉬는 하위 작업의 대화 압축이 끝나는 바로 그 순간에 지시를 보내면, 그 지시가 다음 글이 올 때까지 기다릴 수 있습니다(코드로 읽음, `client-input-handler.ts`의 대기 줄 길).
- 업데이트 중에 세션 기록 폴더가 지워진 대화의 명령은, 이어받을 대화가 없는데도 명령 지킴이에 남아 최대 15분 뒤에 끝납니다(코드로 읽음, `session-router-occupancy.ts`).

### 1.4 등록 에이전트에서만 달라지는 것

- (여덟째, 명령 112) 허용 스킬에 저장한 `git-master`와 `dag-library`가 없어짐. 새 엔진은 `git`, `github`이고 `dag-library`의 내용은 `mass-ulw`에 있음. 설정 화면에 "설치되지 않음"으로 보임. 권한 것: `git-master`만 `git`으로 이어 줌. 기능이 잠겨 있어 지금은 달라지는 사용자가 없음. 다시 열기 전에 운영자에게 여쭘.

등록 에이전트 기능은 잠겨 있으므로(개선 592) 지금 쓰는 동작에는 영향이 없습니다. 기능을 다시 열기 전에 운영자께 여쭐 것입니다. 모두 코드로 읽은 것입니다. 엔진 경로는 5.1.188 기준입니다.

| 동작 | 지금 엔진 | 옮긴 엔진 | 근거 |
|---|---|---|---|
| 멈추지 않는 eval 셀을 Stop으로 멈출 때 | "멈추지 못함"으로 알림 | "멈춤"으로 알림. 막힌 호출은 계속 돌 수 있음 | `senpi-codemode/src/extension/eval-cells-rpc.ts:28-31` |
| 시작 허락을 기다리는 대화에 모두 멈춤을 부를 때 | 바로 멈춤 | 게이트웨이가 시작을 허락할 때까지 기다림 | `builtin/terminal/extension.ts:186-188` |
| 뒤에서 도는 것까지 멈추면서 대기 글을 남기라고 할 때(`keepQueued`) | 이 선택이 없음 | 선택을 무시하고 대기 글을 모두 지움. 게이트웨이는 이 선택을 보내지 않음 | `session-control-actions-data.ts` |
| Claude 계정에 이은 외부 연결(claude.ai connectors) 설정이 켜진 Claude 대화 | 설정이 없음 | 시작을 거부함. 그 도구들은 권한 확인을 거치지 않기 때문임 | `anthropic-subscription/query-environment.ts:15,46` |
| eval 셀이 바꾼 파일을 다루는 새 기능 | 없음 | 막음. 엔진이 확인 없이 맥에서 `git`을 돌리고 파일 훅을 부르기 때문임 | `senpi-codemode/src/tool/run-eval-cell.ts:232`, `written-files/scan-boundaries.ts:157` |
| 다른 대화에서 넘겨받은 대화(thread) | 자기가 만든 대화만 자기 것 | 넘겨받은 대화도 자기 것으로 봄 | omo `components/thread` |
| 자기 것이 아닌 대화로 보내는 오류 알림 | 보냄 | 막힘. 사용자가 그 알림을 못 볼 수 있음 | omo `components/thread/run-alerts/run-alerts.ts:91` |

우리 수정을 옮기면서 지금과 달라진 것(main에 알릴 것): 저장된 요약의 보호 기록이 손상된 대화를 다시 열면, 지금 엔진은 그 앞의 온전한 요약으로 돌아가고, 옮긴 엔진은 그 차례를 오류로 끝냅니다. 새 엔진은 앞 요약 앞쪽의 글을 메모리에 두지 않아서 되돌아가려면 새 장치가 필요합니다.

알리기만 한 변화(막지 않음): Anthropic 기본 모델 Opus 5.6, 하위 작업 종류 이름 변경, 응답 없는 모델을 5분 뒤 바꿈, Claude 모델별 한도, 그림이 많은 대화의 요약.

## 2. 선행 수정 (브랜치 `fix/engine-prereq-637-0d5f1d7d`)

| 버그 | 내용 | 상태 |
|---|---|---|
| 637 | 격리 시험이 쓰던 기반 엔진 | 처음에는 검사 도구가 기반 엔진도 만들게 고침(`e4eedc77d`). 새 방식에서는 기반 엔진이 필요 없어 도구와 고정 파일을 함께 걷어냄(05:15, 합친 폴더). 따로 머지하지 않고 엔진 묶음과 함께 넣음 |
| 725 | `--accept`가 고정 파일의 저장 형식과 기능 목록을 남김 | 커밋함. 단위 시험 751개 통과 |
| 724 | 저장 형식을 읽지 못하는 고정 엔진은 설치, 업데이트, 시작을 거부 | 커밋함. 단위 시험 751개 통과 |
| 723 | 엔진 설치 오류에 까닭을 넣음 | 커밋함. 단위 시험 751개 통과 |
| 722 | 고정 버전의 원래 엔진 폴더를 정리 후보에서 뺌 | 커밋함. 단위 시험 751개 통과 |

## 3. 엔진 수정 옮기기 (원본 소스 패치는 `host/omo-check/source/`)

**2026-12-24 02:30 상태:** 옮기기를 두 번 커밋했습니다(`2a3bb3947`, `8739ef1b6`. 뒤의 것이 지금 포트 브랜치와 설치기 브랜치의 끝). 그 커밋의 패치는 senpi 43개, omo 13개이고, 합친 엔진의 시험 65개 파일이 모두 통과했습니다. 그 뒤에 704112bc의 묶음을 모두 옮겨 합쳤습니다(아래 "업데이트 인계"). 지금 senpi 48개, omo 15개이고 순서대로 모두 붙습니다. 이 묶음은 아직 커밋하지 않았고, 형식 검사와 시험을 돌리지 않았습니다. 뮤테이션 시험도 아직입니다.

| 갈래 | 패치 | 상태 |
|---|---|---|
| 시험 이식 1 | compile-cache-env, git-guard-env | 코드 씀. 단위 시험 20개는 하위 작업이 통과시킴. 형식 검사와 뮤테이션은 남음 |
| 시험 이식 2 | original-input(compaction-original에서 떼어 냄), thinking-scope, settle-order, account-hold-recheck | 코드 씀. original-input은 2개 실패 뒤 고쳤고 다시 돌리지 않음 |
| 시험 이식 3 | restart-contract와 #8501 막기 | 코드 씀 |
| 공급자 | provider-port, review-policy(senpi) | 코드 씀. 뺀 것: `tps`(게이트웨이가 쓰지 않음, 버그 457), `package-paths.js`(직접 묶으면 필요 없음) |
| omo-ai | memory-receipts, init-deep-advisor, review-policy(omo), git-master-original, agent-isolation-t11 | 코드 씀 |
| omo-ai | evidence-keep-records(새 수정, 1절 7번) | 코드 씀 |
| 흡수 확인 | runtime-compat, detached-child-answer, opus-5-6, cli-login-url, table-model-missing, child-engine, category-models의 Opus 부분 | 코드 씀(고치지 않은 새 엔진에서 통과해야 함). 통과하면 빼는 근거가 됨 |
| 압축 | compaction-port, compaction-recovery, provider-failover, compaction-long-context, compaction-original, compaction-original-payload, compaction-original-reopen(재시작 뒤 되살린 글의 표시와 손상된 요약 확인) | 코드 씀. 시험이 없는 곳: 손상된 요약의 거절을 대화 전체로 돌려 보는 것 |
| RPC | rpc-port, rpc-login, required-question-safe-point, session-held-reopen, question-chat-input | 코드 씀 |
| 세션 | resume-release-barrier, fallback-restore, extra-usage-release | 코드 씀 |
| 새 엔진의 문제 | listen-startup-notice(새 수정). 게이트웨이의 방식으로 켠 엔진이 "시작이 끝나지 않음"을 10초마다 끝없이 적음 | 코드로 확인하고 시험 기록에서 봄(01:50). 한 줄 고침. 시험을 씀 |
| 등록 에이전트 격리 | agent-tool-authority, agent-isolation-t02, t03, t05, t07, t08, t10, t16, t09, t12, t13, t14, t15, t17, t18, t19 | 코드 씀. 01:00에 네 곳을 더 고침: 멈춰 둔 도구 호출은 시작 직전에 대화의 갈래를 다시 확인함, 이어 가기는 대화가 바뀌면 넣지 않음, 쓰지 못한 관리 표시는 같은 규칙을 다시 받을 때 씀, 업데이트로 엔진이 바뀌는 동안에도 옛 엔진이 규칙 명령을 받음 |
| 업데이트 인계 | bridge-drain(새 수정). 새 엔진은 배수 요청 기록이 없는 신호를 무시하는데 브리지는 신호만 보냄. 그래서 두 번째 업데이트부터 대화를 넘기지 않음. 브리지가 기록을 남기고(`src/engine/drain-request.ts`) 엔진이 읽게 함 | **재현하고 고침**: 고치기 전 엔진 두 개로 60초 동안 넘기지 않음(01:32). 고친 엔진으로 `generation-handoff` 통과(01:47, 16초). 연달아 두 번(새 → 새 → 새)과 5.1.79에서 나가는 업데이트는 넘기기까지 됨(01:52). 시험의 마지막 확인 줄이 잘못되어 고쳤고 다시 돌림 |
| 업데이트 인계(704112bc) | one-binding(버그 746) | 코드 씀(02:16), 시험 6개와 뮤테이션 감시를 씀. 3.1절 |
| 업데이트 인계(704112bc) | run-resume-repeat(버그 448, senpi와 omo) | 코드 씀(02:19), 시험 18개와 뮤테이션 감시를 씀. 새 엔진이 이미 고친 부분은 뺌: 차례가 끝난 직후의 Stop이 다음 차례의 표시로 남는 것(senpi#5870, `agent-abort-provenance.ts`의 `closeAgentEndBoundary`) |
| 업데이트 인계(704112bc) | update-background(버그 704) | 코드 씀(02:27), 시험 17개와 뮤테이션 감시를 씀. 옛 수정과 다른 점: 옛 수정은 드레인의 멈춤(`host-drain`)을 없앴음. 새 엔진은 그 멈춤으로 드레인 중에 온 사용자 글을 다음 엔진에 넘기므로(senpi#8533) 남기고, 그 위에 "다음 단계 경계에서 끝냄"을 얹음. 게이트웨이가 새 엔진보다 먼저 연 대화도 그 멈춤을 풀고 이어 감 |
| 업데이트 인계(704112bc) | command-keeper(버그 704) | 코드 씀(02:31), 시험 18개와 뮤테이션 감시를 씀. 새 엔진에는 이 기능이 없어 전부 옮김. 더 고친 것: 두 엔진 모두 감시를 먼저 다시 켜므로, 다시 켠 감시가 이어진 명령의 번호(`bash_1`)를 차지할 수 있었음(코드로 읽음). 이어진 명령의 번호를 먼저 맡아 둠 |
| 업데이트 인계(704112bc) | task-send-lane(버그 711, senpi와 omo) | 코드 씀(02:31), 시험 20개와 뮤테이션 감시를 씀. 새 엔진도 워크플로와 `agent()` 핸들은 줄을 고르지 않아 같은 버그가 있음(코드로 읽음). 메시지를 보내는 쪽이 줄을 꼭 고르게 타입으로 정함. 엔진의 시험 파일 41개를 고친 부분은 뺌(묶은 엔진에 들어가지 않음) |
| 업데이트 인계(704112bc) | 합치기 | 순서: one-binding, run-resume-repeat, command-keeper, task-send-lane, update-background. 부딪친 곳은 `agent-session-runtime.ts`의 닫기 알림 한 곳이고, "닫기 시작"과 "다른 엔진으로 넘어감" 표시를 모두 남김. 갈래가 낸 원래 패치는 `findings/lane-patches/`에 있음 |

### 3.1 버그 746(명령 70): 세션을 여는 요청이 겹치면 연결이 두 개 생김

- **새 엔진에도 같은 틈이 있습니다**(코드로 읽음). `session-registry-open.ts`는 세션을 "열림"으로 표시하고 기다리던 요청을 풀어 줍니다. 연결(binding)은 그 뒤 `session-router-open.ts`에서 만듭니다. 만드는 중이라는 표시가 없어서, 그 사이에 온 두 번째 요청도 연결을 만들고 세션이 두 번 시작합니다. 두 요청을 함께 기다리게 하는 장치는 없습니다.
- 두 요청이 겹칠 수 있는 길(코드로 읽음):
  1. 업데이트 뒤에 새 엔진이 넘겨받은 대화를 스스로 여는 것(`host-handover-reopen.ts`)과 게이트웨이가 여는 것. 우리가 막은 것은 갑자기 꺼진 뒤의 자동 열기뿐이라 이 길은 남아 있습니다.
  2. 접힌 대화에 명령이 와서 엔진이 대화를 깨우는 것(`session-router-dormant.ts`의 `wake`)과 여는 요청. 깨우기끼리만 하나로 묶습니다.
  3. 다른 대화의 도구가 대화를 여는 것(omo `components/thread/live-surface.ts`).
  4. 게이트웨이의 두 번째 접속.
- 고침: 연결을 만드는 함수(`installOpenBinding`)가 만드는 중인 연결을 기억하고, 나중 요청은 그것을 기다립니다. 먼저 온 요청이 실패하면 함께 거절합니다. 704112bc의 `one-binding`과 뜻이 같습니다. 패치를 따로 두었습니다.
- 시험: 첫 연결을 붙잡아 둔 채 두 번째 요청이 연결을 찾을 때까지 기다린 뒤 놓습니다. 진짜 라우터와 세션 목록을 씁니다. 고치지 않은 엔진에서는 연결이 두 개 생겨 실패해야 합니다. 아직 돌리지 않았습니다. 01:55의 8번 통과는 이 틈이 없다는 증거가 아닙니다.

## 4. 게이트웨이 쪽

| 일 | 상태 |
|---|---|
| 확장의 세션 읽기를 비동기로 기다림 | 커밋함(`97276ebb9`). 단위 시험 통과 |
| 프로젝트 신뢰(1절 8번) | 넣을 것이 없음. 두 엔진을 띄워 견줬고 여섯 경우의 결과가 같음 |
| 인증 모듈 경로, 엔진 자식 이름, `session_id_in_use` | 커밋함(`97276ebb9`). 단위 시험 통과 |
| 저장소 사본과 되돌리기(1절 10번) | 커밋함(`97276ebb9`). 단위 시험 통과. 격리 홈에서 진짜 엔진 두 개로 14 → 22 → 14를 확인함(`engine-store-rollback`, 01:53 **통과**). 704112bc가 더한 "메인 확인 실패" 길도 사본을 되돌려야 함 |
| 지시문 없는 차례를 오류로 끝냄(1절 11번) | 코드 씀. 쓰면서 찾은 것(추정, 시험은 07:07에 확인됨): 한도 때문에 다른 모델이 차례를 이어받으면 엔진이 지시문을 새로 써서 우리 역할·규칙·기억이 빠짐(도구 단계 사이에 바뀐 모델은 그대로 받음). 지금 엔진도 코드가 같음(`prompt-preset/index.ts`의 `model_select`, `agent-session.ts`의 `_emitModelSelect`). 같은 코드에서 요청 직전에 다시 붙임. 요청 종류(`streamKind`)를 알려 주는 compaction-port가 있어야 동작함 |
| 되돌린 뒤의 안내 글 | 코드 씀(02:40, `engine-installer-0d5f1d7d`, 커밋하지 않음). 사본을 되돌리려고 브리지를 멈췄는데도 "브리지는 다시 시작하지 않았고"라고 나왔음. 되돌리는 쪽이 `bridgeStopped`를 알려 주고, 업데이트 도우미가 사실대로 적음. 브리지에 손대지 않은 실패에서는 전과 같은 글이 나옴. 남는 한계: 이 엔진으로 가는 첫 업데이트의 안내는 떠나는 버전이 쓰므로 전 글이 그대로 나옴(CHANGELOG에 적음). 시험을 더했고 돌리지 않음 |
| 저장소의 하한(계획 5.5절 3번) | 코드 씀(02:41, `engine-installer-0d5f1d7d`, 커밋하지 않음). 저장 형식 15부터의 엔진은 저장소에 적힌 `reader_floor`가 자기 형식 이하이면 더 새로운 저장소도 엶(코드로 읽음: omo `gateway/store-ops.ts`의 `schemaVersion`). 게이트웨이의 시작 검사, 설치, 업데이트, `doctor`, 엔진 검사 도구가 같은 규칙을 씀(`src/engine/schema-guard.ts`의 `opensStore`). 형식 14인 5.1.79는 하한을 읽지 않으므로 전처럼 거부함. 시험 2개와 뮤테이션 감시를 더했고 돌리지 않음 |
| 깨진 설정 파일의 알림(1절 12번) | 커밋함(`97276ebb9`). 단위 시험 통과. 진짜 엔진으로도 확인함(1절 12번) |
| 손상된 요약의 안내 글(명령 46) | 코드 씀. 엔진 오류의 `protected_original_mismatch (checkpoint `를 알아보고 "'새 세션'을 눌러 이어서 이야기해 주세요"로 바꿔 보여 줌. 커밋함(`93debf910`). 시험 통과 |
| 설치기를 직접 묶은 엔진으로 바꿈, 나눠 줄 주소를 바꿀 수 있게 함 | 커밋함(`bb36b0df5`). 단위 시험 996개 통과. 고정값(`compat.json`)은 아직 5.1.79 |
| 고친 소스를 묶는 스크립트와 산출물 검사 | 코드 씀. 키체인 도우미는 따로 금지하는 라이선스 조건이 없어 넣고(LICENSE, NOTICE, 도우미 소스와 문서를 모두 찾아봄), 서명과 실행 권한을 시험 설치 단계에서 확인함. 고치지 않은 소스의 묶기는 작업 2beb4aee가 확인함: senpi 76초, omo-ai 120초, 둘 다 npm 판과 같은 내용 |
| 단위 시험과 계약 시험을 새 엔진으로 바꿈, 배포 꾸러미 검사 | 코드 씀(`engine-installer-0d5f1d7d`). 시험 파일마다의 판정은 `test-switch.md`에 있음. 새 시험이 없는 옛 시험 24개 파일은 남은 패치와 함께 채움 |
| 고정값을 5.1.188로 바꿈 | 하는 중, 커밋하지 않음(`engine-installer-0d5f1d7d`). `compat.json`과 새 manifest(묶은 파일의 SHA-256과 크기, 주소는 비어 있음)를 씀. 새 엔진에서 주제가 없어진 옛 패치 시험 68개와 그 시험만 쓰던 재료를 뺌(까닭은 `test-switch.md`). README, NOTICE, 고지 문서, 운영 문서, 설명서(영어와 한국어)를 고침. 형식 검사와 시험은 돌리지 않음 |
| 업데이트 중 거절된 글을 다시 보냄 | 코드 씀(05:10, 합친 폴더의 `src/hub.ts`). 새 엔진에만 있는 거절(`modes/rpc/session-drain-late-input.ts`): 넘겨주는 옛 엔진이 유예 시간을 넘기면 쉬는 대화의 새 글을 거절함. 메인과 등록 에이전트의 글은 다음 엔진으로 다시 보냄. 작업에 보내는 지시는 노트 720에 적음 |
| 브랜치 합치기 | 선행 수정, dev(`deb82e1be`), 게이트웨이, 설치기, 엔진 패치를 모두 합침(`1225a232f`, 보안검사 0건). 남음: 노트의 버그 744(`e266cc437`), 최신 dev |
| 꾸러미 파일 이름에 내용의 해시를 넣음 | 01:40에 찾음(확인됨). Bun은 `file:` 꾸러미를 경로만으로 기억해서, 같은 버전을 다시 묶어 설치하면 옛 내용이 깔림. 게이트웨이의 설치기는 내용을 견주므로 몰래 깔리지는 않지만 설치가 계속 실패함. 묶기의 시험 설치는 버전만 봐서 놓쳤음. `packFile`이 해시를 붙이고, 묶기도 설치한 내용을 견줌. 진짜 `bun install`로 보는 시험 통과 |
| 쉬는 하위 작업 호스트의 정리(`rpc-host-gc`) | 01:38에 찾음(확인됨, 켜 보기와 코드). 새 엔진은 자기 복사본(`<agent>/runtime/…`)에서 떠서 정리 도구가 알아보지 못함. 그대로 두면 업데이트 뒤 옛 호스트가 남음(버그 62와 같은 증상). 복사본의 표시 파일로 원래 버전을 알아보게 함. 시험 통과 |

## 5. 이어서 할 때 알아 둘 것

- 엔진 소스와 하위 작업의 체크아웃: `~/Developer/zigmini-gateway-wt/engine-src-0d5f1d7d/`. 엔진 체크아웃에서는 커밋하지 않습니다. 손대지 않은 원본 줄이 Git 보안검사에 걸리기 때문이고, 검사를 피하지 않습니다. 기준은 git 인덱스이고, `host/omo-check/source/export.ts`가 인덱스와 작업 파일의 차이를 패치 파일로 씁니다. 패치 파일이 기준이고, 순서는 `series.json`에 있습니다.
- **나란히 쓴 갈래의 합치기(명령 16):** 갈래가 낸 원래 패치는 `engine-src-0d5f1d7d/findings/lane-patches/`에 있습니다. `host/omo-check/source/senpi/`의 파일은 39개를 순서대로 합친 것입니다. 부딪친 곳에서는 두 갈래의 뜻을 모두 남겼습니다. 고른 까닭:
  - `agent-session.ts`의 이벤트 목록: rpc-port의 `queued_input_resume`와 compaction-port의 `compaction_start.blocking`을 모두 남김.
  - 요약 모델 고르기: compaction-long-context의 순서를 provider-failover의 "다음 모델로 가기" 위에 얹음. 같은 일을 하는 반복 코드는 하나만 남김.
  - 등록 에이전트의 터미널 주인(t13)과 제한된 실행(t07): 새로 여는 명령은 둘 다 확인함.
  - t14, t16이 더한 함수 가운데 앞 패치에 이미 있는 것은 앞 것을 씀.
  - 요약이 너무 클 때: compaction-recovery가 낸 오류에 표시(`summaryOverflow`)를 붙여 compaction-original의 정해진 틀이 알아봄. 지금 엔진과 같은 모양임.
- 게이트웨이 작업 폴더: `engine-prereq-0d5f1d7d`(선행 수정), `engine-port-0d5f1d7d`(패치와 시험), `engine-gateway-0d5f1d7d`(게이트웨이 코드), `engine-installer-0d5f1d7d`(설치기, 선행 수정 커밋 위).
- 형식 검사, 시험, 묶기는 헤비슬롯에서만 돌립니다. 하위 작업은 돌리지 않습니다. 형식 검사는 이 작업 전체에서 한 번에 하나입니다. 엔진 소스 전체의 형식 검사(tsgo)는 스레드 하나로 돌리면 메모리를 2.2GB 씁니다.
- 작업 보고(`zgw_work_report`) 두 건이 전송 중에 끊겼습니다. 버그 716의 실제 사례일 수 있습니다(추정, 작업 7a5c98a4가 고치는 중).
  - 시각: 2026-12-23 23:34:30과 23:35:34 KST 사이. 두 보고를 같은 때에 보냈고 둘 다 끊겼습니다.
  - 도구가 돌려준 오류: `The socket connection was closed unexpectedly. For more information, pass `verbose: true` in the second argument to fetch()`
  - 23:35:34의 `/api/health`는 `ok: true`, 활성 슬롯 b였습니다. 23:38:07에 보낸 다음 보고는 들어갔습니다.
  - 두 보고는 세션 기록에는 남았지만 게이트웨이의 보고 목록에는 오지 않았다고 main이 확인했습니다(명령 19). 다시 보내지 않습니다.
- 패치 대조 문서는 `originalInput`을 rpc-port가 더한다고 적었지만, 실제로는 compaction-original이 더합니다(확인됨: 패치 파일 검색).

## 6. 시험 결과 (2026-12-24 00:15부터)

| 시험 | 결과 |
|---|---|
| 합친 엔진 소스(senpi) 전체의 형식 검사 | 통과. 새 오류 0건(원본에도 있는 wasm 파일 2건 제외). 12초, 메모리 2.2GB(스레드 하나) |
| 저장소 세 작업 폴더의 형식 검사 | 모두 통과. 하나에 3~4초, 1.5GB |
| 게이트웨이 단위 시험(바뀐 코드를 읽는 76개 파일) | 73개 파일 통과(시험 1,508개). 실패 3개 파일의 까닭: `agent-isolation-t04`와 `t22`는 시험 환경(격리 홈에 엔진이 없음), `agent-request-rules`는 이 작업이 쓴 시험의 기대값 잘못. 지금 엔진의 시험용 빌드를 지정하고 기대값을 고친 뒤 모두 통과 |
| 설치기 단위 시험(81개 파일) | 모두 통과(996개) |
| 엔진 수정 시험(`test/engine-source`, 64개 파일) | **모두 통과**(2026-12-24 01:02, 01:12, 01:17의 결과를 합침). 그사이 찾은 것: 엔진 쪽 문제 2건(사용자가 정한 요약 모델이 큰 대화에서 무시됨, 앞 패치가 뒤 패치에서 내보내는 함수를 부름)과 시험 쪽 문제(시험 도구가 폴더를 만들지 않음, 엔진 여러 벌이 전역 값을 함께 씀, 가짜 화면에 알림 함수가 없음 등). 모두 고침 |
| 흡수 확인(고치지 않은 새 엔진에서) | 00:16 실행에서 통과: runtime-compat, detached-child-answer, opus-5-6, sonnet-5-6, cli-login-url, table-model-missing, child-engine, workflow-restart. category-models는 기대값을 새 엔진의 표에 맞게 고쳤고 다시 돌림 |
| 예전 그림을 다시 보내기(버그 150) | 새 방법에서는 생기지 않음. 옛 방법에서는 생겨 우리 수정을 남김 |
| 두 번 끊긴 하위 작업 | 고치지 않은 엔진에서 6번 중 6번 재현. 고친 뒤 시험 49개 통과 |
| 엔진 묶기 | 01:21에 처음으로 끝까지 묶임: 219초, 메모리 2.9GB, 39.4MB. `sdk.js` 0개, 키체인 도우미의 서명 유효. 그 앞의 실패: 00:44 형식 오류 1건, 01:14 `lsp-daemon`의 형식 오류. 둘 다 고침 |
| 묶은 엔진을 격리 홈에서 켜 보기 | 01:22와 01:37: 2.1초와 2.5초에 켜짐. 메인과 작업이 답하고 도구를 씀. 두 대화가 쓰는 도구 16개가 지금 엔진과 같음. 모두 멈춤 도구와 깨진 설정 파일의 결과는 1절 26번과 12번 |

진짜 엔진으로 돌린 계약 시험(01:45~02:02, 헤비슬롯): 대화 넘기기, 새 엔진 사이에 연달아 두 번 넘기기(새 → 새 → 새)와 5.1.79에서 나가는 첫 업데이트, 저장소 되돌리기(14 → 22 → 14), 필수 질문 넘기기 2개, 시작 세대, 업데이트 뒤 이어지기, 다시 열린 질문과 교체 2개, 버그 746의 순서 고정 시험 8번이 모두 **통과**했습니다. `work-refusal`은 마지막 한 줄이 실패했습니다(1절 28번).

저장 형식 시험 8가지(`review/schema-risk.md` 7절)와 덮는 시험:

| # | 경우 | 상태 |
|---|---|---|
| 1 | 새 묶음에서 22를 읽음, 읽지 못하면 거부 | 있음: 산출물 고정 시험, 버그 724의 시험 |
| 2 | 하한에 따른 허용과 거부 | **통과**(03:19와 03:56, `schema-guard` 28개) |
| 3 | 5.1.79로 만든 대화를 새 엔진으로 엶(압축한 대화 포함, 기존 바이트 그대로) | **통과**(09:07, 최종 엔진): `engine-store-raise`가 압축한 대화를 열어 바이트와 요약을 대조. 실제 세션 사본 다섯 개는 두 엔진에서 열어 확인함(03:50) |
| 4 | 배달과 영수증이 든 14 저장소를 22로 올려 행 대조, 중간에 끊고 다시 열기 | **통과**(09:07, 최종 엔진): 모든 옛 표의 행 대조, 15·16·20단계에서 끊고 다시 열기(`engine-store-raise`) |
| 5 | 우리 빌드에 `omoBuild` 표식이 없고 실제로 올림 | 있음: 묶기 검사, `engine-store-rollback` |
| 6 | 사본으로 되돌린 뒤 5.1.79에서 새 대화, 이어진 대화, 스레드 도구 | **통과**(03:38 한 번, 03:43 여섯 번. 스레드 도구 포함) |
| 7 | 두 세대 겹침: 60초 쉬기 전과 후, 도는 차례, 확인 실패 | **통과**(09:07, 최종 엔진): 저장소가 열린 옛 대화와 닫힌 옛 대화의 스레드 도구(오류로 답하고 차례는 계속 돎), 쉴 때와 도는 차례의 사용자 글(`engine-store-raise`), 지시와 보고(`engine-store-raise-works`), 확인 실패(`engine-store-rollback`). 60초를 기다리는 대신 엔진의 쉬는 시계를 시험이 울림 |
| 8 | 두 번째 업데이트 | 있음: `engine-handoff-chain`(01:55 통과) |

**주의(05:25에 찾음):** 위의 두 엔진 시험 네 파일은 옛 엔진 폴더를 주지 않으면 건너뜀. 묶음으로 돌린 계약 시험에서 `engine-store-rollback`의 "exit 0"은 통과가 아니라 건너뜀이었음(1건). 위의 통과는 두 폴더를 준 실행의 것임. 합친 코드에서는 작업 `m-old24`(704112bc의 최종 revision 24)와 `m-old23`(지금 운영에 나간 revision 23)이 네 파일을 돌리고, 건너뛴 시험이 하나라도 있으면 실패로 침.

**운영 세션 사본 이어받기:** 확인 도구를 02:59에 씀(`engine-src-0d5f1d7d/batch/session-copy-probe.ts`, 작업 `session-copies`). 03:50에 돌림. 사본 다섯 개(121MB 작업, 압축 13번 한 84MB 작업, 그림이 든 작업과 메인, 작은 메인)를 두 엔진으로 열어 견줌. 볼 것: 기존 바이트가 그대로인지, 스스로 차례를 시작하지 않는지, 모델에 가는 내용이 두 엔진에서 같은지, 모델 바꾸기, 압축, 다시 켠 뒤. 엔진은 샌드박스에서 돌아 홈 쓰기와 바깥 연결이 막힘(막히는 것을 실제로 확인함). 사본의 작업 폴더는 빈 폴더로 바꿈. 결과에는 건수와 해시만 남김.

**합칠 때 부딪치는 곳(03:00에 `git merge-tree`로 미리 봄, 커밋한 것 기준):**

- c342873b(`91fa0d256`): `CHANGELOG.md`, `test/contract/agent-tool-races.contract.inproc.ts`. 커밋하지 않은 것 가운데 `docs/operator`와 `docs/manual`(영어, 한국어)도 함께 바뀜.
- 704112bc(`6038f43c8`): `CHANGELOG.md`, `host/omo-bridge/bridge.ts`, `host/omo-bridge/rpc-host-gc.ts`, `src/update/handoff.ts`, `src/update/handoff-system.ts`, 시험 두 개(`rpc-host-gc.guards.ts`, `update-handoff.guards.ts`).
- 704112bc의 「main 확인 실패」 길에서 지킬 점: 그 길은 옛 엔진을 살려 둔 채 되돌림(`engineKept`). 그런데 새 엔진이 저장소를 22로 올렸으면 5.1.79는 그 저장소를 다시 열지 못함. 그래서 이 길도 `store.putBack`을 불러야 하고, 브리지를 멈췄으면(`bridgeStopped`) `engineKept`를 거짓으로 알려야 함. 저장소가 오르지 않았으면 지금처럼 살려 둠. `promoted`는 main 확인이 끝난 뒤로 옮겨야 함. 그 전에 부르면 사본이 끝난 것으로 적혀 되돌리지 못함. 세 가지를 시험으로 남길 것.

**03:33 상태(명령 83까지 받음, main에 보고함):**

- 버그 746: 결론 남. 파일이 있는 대화는 새 엔진이 스스로 줄 세움(고치지 않은 엔진에서 통과). 파일이 없는 새 대화는 고치지 않은 엔진에서 실패하므로 `one-binding`을 남김. 시험 13개 **통과**.
- 버그 747(명령 83): 새 엔진에도 있음. `command-keeper.patch`의 `restore.ts`와 `restore-session.ts`를 고침: 번호를 모두 맡음 → 명령을 붙임 → 세션을 엶 → 감시를 되살림 → 명령을 기록함. 허락을 기다리다 그만두는 등록 에이전트의 대화는 붙인 명령을 다음 엔진에 남김. 시험 3개를 더하고 1개를 고침. 작업 `unit-747`이 고친 패치와 고치기 전 패치(`findings/command-keeper.before-747.patch`)로 돌림. 작업이 끊기면 `command-keeper.patch`가 `findings/command-keeper.fixed.patch`와 같은지 먼저 볼 것.
- **최종 엔진 묶기는 미룸**(명령 83). 704112bc의 방법이 정해졌다는 main의 알림을 기다림.
- 형식 검사 셋: 오류 0건(03:32).
- 고쳐서 통과한 것: `omo-task-send-lane` 31, `engine-install` 38, `engine-artifact-install` 15, `engine-store` 27, `upstream-kind-names` 2.
- 남은 실패 둘(작업 `contract-raise`에서 다시 돌림): `engine-store-rollback`은 대화 파일을 해시로만 견줘 엔진이 끝날 때 붙이는 줄과 손상을 구별하지 못했음. 기존 내용이 그대로인지와 붙은 줄의 이름을 따로 봄(`SESSION_ADDED`). `engine-store-raise-works`는 네 번째 작업의 조회에서 멈춤. 오류에 그 글이 모델에 닿은 수를 남기게 함.
- 10초 넘는 열기 뒤의 거절(`retirement_store_unavailable`): 작업의 지시는 "대기"로 남고 스스로 다시 보내지 않음(`src/work.ts` dispatch). 노트 번호를 main에 물음.

**03:39 상태(명령 86까지 받음):**

- 버그 749(명령 84): **고침**. 메인이 이 거절을 받으면 글이 엔진에 가지 않고 오류만 보였음(시험으로 확인). 거절된 열기를 기다렸다 다시 하는 장치(`src/omo/generations.ts`)가 이 거절도 받게 함. 메인, 작업, 등록 에이전트가 같은 장치를 씀. 계약 시험 `session-held-open`: 고치기 전 실패, 고친 뒤 통과하고 글은 한 번만 감. 단위 시험 31개 통과. 노트는 `engine-prereq-0d5f1d7d`에 적음.
- `engine-store-rollback` **통과**(03:35). 이번에는 대화 파일에 붙은 줄이 없었음. 앞의 실패 때 붙은 것이 무엇인지 찾으려고 여러 번 돌림(작업 `contract-rollback-loop`의 `SESSION_ADDED`).
- `engine-store-raise-works`: 세 번 모두 네 번째 작업에서 멈춤. 멈춘 글이 모델에 닿은 수가 0. 작업 보고가 메인을 깨우는 차례와 글이 겹친 때임. 시험 도구의 문제가 아닐 수 있음. 엔진 상태와 이벤트를 남기게 고쳐 다시 돌림(작업 `contract-works`, 기록 `logs/contract-works/`의 `MAIN_STUCK`, `MAIN_EVENT`, `MODEL_REQUEST`, `MAIN_STATE`). 원인을 찾기 전에는 통과로 치지 않음(명령 84).
- 줄: `v`(unit-747) → `works`(types-installer, contract-works, contract-rollback-loop, session-copies).

**03:45 상태:**

- 버그 750(새로 찾음): `engine-store-raise-works`가 멈춘 까닭. 게이트웨이가 엔진의 답을 기다리는 글을 "처리되지 않을 글"로 놓았고, 그 뒤 엔진의 대기 줄에 남음. 저장소 형식과 관계없음(저장소가 열린 때에도 생김). 새 엔진과도 관계없음. `src/hub.ts`의 놓는 조건에 `rt.admitting === 0`을 더함. 시험: `forced-rotation`의 새 감시 1개(작업 `unit-750`, 고치기 전 `findings/hub.before-750.ts`), 계약 시험 `contract-works`.
- 작업 7a5c98a4의 `hub.ts`에도 같은 조건이 그대로 있음. 합칠 때 그쪽의 `!onItsWay`로 쓰면 뜻이 같음.
- 되돌리기: 여섯 번 더 돌려 모두 통과. 엔진이 꺼질 때 대화 파일 끝에 `session-lifecycle`, `pi-rules.scan`, `senpi-memory.session-binding` 줄을 붙임(엔진의 관리 기록, 대화 글 아님. 여섯 번 가운데 다섯 번 붙음). 옛 엔진은 이 줄이 붙은 대화를 이어서 차례를 돌림(같은 시험에서 확인).
- 세션 사본 이어받기(03:43, 새 엔진): 다섯 개를 모두 엶. 기존 바이트 그대로, 스스로 차례를 시작하지 않음, 모델을 바꿔도 같은 내용. 121MB 대화는 1.6초에 열림. 압축과 다시 켠 뒤까지 네 개가 통과. 한 개는 "압축할 것이 없음"(글 13개뿐인 대화). 옛 엔진은 확인 도구 안에서 켜지지 않아 아직 견주지 못함.

**03:53 상태(명령 89까지 받음, 88은 알림):**

- **커밋:** 엔진 수정 48개 파일을 `8f74f0919`로 커밋함(보안검사 0건). 설치기 쪽(`engine-installer-0d5f1d7d`)은 전체 단위 시험(작업 `unit-installer`)이 통과하면 커밋함. 이때 버그 750의 것(`src/hub.ts`의 `rt.admitting === 0` 세 줄, `forced-rotation.guards.ts`)과 750이 있어야 통과하는 `engine-store-raise-works`는 빼고 커밋함.
- 버그 750: 작업 7a5c98a4가 고침(명령 87). 수정, 작은 시험, 노트는 작업 폴더에 그대로 둠. 작은 시험은 고치기 전 실패, 고친 뒤 통과를 확인함. 7a5c98a4가 dev에 들어오면 그쪽 코드를 쓰고 임시 수정을 버림.
- 버그 749: 60초까지 기다려도 열리지 않으면 쉬운 말로 알림(`HUB_TEXT.notOpened`). 다시 연결되면 글이 한 번만 감(`accounts-attention` 시험 13개 통과).
- 세션 사본 이어받기: 두 엔진으로 견줌. 다섯 개 모두 열림, 기존 기록 그대로. 모델에 가는 내용의 차이는 아래 두 가지뿐임(그림이 많은 한 대화의 글 하나는 그림을 보내는 새 방법 때문으로 봄, 추정).
- 새 충돌 1, **받되 좁게 잊음**(명령 118): 거절로 끝난 차례를 모델의 기억에서 뺌(senpi#7989, `policy-refusal-exchange.ts`). 차례는 사용자 역할의 글에서만 나뉨. 지시 하나로 시작해 알림으로 이어진 일은 모두 한 차례임(엔진 함수로 확인). 사본에서 거절된 차례 2개(24분, 72분). 안내를 넣는 방법: 그 차례의 첫 글을 빼는 대신 안내로 바꿈. 세 파일, 30줄 안팎. 답이 오기 전에는 만들지 않음.
- 새 충돌 2, **받음**(명령 89): 긴 도구 출력 뒤에 답할 말 안내를 넣음(omo#11527, `user-language.ts`). 막는 수정 없음. CHANGELOG에 적을 것.
- 남은 차례: 설치기 쪽 커밋 → dev(`24a14adbd`)와 `e266cc437` 합치기 → `sub-task-rules`(명령 78) → 계약 시험 전체 → 704112bc의 최종본과 엔진 묶기 → 746의 20번 반복 → 전수 시험.

**04:00 상태(명령 90까지 받고 답함):**

- 설치기 쪽 단위 시험(`unit-installer`, `unit-inst2`, `unit-inst3`, `unit-att`, `unit-t11`): 첫 실행의 실패는 엔진 위치가 없던 것과 이미 지운 시험이었음. 정식 준비 절차(`test/fixtures/contract-engine.ts`)로 만든 엔진으로 다시 돌림. 이런 작업은 `ZGW_OMO_BIN`에 `live-install`을 주면 안 됨(설치 영수증이 없어 거절됨). 임시 폴더가 길면 소켓 경로가 103바이트를 넘으므로 `batch/unit-short.sh`를 씀.
- 고친 것: (1) `src/engine/artifact-install.ts`의 임시 폴더 이름에 `-install-`을 넣음. 설치가 강제로 죽으면 `removeInstallLeftovers`가 이 이름만 알아 찌꺼기가 남았음. (2) `onboarding-server`의 취소 시험이 새 내려받기 길을 봄. (3) `engine-auth-methods`가 로그인 방법을 묶인 파일에서 찾음(값은 옛 엔진과 같음).
- 남은 것: `agent-isolation-t05, t08, t09, t12, t13, t14, t16, t17, t18`과 `agent-tool-execution`. 새 엔진에는 낱개 파일이 없어 옛 엔진 검사가 돌 수 없음. 하위 작업 `isolation-guard-map`(st_01a2a446, 작업 폴더 `engine-isoguards-0d5f1d7d`)이 옛 검사마다 `test/engine-source`의 대응을 읽어 확인하고 빠진 것을 씀. 결과는 `isolation-guard-map.md`. 시험은 이 작업이 돌림.
- 시험용 엔진: 오늘 밤의 수정까지 넣어 한 번 묶음(작업 `engine-trial`). 계약 시험에만 씀. 최종 묶기는 아직 미룸(명령 83).
- 시험용 엔진 결과(04:03): sha256 `79b2cd5d67cd6e5f…`, 39,450,899바이트, 164.6초, 메모리 2,951MB. 설치기 쪽 고정값(`omo-5.1.188-gateway-port.manifest.json`)이 이 꾸러미를 가리킴. 이 고정값은 최종 묶기 때 다시 바뀜.
- 계약 시험: `contract-all`이 12개씩 돌고 `logs/contract-all/results.txt`에 쌓임(모두 124개). `sub-task-rules`(명령 78)는 dev를 합친 뒤.
- 명령 90(거절된 차례의 범위)에 답함: 깨어난 곳에서만 나누면 사본의 두 차례에 효과가 없음. "마지막으로 받아들여진 요청"을 경계로 한 두 단계를 권함. 답이 올 때까지 만들지 않음.

**04:12 상태(계약 시험을 돌리며 찾은 것):**

- **새 엔진의 계약 변화(검토에서 빠졌던 것, senpi#7598):** 새 엔진은 대화에 붙어 있지 않은 연결이 보내는 명령을 `session_not_attached`로 거절함. 읽기 명령은 예외. 옛 엔진은 경고만 남기고 처리했음. 게이트웨이에서 걸리는 곳은 두 곳임: 작업이 보고할 때 신원을 묻는 `src/work.ts`의 `owner()`(다시 시작한 직후, 버그 5의 경우)와 첫 계정 뒤 모델을 주는 `src/accounts/service.ts`의 `giveModels()`. 고침: 거절될 때만 잠시 붙었다가 떨어지는 `whileAttached`(`src/omo/generations.ts`). 진짜 엔진에서 `accounts-model-handoff`와 `accounts-service`가 고치기 전 실패, 고친 뒤 통과. 작업 보고 쪽은 단위 시험 `work.test.ts`(버그 5, 붙은 연결만 받는 엔진)와 작업 `unit-attach`로 봄.
- `SENPI_RPC_ALLOW_UNATTACHED=1`은 쓰지 않음. 2027-01-31 뒤에 없어지는 임시 스위치임.
- **계약 시험의 전환:** 새 엔진의 `senpi`는 한 묶음이라 `dist/core`의 낱개 파일이 없음(`pi-ai`는 낱개 그대로). 묶음 조각이 원본 이름으로 내보내므로 `test/fixtures/engine-exports.ts`로 이름을 찾아 불러옴. 내보내지 않는 이름은 시험이 만든 복사본에만 내보내는 줄을 덧붙임. 바꾼 시험: agent-authority-guard, agent-tool-{engine,network,provider,provider-process,registry,restricted-exec,resume,migration}, empty-session, required-question-resume, resume-release-barrier, thinking-scope, turn-stats, daemon-compile-cache.
- 남은 것: 손으로 돌리는 확인 도구 세 개(`check-turn-stats`, `check-agent-request-rules`, `compaction-live-*`)와 그것을 보는 `turn-stats-live-boundary` 시험. 묶을 때 빠진 덮어쓰기 함수(`overrideSdkBoundary`, `overrideAuthLaneBoundary`)를 씀. 같은 객체를 직접 고치면 됨(`getSdkBoundary`, `activeBoundary`는 있음).
- 지운 시험: `test/mutation/required-question-resume.test.ts`(같은 줄의 변이를 `rpc-port`의 원본 시험이 봄).
- 계약 시험 작업은 전수 시험처럼 `ZGW_OMO_BIN`에 정식으로 준비한 엔진을 줌.

**04:31 상태(명령 95까지 받음, 93에 답함):**

- **버그 750 확인(명령 93):** 확인용 폴더 `engine-verify750-0d5f1d7d`(우리 쪽 + 7a5c98a4의 df853f517)와 `engine-base750-0d5f1d7d`(합치기 전). 작업 `verify-750`, `verify-750b`, 기록 `logs/verify-750b/`. 합친 코드 6/6 통과, 합친 코드에서 조건만 빼도 4/4 통과, 합치기 전 1/2 멈춤. 조건은 합친 코드에서도 생기고(세 번에서 2, 1, 2번) 수정이 글을 놓지 않음. 두 폴더는 704112bc의 전수 시험이 끝나면 지움.
- **커밋:** 노트의 버그 748, 749를 선행 수정 브랜치에 커밋함(`baa5856eb`, 보안검사 0건). 750은 7a5c98a4의 노트에 있음.
- **등록 에이전트 시험(하위 작업 결과):** 옛 검사 99개 = 이미 있음 35, 새로 씀 49, 경우를 더함 13, 없어진 도구 2. 대응표 `isolation-guard-map.md`. 변경은 이 브랜치(`engine-port`)에 옮겼고 형식 검사 통과. 원본 시험 10개 파일 가운데 8개 통과. t13은 시험의 가짜 관리자가 `null` 대신 `undefined`를 돌려준 것이라 고침. t08의 2건은 다시 돌림(작업 `unit-iso2`).
- **도구 목록:** 새 엔진에서 `thread_report, thread_outbox, thread_outbox_ack, thread_answer`가 없어지고 `thread_restart, thread_retract, stop_session, devices, harnesses`가 생김. 앞의 넷은 "엔진이 주지 않음", 뒤의 다섯은 "등록 에이전트에게 줄 수 없음"으로 `src/agent/tool-catalog.ts`에 적음. 기준 파일 `agent-isolation-t01.registry.json`을 새 엔진의 실제 목록으로 바꿈.
- **시험을 고친 까닭:** (1) `agent-memory-facts`: 새 엔진은 사람의 다음 글이 앞 차례의 뒤처리를 기다리지 않음(senpi#4420). 시험이 `agent_end`가 아니라 `agent_settled`를 기다림. 우리 `settle-order` 수정이 이 신호를 뒤처리 뒤에 내보냄. (2) `agent-thread-ownership`: 없어진 도구를 빼고 새 도구가 막히는 것을 봄. (3) 압축 설정과 토큰 계산은 엔진 복사본에서 이름으로 불러옴. (4) `agent-collaboration-extension`과 `agent-collaboration-managed-call`의 앞선 통과는 엔진 위치가 없던 때의 것이라 설치된 옛 엔진을 읽은 결과임. 지우고 다시 돌림.

**03:15 뒤의 결과(c342873b가 dev에 머지된 뒤 다시 돌림):**

- `engine-store-raise` 8개 **통과**(03:22, 진짜 엔진 5.1.79와 5.1.188): 압축한 대화 이어 열기, 배달 기록 대조, 도중에 끊긴 뒤 다시 열기, 옛 세션의 스레드 도구, 저장소가 오른 뒤 사용자의 글(명령 74의 1번).
- 그 밖에 통과: `thread-gateway-schema` 15, `update-handoff` 17, `update-text` 15, `doc-tests` 4, `upstream-category-models` 8.
- 형식 검사: senpi와 OMO에 우리 수정을 더한 것은 새 오류 0건. 게이트웨이 시험 파일의 6건은 고침(다시 검사할 것: 줄 `y`).
- 통과: `update-background` 37, `command-keeper` 35, `restart-contract` 35, `run-resume-repeat` 21, `omo-run-resume-repeat` 13, `task-send-lane` 11, `upstream-stalled-hooks` 2, `upstream-fallback-login` 3, `compaction-port` 47, `compaction-recovery` 83, `engine-store` 26, `schema-guard` 28, `update-helper` 51, `work-refusal`(진짜 엔진, 거절 한 번과 두 번 모두 메인에 알림).
- 시험 쪽 문제로 실패해 고친 것(줄 `y`의 `unit-retry`에서 다시 봄): `one-binding`, `omo-task-send-lane`(시험 틀이 `test-support`를 복사하지 않음), `engine-install`(가짜 엔진에 꾸러미 이름과 인증 모듈이 없음).
- **버그 746 바로잡음:** 새 엔진은 `open` 전체를 대화 번호의 잠금 안에서 돌림(`core/session-retirement.ts`의 `queueOpen`, senpi#9003. 옛 엔진에는 없음). 파일이 있는 대화의 두 번째 열기는 줄을 서므로 틈이 없음. 3.1절에서 "틈이 있다"고 적은 것은 이 경우에 틀림. 파일이 없는 새 대화에는 잠글 번호가 없음. 결론은 위에 있음.
- 새로 알게 된 것: 먼저 온 열기가 10초(`closeGraceMs`)를 넘기면 두 번째 열기는 `retirement_store_unavailable`로 거절됨. 게이트웨이에는 이 오류를 다루는 코드가 없음. 다시 열기를 시도하는지 확인할 것.
- 명령 78(개선 745): 붙이는 코드는 종류 이름에 기대지 않음(코드로 읽음). dev를 합친 뒤 `sub-task-rules` 계약 시험을 `list-contract-all.txt`에 넣어 새 엔진으로 볼 것.
- dev(`ff3e488ee`)와 합칠 때: `CHANGELOG.md`는 양쪽 항목을 남기고 "Still to come" 줄은 뺌. `agent-tool-races.contract.inproc.ts` 121줄은 `h.store.toolPermissions["grants"](AGENT)`와 `await counts(operationId)`를 함께 씀.

**03:26에 다시 돌리는 것(줄 `z`):** 형식 검사 둘, `unit-retry`(`one-binding`, `omo-task-send-lane`, `engine-store`, `upstream-kind-names`), `contract-raise`(`engine-store-rollback`, `engine-store-raise-works`).

- 되돌리기에서 찾은 결함(확인됨, 시험과 코드): 두 엔진은 켜질 때마다 사용자의 `omo.jsonc`를 자기 이름으로 고쳐 씀(5.1.188은 `deep-low`·`deep-high` → `deep`, 5.1.79는 `deep` → `deep-low`). 업데이트 중에는 둘이 함께 돌아 두 번 고쳐짐. 우리 코드는 이것을 사용자의 수정으로 보고 되돌리지 않았음. 두 파일을 같은 이름으로 맞춘 뒤 견주게 고침(`src/update/engine-store.ts`의 `withKindNames`). 이름 표가 엔진과 어긋나면 `upstream-kind-names`가 실패함.
- `engine-store-raise-works` 실패(03:23): 메인이 `zgw_work_get`으로 조회한 답을 시험이 120초 동안 받지 못함. 글이 거절됐다는 기록은 없음. **원인은 아직 모름.** 실패할 때 메인의 답을 남기게 고쳐 다시 돌림. 거절이면 명령 74대로 바로 main에 알릴 것.
- 통과: `engine-install` 38, `engine-artifact-install` 15, `contract-engine` 37, `omo-check-engine` 8, `summary-cut-off` 8, `summary-fallback-login` 3. 설치기 쪽 형식 오류 0.

**노트:** 버그 748(새 모델로 올라간 종류는 다음 모델이 사라짐)을 744와 함께 `engine-prereq-0d5f1d7d`의 `docs/patch-notes-next.md`에 적음. 커밋하지 않음. 다음 새 번호는 749.

**무거운 명령이 풀리면(순서):** `types-port`, `types-omo`, `types-installer` → `unit-704`, `unit-flip` → `contract-raise`(업데이트 중에 글과 지시가 닿는지) → `work-refusal` → 보안검사와 커밋 → 엔진 다시 묶기 → `engine-live`, `session-copies` → `contract-all`. 작업 파일은 `engine-src-0d5f1d7d/batch/jobs/`에 있음.

**갈래:** 도는 것 없음(02:53). `lane-decision-guards`(로그인 없는 회사 6개, 끊긴 요약 8개, 압축 수정 4개)와 `lane-store-contracts`는 02:48~02:50에 끝났고 시험은 돌리지 않았습니다.

**다음에 할 것(순서대로)**

1. 무거운 명령을 다시 쓸 수 있으면: 형식 검사(`types-port`, `types-omo`) → 새 수정의 시험 8개 파일(`batch/jobs/unit-704.sh`) → `work-refusal` → 보안검사와 커밋.
2. 704112bc가 최종본을 내면 옮긴 다섯 개와 견줘 달라진 것만 고칩니다. 옮길 때 본 것은 `6038f43c8`과 그 작업 폴더의 `one-binding`입니다.
3. 엔진을 다시 묶고 manifest의 해시를 바꿉니다. 고정값을 바꾼 폴더에서 형식 검사와 단위 시험을 돌립니다.
4. 계약 시험 122개 파일을 12개씩 나눠 돌립니다(`batch/jobs/contract-all.sh`, 결과는 `logs/contract-all/results.txt`에 쌓이고 이어서 돌릴 수 있음).
5. c342873b, db4ee867, 704112bc가 dev에 들어가면 최신 dev를 합칩니다. 그 뒤 버그 746의 시험을 "이어 가는 중" 상태가 만들어진 회차로 20번 안팎 돌립니다.
6. 전수 시험, 등록 에이전트 시험(`test:parked`), 엔진 수정 시험, 바뀐 줄의 뮤테이션 시험을 돌리고, 보안검사 뒤 dev에 머지합니다. 차례는 main이 정합니다.

**05:00 KST, 명령 100까지: 이제 고치는 곳은 합친 폴더 `engine-merge-0d5f1d7d` 하나임**

- 이 폴더 = 설치기 갈래(`8739ef1b6` + 커밋하지 않은 수정) + 엔진 갈래(`8f74f0919` + 커밋하지 않은 수정) + 704112bc의 최종본 `4b19b8301`(7a5c98a4, c342873b 포함) + 버그 노트(`baa5856eb`). 커밋하지 않음. 시험이 통과하면 갈래마다 커밋하고, 같은 내용이 되게 합침.
- 부딪친 곳과 고른 것:
  - `src/update/handoff.ts`, `strategy.ts`, `handoff-system.ts`: 두 쪽을 모두 남김. 메인 확인이 실패했는데 새 엔진이 저장소를 올렸으면 사본을 되돌리고 `engineKept`를 거짓으로 알림. 올리지 않았으면 704112bc처럼 옛 엔진을 살려 둠. `store.promoted()`는 메인 확인 뒤로 옮김. 시험 하나를 더하고 하나를 넓힘.
  - `src/hub.ts`: 버그 750은 7a5c98a4의 `onItsWay`를 씀. 임시 수정(`rt.admitting === 0`)은 없앰.
  - `host/omo-bridge/rpc-host-gc.ts`, `bridge.ts`: 양쪽 import를 남기고 쓰지 않는 `daemonPattern`은 뺌.
  - 옛 엔진(5.1.79) 패치의 시험 5벌과 도구 파일 3개는 지움. 같은 경우를 `test/engine-source/`가 봄. 빠져 있던 "필수 질문만 기다리는 대화도 넘어감"은 `update-background` 시험에 더함.
  - `CHANGELOG.md`, `docs/patch-notes-next.md`: 양쪽 항목을 남김.
- **704112bc 최종본과 맞춤(명령 83, 100):** `one-binding`, `update-background`, `run-resume-repeat`, `task-send-lane`은 달라진 것이 없음. `command-keeper`는 두 곳을 맞춤: 답이 없는 명령을 `unreached`로 알림, 그만둔 되살리기의 명령을 세션에 넣음(닫으면 끝나고, 넘기면 남음).
- **새로 찾아 고친 결함(계약 시험 `agent-terminal-handles`):** 정상 종료로 끊긴 대화를 다시 열면 감시 알림이 멈춰 쌓였음. 원인: senpi#7020이 정상 종료도 `interrupted`로 적고, 우리가 막은 #8501이 그 표시를 풀던 유일한 길이었음. 고친 곳: `restart-contract.patch`의 `session-lifecycle.ts`(뿌리 대화는 적지 않음). 시험 두 개를 더함.
- **계약 시험 실패의 까닭(옛 결과 53개 가운데 11개):**
  - 시험 도구가 엔진의 원래 폴더를 부름: `compaction-policy`(Claude 연결 2건), `compaction-recovery`, `agent-tool-provider-process`. 새 엔진은 같은 프로세스 안에서 실행용 사본(runtime-snapshot)으로 넘어가 거기서 돎. `engine-exports.ts`가 도는 사본을 찾게 고침. 고치기 전에는 가짜 연결이 끼워지지 않아 두 시험이 가짜 토큰으로 Claude 서버를 부름(401로 거절, 보낸 글은 공개 시험 글).
  - 붙지 않은 접속의 거절(senpi#7598): `decision-routing`, `agent-maintenance`. 시험의 접속만 고침.
  - 기본 조수에 모델을 적으면 거절(omo#14367): `continuity-ownership`, `category-models`. main에 알림(결정 기다림, 새 엔진 그대로 둠).
  - 5.6이 목록에 없는 회사가 새 목록에는 없음, 직접 적은 모델도 다음 모델로 감(결정 14): `category-models`의 두 경우를 뺌.
  - 엔진 버전의 꼬리표 `.zgw.1`: `engine-rpc-auth`. 704의 새 동작(다음 단계에서 넘어감): `engine-handoff-chain`.
  - 거절 글의 낱말만 다름: `agent-thread-ownership`.
  - **아직 모름:** `compaction-policy`의 "문턱 바로 아래"와 "넘침" 두 경우. 관찰 기록을 먼저 남기게 고쳤고, 다시 돌려 가름. `engine-source agent-isolation-t08`의 웹 검색 한 경우도 답을 보이게 고쳐 다시 돌림.
- **무거운 명령(06:15 뒤, 전수 시험이 보이지 않을 때):** 작업 파일 `m-types` → `m-unit` → `turn-instructions` → `m-build`(최종 묶기와 해시) → `m-746`(20번) → `m-contract`(93개를 12개씩, 결과 `logs/contract-m/results.txt`) → 단위 시험 전체, `test:engine-source`, `test:parked`, 바뀐 줄의 뮤테이션 → 보안검사, 커밋, 합치기 → 전수 시험(차례는 main).

**05:15 KST에 더한 것(합친 폴더):**

- 업데이트로 엔진이 바뀌는 동안의 거절(`handoff_preflight_expired`): 메인과 등록 에이전트에게 보낸 글은 7a5c98a4의 줄에서 다음 엔진으로 다시 보냄(`src/hub.ts`의 `goesAgain`, 엔진이 주는 오류 코드로 알아봄). 시험 하나를 더함. 작업에 보내는 지시는 같은 거절을 받고 끝남: 노트 720에 적음.
- 격리 시험의 "기반 엔진"을 걷어냄: 완성품 하나만 쓰는 새 방식에서는 늘 "없음"이라 죽은 코드였음. `contract-engine.ts`의 함수 4개, 고정 파일 2개, `check.ts`의 `buildTarget`, 이것만 보던 시험 7개를 지움. 버그 637은 원인째 없어짐(노트를 고침).
- 704112bc의 계약 시험 `handoff-paused-child`가 묶은 엔진에 없는 파일을 불러서, 요약 문턱을 구하는 도구(`test/fixtures/compaction-threshold.ts`)를 하나로 모아 두 시험이 함께 쓰게 함.
- 모두 문법만 확인함. 형식 검사와 시험은 06:15 뒤.

**05:15 KST, `compaction-policy` 두 경우의 원인 좁히기(코드로 읽음, 확정은 실행 기록으로):**

- 두 엔진에서 문턱, 여유분, 남길 글의 양을 정하는 함수 네 개는 같음(확인됨). 요약을 보내기 전의 크기 검사도 두 엔진에 똑같이 있음(확인됨).
- "넘침": **원인 확인됨(코드), 시험용 가짜 모델의 문제이고 엔진의 문제가 아님.** 새 엔진은 확장이 스스로 보내는 요청(미리 만드는 요약 등)을 훅에 넘길 때 모델은 주고 요청 종류는 주지 않음(`extensions/runner.ts`의 `prepareProviderRequest`). 옛 엔진은 둘 다 주지 않았음. 가짜 모델은 모델이 있는데 종류가 없는 요청을 400으로 거절했고, 엔진은 요약 실패로 보고 정해진 틀로 줄였음. 게이트웨이의 규칙 코드는 종류가 없으면 보조 요청으로 읽으므로(`src/agent-request-rules.ts:28`) 영향이 없음.
  - **더 넓은 문제:** 새 엔진의 요약 요청에는 도구가 없어 `tool_choice: "none"`도 없음. 공용 가짜 모델 등 8개가 이 표시로 요약을 알아보아, 요약 요청을 보통 글로 읽었음. 요약 지시문의 문장으로 알아보는 도구 하나(`test/fixtures/summary-request.ts`)로 모음.
  - "문턱 위" 경우는 틀로 줄인 것을 통과로 쳤음. 이제 `fallback`이 있으면 실패함.
- "문턱 바로 아래": 답이 더해져 문턱을 넘으면 차례가 끝난 뒤 미리 만든 요약을 적용하는 코드가 두 엔진에 있음(확인됨). 요약이 적용되면 메모리의 줄이 다시 이어져 부모가 바뀜. 새 엔진에서 더 일찍 적용되는지(추정)는 기록의 `triggers`로 봄.

**06:15 뒤의 순서:** `m-types` → `m-unit`(32개) → `turn-instructions` → `m-build` → `m-mutsource`(엔진 소스를 스스로 마련하는지) → `m-mutlist` → `m-unit-all`(전수 시험의 단위 시험 절반) → `m-contract`(12개씩, 실패하던 파일 먼저) → `m-old24`, `m-old23` → `m-746`(20번) → `m-engine-source`(78개) → `m-scan`. 작업 파일은 모두 `batch/jobs`에 있음.

**05:32 KST, 전수 시험에서만 드러났을 것(읽어서 찾아 고침, 실행은 06:15 뒤):** 제 작업 파일이 엔진 소스 폴더를 따로 넘겨서 가려져 있었음.

- `test/unit/engine-source-settings-refusal`: 전수 시험에서는 엔진 소스가 없어 반드시 실패함. `test/engine-source/`로 옮김.
- `test/unit/engine-artifact`: 전수 시험에서는 늘 건너뜀. 금지 파일, 표식, 고지를 보는 시험이 돌지 않던 것임. 설치된 엔진에서 묶은 파일을 되살려 핀의 해시와 견주고 규칙을 보게 고침.
- `bun run test:mutation`: 엔진 수정을 감시하는 61개 파일이 엔진 소스를 찾지 못해 실패함. 실행기가 스스로 마련하게 하고 시험 하나를 더함.
- `agent-isolation-t08`의 웹 검색: 검색 주소 규칙 때문이라는 추정은 틀림(두 엔진이 같고, 실행할 때 막지 않음). 원인은 아직 모름. 시험이 까닭을 출력하므로 실행으로 가림.
- 배포 도구(05:42): 엔진 주소(`artifact.urls`)가 비어 있어도 `release-pack`이 꾸러미를 만들었음. 그대로 발행하면 새 설치와 업데이트가 모두 엔진을 받지 못함. 이제 `engine_address_missing`으로 멈춤. **주소는 지금 비어 있음: 어디에 올릴지 정하기 전에는 배포할 수 없음**(질문 후보, 아침 보고에 넣음).

**05:46 KST, 완료 조건과 증거의 대조(합친 폴더 기준):**

| 조건 | 지금 있는 것 | 남은 실행 |
|---|---|---|
| 1. 선행 수정 637, 724, 725, 722, 723 | 722~725는 고치기 전 실패와 고친 뒤 통과를 확인한 시험이 있음. (실행 기록은 "머지 직전의 관문 결과" 절. 이 줄을 쓸 때에는 기록이 없었음) 637은 원인(기반 엔진)이 없어져 그 시험도 없앰: 격리 시험이 묶은 엔진에서 그대로 통과하는 것이 증거가 됨 | `m-unit`, `m-unit-all` |
| 2. 엔진 패치 | 패치 63개(senpi 48, omo 15) 모두 `test/engine-source`에 시험이 있고, 모두 고치지 않은 엔진에서 실패하는 경우를 봄(`PATCH_GUARDS` 또는 `CHANGE_GUARDS`). 뮤테이션 시험은 61개. 없는 둘(`question-chat-input`, `slow-command-reminder`)은 코드를 빼기만 해 변이할 줄이 없음. 5.1.79의 패치 54개 가운데 옮기지 않은 8개는 `source/README.md`에 까닭과 `upstream-*` 시험이 있음 | `m-engine-source`, 뮤테이션 |
| 3. 설치기, 주소, 저장 형식, 정한 동작 | 해시와 크기 확인, 주소 목록과 `ZIGMINI_ENGINE_ARTIFACT`, 사본과 되돌리기, 1절의 결정 31개 | `m-build` 뒤 새 해시로 다시 |
| 4. 금지 파일, 표식, 고지, 실제로 뜸 | `test/unit/engine-artifact`가 설치본으로 늘 확인. 묶기 도구도 확인하고 시험 설치에서 띄움 | `m-build`, `m-unit` |
| 5. 저장 형식과 되돌림 | 3절의 표 8가지. 두 엔진 시험은 합치기 전 코드로 통과 | `m-old24`, `m-old23`, `m-contract` |
| 6. 전수 시험, 뮤테이션, 보안검사, dev | 없음 | 모두 |

**06:23 KST, 합친 코드의 첫 실행:**

- 형식 검사: 엔진 소스의 새 오류 0건. 게이트웨이는 시험 파일 6줄을 고침(다시 확인할 차례).
- 이번 수정의 시험 34개 파일 가운데 30개 통과. 나머지: `update-background`와 `agent-isolation-t08`은 고친 뒤 통과. `message-line`과 `mutation-runner`는 시험의 준비를 고쳤고 다시 돌릴 차례.
- `agent-isolation-t08`의 웹 검색 원인(확인됨): 엔진은 실패한 검색 제공자를 60초 쉬게 하고, 그것을 한 프로세스의 모든 대화가 함께 씀. 시험이 일부러 실패시킨 검색 뒤에 또 검색했음. 순서를 바꿈.
- 거절된 글이 다음 엔진으로 가는 것: 1초마다 보는 확인을 기다리지 않고, 대화가 닫히면 바로 다시 보냄(`src/hub.ts`의 `session_closed`).
- "차례 도중 모델이 바뀌면 지시문이 빠짐"은 **도구 단계 사이에서는 틀림(확인됨)**: 엔진이 그 차례의 지시문을 유지함(`agent-session.ts:4166`). 한도 때문에 다른 모델로 넘어가는 길은 `turn-instructions`에 경우를 더해 봄. 결과에 따라 `src/agent-request-rules.ts`의 설명과 1절 11번을 고칠 것.
- 704112bc는 전수 시험의 실패 두 개(`event-type-index`, `housekeeping` 계약 시험)를 고치는 중(`index-guard-704112bc`, 커밋 전). 커밋되면 가져옴.
- 줄 선 작업: `m-build` → `m-mutsource` → `m-mutlist`, 이어서 `m-types` → `m-again` → `turn-instructions` → `m-unit-all`. 그 뒤는 위의 순서대로 `m-contract`부터.

**06:25 KST, 합친 코드의 첫 실행 결과:**

- 형식 검사: 엔진 소스의 새 오류 0건. 게이트웨이는 시험 파일의 오류 6줄을 고침. 마지막 한 줄을 고친 뒤의 확인은 다음 형식 검사에서.
- 이번 수정의 시험 34개 파일 가운데 30개 통과. 실패 4개의 원인(확인됨): `update-background`는 시험의 가짜 질문에 새 엔진이 부르는 `detach`가 없었음. `agent-isolation-t08`의 웹 검색은 새 엔진이 실패한 검색 회사를 60초 쉬게 하는데, 시험이 일부러 실패시킨 뒤 바로 다시 검색했음(위의 "원인 모름"을 바로잡음). 이 둘은 다시 돌려 통과. `mutation-runner`와 `message-line`은 시험의 준비를 다시 고침, 확인은 다음 실행에서.
- 코드 수정 하나: 대화가 닫히면 요약을 기다리던 줄을 바로 풂(`src/hub.ts`의 `session_closed`). 전에는 거절된 글이 다음 엔진으로 최대 1초 늦게 갔음.
- 170번 줄의 추정을 바로잡음: 도구 단계 사이에 모델이 바뀌면 지시문은 **남음**(실행으로 확인). 한도 때문에 넘어가는 길은 시험을 따로 씀(`turn-instructions`).
- **묶은 엔진:** 종료 코드 0, 156초, 39,451,191바이트, SHA-256 `4faed26c1888c93e…`. 금지 파일·표식·고지·홈 경로 검사와 시험 설치를 통과함. 고정 정보에 넣음.
- 06:26: 형식 검사 통과(종료 코드 0). `message-line` 70개 통과(거절된 글이 바로 다음 엔진으로 감). `test:mutation`이 엔진 소스를 스스로 마련함(시드 1618057789, 3/3 잡음). 뮤테이션 고르기: 150개 파일이 골라짐, 대상 코드를 못 찾는 자리 5곳(우리가 비동기로 바꾼 줄)을 고침.
- 줄 선 작업: `turn-instructions`, `m-unit-all` → `m-mutlist`, `m-contract` 두 번, `m-old24`, `m-contract`.
- 06:31: 단위 시험 전체가 도는 중에 실패 3개를 봄. `agent-isolation-t04` 2개는 시험이 새 엔진에 없는 낱개 파일(`core/tools/glob.js`)을 부름, `doc-links` 1개는 README의 문장 "zigmini changes"를 명령으로 읽음. 고쳤고, 다음 슬롯(`extra.txt`)에서 `turn-instructions`와 함께 다시 돌림.
- 06:36: 단위 시험 전체의 실패 7개(06:32까지 4,007개 통과). 고침: t04 2개, doc-links 1개. `engine-session-end`: 이 작업의 감시(`guard-watch.sh`)가 시험의 자식을 멈춘 것(추정), 감시를 `guard-watch-2.sh`로 바꿈. `event-type-index`(버그 445·702): 704112bc가 `index-guard-704112bc` 폴더에서 고치는 중, 커밋되면 시험 파일 2개를 가져옴. 원인 모름: `git-guard-memory`("Cannot use a closed database"), `forced-rotation`("no send_custom_message", 오늘 바꾼 `session_closed`의 `endSummary`와 관련 있는지 볼 것). 모두 `list-m-again.txt`에 있고 `extra.txt`로 다음 `m-contract` 슬롯에서 먼저 돎.
- 줄: `m-unit-all` → `m-mutlist`, `m-contract` 두 번, `m-old24`, `m-contract`(감시 mon_7SKSY977RQ6P2CPK). 08:15 감시 mon_JSEA3M26FRYVVBP9, 초안 `batch/morning-draft.md`.
- 06:39(명령 101): 704112bc의 끝이 `f2d8ffc61`로 움직임(멈춘 옛 엔진 정리, 버그 62·704, 조회문 시험 수정). 차이는 `batch/704-final.patch`. 14개 파일은 그대로 들어가고, `test/unit/rpc-host-gc.guards.ts`는 변이 대상 목록에서 두 쪽을 모두 남김. **`m-unit-all`이 끝난 뒤에 넣음.** 앞서 줄 세운 `m-mutlist`와 계약 시험은 거둠: 넣은 뒤 `m-types`, `m-again`(13개), `turn-instructions`, `m-mutlist`, `m-contract` 순서로 다시 줄 세울 것.
- 06:41: 단위 시험의 실패 10개를 모두 가름. 고침 3개(t04 2개, doc-links). `no-real-trash` 3개: 시험 파일을 옮긴 뒤 Git 목록에 옛 자리가 남음(확인됨), 목록을 고침. `forced-rotation` 1개: 이 작업이 버그 750용으로 쓴 초안이 7a5c98a4의 새 규칙(글이 가는 중이면 작업 알림이 기다림, `src/hub.ts`의 `this.lines.has`)과 맞지 않음(확인됨). 750은 7a5c98a4의 몫이므로 이 파일은 `f2d8ffc61`의 것으로 되돌림. 초안은 `engine-port` 폴더에 있음. `git-guard-memory` 1개: 앞의 시험이 실패하며 남긴 일이 닫힌 저장소를 부름(추정, 다시 돌려 봄). `engine-session-end` 1개: 감시가 멈춤(추정). 조회문 1개: 704112bc의 새 커밋에 수정이 있음.
- 06:42: 단위 시험 전체 결과: 통과 8,150, 실패 10, 건너뜀 0(14분). `f2d8ffc61`을 합친 폴더에 넣음, 새 파일 16개를 Git 목록에 넣음(커밋은 아직). 줄: `m-types`, `m-again`, `turn-instructions`, `m-mutlist`, `m-contract` 두 번, `m-old24`, `m-contract` 두 번, `m-old23`, `m-contract` 네 번. 그다음 `m-746`, `m-engine-source`, `m-parked`, `m-scan`.
- 06:46(명령 102): 704112bc가 dev에 들어감(`d31dee9e5`). 내용이 이 폴더에 넣은 `f2d8ffc61`과 같음. 최신 dev와의 차이 없음.
- 06:46, 앞의 기록을 바로잡음:
  - `engine-session-end`는 감시 탓이 **아님(확인됨)**. 돌릴 파일을 `test/unit/engine-compaction-original*.test.ts`로 찾는데, 이 파일들은 `test/engine-source`로 옮겨져 없음. 목록이 비면 `bun test`가 저장소의 시험 전체를 돌림. 두 번 그랬고(06:30, 06:42 무렵), 한 번은 감시가, 한 번은 직접 멈춤. 남은 프로세스 없음, 폴더와 운영 게이트웨이 이상 없음. 엔진 세션 시험은 이제 파일마다 따로 돌아(`scripts/test-split.ts:113`) 지킬 대상이 없으므로 시험과 `timer-log.ts`를 지움. 감시는 원래 것으로 되돌림.
  - `event-type-index`: 704112bc의 수정으로 풀린 것은 일부임. 이 작업의 `src/engine/schema-guard.ts:105`가 엔진 저장소의 `gateway_meta`를 읽음(확인됨). 게이트웨이 데이터베이스에 없는 표라 시험의 "여기서 돌 수 없는 조회문" 목록에 까닭과 함께 더함. "이 작업의 조회문은 PRAGMA 세 개뿐"이라는 06:10의 확인은 잘린 출력을 보고 한 것이라 틀렸음.
  - `git-guard-memory`와 `forced-rotation`: 다시 돌려 통과. 앞 시험이 남긴 일 때문이라는 추정과 맞음.
  - `agent-isolation-t04`: 다시 돌린 작업이 엔진 자리를 넘기지 않아 실패함. 작업을 고침.
- 06:46 결과: 형식 검사 통과, 지시문 확인 7개 통과(한도 때문에 넘어간 모델도 지시문을 한 번 받음), 뮤테이션 대상 3,598곳 모두 찾음, `agent-terminal-handles` 계약 시험 8개 통과(정상으로 끈 뒤 알림이 쌓이던 결함).
- 06:51(명령 103: 다음 전수 시험은 이 작업의 차례, 08:10까지 새 충돌, 08:20까지 짧은 보고): **새 엔진끼리의 업데이트에서 도는 작업이 옮겨 가지 않는 경우를 찾음**(`update-step-handoff` 첫 시험, 답을 쓰는 동안 업데이트가 와서 명령을 뒤로 떼어 낸 때). 2분 상한까지 기다림. 원인은 아직 모름. 새 엔진은 끝났지만 알림을 넘기지 않은 명령도 센다는 차이가 있음(`detached-cell-manager.ts:382`). `step-diag`가 데몬 상태를 4초마다 기록함(`logs/step-diag/states.jsonl`). 다른 두 시험(메인이 먼저 옮김, 메인이 새 엔진에서 못 돎)은 통과.
- 06:51: 옛 데몬 정리의 물음(`list_sessions`, `get_state`)은 새 엔진의 붙기 검사에서 빠져 있음(`session-attachment-gate.ts:14, 29`). 실제 답은 `step-diag`가 함께 확인함.
- 06:51: `compaction-policy`의 Claude 경우: 새 엔진은 마지막 글 하나만 새로 보내고 앞의 글은 기록 파일에 씀(`cold-seed-frames.ts:98-113`). 압축 뒤 맨 뒤 글은 "설정 되살리기"라서 사용자의 글은 기록 파일에 있음(코드로 확인). 시험이 기록 파일을 보게 고칠 것. "문턱 바로 아래"는 `policy-two`가 두 엔진을 나란히 돌려 가름.
- 06:58: **원인 확인(버그 754로 적음):** 옛 엔진이 넘기려고 차례를 끝낸 뒤 대화를 닫기 전(이번에는 1.9초)에 게이트웨이가 상태를 물으면, 조용한 대화를 멈춘 작업(`unknown`)으로 적어 새 엔진에서 다시 열지 않았음. 추적 기록 `logs/step-trace.log`. 06:51에 적은 "끝난 명령도 센다"는 차이는 원인이 아님. 고침: `src/work.ts`의 `moving`, `src/main.ts`, 시험 `update-parked-work.guards.ts`(754). 작은 시험은 `m-again`, 진짜 엔진은 `step-diag`로 확인할 차례.
- 06:58: 명령 103의 1번: 진짜 새 엔진 데몬이 `observe`로 물은 `list_sessions`와 `get_state`에 3ms로 답함(`logs/step-diag/states.jsonl`). 2번과 3번은 `frozen-engine` 작업이 잼.
- 짧은 작업 줄(`extra.txt`): `step-trace`, `policy-two`, `m-again`, 이어서 `step-diag`, `frozen-engine`. 추적용 복사본 `engine-src-0d5f1d7d/diag-tree`는 끝나면 지울 것.

**07:01 KST (명령 104, 105는 375ae2f9의 문서 머지 예고. 그 작업이 752와 753을 씀, 이 작업은 754):**

- 버그 754의 작은 시험 통과: `update-parked-work` 9개, `work` 137개. 진짜 엔진은 `step-diag`로 확인할 차례.
- 다시 돌려 통과: `doc-links`, `event-type-index`, `no-real-trash`, `doc-tests`. `agent-isolation-t04`는 29개 통과, 파일 찾기 도구를 꺼내는 시험 2개가 남음(엔진 사본에서 이름을 내보내게 고침, 다시 돌릴 차례).
- `compaction-policy`의 Claude 경우 통과: 압축 뒤에도 사용자의 글이 정확히 한 번 전해짐.
- `compaction-policy`의 "기준 바로 아래": 요약하는 조건은 두 엔진이 같음(우리 수정의 같은 식, `context-pipeline`). 다른 점은 요약이 도는 중에 `get_entries`로 읽은 기록 한 줄의 `parentId`가 바뀐 값이라는 것(시험 3번 모두). 새 엔진은 기록을 비동기로 읽는데, 요약 뒤 앞부분을 줄이는 코드(`session-manager.ts`의 `_trimMirrorAfterCompaction`)가 같은 객체를 고침(추정, 확인 중). 게이트웨이는 이 값을 대화 기록에 저장함(`src/hub.ts:5866`).
- `compaction-recovery` 실패: 막힌 요약이 성공함(`blocked_compaction_succeeded`). 다른 모델이 대신 요약하는 새 동작(결정 표의 #9320)과 관련 있는지 확인 중.

**07:04 KST:**

- **버그 755(새 엔진, 고침):** 요약이 끝나는 순간에 읽은 기록의 `parentId`가 바뀐 값으로 나옴. 원인 확인됨(`session-manager.ts`의 `_trimMirrorAfterCompaction`이 읽는 중인 객체를 고침). 새 패치 `senpi/trim-copies-entries`(묶음의 senpi 마지막), 시험 `test/engine-source/trim-copies-entries`, 뮤테이션 시험. 패치 묶음 48개를 원본에 다시 얹어 지금 소스와 같음을 확인한 뒤 더함(파일 197개, 다른 것 0개). **엔진을 다시 묶어야 함.**
- `compaction-policy`의 "기준 바로 아래": 요약하는 조건은 두 엔진이 같음(어림 토큰에 지시문과 도구의 몫을 더함). **새 충돌 아님.** 위 버그 755가 실패의 까닭.
- `compaction-recovery`: 정한 요약 모델의 계정이 막히면 대화의 모델이 요약함(결정 표 3번, 받음). 시험을 둘로 나눔: 요약 모델만 막힘(대화의 모델이 요약, 막힌 계정에 묻지 않음) / 대화의 모델도 막힘(실패, 모델을 바꾸면 이어짐).
- `sub-task-rules`(명령 78): 9개 가운데 7개 통과. 헤비슬롯 문장은 붙음. 셀 안의 `agent()` 2개는 기본 조수에 모델을 직접 적어 거절됨(결정 표 31번, 답 기다림). 모델을 `omo.json`에서 정하게 시험을 고침. `init-deep` 시험 두 개도 같은 까닭으로 미리 고침.
- dev의 `3786f04be`(문서 두 개)를 합친 폴더에 넣음.
- 다음 `m-contract` 슬롯의 순서: `m-build`(엔진 다시 묶기), `m-again`(`agent-isolation-t04`, `trim-copies-entries`), `step-diag`(버그 754를 진짜 엔진으로), `frozen-engine`(명령 103의 2, 3번), 이어서 계약 시험 12개씩. 계약 시험 가운데 새로 묶기 전의 엔진으로 통과한 것은 마지막 전수 시험에서 새 엔진으로 다시 돎.

**07:08 KST:**

- 지시문(확인됨, `logs/turn-prompts.jsonl`): 한도 때문에 넘어간 모델은 엔진만으로는 우리 지시문을 0번 받고, 다리의 보충이 있으면 1번 받음. 도구 단계 사이에 바뀐 모델은 보충 없이도 1번 받음. `src/agent-request-rules.ts`의 설명, `CHANGELOG`, 이 표의 170번 줄을 고침.
- 버그 755의 시험: 고치지 않은 엔진에서 실패, 고친 엔진에서 통과(확인됨). 원본 줄의 기억을 옮기는 두 줄은 원래 엔진도 이 순간에 버리는 것이라 뺌. 패치 49개를 원본에 얹은 결과가 소스와 같음(파일 197개, 다른 것 0개).
- `agent-isolation-t04` 31개 모두 통과. 이로써 단위 시험 전체에서 실패한 10개가 모두 풀림(9개 통과, 1개는 대상이 없어 지움).
- 묶은 엔진 `47fc528871dfc9e7…`(177초). 위의 두 줄을 뺀 엔진을 다음 `m-contract` 슬롯에서 다시 묶음.

**07:12 KST, 명령 103의 확인을 마침:** 증거 `daemon-cleanup-103.md`. 새 엔진 데몬이 물음에 답함 / 모델을 기다릴 때 CPU 60초에 1,260ms(기준에 걸리지 않음) / 얼린 엔진은 기준 시간 뒤 멈춤으로 판단되고 SIGTERM 뒤 5.1초에 모두 꺼짐. 버그 754는 진짜 엔진으로 연속 여섯 번 통과(증거 `bug-754-moved-work.md`). 추적용 복사본 `diag-tree`는 지움.

**07:17 KST:**

- `compaction-policy` 5개 모두 통과: 버그 755의 수정이 진짜 엔진에서 확인됨. `sub-task-rules` 9개 모두 통과(명령 78 끝남).
- `compaction-recovery`: 첫 경우 통과. 둘째 경우는 시험이 "요약할 모델이 없음"을 만들지 못했음. 대화의 모델까지 막히면 엔진은 로그인이나 키가 있고 대화가 들어가는 다른 모델을 고름(`agent-session.ts`의 `_resolveCompactionModel`, `hasConfiguredAuth`). 다른 모델의 창을 대화보다 작게 고침.
- `handoff-paused-child` 5개 실패의 까닭(확인됨): 새 엔진은 배수 때 표시(`host-drain`)를 남기고 다음 엔진이 열 때 그것만 풂(senpi#7020, `_continueAfterHostRestart`). 옛 엔진의 704 패치는 표시를 아예 없앴음. 연속 여섯 번 업데이트의 기록에서 건 것과 푼 것이 짝을 이룸. 시험을 "이름 붙은 표시 하나만 남고, 새 엔진이 그것을 푼다"로 고침. 그 뒤의 검사(하위 작업이 끝나고 결과가 부모에 닿음)는 다음 실행에서 처음으로 돎.

**07:21 KST:**

- **옮긴 패치의 결함을 고침(`agent-isolation-t10`):** 등록 에이전트의 코드 찾기 도구(`ast_grep`)가 `omo-ai` 플러그인을 못 찾음(ENOENT). 소스 파일의 자리에서 여덟 단계 위를 보게 되어 있었는데, 묶으면 코드가 다른 자리로 가고, 엔진은 설정 폴더의 사본에서 돎. 엔진의 `getInstallPackageDir()`로 바꿈. 파일 자리에 기대는 다른 추가 줄은 없음(모든 패치를 훑음). `agent-code-tools` 계약 시험이 진짜 도구로 확인함. **엔진을 다시 묶은 뒤 돌릴 것.**
- `resume-release-barrier`: 붙지 않은 접속의 `abort`를 새 엔진이 거절함(senpi#7598). 제품 코드에는 이런 접속 없음. 시험의 접속이 먼저 붙게 고침.
- 통과한 계약 시험 19개 파일. 다음 `m-contract`에서 먼저 돌 것: `compaction-recovery`, `handoff-paused-child`, `resume-release-barrier`, `agent-code-tools`. 그 앞에 `m-build`와 `m-again`(`trim-copies-entries`, `agent-isolation-t10`).
- `m-old24`(옛 엔진에서 나가는 업데이트)가 슬롯을 기다리는 중.

**07:28 KST, 옛 엔진(5.1.79-zgw.24, dev의 최종본)에서 새 엔진으로 나가는 시험(`m-old24`):**

- 통과: `engine-handoff-chain` 2개(이어서 두 번 업데이트), `engine-store-raise-works` 1개(형식 22로 오른 뒤에도 지시와 보고가 닿음), `engine-store-rollback` 1개(실패한 업데이트를 되돌림), `engine-store-raise` 8개 가운데 7개.
- 실패 1개: 준비 단계. 옛 엔진의 쉬는 저장소가 닫히는 중에 스레드 도구를 부르면 `internal_error`가 나옴(추정, 닫힌 뒤에는 `gateway_schema_too_new`). 닫힌 뒤에 검사하게 고침(`closeStore`). `raise-3`이 세 번 돌려 확인함.
- 남은 옛 엔진: `m-old23`(배포된 3.0.2-beta의 엔진 5.1.79-zgw.23).

**07:31 KST, 커밋 준비(명령 107: 헤비슬롯은 이 작업이 혼자 씀):**

- 합친 폴더의 바탕은 `8739ef1b6`(분리된 HEAD). 최신 dev(`3786f04be`)와 견준 차이: 더함 342, 고침 173, 지움 151. 지울 것이 아닌데 빠져 있던 `update-background-704/62-frozen-engine.log`는 되살림(`*.log`라서 저절로 빠졌음).
- 지운 151개: 옛 엔진의 완성품(JS)에 패치를 얹어 보던 시험과 도구(`test/unit` 88, `test/mutation` 41, `test/fixtures` 20), 살아 있는 모델로 재던 `check-turn-stats`와 그 계약 시험. 같은 동작은 `test/engine-source`와 새 뮤테이션 시험이 봄. 끊긴 참조 없음(형식 검사 통과).
- 커밋 순서: 브랜치 `feat/engine-5.1.188-0d5f1d7d`를 만들고, 정확한 경로만 담고, `zigmini scan` 0을 확인하고 커밋 → `git merge -s ours`로 `origin/dev`와 이식 커밋 `8f74f0919`를 부모로 기록(내용은 이미 들어 있음) → 전수 시험. 계약 시험이 통과한 뒤에 함.
- 뮤테이션 고르기의 기준은 `3786f04be`로 바꿈.

**07:37 KST:**

- 묶은 엔진 `adefaba8298425bf…`(152초, 39,449,623바이트, 메모리 2.9GB). `trim-copies-entries`의 최종 코드와 `agent-isolation-t10`의 자리 수정이 들어감. manifest에 고정함.
- `trim-copies-entries` 4개, `agent-isolation-t10` 11개 통과(엔진 소스 시험). 코드 찾기 도구를 묶은 엔진에서 보는 것은 `agent-code-tools` 계약 시험(이번 묶음)이 함.
- 이어서 도는 순서: `m-types`, `raise-3`(`engine-store-raise` 세 번), 계약 시험 12개(`compaction-recovery`, `handoff-paused-child`, `resume-release-barrier`, `agent-code-tools` 먼저).

**07:42 KST:**

- `engine-store-raise`: `closeStore`를 넣은 뒤 세 번 모두 8개 통과(`raise-3`, 옛 엔진 5.1.79-zgw.24). 앞의 실패는 7번째 경우의 준비 단계(닫히는 중의 스레드 도구가 `internal_error`)였음. 원인은 여전히 추정이며, 세 번 통과가 뒷받침함. 이로써 `m-old24`의 네 파일이 모두 통과.
- 버그 754의 작은 시험이 수정을 뺀 코드에서 실패하는지 보는 작업(`without-754`)을 다음 `m-contract` 슬롯에 넣음. 그 앞에 `m-types`(형식 오류 2개를 고친 뒤 다시 검사).

**07:43 KST:**

- `compaction-recovery` 둘째 경우의 까닭을 바로잡음(07:17에 적은 것은 틀림). 대화의 모델이 막힌 계정인 적이 없었음. 엔진은 다시 연 대화의 모델을 마지막 답에서 정하는데(`session-manager.ts:895`), 시험이 채운 답이 모두 `fake-1`이었음. 실패 글의 값: 대화의 모델 `fake/fake-1`, 요약한 모델 `fake/fake-1`. 채우는 답이 대화의 모델을 쓰게 하고, 여는 즉시 모델을 확인하는 줄을 더함. 다른 모델의 창을 줄인 것은 그대로 둠(대화의 모델이 막히면 들어갈 수 있는 다른 모델이 요약하므로 필요함, 코드로 읽음).

**07:44 KST, 명령 108(버그 756, 작업 b9a61fd2):** `test/e2e/smoke.ts`는 `ZGW_URL`이 없으면 운영 게이트웨이에 글을 보냄. `host/omo-check/check.ts --nightly`는 실패하면 `ZGW_TRUSTED_URL`이 없을 때 폰에 알림을 보냄. 직접 돌릴 때는 두 값을 꼭 격리된 주소로 줄 것. 이 작업에서 고치지 않음. 다음 새 번호는 757.

**07:59 KST(명령 119까지 받음):** 여쭌 카드의 답을 모두 받음. 받음: 손상된 요약, 글쓰기 모델, 어려운 일 깊이, 기본 조수의 모델, 동영상 읽기(`openai-completions` 방식의 모델은 동영상을 받지 못함).

- 옛 엔진에서 나가는 시험: `m-old24`와 `m-old23`(배포된 엔진)의 네 파일 모두 통과.
- 버그 754의 작은 시험은 수정을 뺀 코드에서 실패하고 고친 코드에서 통과함(`without-754`).
- 명령 112의 3번: `git`과 `github` 스킬 본문에 AI 표시를 넣으라는 글이 없음. 엔진이 읽을 때 덧붙이던 글은 `git-master-original` 패치가 끔. `git-master-attribution` 계약 시험 2개 통과(직접 읽기, 하위 작업의 `load_skills`). 옛 이름의 경로로 읽으면 엔진이 새 스킬로 돌림(`components/git-master/index.ts:44-55`), `load_skills`의 옛 이름은 `git`으로 바뀜(`skill-name-aliases.ts:6`).
- 커밋 전에 할 것: 담아 둔 내용(staged) 19개에 부딪침 표시가 남아 있음. 작업 폴더에는 없음. 모두 다시 담고 `git grep --cached`로 표시가 0개인지 볼 것.
- 다음: 거절된 글(하위 작업) → 엔진 묶기 → 새 계약 시험(`stop-session`) → 남은 계약 시험 → 746 반복 → 엔진 원본 시험 → 따로 두는 시험 → 뮤테이션 → 커밋 → 전수 시험.

**08:05 KST (명령 119까지 받음):**

- **새 충돌, 답을 기다림(08:03에 알림):** 새 엔진은 "Init-deep" 카드를 `interactive` 대화에서만 띄움(`init-deep-advisor/component.ts:140`). 게이트웨이의 작업은 `worker`라서 카드가 안 뜸. `init-deep-run-claim`의 한 경우가 이 때문에 200초를 기다리다 실패함(코드로 확인, 이 줄을 빼고 돌려 보지는 않음). `init-deep-work`도 같은 까닭으로 실패할 것으로 봄(추정). 답이 오면: 막기는 `init-deep-advisor` 패치의 한 줄과 시험, 받기는 시험의 기대를 까닭과 함께 고침.
- 같은 종류의 빈틈을 찾음: 우리 수정이 겹치는 omo 파일 87개에서 새로 생긴 "그만두기" 줄을 옛 엔진과 견줌. 나머지는 이미 정한 하위 작업·스레드의 변화이거나, 게이트웨이가 켜지 않는 설정(`contextFiles.agentDirOnly`, 온보딩)임. senpi 쪽 파일은 아직 이 방법으로 보지 않음.
- 다음 `m-contract` 슬롯: `m-again`(`omo-stop-session-work`, `work-watch`), `m-types`, `m-build`(중간 묶기), `c-one`(`stop-session` 계약 시험). 최종 묶기는 거절된 글의 수정(하위 작업 `st_01a2a51f`, 폴더 `senpi-refusal`)을 합친 뒤.

**08:08 KST:**

- 결정 32(명령 120): 작업에서도 Init-deep 카드를 띄움(**지금처럼 둠**). 새 엔진의 조건 한 줄(`component.ts`의 `sessionKind !== "interactive"`)을 `init-deep-advisor` 패치에서 뺌. 하위 작업에는 그대로 뜨지 않음. 시험: `engine-source/init-deep-advisor`에 하나 더함. 계약 시험 `init-deep-run-claim`, `init-deep-work`는 바꾸지 않고, **최종 묶기 뒤에** 다시 돌림(지금 엔진에서는 실패가 맞음).
- 우리 수정이 겹치는 파일의 새 조건: omo 87개 파일과 senpi 189개 파일을 견줌. 세션 종류·화면·권한을 보는 줄은 12개, 새 충돌은 없음. 권한 카드의 `noAnswerer`는 답할 사람을 따로 정한 실행에만 걸리고 게이트웨이는 그렇게 열지 않음.
- 이미 돌려 통과: `omo-stop-session-work` 6개, `work-watch` 35개.

**08:12 KST:**

- 결정 28(명령 118), 패치 `senpi/refusal-narrow`(senpi의 마지막, 파일 6개): 첫 거절은 마지막으로 받아들여진 답 뒤에 더해진 것만 빼고, 그 자리에 안내("앞의 내용이 거절되어 빠졌다. 다시 하기 전에 파일과 Git을 먼저 보라")를 넣음. 받아들여진 답 없이 이어진 거절은 차례를 통째로 뺌. 두 번째인지는 저장된 글로 정하므로 엔진을 다시 켜도 같음. 받아들여진 도구 호출은 남기고 그 뒤의 결과만 비움(짝이 갈라지지 않음). 요약과 옛 대화에도 같은 함수를 씀. 스스로 시작하는 차례는 세 번째 거절에서 늦어도 멈춤. 원본의 틈 하나(`toolUse`로 끝난 거절을 세지 않음)도 고침.
- 시험 15개(`engine-source/refusal-narrow`)와 뮤테이션 시험을 씀. **아직 돌리지 않음.** 남는 답의 수는 `refusal-kept`가 사본으로 셈.
- 알고 남긴 것: 엔진 원본 저장소의 시험 `7989-policy-refusal-turn-scoped-fallback.test.ts`의 세 경우는 안내가 더해져 기대가 달라짐(우리는 그 시험을 돌리지 않음). 거절을 센 수(멈추기 위한 것)는 메모리에 있고, 이미 건 멈춤은 저장됨.
- `stop-session` 계약 시험의 첫 실패는 시험의 잘못(묶음 도구는 셀 안에서만 부를 수 있음). 고침.
- 다음 `m-contract` 슬롯의 순서: `m-again`, `refusal-kept`, `m-types`, `m-build`(최종 후보), `c-one`(최종 묶기 뒤에 볼 시험 5개).

**08:15 KST:**

- `refusal-narrow` 첫 실행: 고친 엔진의 시험 16개 가운데 14개 통과. 남은 2개는 스스로 시작하는 차례를 멈추는 수를 세는 부분(하위 작업 `st_01a2a51f`가 원인을 봄). 운영 세션 사본의 거절된 차례 2개: 답 30개 중 29개, 14개 중 13개가 남음. 안내는 하나씩, 갈라진 도구 호출 0개(`refusal-kept`).
- `init-deep-advisor` 37개 통과(작업에 카드가 뜨는 시험 포함).
- **한꺼번에 멈춤에서 결함을 찾아 고침:** 셋(하위 작업, 일 나눠 주기, 그 일꾼)은 모두 멈췄는데 일꾼 하나를 "멈추지 못함"이라고 답했음. 같은 하위 작업을 끝내는 요청이 겹치면 두 번째가 앞의 결과를 기다리지 않고 바로 답하기 때문(`host-session-cancel.ts`의 `previous?.current()`). 두 번째가 앞의 결과를 함께 받게 함(`steering/controls.ts`, 패치 `omo/stop-session-work`). 시험과 변이 2개를 더함.
- `provider-retry-resume-native` 1개 실패: 시험 도구의 오판(`test/fixtures/one-engine.ts`). 묶은 엔진은 모듈을 자기 묶음 안에 가지므로 늘 다른 엔진으로 보였음. 불러온 묶음 파일의 설치 폴더로 가려내게 고침.
- **최종 묶기 전 남은 것:** `refusal-narrow`의 2개.

**08:20 KST (명령 120까지 받음):**

- 최종 후보 엔진: `81c4305cf2305b7d…`, 39,451,055바이트, 묶기 147초. 운영자의 답으로 고친 다섯 가지(느린 명령, 할 일 목록, Init-deep 카드, 한꺼번에 멈춤, 거절된 글)가 모두 들어 있음.
- 이 엔진으로 통과: `stop-session` 1개, `sub-task-rules` 9개, `work-refusal` 1개.
- `init-deep-run-claim`: 작업에 카드가 떴고 "지금 실행"의 지시가 작업에 들어간 것을 대화 기록으로 확인함. 그 뒤에 멈춘 까닭은 시험의 가짜 모델이 새 엔진의 지시 문장(경로 대신 스킬 이름)을 몰랐기 때문. `test/fixtures/init-deep-model.ts`를 고침. 시험의 기대는 바꾸지 않음. 두 Init-deep 시험을 다시 돌릴 것.
- `refusal-narrow`의 남은 2개는 시험의 잘못(엔진이 첫 글 앞에 환경 글을 붙임, `toolUse`에 도구 호출이 없으면 엔진이 `stop`으로 바꿈). 시험을 고침, 엔진은 그대로. 다시 돌릴 것.
- 새 계약 시험 `slow-command`를 씀(메인과 하위 작업에 헤비슬롯 판단 글이 들어가고, 끄면 빠짐). 아직 돌리지 않음.
- 줄: 지금 줄이 끝나면 `queue-final.log`에 `m-contract` 2번, `m-746`, `m-engine-source`, `m-parked`, `m-mutation`(기준 `mutation-base.txt`, 상한 3시간)이 차례로 돎. 그 뒤에 커밋, 최신 dev 합치기, 전수 시험.

**08:27 KST:**

- 아침 보고를 08:24에 보냄(command_seq 120).
- 통과(최종 후보 엔진 `81c4305c`): `refusal-narrow` 30개, `omo-stop-session-work` 8개(겹친 끝내기 포함), `one-engine` 5개, 계약 시험 `init-deep-run-claim` 2개와 `init-deep-work` 1개. 형식 검사 새 오류 0개.
- `required-question-resume-guards` 15개 실패: 새 엔진(원본도 같음)이 함수를 둘로 나누고 인자 차례를 바꿈(`ask-user/resume.ts:184`, `extension.ts:70-72`). 시험이 옛 차례로 불렀음. 부르는 방법만 고침. 다시 묻는 조건은 옛 엔진과 뜻이 같아 기대는 그대로. 엔진을 껐다 켜는 `required-question-restart` 2개는 통과.

**08:30 KST:**

- `required-question-resume-guards` 16개 통과(고친 뒤).
- `thinking-scope` 2개 실패: 시험이 게이트웨이가 연 대화에 붙지 않은 접속으로 명령을 보냄(senpi#7598). `attach_session`을 먼저 부르게 고침. 다시 돌릴 차례.
- `slow-command`: 알림은 도구 결과 바로 뒤에 대화 기록으로 남았는데, 가짜 모델이 본 첫 요청에는 없었음. 추정: 알림이 줄에 들어가기 전에(`sendCustomMessage`가 머리글 저장을 기다림) 다음 요청이 먼저 나가고, 알림은 그다음 요청에 들어감. 원본 엔진도 같은 길. 시험이 알림이 든 요청을 기다리게 고침. `TEMP_DIAG` 줄로 확인한 뒤 **그 줄을 지울 것**.

**08:33 KST:**

- `versions`: 시험 도구가 omo의 우리 표시(`-zgw.1`)만 떼고 senpi의 표시(`.zgw.1`)는 떼지 않았음. 이 시험에서만 떼게 고침(`omo-plugin`은 표시가 든 버전을 견주므로 공용 도구는 그대로). 게이트웨이 코드에는 senpi 버전을 원본 번호와 견주는 곳이 없음(확인함).
- `thinking-scope` 두 번째 실패: 붙인 접속이 남아 메인의 새 세션 열기가 끝나지 않은 것으로 봄(추정). 필요한 동안만 붙었다 `release_attachment`로 떼게 고침. 다시 돌릴 차례.
- 커밋 전 점검: 바뀐 파일 566개에 홈 경로, 계정 이름, 토큰, 부딪침 표시 0개. 더한 줄에 호칭 0개. 담아 둔 내용(staged)의 부딪침 표시 19개는 커밋 때 다시 담아야 함.

**08:36 KST, 완료 조건과 증거:**

- 엔진 수정 67개(senpi 51, omo 16) 모두 시험이 있음. 뮤테이션 시험은 66개에 있음. 없는 하나는 `question-chat-input`(코드를 빼기만 해서 바꿀 줄이 없음. 까닭은 시험 파일에 있음).
- 선행 수정의 시험: 722 `unit/gc.guards.ts`, 723 `unit/engine-install.test.ts`, 724 `unit/schema-guard`, 725 `unit/omo-check-engine`와 `omo-check-maintenance`. 637은 원인이던 기반 엔진이 없어져 시험도 없앰(단위 시험 전체 통과가 증거).
- 새로 찾은 버그의 시험: 749 `runtime-generations`와 `session-held-open`, 754 `update-parked-work`, 755 `trim-copies-entries`.

**08:38 KST, `slow-command`의 원인(코드와 실행으로 확인, 08:30의 추정은 틀림):**

- 알림은 `triggerTurn: false`로 보내므로 도는 차례에 끼우지 않고 대화 기록에만 더함(`agent-session.ts`의 `isStreaming && triggerTurn !== false`). 원본 5.1.188과 옛 5.1.79가 같은 코드이고 우리 수정과 관계없음.
- 엔진은 도구가 끝날 때마다 대화를 다시 읽어 다음 요청을 만듦(`prepareNextTurnWithContext`). 그래서 차례가 이어지면 그다음 요청에 실린다고 읽었으나 **틀림**(08:45에 바로잡음).
- 첫 시험이 실패한 까닭: 가짜 모델이 바로 답하고 차례를 끝내 실릴 요청이 없었음(받은 요청 1번을 확인). 가짜 모델이 짧은 명령을 한 번 더 부르게 고침. 임시 줄 `TEMP_DIAG`는 지움.

**08:40 KST, 명령 123(배포 작업 59756b65이 3.1.0-beta를 먼저 냄):**

- 버그 754의 수정이 지금 엔진용으로 먼저 dev에 들어감. 최신 dev를 합칠 때 754의 코드, 시험, 노트는 dev의 것을 쓰고, 새 엔진에 필요한 것(`whileAttached` 등)만 남길 것.
- 배포 뒤 dev에는 버전 3.1.0-beta, versionCode 62가 있고 CHANGELOG의 Unreleased가 비워짐. **이 작업의 항목은 새 Unreleased에 둘 것. 3.1.0-beta 절에 섞지 말 것.**
- 전수 시험 전에 3.1.0-beta(엔진 5.1.79-zgw.24) → 새 엔진의 업데이트가 시험에 들어 있는지 확인할 것(`m-old24`의 네 파일).
- 이 폴더(`engine-merge-0d5f1d7d`)를 지우거나 옮기지 말 것. 배포 작업이 읽음.
- 무거운 명령은 한 번에 하나만. 뮤테이션은 배포 뒤로 미뤘다가 명령 124로 되돌림(지금 헤비슬롯은 뮤테이션을 전체의 절반까지만 돌림).

**08:45 KST:**

- 계약 시험 94개 파일 가운데 91개 통과(`thinking-scope`, `versions`, `work-routing` 13개 포함). 남은 것: `slow-command`, `work-stop-evidence`, `update-step-handoff`.
- **`slow-command`, 답을 기다림(08:39에 알림):** 도는 차례의 다음 요청은 그 차례가 들고 있던 대화로 만들고, 요약했을 때만 기록에서 다시 읽음(`prepareNextTurnWithContext`의 `turn.context.messages`). 그래서 `triggerTurn: false`로 기록에만 더한 알림은 **다음 차례부터** 모델에 닿음. 원본의 동작. 명령을 하나 더 부른 뒤의 요청에도 알림이 없는 것을 실행으로 확인함. 가) 바로 전하게 고침(권함): `slow-command-reminder` 패치에서 `triggerTurn: false`를 뺌, 지금 시험이 그대로 맞음, 다시 묶음. 나) 원본 그대로: 시험이 다음 차례의 요청을 보게 고침.
- `work-stop-evidence` 1개: 새 엔진이 셀의 종류를 `eval` 대신 `eval_cell`로 적음. 게이트웨이와 화면은 이 이름을 해석하지 않음(찾아서 확인). 시험의 한 줄을 고침.
- 줄: `m-contract`의 마지막 파일 `update-step-handoff`(08:39에 도는 중, 3개 통과) → `m-746` → `c-one`(`work-stop-evidence`)과 `m-types` → `m-engine-source` → `m-parked`. 뮤테이션은 배포 뒤.

**08:50 KST, 명령 124:**

- **느린 명령 알림을 바로 전하게 고침**(결정 25에 더함, 패치 `senpi/slow-command-reminder`). 부모 셀이 아직 도는 중이거나 명령을 직접 부른 때는 도는 차례에 끼움(`deliverAs: "steer"`). 뒤로 넘긴 셀 안의 명령이 끝난 때는 원본처럼 기록에만 남김: 그때는 차례가 끝났거나 마지막 답을 쓰는 중일 수 있어, 끼우면 답이 한 번 더 나옴. 1분에 한 번 상한은 그대로.
- 시험 `engine-source/slow-command-delivery`(진짜 대화, 시험용 모델): 바로 다음 요청에 한 번 실림, 기다리던 사용자 글과 같은 요청에 함께 실림, 쉬는 대화를 깨우지 않고 다음 차례에 실림, 마지막 답을 쓰는 중에 도착해도 답이 한 번. 앞의 둘은 고치지 않은 엔진에서 실패해야 함. 뮤테이션 시험 있음. 계약 시험 `slow-command`는 명령 바로 다음 요청을 봄.
- 줄: `m-746`의 맨 앞에서 `m-again`(위 시험), `m-types`, `m-build`(**최종 후보를 다시 묶음**), `c-one`(`slow-command`, `work-stop-evidence`)이 돌고, 그 새 엔진으로 746의 20번 반복. 이어서 `m-engine-source`, `m-parked`, `m-mutation`.
- 최신 dev 합치기는 배포가 끝난 뒤 한 번만(npm 발행 예상 10:45, 늦어도 11:45). 전수 시험은 그 합친 트리에서.
- 다음 progress에 적을 것: 느린 명령 알림의 결과(답이 두 번 나오는지 포함), 전수 시험과 dev 머지의 새 예상 시각, 앞 보고의 "746 반복이 돌고 있음"은 틀렸음(그때는 시작 전).
- `update-step-handoff`: 11개 가운데 10개 통과. 실패: 시간 한도로 도는 `eval`을 끊을 때 작업이 60초 안에 새 엔진에서 열리지 않음. 옛 엔진은 시험이 도구를 풀어 준 직후(약 62초)에 꺼짐. 추정: 끊긴 셀이 도는 것으로 남아 이동이 기다림(`awaitsCellsForHandoff`, 상한 120초). (09:00에 확인: 이 추정은 틀림. 아래.)

**09:00 KST(명령 127까지 받음):**

- **느린 명령 알림:** 다시 묶은 최종 후보 엔진 `3ccf0a37…`에서 계약 시험 `slow-command` 통과, `work-stop-evidence` 6개 통과. 엔진 시험 `slow-command-delivery` 8개 통과.
- **새 차이(결정 33, 답: 새 엔진 방식을 받음, 명령 135):** 새 엔진은 `on_timeout: "error"` 셀도 60초가 지나거나 새 글이 오면 뒤로 넘김(senpi#9412, `eval-request.ts:95`). 지금 엔진은 끝까지 차례를 붙잡음(`run-eval-cell.ts:38`). 권함: 받음. 검토 문서에 없던 항목.
- `update-step-handoff`의 실패는 이 차이 때문: 이동 요청에 셀이 0.5초 안에 뒤로 넘어가 끊을 도구가 없었고, 이동은 셀을 120초까지 기다림. 시험의 뒷부분을 "셀이 한도를 넘으면 기다리지 않고 옮겨 감"으로 고침(셀 한도 3초). 도구를 끊는 길은 `engine-source/update-background`가 봄. 다시 돌릴 차례.
- **확인할 것:** 셀을 기다리며 쉬는 작업이 업데이트로 셀을 잃으면 그것을 아는지. **앎(08:55에 확인).** 옮겨 간 새 엔진에서 작업이 "Detached eval cell … cancelled" 알림을 받고 스스로 이어 감(파일 쓰기, 진행 보고). 고칠 것 없음. 임시 시험은 지움.
- **버그 754(명령 126):** 이 묶음에 그대로 둠. 노트를 고침: 새 엔진은 폴더 읽기를 기다린 뒤 닫기로 정하므로(`drainOnce`) 차례 끝과 닫기 사이에 틈이 있음. 지금 엔진은 한 번에 처리해 틈이 없음(작업 59756b65가 실행으로도 확인). `bug-754-moved-work.md`에도 같은 내용을 더할 것.
- 버그 746 반복: 12번까지 모두 통과(08:50).
- 최신 dev 합치기: npm 발행(예상 09:30, 늦어도 10:30) 뒤 한 번. `release/3.1.0-beta`는 문서와 버전 6개 파일.

**08:55 KST(명령 128까지 받음, 시각은 벽시계):**

- **버그 746 반복 끝:** 최종 후보 엔진 `3ccf0a37…`에서 20번 모두 통과(`m-746`).
- dev가 `998a6c10a`(3.1.0-beta, 문서와 버전 6개 파일)로 움직임. **합치는 방법:** npm 발행 뒤 `bun batch/merge-dev.ts <이 폴더> 00c43068dc803136a47409e91074e36bbfe92949 <그때의 origin/dev> apply`, 그다음 `batch/mutation-base.txt`를 새 커밋으로 바꿈. 이미 나간 CHANGELOG 절은 dev의 글 그대로, 이 작업의 줄은 모두 새 Unreleased에 감. 그냥 합치면 이 작업의 두 줄이 3.1.0-beta 절에 섞이므로 git의 자동 합치기를 쓰지 말 것.

**08:58 KST(명령 129까지 받음):**

- 최신 dev(`998a6c10a`)를 npm 발행 전에 합쳐도 됨. `update-step-handoff`가 끝나는 대로 `merge-dev.ts … apply`.
- **npm 발행 알림(예상 09:15, 늦어도 10:00)까지 `test/unit/fresh-install-check.test.ts`를 돌리지 말 것**(포트 18640~18645, 버그 644). 단위 시험 전체와 문서 시험 묶음에 들어 있으므로 전수 시험은 그 뒤에 시작.

**09:01 KST:**

- **최신 dev(`998a6c10a`, 3.1.0-beta)를 합침.** 부딪친 곳 0개. 나간 CHANGELOG 절은 바뀌지 않음(더한 줄 23, 지운 줄 0). `mutation-base.txt`를 새 커밋으로 바꿈.
- **계약 시험 묶음 끝:** 목록의 파일이 모두 통과. `update-step-handoff` 11개, 다시 묶은 엔진 `3ccf0a37…`에서 `slow-command`, `work-stop-evidence`. 다른 파일은 앞의 후보 엔진에서 통과한 것이고, 최종 엔진으로는 전수 시험이 다시 봄.
- 남은 줄: `m-engine-source`(도는 중) → `m-old24` → `m-scan`(미리 보기) → `m-parked` → `m-mutation`. 그 뒤 커밋, 전수 시험(npm 발행 알림 뒤).

**09:05 KST:**

- **엔진 원본 시험 끝:** 통과 1,673개, 실패 0개, 건너뜀 0개. 증거 `engine-source-tests.md`.
- `m-parked`(`m-old24` → 보안검사 미리 보기 → 따로 두는 시험)는 배포 작업의 npm 발행 뒤에 차례를 받음. `m-old24`의 07:26 기록에 있는 실패 1개는 옛 실행이고, 07:55 무렵의 실행에서는 네 파일이 모두 통과했음.

**09:10 KST:**

- **3.1.0-beta(엔진 5.1.79-zgw.24) → 최종 후보 엔진의 업데이트와 되돌리기 통과**(`m-old24`, dev를 합친 트리): `engine-handoff-chain` 2개, `engine-store-raise` 8개, `engine-store-raise-works` 1개, `engine-store-rollback` 1개.
- **보안검사 미리 보기: 2건 걸림, 커밋하지 않음.** `private-term` `test/engine-source/init-deep-advisor.guards.ts:129`(지어낸 임시 폴더 이름), `credential-assignment` `test/engine-source/omo-stop-session-work.guards.ts:36`(함수 인자의 모양). 실제 비밀 값은 없음. 규칙과 허용 목록은 그대로 두고 시험 코드 두 줄을 고침. `m-mutation`의 앞에서 두 시험, 형식 검사, 보안검사를 다시 돌림. **커밋은 보안검사가 0건일 때만.**

**09:12 KST:**

- CHANGELOG의 동영상 문장을 바로잡음. 앞의 "Claude와 ChatGPT 로그인은 영향 없음"은 확인하지 않고 쓴 것이었음.
  - 확인함(코드): 새 엔진의 `openai-completions.ts`에는 동영상을 보내는 코드가 없음. 두 엔진의 Claude 모델 목록에는 동영상이 없어 Claude는 그대로임.
  - 확인함(코드): 이 방식으로 동영상을 받는다고 적힌 모델은 bai의 15개(`providers/data/bai.json`)와 사용자가 `models.json`에 직접 적은 모델.
  - 확인하지 않음: 새 엔진의 GPT-6.3 Astra 목록에 동영상이 새로 있음(`openai-responses`). ChatGPT 로그인에도 적용되는지는 보지 않아 문장에서 뺌.

**09:14 KST(명령 133까지 받음), 이 맥의 업데이트 준비(명령 132):**

- 뮤테이션부터의 줄을 엔진과 떼어 냄: `batch/queue-detached.sh`(부모 launchd, pid는 `batch/done/.pid`, 기록 `logs/queue-detached.log`). 옛 줄(`queue-final.log`)의 `m-mutation`은 빈 작업으로 바꿈. 진짜는 `m-mutation-final`(앞에서 `m-again`, `m-types`, `m-scan`을 먼저 돌림).
- 새 줄은 옛 줄과 `m-parked`가 끝나기를 기다림. `m-parked`가 업데이트로 끊겨 결과가 없으면 그것부터 다시 돌림. 끝난 작업은 `batch/done/<작업>`에 남고, 다시 시작해도 건너뜀. 무거운 명령이 시작하지 못하면 20초마다 다시 넣음(10분까지).
- **업데이트 뒤 이어받는 방법:** `batch/done/`과 `logs/queue-detached.log`를 보고 끝난 것은 되풀이하지 않음. 줄이 없으면(`.pid`의 프로세스가 없으면) 같은 명령을 세 번째 인자 0으로 다시 띄움. `zigmini doctor --fix`는 실행하지 않음(버그 735).
- npm 발행 끝(09:09). `fresh-install-check`를 돌려도 됨. 배포 작업의 증거와 CHANGELOG가 dev에 더 들어오므로 커밋 전에 `merge-dev.ts`를 한 번 더 돌릴 것.

**09:16 KST(명령 134까지 받음):**

- 09:13에 main에 "업데이트해도 됨"을 알림. 도는 하위 작업과 묶음 실행 없음.
- **따로 두는 시험의 실패 1개:** `agent-collaboration-gaps-engine`의 Q-13. 첫 번째 답이 `unknown`, 두 번째 답이 `queued`로 남아 시간 초과.
  - 추정(코드로 읽음): 답을 A의 대화에 붙이는 동안 A에게 사용자 글이 오면 `hub.ts`의 `collaborationSession().current()`가 거짓이 됨(마지막 글 번호를 견줌). `collaboration-session.ts:134`가 이미 `claim`한 뒤에 `native_binding_unavailable`로 그만두고, 답은 `unknown`으로 남아 다음 답들도 막힘. 이 코드는 이 작업이 고치지 않았고, 등록 에이전트 기능은 모든 설치에서 잠겨 있음.
  - 원래 시험은 첫 번째 답이 닿은 것을 기다린 뒤 두 번째 글을 보내게 고침(정의가 바뀌는 경우를 보는 시험의 기대는 그대로).
  - 임시 시험 `test/contract/zz-reply-overlap.contract.test.ts`가 일부러 겹치게 해서 확인함. **커밋 전에 지울 것.** 재현되면 노트 버그 757로 적고 main에 알림(이번에 고치지 않음). 재현되지 않으면 원인을 다시 찾음.
  - 둘 다 `m-mutation-final`의 앞에서 `c-one`으로 돎.

**09:18 KST:**

- 최신 dev `61487eeb3`(배포 증거와 CHANGELOG, 26개 파일)를 합치고 담음. `mutation-base.txt`를 이 커밋으로 바꿈.
- **담을 때 주의:** dev의 증거에 `.log` 파일 8개가 있고 git이 무시해서 처음에는 빠졌음(그대로 커밋하면 dev의 증거를 지움). `git add -f`로 담음(`batch/ignored-paths.txt`). 다시 합치면 `git diff --cached --name-only --diff-filter=D <dev>` 가운데 디스크에 있는 파일이 0개인지 볼 것.
- dev에 대해 지우는 파일 151개는 모두 설치된 JS에 패치를 붙이던 옛 방식의 시험과 도구.

**09:20 KST(명령 135까지 받음):**

- **결정 33, 긴 명령 대기(senpi#9412): 새 엔진 방식을 받음.** 만든 수정 없음. 확인한 시험: 계약 시험 `update-step-handoff`(셀이 이동 요청에 뒤로 넘어가고, 한도를 넘으면 기다리지 않고 옮겨 감). CHANGELOG에 적음. 열린 엔진 카드 없음.
- 운영자가 이 맥의 업데이트(3.0.2-beta → 3.1.0-beta)를 허가함. `m-parked`가 끝나면 main이 시작함. **그 뒤에는 엔진에 붙은 긴 명령을 새로 띄우지 말 것.** 떼어 낸 줄(pid 5996)만 둠.

**09:26 KST, 따로 두는 시험의 실패(30번째 파일까지 9개):**

- `agent-native-children` 3개: 시험이 기본 조수를 부르면서 모델을 직접 적었고, 새 엔진이 거절함(결정 31, 받음). 설정 파일(`agents.<이름>.model`)로 정하게 고침. 부모에게 없는 모델을 막는지 보는 기대는 그대로.
- `agent-skill-registry` 5개: 1) 새 `visual-qa` 스킬의 글에 `librarian`이 없음. 2) `show_html_page`의 답이 "보여 주었음"에서 "이 화면에는 보여 주지 않았음"으로 바뀜(4개).
- **새 차이, main에 알릴 것(senpi#7345):** 새 엔진은 화면이 `inline_html`을 알릴 때만 "보여 주었음"이라고 답함. 웹과 앱에는 HTML 페이지를 대화 안에 띄우는 코드가 없으므로(찾아서 확인) 옛 엔진의 답이 사실과 달랐음. 권함: 받음.
- 고친 두 파일도 `c-one`에서 다시 돎(`m-mutation-final`의 앞).

**09:30 KST(명령 135까지 받음):**

- **따로 두는 시험 끝(09:28): 41개 파일, 실패 10개, 까닭을 모두 읽음.** 앞의 9개에 더해 `agent-tool-resume`(안의 `agent-tool-origin.contract.inproc.ts` 2개): 새 엔진에 옮기며 비동기가 된 `acceptAgentToolContinuation`과 `_checkAgentToolStart`를 시험이 기다리지 않음. `await`를 더함. 기대는 그대로.
- 떼어 낸 줄이 이어받음(부모 launchd). `m-mutation-final`의 앞에서 `m-again`(통과), `m-types`(통과), `m-scan`, `c-one`(`zz-reply-overlap`, 고친 네 파일)이 돌고, 이어서 뮤테이션.
- 고친 네 파일이 통과하면 따로 두는 시험은 그 네 파일의 결과로 채움. 나머지 37개 파일은 09:28의 실행에서 통과.
- 09:29 보안검사 미리 보기: **0건, 종료 코드 0**(고친 뒤).

**09:32 KST:**

- **버그 757 확인됨:** 겹치게 한 임시 시험이 Q-13의 실패와 같은 상태를 재현함(첫 번째 답 `unknown`, 두 번째 답 `queued`, `native_binding_unavailable`). 노트에 적음. 이 작업에서 고치지 않음(이번에 바꾸지 않은 코드, 잠긴 기능). 임시 시험은 `bug-757-reply-overlap.contract.ts.txt`로 옮기고 지움.
- 셀 실행 환경이 09:30에 새로 시작됨(변수가 사라짐). 떼어 낸 줄(pid 5996)은 그대로 돎.

**09:33 KST, 이 맥의 업데이트(3.0.2-beta → 3.1.0-beta) 뒤:**

- 떼어 낸 줄(pid 5996)은 끊기지 않았고 도는 시험도 이어짐. 겹쳐 뜬 무거운 명령 없음. 되살아난 옛 감시는 끔.
- `agent-native-children`의 두 번째 실패 2개: 새 엔진에서는 기본 조수도 `bash`를 코드 셀 안에서만 부름(셀 밖의 호출은 "Tool bash not found"). 시험이 셀 안에서 부르게 고침. 보는 것(부모의 제한 폴더, 허락을 거둔 뒤 돌지 않음)은 그대로. `c-one`의 끝에서 다시 돎.

**09:37 KST:**

- **따로 두는 시험 끝:** 41개 파일 모두 통과(네 파일은 시험을 고친 뒤 다시 돌림). 증거 `parked-tests.md`.
- `agent-native-children`: 새 엔진은 기본 조수의 `bash`도 셀 안에서만 부르므로 시험이 셀을 거치게 고침. 제한된 폴더와 허락을 거둔 뒤의 거절을 보는 기대는 그대로.
- 이 맥의 업데이트로 감시가 다시 시작됨. 떼어 낸 줄(pid 5996)은 끊기지 않음. 이어서 뮤테이션.

**09:42 KST, 뮤테이션의 첫 실패:**

- `agent-collaboration-admission`: 예약을 푸는 함수에 `saved.state !== "reserved"` 확인이 두 번(기록을 읽기 전과 뒤) 있어 앞의 것을 바꿔도 잡히지 않음(`host/omo-bridge/agent-collaboration.ts`). 겹친 앞줄을 빼고, 변이가 남은 확인을 보게 함. 읽는 동안 바뀌는 경우의 시험을 하나 더함.
- 다시 돌릴 것: `m-mutation-redo`(이름은 `batch/mutation-redo.txt`), `m-after`(단위 시험, 형식 검사, 에이전트끼리 주고받는 계약 시험 17개, 보안검사). 뮤테이션이 끝난 뒤 새로 떼어 낸 줄에 넣음.
- **완료 조건 확인:** 흡수 후보 6개(runtime-compat, detached-child-answer, opus-5-6, cli-login-url, table-model-missing, child-engine)는 옮기지 않았고, 고치지 않은 새 엔진의 시험 `upstream-*`이 09:02에 모두 통과함.
- 저장 형식 8가지: 3, 4, 7번의 "돌릴 차례"는 옛 기록. `engine-store-raise` 8개가 09:07에 최종 엔진에서 통과함(`m-old24`).
- 남은 확인: 계획서 6.4절의 `check-omo.sh <후보>`를 최종 엔진으로 돌린 기록이 없음. 격리 홈에서 돌릴 것(`--accept`, `--nightly` 없이).
- 작업 `m-check-omo`를 만듦(격리 홈, 최종 산출물 `ZIGMINI_ENGINE_ARTIFACT`, 알림 주소는 닫힌 포트).
- **뮤테이션 뒤의 줄:** `sh batch/queue-detached.sh <SRC> <MRG> 0 m-survey m-mutation-redo m-after m-check-omo`를 떼어 내 띄움 → 결과 확인 → 최신 dev 확인, 보안검사, 커밋 → `m-testall`.

**09:50 KST, 뮤테이션의 실패 2와 3(모두 시험의 빈 곳, 제품 코드는 고치지 않음):**

- `agent-isolation-t18`(시드 595251925): 멈춤 영수증을 찾는 조건의 `&&`를 `||`로 바꿔도 잡히지 않음(`src/work-watch.ts`의 `storedStopReceipt`, 이 작업이 바꾼 줄은 아님). 다른 멈춤의 영수증과, 작업이 같은 이름으로 올린 보고를 영수증으로 치지 않는 경우를 더함.
- `agent-isolation-t19`(시드 512002100), 변이 3개:
  - 새 도구 5개(`thread_restart`, `thread_retract`, `stop_session`, `devices`, `harnesses`)의 "허락 불가" 표시. 단위 시험 `agent-tool-catalog`은 보고 있었고, 뮤테이션 감시의 목록에 없었음. 더함.
  - `workspaceIssued`(`host/omo-bridge/agent-control.ts`, 이 작업이 바꾼 줄은 아님). 작업 폴더를 정한 뒤에 늦게 나타난 스킬이 묶음을 바꾸지 않는 경우를 더함.
- 고친 세 파일은 뮤테이션이 끝난 뒤 `m-mutation-redo`에서 **실패한 시드를 먼저 되풀이하고** 새 시드로 한 번 더 돎. 단위 시험은 `m-after`의 `m-again`에서 돎.

**09:53 KST, 뮤테이션의 실패 4(`bridge-async-session-reads`, 이 작업이 만든 시험, 시드 1530024751):**

- 12개 가운데 6개를 놓침. 감시하는 범위는 함수 전체(후보 265개)인데 시험은 "기록을 기다리는 동안 바뀌는 경우"만 봄. 범위를 줄이지 않고 확인을 채움.
- 하위 작업 `bridge-reads-guards`가 `test/unit/bridge-async-session-reads.guards.ts`에 코드만 씀(시험은 돌리지 않음).
- 뽑힌 12개가 아니라 **후보 전부**를 돌려 볼 것: `batch/survey/survey.ts`(작업 `m-survey`, 파일 이름은 `batch/survey.txt`).

**09:58 KST, 명령 137까지 받음:**

- **결정(운영자): 엔진 파일은 npm에 올리고 GitHub를 예비로 둠.** 같은 파일을 두 곳에서 같은 해시로 확인. 꾸러미 이름은 미정(원래 엔진 이름은 쓰지 않음), 정해질 때까지 임시 이름 `zigmini-engine`을 코드 한 곳에만 둠. 아무것도 올리지 않음(이름 선점용 빈 꾸러미도).
- **헤비슬롯 규칙이 바뀜:** 뮤테이션은 전체 자리의 절반까지, android·build·omo-check는 하나씩. 뮤테이션이 도는 동안 다른 시험을 함께 돌려도 됨.
- 뮤테이션 실패 5 `engine-adapter`(시드 345575078): 빈칸으로 끝나는 폴더의 경우를 더함. 실패 6 `engine-rpc-socket`(시드 533019601): 동등 변이로 적음(결과를 `?.name`, `?.exports`로만 읽음).
- **명령 139:** 엔진 이름을 `zigmini-engine`으로 확정. 둘째 npm 꾸러미의 이름과 GitHub 릴리스의 파일 이름에 씀. 열린 엔진 카드 없음.
- **방법(이 작업이 정함):** 엔진 파일(sha256 `3ccf0a37…`)은 바꾸지 않음. npm에는 그 파일 하나와 라이선스 고지를 담은 얇은 꾸러미를 올리고, GitHub에는 엔진 파일을 그대로 올림. 설치기는 npm 꾸러미에서 엔진 파일을 꺼내 고정한 크기와 해시로 확인하고, 안 되면 GitHub에서 받음. 엔진을 다시 묶지 않으므로 지금까지의 엔진 시험이 그대로 유효함.

**10:03 KST, 엔진을 두 곳에서 받기(명령 137, 139):**

- 받기: `src/engine/artifact-install.ts`가 `npm:zigmini-engine@5.1.188-zgw.1` 주소에서 꾸러미를 받아 엔진 파일을 꺼냄(크기와 해시로 찾음). 다음 주소는 GitHub 릴리스 `zigmini-engine-5.1.188-zgw.1`. 두 주소를 고정 정보에 적음. **아직 올리지 않았으므로 지금은 두 주소 모두 404.** 설치 시험은 `ZIGMINI_ENGINE_ARTIFACT`로 함.
- 올리기: `scripts/engine-pack.ts`(꾸러미 만들기, 주소마다 확인), `scripts/release-publish.ts --engine`. `release-pack.ts`는 두 주소가 모두 엔진을 주지 않으면 멈춤.
- 이름은 `src/engine/artifact.ts`의 `ENGINE_NAME` 한 곳.
- 시험: `engine-pack`(새 파일, 가드 4개와 뮤테이션), `engine-artifact-install`, `release-publish`, `release-pack`에 경우를 더함. **아직 돌리지 않음**(`m-again` 목록에 넣음).
- 뮤테이션 실패 7 `engine-source-omo-agent-isolation-t15`(시드 835303386), 8 `-t16`: 시험의 빈 곳. 등록 에이전트가 아닌 대화는 실행 기록을 읽지 않는 경우와, 모델을 반만 적은 새 대화의 경우를 더함. 두 파일은 후보를 모두 돌림(`ZGW_MUTATION_SLICE=1/1`).
- 하위 작업 `bridge-reads-guards`가 브리지 시험의 확인을 채움(가드 18종 더함, 동등 변이 1개). 아직 돌리지 않음.
- 옆줄(`batch/queue-side.sh`, 기록 `logs/queue-side.log`, 표시 `batch/done-side/`): `m-after` → `m-engine-address`(진짜 엔진 파일로 꾸러미, 받기, 설치) → `c-one` → `m-check-omo`. 뮤테이션 줄이 끝나면 새 줄로 `m-survey` → `m-mutation-redo`.
- 뮤테이션 실패 9 `engine-source-required-question-safe-point`(시드 116903722): "쉬는 엔진만 정리"에서 질문을 기다리는 차례를 거절하는 확인. 글로 시작한 차례는 원래 엔진의 다른 확인(`pendingPrompts`)도 거절해서 구별되지 않았음. 알림으로 시작한 차례(열린 글 없음)의 경우를 더함. 제품 코드는 그대로.

**10:13 KST, 뮤테이션의 실패 10~12(제품 코드는 고치지 않음):**

- `engine-source-update-background`(시드 1423303665): 다시 연 대화를 이어 갈지 정하는 조건의 `continued !== true`. 동등 변이로 적음. 바로 뒤의 `restartRelease`가 같은 멈춤 표시를 보고 같은 판단을 하고, 대화 객체 하나는 한 번만 묶임(`session-router-open.ts:209`, 대화가 바뀌면 새 객체). 업데이트로 멈춘 대화가 다시 묶이며 풀리는 길은 없음(확인함). 겹친 조건은 엔진을 다음에 묶을 때 정리할 수 있음.
- `engine-store`(시드 183351422, 이 작업의 코드): 시험의 빈 곳. SQLite 검사에서만 드러나는 손상, 설정 파일이 없는 업데이트의 확인 단계, 기록이 깨진 사본(여덟 가지)을 되돌리지 않는 경우를 더함.
- `housekeeping-auto-clean`(시드 448601350): 이 작업이 바꾸지 않은 줄. 단위 시험 `housekeeping-api`는 보고 있었고 뮤테이션 감시에 없었음. 더함.
- 키체인 도우미의 서명 확인은 묶는 단계에 있음(`host/omo-check/source/build.ts:475`). 엔진을 올리기 전에도 이 맥의 계약 시험은 캐시의 엔진 파일을 씀(`keptArtifact`, 해시 확인함).
- **실패 13, 14(10:17, 시험의 빈 곳, 제품 코드는 그대로):** `rotation-ownership`(시드 38122154, 이 작업이 쓴 줄): 처음부터 바쁜 메인은 기록을 읽지 않고 바로 답하는 경우. `settings-refusal`(시드 61846051, 이 작업의 코드): 깨진 설정의 문구를 인용만 한 도구 결과로는 알리지 않는 경우.
- `batch/survey/survey.ts`(후보 전부 돌리기)를 돌리기 전에 고침: 상한이 없는 파일, 필수 질문 시험(줄마다 하나가 아니라 후보 53개 전부).

**10:18 KST:**

- **바뀐 줄의 뮤테이션 첫 실행 끝(09:33~10:16, 2,550초): 159개 파일, 145 통과, 14 실패, 시간 초과 0, 돌지 못함 0.** 기록 `logs/m-mutation-first.out`, 증거 `.omo/evidence/mutation/2026-12-24T00*`과 `T01*`. 실패 14개는 까닭을 모두 읽고 고침: 시험의 빈 곳 11, 겹친 확인을 뺌 1(`agent-collaboration-admission`), 동등 변이 2(`engine-rpc-socket`, `engine-source-update-background`). 제품의 결함은 없음.
- 고친 단위 시험 19개 파일을 처음 돌림(10:16): 18 통과. `engine-pack` 1개 실패(라이선스 안내 파일을 목록에 두 번 적음, 코드도 두 번 씀 → 고침). 형식 검사 오류 1줄(`engine-artifact-install.guards.ts` → 고침). 보안검사 0건.
- **본줄**(`batch/done/`): `m-survey`(열한 파일의 변이 후보 전부) → `m-mutation-redo`(실패한 시드를 되풀이한 뒤 새 시드). **옆줄**(`batch/done-side/`): `m-engine-address`(앞에서 `engine-pack`, `engine-artifact-install`, 형식 검사를 다시) → `c-one`(에이전트 계약 시험 17개) → `m-check-omo`.
- **변이 후보 전부 돌리기(`m-survey`, 10:16부터):** `bridge-async-session-reads` 264개, `engine-adapter` 104개, `engine-artifact-install` 71개 모두 잡음. `engine-pack` 31개 가운데 2개 놓침: 방금 만든 임시 폴더를 지울 때의 `force: true`. 늘 있는 폴더라 필요 없는 설정이어서 코드에서 뺌. 이 파일은 `m-mutation-redo`에서 새 시드로 다시 돎.
- **진짜 엔진 파일로 두 주소에서 받기와 설치: 통과(10:20).** 증거 `engine-addresses.md`. 고친 단위 시험 둘과 형식 검사도 통과.
- 변이 후보 전부: `omo-agent-isolation-t15` 9개 모두 잡음, `-t16` 33개 가운데 1개 놓침(목록이 없는 답을 그대로 넘기는 경우 → 더함, `m-mutation-redo`에서 다시 돎).

**10:24 KST, 커밋 순서(두 줄이 모두 통과한 뒤):**

1. `origin/dev`를 다시 받아 `mutation-base.txt`(`61487eeb3`)와 같은지 봄. 움직였으면 `batch/merge-dev.ts`로 합침.
2. 뮤테이션 증거까지 담고, dev에 있는 파일이 실수로 빠지지 않았는지(0개), 충돌 표시와 임시 시험(`zz-*`)이 없는지 봄.
3. `git reset --soft origin/dev`로 커밋 자리만 dev로 옮김(파일과 담은 것은 그대로). 지난 커밋 `8739ef1b6`과 `8f74f0919`는 브랜치 `feat/engine-installer-5.1.188-0d5f1d7d`, `feat/engine-5.1.188-0d5f1d7d`에 남음. 새 브랜치 이름은 `feat/engine-5.1.188-bundle-0d5f1d7d`.
4. `zigmini scan` 0건을 확인하고 커밋(글은 `batch/commit-message.txt`). 이어서 `m-testall`.

- git 보안 규칙이 훅 폴더의 설정을 읽는 명령을 막음(`hooks_path_override`). 읽지 않기로 함. 커밋은 지금 설정된 훅 그대로 함.
- **변이 후보 전부, 필수 질문(`required-question-safe-point`) 53개 가운데 1개 놓침(10:24):** 쉬는 대화가 방금 받은 글의 차례를 아직 시작하지 않은 틈에는 업데이트가 대화를 닫지 않아야 함. 코드는 맞고 시험이 없었음 → 더함. 줄마다 하나씩만 돌리던 원래 방식으로는 나오지 않던 것.

**10:30 KST:**

- **에이전트 계약 시험 17개(`c-one`) 통과**(10:21~10:28). 고친 시험 셋(`engine-pack`, `omo-agent-isolation-t16`, `required-question-safe-point`)도 통과(`m-again-3`). `m-check-omo`가 도는 중.
- **변이 후보 전부, `engine-store`(저장소 사본과 되돌리기) 183개 가운데 17개 놓침.** 제품 코드는 그대로, 시험을 더함: 새 엔진이 저장소를 읽을 수 없게 망가뜨린 경우, 사본의 WAL이 접히지 않는 경우, 되돌리다 죽은 뒤 마저 끝내는 경우, 멈춘 뒤에도 우리 엔진이 저장소를 연 경우, 반쪽만 고정된 옛 브리지, 디스크가 파일을 만들기 전에 찬 경우, 설정 사본이 없어진 경우, 옛 엔진의 지원 형식을 모르는 경우 등. 1개는 동등 변이(다른 프로그램이 같은 순간에 표시 파일을 지우는 경우만 다름).
- 놓친 것이 있던 네 파일은 `m-survey-2`(`batch/survey-2.txt`)에서 후보 전부로 다시 확인. 본줄의 `m-mutation-redo` 뒤에 새 줄로 띄움.
- **운영 저장소를 한 번 읽음(10:28:04, main에 알림):** `m-check-omo`가 게이트웨이 홈만 임시로 바꾸고 엔진 폴더는 바꾸지 않아, `check.ts`가 `~/.omo/agent/gateway/gateway.sqlite`의 형식 번호(14)를 읽음. 파일을 임시 폴더로 복사해 사본만 열고 지움(`src/engine/schema-guard.ts:113-129`). 원본에는 쓰지 않음. 다시 돌릴 때는 `ZGW_OMO_AGENT_DIR`을 임시 폴더로 줄 것.
- **변이 후보 전부, `update-background`(10:31, 도는 중에 읽음):** 2개 놓침. 298행은 시험의 빈 곳(쉬던 대화가 안내 없이 옮겨져도 멈춤이 풀리고 기다리던 알림이 전해짐 → 더함). 300행은 동등 변이(앞의 것과 같은 까닭). `m-survey-2`에서 후보 전부로 다시 확인.
- `update-background` 끝: 후보 40개 가운데 3개 놓침. 셋째(259행)는 시험의 빈 곳: 쉬던 대화의 셀도 처음 물은 때부터 2분까지만 기다림(적히지 않으면 업데이트가 끝나지 않음) → 더함.

**10:35 KST(명령 144까지 받음):**

- **변이 후보 전부 돌리기 끝(10:32), 열한 파일 898개.** 놓침 0: `bridge-async-session-reads` 264, `engine-adapter` 104, `engine-artifact-install` 71, `omo-agent-isolation-t15` 9, `settings-refusal` 15. 놓침 있음: `engine-pack` 31 중 2, `omo-agent-isolation-t16` 33 중 1, `required-question-safe-point` 53 중 1, `engine-store` 183 중 17, `update-background` 40 중 3, `housekeeping-auto-clean` 95 중 3. 제품의 결함은 없음. 경우를 더하거나 동등 변이로 까닭을 적음. **더한 것은 아직 돌리지 않음.**
- 에이전트 계약 시험 17개 통과(10:27).
- **도는 줄:** 본줄 `m-mutation-redo`(16개 파일, 실패한 시드 먼저). 옆줄 `m-check-omo`. 옆줄이 끝나면 `batch/queue-next.sh`(표시 `batch/done-next/`)가 이어서 `m-after-2`(고친 단위 시험 5개, 형식, 보안검사) → `m-survey-2`(놓친 것이 있던 여섯 파일의 후보 전부).
- **곧 dev에 들어올 것:** `docs/install-guide-notes-45102a98`(문서 두 개, 노트 758~761, 이 작업의 757과 겹치지 않음). 커밋 전에 합칠 것.

**10:47 KST:**

- `m-mutation-redo` 끝: 실패했던 14개 파일이 실패한 시드에서 모두 통과, 새 시드로 22개 파일 모두 통과. 모은 증거 `mutation.md`.
- **엔진 검사 도구(`check-omo.sh 5.1.188`) 첫 실행(10:28~10:44):** 연동 시험 29 통과, 단위 시험 8,217 통과, 3 실패. 버그 637의 실패(`isolation_base_engine_missing`)는 0건. 세 실패: 1) `doc-tests`: 새 파일 `scripts/engine-pack.ts`와 그 시험이 꾸러미의 `README.md`를 씀 → 예외 목록에 까닭과 함께 적음. 2) `security-baseline`: 이 작업의 임시 폴더가 `/tmp` 아래라 setgid를 걸 수 없음(확인함) → 작업을 고침. 3) `attachment-read-ocr`: 까닭 확인 중, 따로 다시 돌림.
- 고친 작업 `m-check-omo-2`(사용자 임시 폴더, `ZGW_OMO_AGENT_DIR`도 임시)로 한 번 더 돌림. 본줄은 `m-survey-2`.
- **`attachment-read-ocr`의 실패(10:44, "third tool-read OCR waits for one of the two processing slots"):** 원인은 **미확인**. 확인한 것: 이 작업은 이 시험, 준비 파일, `src/attachments`를 바꾸지 않음. 같은 이름의 실패가 전에도 있었음(노트 322, 2026-12-02의 증거 `agent-isolation/8a5b5044/task-20/verify-attempt-4`). 검사 도구가 출력의 마지막 64KB만 남겨 오류 글은 없음. `m-after-2`에서 파일 하나로 따로 돌려 전체 출력을 남기고, `m-check-omo-2`에서 단위 시험 전체로 다시 봄. 또 실패하면 노트 322에 더하고 원인을 찾음.
- `m-survey-2`의 `required-question-safe-point` 줄은 "survived=1"로 찍혔으나 **실제는 53개 가운데 놓침 0**(10:47의 결과 파일, 시험 종료 코드 0). `survey.ts`가 이름순으로 옛 결과(10:24)를 읽은 것이 까닭. 가장 새 파일을 읽게 고침.
- **`m-survey-2`의 `engine-store`(10:50):** 182개 가운데 1개 놓침(처음 17개). 364행의 `force`: `copyBytes`는 새 파일을 먼저 만들므로 사본이 없는 경우로는 드러나지 않음. 새 파일을 만들지도 못한 경우(디스크가 참)를 더함. `m-survey-3`에서 이 파일의 후보 전부를 다시 돌림. 단위 시험은 `m-again-5`에서 돎.
- `m-after-2`: 형식 검사 통과, 보안검사 0건. 단위 시험의 실패 둘(`update-background`의 묶음, `security-baseline`의 임시 폴더)은 고침, `m-again-5`에서 다시 돎.

**10:58 KST:**

- `m-survey-2` 끝(10:55). 다시 돌린 여섯 파일: `engine-pack` 29개, `omo-agent-isolation-t16` 33개, `required-question-safe-point` 53개, `housekeeping-auto-clean` 94개 모두 잡음. `engine-store` 182개 중 1개, `update-background` 46개 중 1개 놓침.
- `update-background`의 하나는 300행의 `!== true`를 `!== false`로 바꾼 것. `continued`는 `true`이거나 없음뿐이라(`session-registry-types.ts:24`, `session-router-open.ts:126`) 앞의 두 개와 같은 동등 변이. 까닭을 적음.
- 두 파일의 후보 전부를 다시 돌림(`m-survey-3`).
- `m-again-5` 통과(고친 단위 시험 세 파일). `m-check-omo-2`는 10:55부터 단위 시험 전체를 도는 중. 그동안 단위 시험이 읽는 파일은 고치지 않음.
- 10:55 무렵 JS 커널이 다시 시작해 셀의 도구가 없어짐. `batch/helpers.ts`에 다시 만듦. 떼어 낸 줄과 감시는 그대로였음.

**11:09 KST, 바로잡음:**

- `engine-store`: 후보 182개를 모두 잡음(`m-survey-3`).
- **`engine-source-update-background`는 "후보 전부"가 아니었음.** 세 번 모두 실행기의 파일 시간 상한 300초에 끊김: 40개, 46개, 35개(후보 63~66개). `MUTATION_FILE_TIMEOUT` 줄을 보지 않고 "후보 40개 가운데 3개 놓침"처럼 적은 앞의 기록이 틀림. 상한을 늘린 `m-survey-4`(`ZGW_MUTATION_FILE_S=2700`)로 끝까지 돌리고, 돌린 수가 후보 수와 다르면 `SURVEY_CUT`으로 알림. 나머지 열 파일은 후보 수와 돌린 수가 같음을 결과 파일에서 확인함.
- 규칙의 뮤테이션 조건(바뀐 줄, 새 시드)은 `m-mutation-redo`에서 이미 통과(22개 파일). `m-survey-4`는 더 보는 확인이라 커밋과 전수 시험을 막지 않음. 놓친 것이 나오면 까닭을 읽고 정함.
- `m-survey-4`의 증거는 저장소 밖(`logs/survey-4`)에 씀: 전수 시험 중에 저장소 안에 쓰면 트리 검사가 실패함.

**11:13 KST, 커밋 전의 상태:**

- **엔진 검사 도구 두 번째 실행(`m-check-omo-2`, 10:55~11:10): 연동 0 통과 7 실패, 단위 8,207 통과 14 실패.** 까닭은 이 작업이 정한 임시 폴더: `getconf DARWIN_USER_TEMP_DIR` 아래에 폴더를 하나 더 두어 엔진의 소켓 경로가 118바이트(상한 103)가 됨. 연동 시험의 오류 글에 그대로 나옴(`socket path is 118 bytes, over the 103-byte limit`). 단위 시험 14개 가운데 오류 글이 남지 않은 것은 같은 까닭으로 추정. 첫 실행의 세 실패(`doc-tests`, `security-baseline`, `attachment-read-ocr`)는 나오지 않음. 버그 637의 오류는 두 번 모두 0건. 엔진 저장소는 임시 폴더라 운영 것을 읽지 않음.
- 세 번째 실행(`m-check-omo-3`): 짧은 경로이면서 그룹이 staff인 폴더. 권한(2600)과 경로 길이(78바이트)를 먼저 확인함. 결과는 이 커밋 뒤에 나옴.
- 커밋 전 확인은 `batch/commit-prepare.sh`(확인과 보안검사까지). 커밋은 따로 부름: git 보안 규칙이 직접 보게 함.
- 이 뒤로 전수 시험이 끝날 때까지 이 폴더의 파일을 바꾸지 않음(트리 검사).

### 전수 시험(df0c41d22)의 실패 두 건과 그 뒤 (2026-12-24 11:15부터)

- 전수 시험: 11:15에 시작해 12:25에 끝남. 단위 시험과 형식 검사는 모두 통과. 계약 시험은 451개 통과, 2개 실패, 12개 건너뜀. 건너뛴 12개는 옛 엔진이 필요한 시험이라 합친 최종 코드에서 따로 돌림(`m-old24`).
- 실패 1, `decision-routing.contract`: 결정 35(senpi#8007)의 동작 때문임. 제품 코드는 바꾸지 않음. 순서를 고정한 작은 시험 세 개를 `test/unit/message-line.guards.ts`에 더함.
- 실패 2, `provider-retry-resume-native`: 다른 엔진이 섞였는지 보는 도우미(버그 715)가, 다른 시험이 불러 놓은 엔진 사본까지 세었음. 확장을 등록한 엔진인지로 판정하게 고침. 옛 엔진이나 등록한 사본이 섞이면 여전히 잡음.
- 가끔 실패하는 `provider-accounts.contract`(계정 고정): 5.1.79는 8번 모두 통과, 5.1.188은 8번 가운데 1번 실패. 계정을 고정해도 모델과 추론 레벨은 바뀌지 않음. 새 엔진은 `get_state`에 아직 파일에 쓰지 않은 기록(`entries`)을 넣고, 파일에 쓰면 그 칸이 사라짐. 비교에서 그 칸을 빼고, 그 기록이 대화에 모두 있는지를 더함.
- 검토에 빠졌던 변경 기록 318개: [changelog-missed.md](changelog-missed.md).
- 새 고침 세 개의 앞뒤(2026-12-24 13:15~13:30). 하나씩 뺄 수 있게 따로 둠.
  - `held-queued-input`(결정 36): 엔진 시험은 고치지 않은 엔진에서 실패, 고친 엔진에서 통과. 게이트웨이까지 잇는 계약 시험 `held-queued-input.contract`은 고치지 않은 엔진에서 실패(`user-input-consumption-unknown` 안내가 나옴, `held-before`). 고친 엔진에서는 다시 묶은 뒤에 돌림.
  - 허가 카드의 늦은 답(결정 37): `git-guard-work.contract`이 엔진의 상한을 1초로 주고 3초 뒤에 답함. 브리지의 고침이 없는 사본에서 실패(`guard-before`), 있으면 통과(`guard-after`).
  - `find-unsearched`(결정 38): 엔진 시험은 고치지 않은 엔진에서 실패, 고친 엔진에서 통과.
  - 뮤테이션(변이 전부, 13:27~13:30): `find-unsearched` 11개 모두 잡음(시드 100211831). `held-queued-input`은 처음에 12개 가운데 10개(시드 1925777570). 살아남은 둘은 줄의 앞쪽만 보는 변이이고, 두 종류의 줄에 글이 섞인 경우가 시험에 빠져 있었음. 그 경우를 넣은 뒤 12개 모두 잡음(시드 1806247514).
  - 계정 고정 시험의 고침(13:30): 12번 모두 통과. 이 12번에서는 문제의 순간이 겹치지 않아, 첫 답에 시작 기록을 일부러 넣어 따로 봄(`pincase`). 고친 비교는 통과, 옛 비교는 실패, 대화에 없는 기록이 섞이면 고친 비교도 실패.
  - `monitor-wake-pause`(결정 41, 14:10): 엔진 시험 18개 통과(고친 엔진 9개, 고치지 않은 엔진 9개). 같은 시험 9개를 설치된 5.1.79(`5.1.79-zgw.24`)의 파일에 돌려 모두 통과: 되살린 규칙이 5.1.79와 같음. 실제 터미널 확장에서 감시가 멈추고, 사용자의 글로 다시 켜지는 것까지 봄. 변이 13개를 모두 잡음(시드 1217482761).

## 2026-12-24 오후의 관문 결과

| 관문 | 대상 커밋 | 결과 |
|---|---|---|
| 전수 시험 1회째 | f0296f27a | 14:45~15:50, 종료 코드 0. 단위 465개 파일, 계약 132개 파일, 실패 0. 옛 엔진이 필요한 12개는 건너뜀 |
| 건너뛴 12개(`m-old24`, 옛 엔진 5.1.79-zgw.24) | f0296f27a | 15:57, 모두 통과(`engine-handoff-chain` 2, `engine-store-raise` 8, `engine-store-raise-works` 1, `engine-store-rollback` 1) |
| 따로 두는 시험(`m-parked`) | f0296f27a | 16:13, 41개 파일, 231개 통과, 실패 0 |
| 엔진 원본 시험(`m-engine-source`) | f0296f27a | 16:16, 88개 파일 가운데 `command-keeper` 1개 실패. 원인과 고침은 버그 766(`state-dir-removal.md`) |
| Android 시험(`./android/build.sh test`) | e0982e407 | 16:17~16:23, 작업 f4553ba6이 돌림(main이 명령 173으로 전함). core 250개 가운데 실패 0, 건너뜀 1. app 913개 가운데 실패 0, 건너뜀 10. 건너뛴 11개는 실제 게이트웨이를 붙여야 도는 기존 시험(`GatewayLiveTest` 1, `ToolGrantPagesLiveTest` 10) |

- 버그 766의 고침(bed9a303c) 뒤에 작업 f4553ba6(버그 765)을 합침(f168354d6). 부딪친 파일 없음. `android` 폴더는 e0982e407과 같은 트리(0f83fc831840)라 Android 시험을 다시 돌리지 않음.
- 엔진 파일과 합친 코드가 바뀌었으므로 전수 시험과 관문은 새 커밋에서 다시 돌림. 위의 f0296f27a 결과는 머지할 커밋의 증거로 쓰지 않음.

## 2026-12-24 머지 직전의 관문 결과

전수 시험은 171188e41에서 통과했고, 머지 커밋과의 차이는 전수 시험이 돌리지 않는 시험 파일과 문서뿐임. 예외는 `test/unit/one-engine.guards.ts` 하나이고, 이것은 따로 다시 돌려 통과함(명령 176, 177, 178). 제품 코드, 엔진 패치, 엔진 해시는 171188e41과 같음.

| 관문 | 커밋 | 결과 |
|---|---|---|
| 전수 시험 | 171188e41 | 16:30~17:36, 65분, 종료 코드 0. 단위 466개 파일 8,268개, 계약 132개 파일 564개 통과, 실패 0. 17시 무렵의 휴지통 비우기와 겹쳤지만 시간 초과로 실패한 파일 없음 |
| 건너뛴 12개(옛 엔진 5.1.79-zgw.24)와 따로 두는 시험 | 171188e41 | 20분, 12개와 41개 파일 모두 통과 |
| 엔진 원본 시험 | 171188e41 | 3분, 89개 파일 통과(버그 766의 `command-keeper` 45개 포함) |
| 뮤테이션(df0c41d22 뒤로 바뀐 줄, 새 시드) | 171188e41 | 28분, 101개 파일 가운데 94개 통과, 7개에서 변이가 하나씩 살아남음. 아래에서 고침 |
| 엔진 검사 도구(격리 홈, `--accept` 없이) | 고친 뒤 | 13분, 종료 코드 0. 단위 8,268개와 연동 29개 통과, 실패 0. "호스트 저장소 호환"은 `unverified`로 적음: 격리 홈에 저장소가 없어서이고, 저장소 호환은 위의 12개가 확인함 |

### 살아남은 변이 8개(첫 실행 7개, 고친 뒤의 새 시드 1개)

제품 코드가 틀린 곳은 없음. 고친 뒤 같은 시드로 돌려 살아남았던 변이가 다시 만들어지고 잡히는 것을 확인함. 새 시드의 실행에서 `agent-isolation-t03`의 다른 변이가 하나 더 살아남아 시험을 더하고 그 시드(1806772588)로만 다시 돌려 잡음. 세 번째 시드는 돌리지 않음(명령 177). `one-engine`은 같은 시드와 새 시드(984727128)에서 16개씩 모두 잡음(새 시드 결과: 1806772588 5/6, 311476711 3/3, 579732481 4/4, 2082412775 8/8, 2060082864 2/2, 17036707 2/2).

| 변이 | 시드 | 판정과 고침 |
|---|---|---|
| `agent-isolation-t03.patch` 299줄, boolean-flip | 585829060 | 동등함(형식 표기만 바뀜). 그 변이만 제외 |
| `agent-isolation-t10.patch` 208줄, logical-flip | 306335275 | 시험의 빈틈. 맨 위 폴더를 허락받아도 웹 주소와 다른 도구의 자원은 거절되는 경우를 더함 |
| `agent-isolation-t18.patch` 171줄, boolean-flip | 1002338291 | 시험의 빈틈. 끝난 대화의 빈 목록이 남지 않는 경우를 더함 |
| `agent-tool-authority.patch` 714줄, equality-flip | 2131182157 | 시험의 빈틈. 엔진이 넘어가는 동안 보통 명령은 받고 모르는 명령은 거절하는 경우를 더함 |
| `compaction-long-context.patch` 83줄, logical-flip | 1371389959 | 시험의 빈틈. 세션의 모델이 쉬는 중일 때만 다른 회사의 모델이 요약하는 경우를 더함 |
| `compaction-original-reopen.patch` 112줄, entry-unchecked | 111462648 | 시험의 빈틈. 다른 줄에서 왔다고 적힌 기록을 잡는 경우를 더함 |
| `one-engine.ts` 39줄, logical-flip | 1057756352 | 시험 도구의 시험 빈틈. 내보내는 것이 없는 파일을 건너뛰는 경우를 더함(명령 178) |
| `agent-isolation-t03.patch` 308줄, logical-flip | 1806772588 | 시험의 빈틈. 답의 데이터가 글자열이면 아무 칸도 만들지 않는 경우를 더함 |

- 동등 변이의 근거: 바꾸기 전과 뒤의 `connection-handler.ts`를 Bun.Transpiler로 옮긴 글이 같음. 제외한 것은 그 변이 하나이고 후보는 59개에서 58개로 줄어듦.
- 다시 돌린 시험: 형식 검사, 고친 엔진 원본 시험 파일 6개(150개 통과), 두 폴더나 저장소의 파일 목록을 읽는 단위 시험(`doc-tests`, `doc-links`, `no-real-trash`, `private-strings`, `mutation-select`, `mutation-runner`, `test-split`, 104개 통과), 문서 시험(84개 통과), `one-engine`.

### 선행 수정의 증거(완료 조건 1)

앞에서 "고치기 전 실패를 확인함"이라고 적었으나 그 실행의 기록이 없었음. 고친 커밋(e4eedc77d)의 시험을 바로 앞 커밋(6ce471de5)의 코드에서 다시 돌림: 고치기 전 19개 실패, 고친 뒤 142개 모두 통과. 637의 시험은 원인인 기반 엔진과 함께 05:15에 걷어냈으므로 지금 코드에는 없음.

- 637: 고치기 전 실패 2개. 예: bug 637: a failed base build ends the check with its message in the log, before the suites and the pin
- 722: 고치기 전 실패 2개. 예: omo-never-lists-the-pinned-stock-folder
- 723: 고치기 전 실패 4개. 예: a version the registry does not have fails with the registry's answer and without its credentials
- 724: 고치기 전 실패 6개. 예: bug-724-the-preflight-refuses-an-engine-that-does-not-state-its-schema-support
- 725: 고치기 전 실패 2개. 예: bug 725: an engine whose threadSchema cannot be read is refused before omo/current or compat.json change
