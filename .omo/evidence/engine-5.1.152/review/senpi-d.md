# senpi 변경 기록 검토 D 구간 (작업 c1c1b1b8)

- 범위: `@code-yeongyu/senpi/CHANGELOG.md` 3-387줄. 2026.12.18-4부터 2026.12.16까지입니다.
- 원본: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules/@code-yeongyu/senpi/CHANGELOG.md
- 게이트웨이 대조: ~/Developer/zigmini-gateway-wt/engine-5.1.152-c1c1b1b8 (`src`, `host`를 grep으로 확인, 패치는 `host/omo-check/patches/omo-5.1.79-*.patch`의 `+++` 줄로 확인)
- 빈 버전(항목 없음): 2026.12.18, 2026.12.17-11, 2026.12.17-6, 2026.12.17-2, 2026.12.17 (확인됨: 각 절에 머리글만 있음)
- 분류 기준은 context.md를 따릅니다. 한 항목이 여러 분류에 걸치면 주 분류를 먼저 쓰고 나머지를 괄호에 씁니다.

## 요약

- 항목 54개. A 20, B 0(주 분류 기준. 부 분류 B 후보 3), C 8, D 5, E 21.
- 이 구간에는 omo-task(`task_send`, `all_scope`, `task_output`, `wake_source_state`, `rpc_detached`, `settleLaunches`) 관련 항목이 없습니다(확인됨: senpi 변경 기록 본문에 해당 단어가 없음). 버그 627·629·633은 이 구간으로 고쳐지지 않습니다. omo-ai 쪽 변경 기록은 다른 구간 검토에서 봐야 합니다.
- 큰 위험 3개:
  1. #8808·#8811 기한 초과 턴 강제 정리: `turn-deadline.js`를 우리 required-question-safe-point 패치도 고칩니다(A). `agent_end`에 `deadlineUnsettled`가 붙고, 기한으로 멈춘 턴 뒤의 입력이 다음 턴을 시작합니다. 게이트웨이 `src/work.ts:1306`, `host/omo-bridge/agent-control.ts:1473`이 `agent_end`를 씁니다(C). 필수 압축 재실행은 compaction-port·compaction-recovery와도 겹칩니다.
  2. #8465 `before_provider_request`가 압축, 가지 요약, look_at, /btw, Claude 구독 경로에서도 발생: 게이트웨이 요청 규칙 훅(`host/omo-bridge/agent-control.ts:1330`, `host/omo-bridge/task-control.ts:231`)이 압축 요청에도 붙습니다. 같은 `runner.js`·`types.d.ts`를 compaction-port, compaction-recovery, agent-isolation-t09, agent-tool-authority가 고칩니다(A).
  3. #3302·#8859·#8865 대체 모델 사다리와 원래 모델 복귀 변경: 자동 깨우기 때 원래 모델을 먼저 되살립니다. `agent-session.js`를 고치는 account-hold-recheck, provider-failover(요약 한도 분리)와 동작이 겹칠 수 있습니다(A, 추정).
- 그다음 위험: #8801 macOS 인계 중 `list_sessions`(restart-contract, session-held-reopen, multi-session-host 패치와 겹침), #8827·#8844·#8895 기록 잠금 형식 변경(compaction-original의 `session-manager.js`와 겹침).

## 627/629/633/E1~E10 관련

| 항목 | 이 구간의 관련 변경 | 영향 | 근거 |
|---|---|---|---|
| 버그 627 (닫힌 부모의 category 하위 작업 답 유실) | 없음 | 이 구간으로 고쳐지지 않음 | 확인됨: 3-387줄에 omo-task·task·child 관련 항목 없음 |
| 버그 629 (다시 연결한 하위 작업이 다음 교체에서 빠짐) | 없음. `close_session`·`rpc_detached` 항목 없음 | 변화 없음 | 확인됨: 변경 기록 본문 |
| 버그 633 (시작 중인 하위 작업 재연결 실패, settleLaunchesForShutdown) | 없음 | 변화 없음 | 확인됨: 변경 기록 본문 |
| E1 task_send all_scope / E2 rpc_detached 되살리기 / E3 in-process 대기 / E4 not_continuable / E5 wake_source_state / E6 task_output | 없음 | 변화 없음. omo-ai 쪽 구간에서 다시 확인 필요 | 확인됨: senpi 변경 기록에 해당 단어 없음 |
| E7 terminal wake 항목 | 없음 | 변화 없음 | 확인됨 |
| E8 `pi.executeTool` | #8878: 문서만 바뀜. 결과는 호출자에게만 가고 세션에 기록하지 않는다고 명시 | 게이트웨이 가정과 같음(`host/omo-bridge/continuity-control.ts:35-36`). 동작 변화 없음 | 확인됨: 변경 기록 50줄 "Docs" |
| E9 close_session 정리 | 없음 | 변화 없음 | 확인됨 |
| E10 eval 실행 예산 300초 | 없음 | 변화 없음 | 확인됨 |
| 세션 인계·호스트 | #8801 macOS 인계 중 선행 호스트가 끝나면 로컬로 열고, 끝난 선행 호스트의 세션을 열린 것으로 보이지 않음. #8897 인계 drain 게이트 내부 정리(동작 같음) | `list_sessions` 결과가 바뀔 수 있음: `src/accounts/service.ts:470,627`, `src/agent/collaboration-session.ts:67`, `host/omo-bridge/maintenance.ts:34`. multi-session-host를 rpc-port, runtime-compat, session-held-reopen이 고침 | 변경 기록 확인됨, 영향은 추정 |
| 세션 기록 잠금 | #8827, #8844, #8895 | 잠금이 소유자 기록 한 파일로 바뀜. 같은 프로세스 쓰기 중 덧붙이기가 실패하지 않음. 게이트웨이는 잠금 파일을 직접 읽지 않음(grep 0건) | 확인됨: grep `Session file is busy`, `.jsonl.lock` 0건 |
| 세션 열기 | #2889 없는 세션·fork·rebind 경로를 새 세션 없이 같은 방식으로 알림 | `open_session`의 실패 응답 모양이 바뀔 수 있음 | 추정 |
| move_session | #8830, #8901, #8903 | 게이트웨이 미사용 | 확인됨: grep `move_session`, `session_open_here` 0건 |
| RPC 역할 위임 | #8884 `declare_delegation` | 게이트웨이 미사용 | 확인됨: grep 0건 |
| 인증 | #8862 `account_sign_in_ending` RPC 경고, #8861 계정 전환 기록, #8860 기록 없는 배경 세션 | 새 이벤트는 미사용(grep 0건). 공유 인증 파일 형식 변경은 적혀 있지 않음 | 확인됨(grep), 형식 불변은 추정 |
| 확장 로딩·홈 | #8853 `OMO_HOME`이 브랜드 홈을 옮김 | 게이트웨이는 `OMO_CODING_AGENT_DIR`을 직접 줌(`src/engine/omo-ai.ts:70`, `src/engine/install.ts:295`). `OMO_HOME`은 주지 않음(테스트 문자열 1건만). 운영 환경에 `OMO_HOME`이 새면 사용자 규칙·websearch 설정 위치가 바뀜 | 코드 확인됨, 영향 추정 |
| 이벤트 | #8894 확장에 `auto_retry_start`/`auto_retry_end` 추가 | RPC 쪽 `auto_retry_end`는 이미 씀(`src/work-watch.ts:674`). 확장 이벤트는 추가뿐 | 확인됨 |
| 모델 기본값·대체·압축 정책 | #3302, #8859, #8865, #8808/#8811(필수 압축 재실행), #8465, #3406 | 위 요약의 위험 1·2·3 | 변경 기록 확인됨, 겹침 추정 |
| 설정 파일 | #6556 `settings.json` 해석 실패 시 모든 도구 호출 거부 | 공유 `~/.omo/agent/settings.json`이 깨지면 게이트웨이 작업 전체가 멈춤 | 변경 기록 확인됨, 영향 추정 |
| thread 저장 형식 | 이 구간에 저장 형식(schema) 항목 없음 | 변화 없음 | 확인됨 |

## 항목별 표

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 2026.12.18-4 | #8901 | `move_session`의 `session_open_here` 거절에 `errorData.holders` 추가 | E | 게이트웨이 미사용 | 확인됨: grep 0건 |
| 2026.12.18-4 | #8903 | 같은 거절에 세션 id 추가 | E | 게이트웨이 미사용 | 확인됨: grep 0건 |
| 2026.12.18-4 | #8895 | 같은 프로세스 기록 쓰기가 잠금 중일 때 덧붙이기를 바로 뒤에 씀("Session file is busy" 실패 제거) | A (B 후보) | compaction-original(`session-manager.js`) | 파일 겹침 추정. 게이트웨이에 이 오류 문자열 없음(확인됨) |
| 2026.12.18-3 | #8894 | 확장에 `auto_retry_start`/`auto_retry_end` 이벤트 추가 | C (추가) | `src/work-watch.ts:674`는 RPC `auto_retry_end`를 이미 씀 | 확인됨 |
| 2026.12.18-3 | #8889 | 로그 싱크 실패를 paused로 표시, MCP 로그 한 번만 | E | 로그 표시만 | 확인됨 |
| 2026.12.18-3 | #8897 | RPC 호스트 인계 drain 게이트를 이름 있는 함수로 정리, 동작 같음 | A | rpc-port, runtime-compat, session-held-reopen(`multi-session-host.js`) | 동작 불변은 확인됨(본문), 파일 충돌은 추정 |
| 2026.12.18-3 | #8884 | 역할 묶인 연결의 `declare_delegation`이 relayExec 기록에 답함 | E | 게이트웨이 미사용 | 확인됨: grep 0건 |
| 2026.12.18-3 | #8892 | 반복 예약이 사용 한도에 걸리면 재설정까지 기다림 | A (D) | agent-isolation-t17(`schedule/live-delivery.js`, `loop/scheduler.js`). 게이트웨이는 엔진 `schedule_prompt`를 쓰지 말라고 안내(`host/omo-bridge/task-control.ts:146`) | 패치 파일 확인됨, 같은 파일 변경은 추정 |
| 2026.12.18-3 | #8896 | 로그 회전 잠금 소유자 기록, 배경 회전 | E | 로그 내부 | 확인됨 |
| 2026.12.18-2 | #8867 | CI에서 Rust 서식 검사 | E | CI만 | 확인됨 |
| 2026.12.18-2 | #8878 | `pi.executeTool()`은 일회성이고 세션에 기록 안 함(문서) | C (불변 확인) | E8, `host/omo-bridge/continuity-control.ts:35-36`, `host/omo-bridge/agent-execution.ts:56-61` | 확인됨: 문서만 바뀜 |
| 2026.12.18-2 | #8871 | 재시도 중 공급자 실패를 조용한 재시도 상태로 표시 | E | TUI 표시 | 추정: RPC 이벤트 변화는 적혀 있지 않음 |
| 2026.12.18-2 | #8872 | MCP `list_changed` 도구를 캐시 쓰기 실패여도 등록 | A | agent-isolation(MCP 제한, `mcp/index.js`) | 추정: 어떤 MCP 파일인지 본문에 없음 |
| 2026.12.18-2 | #8880 | moved-path-guard 경로 표시를 폴더 검사와 묶음 | A | agent-isolation-t16(`relocate-session/index.js`) | 추정 |
| 2026.12.18-2 | #8886 | #8880 검사를 비동기 검사에서만 실행 | A | agent-isolation-t16 | 추정 |
| 2026.12.17-10 | #8865 | `retry.modelConfigFallback`에서 "unknown provider for model"을 같은 모델로 한 번 재시도 | D | 게이트웨이는 이 설정을 쓰지 않음(grep 0건) | 확인됨 |
| 2026.12.17-9 | #8862 | Claude 로그인 끝나는 날 표시, 3일 전 `account_sign_in_ending` 경고(TUI·RPC) | C (추가) | 게이트웨이 미사용(grep 0건). `src/accounts/` 화면에서 쓸 수 있음 | 확인됨 |
| 2026.12.17-9 | #8860 | 기록 없는 배경 세션(메모리 작업)이 Claude Code 기록과 폴더 신뢰 질문을 남기지 않음 | A (D) | provider-port(`anthropic-subscription/stream.js`), compaction-original-payload(`session-stream.js`), memory-receipts | 추정 |
| 2026.12.17-9 | #8861 | 구독 계정 전환마다 `account_failover` 줄을 session.log에 쓰고 알림에 모든 이유 표시 | A (D) | provider-port, provider-failover(`anthropic-subscription/errors.js`). `src/hub.ts:386`은 재로그인 오류 문구를 봄 | 파일 겹침 추정. 알림 문구 변화 확인됨 |
| 2026.12.17-8 | #3302 | 자동 깨우기 때 원래 모델을 먼저 회복, 소진된 대체 사다리가 원래 모델로 돌아감 | A (D) | account-hold-recheck, provider-failover, provider-port(`model-runtime.js`) | 본문 확인됨, 겹침 추정. 위험 3 |
| 2026.12.17-8 | #3458 | 도메인 권한이 대문자 스킴·0 붙은 기본 포트 허용 | A | rpc-port(`permission-system/service.js`), agent-isolation | 추정 |
| 2026.12.17-8 | #3506 | /btw 기록에서 웹 검색 재생 생략 | E | /btw 미사용 | 추정 |
| 2026.12.17-8 | #3406 | 압축 중 세션 ID 전달, OpenCode 스트림 ID | E | OpenCode 공급자 미사용 | 추정 |
| 2026.12.17-8 | #3949 | `AGENTS.override.md`가 같은 폴더 `AGENTS.md`/`CLAUDE.md`를 규칙 주입에서도 대체 | D | 게이트웨이 코드 미사용(grep 0건). 운영 저장소에 override 파일이 있으면 규칙이 바뀜 | 확인됨(grep), 영향 추정 |
| 2026.12.17-8 | #8859 | 소진된 대체 사다리가 같은 턴에 네트워크로 실패한 원래 모델로 바로 돌아가지 않음 | D | 위험 3과 함께 봄 | 확인됨 |
| 2026.12.17-7 | #8853 | `OMO_HOME`이 브랜드 홈(에이전트 폴더 기본값, websearch 설정, 사용자 규칙)을 옮김 | C | `src/engine/omo-ai.ts:70`, `src/engine/install.ts:295`, `scripts/check-agent-request-rules.ts:92` | 코드 확인됨, 영향 추정 |
| 2026.12.17-7 | #8674 | sandbox 예제 Zod 버전 맞춤 | E | 예제만 | 확인됨 |
| 2026.12.17-5 | #8830 | 실패한 `move_session` 기록에 `final: true` | E | 게이트웨이 미사용 | 확인됨: grep 0건 |
| 2026.12.17-4 | #8840 | Astra 지속 추론을 thinking 선택, RPC, SDK로 고름 | A (C) | thinking-scope(`settings-manager.js`, `agent-session.js`), `set_thinking_level` 계약 | 추정 |
| 2026.12.17-4 | #8841 | `read`, `@file`, 프롬프트 `content`로 오디오·영상 첨부 | C (추가) | 첨부 293 경로, agent-isolation(`video-in/index.js`), `src/agent/tool-catalog.ts:33` | 추정 |
| 2026.12.17-4 | #8842 | 단일 세션 stdio RPC의 `RpcClient.realtime` 음성 세션 | E | 게이트웨이는 다중 세션 호스트를 씀 | 추정 |
| 2026.12.17-4 | #8844 | 기록 잠금을 소유자 기록 한 파일로 바꿈, 죽은 쓰기 뒤에도 열림 | A (B 후보) | compaction-original(`session-manager.js`). session-held-reopen이 다루는 재열기 거절과 같은 증상일 수 있음 | 추정 |
| 2026.12.17-3 | #8835 | 모델 정의가 오디오 입력 허용 | E | 모델 목록 필드 추가뿐 | 추정 |
| 2026.12.17-3 | #8836 | `read_video`가 영상 블록을 돌려줌 | A (C) | agent-isolation(`video-in/index.js`), `host/omo-bridge/agent-execution.ts:228`, `src/agent/tool-catalog.ts:33` | 파일 확인됨(매니페스트), 반환 모양 영향 추정 |
| 2026.12.16-10 | #8827 | 죽은 쓰기가 잡은 기록 잠금을 소유자가 없으면 회수 | A (B 후보) | compaction-original(`session-manager.js`), session-held-reopen | 추정 |
| 2026.12.16-9 | #8465 | `before_provider_request`가 요청 거절 가능, 압축·가지 요약·look_at·/btw·Claude 구독에서도 발생 | A (C) | compaction-port, compaction-recovery, agent-isolation-t09, agent-tool-authority(`runner.js`, `types.d.ts`). 훅: `host/omo-bridge/agent-control.ts:1330`, `host/omo-bridge/task-control.ts:231` | 본문 확인됨, 영향 추정. 위험 2 |
| 2026.12.16-8 | #8822 | Claude 구독 Session·Weekly 창을 일반 턴에서 기록 | C | `src/usage.ts:55` 사용량 표시 | 추정 |
| 2026.12.16-7 | #8806 | 스트리밍 apply_patch·write 카드 CPU 줄임 | E | TUI | 확인됨 |
| 2026.12.16-6 | #2889 | 없는 세션·fork·rebind 경로를 새 세션 없이 같은 방식으로 알림 | C | `open_session` 실패 처리 | 추정 |
| 2026.12.16-6 | #2888 | 특수 파일 대상을 read·edit·write 전에 거절 | D | 게이트웨이 자체 검색도 특수 파일을 건너뜀(`host/omo-bridge/agent-control.ts:1469`) | 확인됨(코드), 영향 추정 |
| 2026.12.16-6 | #8819 | Windows 세션 첫 열기 | E | Windows | 확인됨 |
| 2026.12.16-5 | #8809 | #8808과 #6320 되돌림 | A | #8811로 다시 들어옴. required-question-safe-point | 확인됨 |
| 2026.12.16-5 | #6320 | 로그 회전 잠금·MCP 싱크 표시 | E | 로그 내부 | 확인됨(#8809로 되돌림, #8889·#8896으로 다시 들어옴) |
| 2026.12.16-5 | #8448 | Linux 시계 변화에도 RPC 호스트 하위 프로세스 보호 유지 | E | Linux | 확인됨 |
| 2026.12.16-5 | #8808 | 기한으로 멈춘 턴을 강제 정리(`deadlineUnsettled`), 필수 압축 재실행 | A (C, D) | required-question-safe-point(`turn-deadline.js`), compaction-port, compaction-recovery. `src/work.ts:1306`, `host/omo-bridge/agent-control.ts:1473`, `host/omo-bridge/turn-stats.ts:122` | 패치 파일 확인됨, 영향 추정. 위험 1 |
| 2026.12.16-5 | #8811 | #8808 다시 넣음. 멈춘 턴 뒤 입력이 다음 턴을 시작 | A (C, D) | 위와 같음. settle-order(`agent_settled` 순서), restart-contract | 추정. 위험 1 |
| 2026.12.16-4 | #8801 | 열린 세션이 많을 때 `list_sessions` CPU 약 82% 줄임 | C (불변 기대) | `src/accounts/service.ts:470,627`, `src/agent/collaboration-session.ts:67`, `host/omo-bridge/maintenance.ts:34` | 확인됨(사용처), 응답 모양 불변은 추정 |
| 2026.12.16-4 | #8802 | 편집 카드 다시 그리기 줄임 | E | TUI | 확인됨 |
| 2026.12.16-4 | #8801 | macOS 인계 중 선행 호스트가 끝나면 로컬로 열고, 끝난 선행 호스트 세션을 열린 것으로 보이지 않음 | A (C) | restart-contract(`host-handover-reopen.js`), session-held-reopen, rpc-port·runtime-compat(`multi-session-host.js`) | 추정 |
| 2026.12.16-4 | #8802 | 테마 바뀔 때 write 카드 색 | E | TUI | 확인됨 |
| 2026.12.16-3 | #7528 | 파일 도구가 보호 대상을 거절, 셸·터미널 출력 걸러냄 | A (D) | agent-isolation(`tools/bash.js`, `terminal/tools/*`) | 패치 파일 확인됨(매니페스트), 겹침 추정 |
| 2026.12.16-2 | #6556 / #2624 | `settings.json` 해석 실패 시 모든 도구 호출 거부 | D | 공유 `~/.omo/agent/settings.json`, rpc-port(`permission-system/index.js`) | 본문 확인됨, 영향 추정 |
| 2026.12.16 | #8788 | `SENPI_DELIVERY_TIMING=1` 재시도 대기 따로 기록 | E | 게이트웨이 미사용(grep 0건) | 확인됨 |
| 2026.12.16 | #7552 | `/share`가 명령줄 비밀 값을 가림 | E | `/share` 미사용 | 추정 |

## 다음 확인 제안

- 위험 1: 5.1.152의 `turn-deadline.js`에 required-question-safe-point 패치가 그대로 맞는지, 필수 질문 대기 중에도 강제 정리가 되는지 확인합니다.
- 위험 2: 요청 규칙 훅(`applyRequestRules`)이 압축 요청에도 붙어도 되는지, 거절 오류를 게이트웨이가 어떻게 보이는지 확인합니다.
- 위험 3: 대체 사다리 복귀가 account-hold-recheck와 같은 동작을 두 번 하지 않는지 확인합니다.
- 버그 627·629·633과 E1~E6은 omo-ai 변경 기록 구간에서 다시 봐야 합니다.
