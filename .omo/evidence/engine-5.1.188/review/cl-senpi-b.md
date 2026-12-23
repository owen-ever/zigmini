# senpi 변경 기록 검토 B 구간 (작업 2beb4aee)

- 범위: `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md` 243-673줄입니다. 2026.12.21-13부터 2026.12.20까지입니다(2026.12.19-12 다음 버전들).
- 항목 수: 75개입니다(`- `로 시작하는 줄을 셈). 표 행 수: 75개입니다. 두 수가 같습니다.
- 빈 버전(항목 없음): 2026.12.21-10, 2026.12.21-5, 2026.12.21, 2026.12.20-14, 2026.12.20-4, 2026.12.20-2.
- 대조: 패치 파일은 `SCRATCH/maps/filemap.json`, 목표 소스는 senpi-188, 게이트웨이는 GW의 `src`·`host`·`test/contract`입니다.
- GitHub 읽기 조회는 40건입니다(상한 40건). 조회하지 않은 항목은 변경 기록 본문과 목표 소스로 판단했습니다.
- "PR 파일 목록 확인됨"은 같은 파일을 고친다는 뜻입니다. 같은 줄이 충돌한다는 뜻은 아닙니다.
- 주 분류를 먼저 쓰고 부 분류를 괄호에 씁니다. 파일이 달라도 같은 기능이면 A로 두고 그 사실을 적었습니다.

## 요약

- 주 분류: A 36, B 0, C 0, D 5, E 34. 합계 75개입니다.
- C는 모두 부 분류입니다. 해당 항목이 우리 패치와도 겹치거나, 기본 동작 변화가 더 크기 때문입니다.
- 큰 위험 6개:
  1. #9320 요약 대체 모델: 기본 요약 경로가 공급자 실패 때 대체 모델을 차례로 부릅니다. compaction-recovery가 같은 `_runDefaultCompaction` 호출 블록을 고칩니다(확인됨). 대체 목록에 다른 공급자가 있으면 대화 내용이 그 공급자로 갈 수 있습니다(추정).
  2. #9316 압축 실패 순서: 실패 `compaction_end`보다 먼저 `isCompacting`을 끕니다. compaction-recovery가 같은 실패 블록을 고칩니다(확인됨). `src/work-watch.ts:991`과 `src/hub.ts:4105`가 이 이벤트를 받습니다. 게이트웨이에는 유리한 변화로 보입니다(추정).
  3. #9268 6칸 압축: 압축 패치 4개가 고치는 파일을 크게 바꿉니다(확인됨). 기본값은 `rewrite`라서 설정을 바꾸지 않으면 새 방식은 켜지지 않습니다(확인됨). 옮기는 비용이 주된 위험입니다.
  4. #9274와 #9257 메시지 접수와 순서: 깨우기 중 prompt가 바로 `queued`로 돌아옵니다. compaction-original과 update-background가 같은 전달 경로를 고칩니다(확인됨). `src/work.ts:1009`의 대기 처리로 더 자주 들어갈 수 있습니다(추정).
  5. #9180, #9074, #9060 계정 한도: extra-usage-release의 파일 5개를 #9180이 모두 바꿉니다(확인됨). `usageShowsCapacity`에 ChatGPT 예외가 생겼습니다. Claude 추가 사용량 처리는 목표 소스의 `subscription-limits` 폴더에 없습니다(grep 0건 확인됨).
  6. #9073과 #9068 RPC 목록: 대체 이유와 자식 프로세스 명령이 추가됩니다. table-model-missing, update-background, rpc-port가 같은 RPC 정의 파일을 고칩니다(확인됨). 기능 목록과 입력 검사를 함께 다시 맞춰야 합니다(추정).

## 항목 표

| 버전 | PR·이슈 번호 | 항목(한 줄 요약) | 분류 | 근거(겹치는 패치 이름, 게이트웨이 파일:줄, 또는 무관 이유) |
|---|---|---|---|---|
| 2026.12.21-13 | #9302 | `/redraw`가 터미널 화면 전체를 다시 그림 | E | 터미널 화면만 바뀝니다 |
| 2026.12.21-13 | #9274 #9281 | 깨우기 턴이 시작 중이거나 답하는 중에 온 일반 prompt를 바로 `queued`로 접수 | A (C) | compaction-original, update-background: 같은 `agent-session.ts`의 `sendCustomMessage`·`triggerTurn` 경로를 고칩니다(확인됨). 게이트웨이는 `src/work.ts:1006`, `src/work.ts:1009`, `src/hub.ts:3578`에서 `disposition`을 읽습니다(확인됨) |
| 2026.12.21-13 | #9385 | 재생된 OpenAI `web_search_call` 블록이 있는 세션에서 압축 확장이 읽기 전용 오류를 내지 않음 | A | compaction-original(`session-manager.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-12 | #9376 | `ls`·`find`·`grep`이 `~/.omo` 아래 일반 폴더를 훑음. 신원 파일은 계속 거절 | D | 고친 파일은 `machine-ops`와 `grep/select-engine.ts`이고 우리 패치와 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.21-11 | #9252 #9380 | 한 번 실행하는 CLI 명령이 출력 뒤 바로 끝나도록 컴파일 캐시를 한 곳에서 비움 | A | agent-isolation-t02, agent-isolation-t14(`main.ts`). compile-cache-env와 같은 캐시 기능입니다. `senpi-188:packages/coding-agent/src/main.ts:1876`에서 호출 확인됨. PR 파일 목록은 조회하지 않았습니다 |
| 2026.12.21-11 | #9381 #9382 | 빈 `--system-prompt` 파일이 모델 프롬프트 기본값을 끔 | E | 게이트웨이 `src`·`host`는 `--system-prompt`를 쓰지 않습니다(grep 0건 확인됨) |
| 2026.12.21-9 | #9368 | Bun에서 실행본 준비용 자식 과정을 건너뛰고 모드 진입 전에 컴파일 캐시를 비움 | A | agent-isolation-t02, agent-isolation-t14(`main.ts`). compile-cache-env와 같은 캐시 기능입니다. PR 파일 목록 확인됨 |
| 2026.12.21-9 | #9369 | 실행본 준비용 자식 프로세스가 부모보다 오래 남지 않음 | E | `runtime-snapshot` 내부 정리입니다. 이 이름은 우리 패치의 변경 줄에 없습니다(grep 0건 확인됨) |
| 2026.12.21-8 | #9268 | 덧붙이기만 하는 6칸 압축 추가. 기본값은 기존 `rewrite` | A (D) | compaction-port, compaction-original, compaction-recovery, compaction-long-context(`compaction/index.ts`, `speculative.ts`, `prompts.ts`, `deterministic-fallback.ts`), provider-port(`ai/src/types.ts`). PR #9304 파일 목록 확인됨. 기본값은 `senpi-188:packages/coding-agent/src/core/compaction/compaction-settings.ts:37`에서 확인됨 |
| 2026.12.21-8 | #9367 | `todo` 도구의 설명과 응답을 줄이고 첫 턴 문구를 맞춤 | D (C) | 모델이 받는 도구 설명이 바뀝니다. 게이트웨이는 `host/omo-bridge/continuity-control.ts:133-139`에서 todo 결과의 `details`를 읽습니다. 목표 버전도 `schema: "v2"`를 씁니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/todotools/tools/todo.ts:322`, 확인됨) |
| 2026.12.21-8 | #9244 | RPC 표준 출력에서 조각마다 커지는 메시지를 다시 직렬화하지 않음 | A | rpc-port, rpc-login, agent-tool-authority, agent-isolation-t02, agent-isolation-t03, agent-isolation-t18(`connection-handler.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-8 | #9253 | 큰 Bun 확장을 처음 읽을 때 가져오기마다 소스를 다시 만들지 않음 | E | 시작 속도만 바뀝니다. 확장 API 변화는 적혀 있지 않습니다 |
| 2026.12.21-8 | #9329 | 계정 제거가 동시에 일어난 토큰 갱신과 로그인을 지우지 않음 | A | provider-port, rpc-login(`auth-storage.ts`, `credential-accounts.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-8 | #9335 | `get_state`와 압축 로그가 디스크로 내린 내용을 동기 방식으로 다시 읽지 않음 | A (C) | rpc-port, compaction-original(`rpc-session-state.ts`). PR 파일 목록 확인됨. 게이트웨이는 `src/work.ts:1013`, `src/hub.ts:3823`에서 `get_state`를 씁니다. 응답 모양 불변은 추정입니다 |
| 2026.12.21-8 | #9341 | RPC 상태 계산에서 메시지 목록이 없을 때 대체값을 씀 | A | rpc-port, compaction-original(`rpc-session-state.ts`, 추정). #9346이 엄격한 접근으로 되돌렸습니다 |
| 2026.12.21-8 | #9343 | 로그 회전 잠금 정리에서 새 잠금을 지킴 | E | 로그 파일 내부 처리입니다 |
| 2026.12.21-8 | #9344 | CI 비교와 릴리스 발행이 실패 때 멈춤 | E | 릴리스 도구입니다 |
| 2026.12.21-8 | #9346 | #9341의 대체값을 빼고 `agent.state.messages`를 엄격하게 읽음 | A | rpc-port, compaction-original(`rpc-session-state.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-8 | #9347 | 압축 로그의 토큰 추정이 디스크 내용을 다시 읽지 않음 | A | compaction-port, compaction-recovery(같은 `agent-session.ts` 파일). 추정 함수 자체를 고치는 패치 줄은 없습니다(grep 0건 확인됨) |
| 2026.12.21-8 | #9348 | 요약 입력을 줄일 때 메시지를 반복해서 직렬화하지 않음 | A | compaction-port와 같은 압축 입력 줄이기 기능입니다. 파일은 `overflow-retry.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.21-8 | #9349 | 압축 로그가 메시지별 추정 토큰을 더함 | A | compaction-port, compaction-recovery(같은 `agent-session.ts` 파일). 게이트웨이는 이 로그를 읽지 않습니다(grep 0건 확인됨) |
| 2026.12.21-8 | #9353 | `--help`와 `--version`이 큰 묶음을 읽지 않음 | E | CLI 시작 속도만 바뀝니다 |
| 2026.12.21-8 | #9357 | eval 이름이 Python 내장 이름과 JS `scope`를 가리지 못함 | E | 게이트웨이는 eval 이름 등록 API를 쓰지 않습니다(grep 0건 확인됨) |
| 2026.12.21-8 | #8631 #9361 | `todo`가 뜻이 분명한 잘못된 호출을 고쳐서 처리 | D (C) | 모델의 호출이 거절되는 일이 줄어듭니다. 게이트웨이는 `src/engine/session-record.ts:6`, `host/omo-bridge/continuity-control.ts:129-139`에서 결과 상태를 읽습니다. 저장 모양 `v2`는 같습니다(확인됨) |
| 2026.12.21-8 | #9362 | 압축 로그에 `tokensFallback: "active"`를 남김 | A | compaction-port, compaction-recovery(같은 `agent-session.ts` 파일). 로그 필드 추가입니다(`senpi-188:packages/coding-agent/src/core/agent-session.ts:3669`, 확인됨) |
| 2026.12.21-8 | #9364 | 메모리 보고서가 힙 덤프 전에 사용량을 잼 | E | 진단 보고서만 바뀝니다 |
| 2026.12.21-7 | #8856 | 신뢰하지 않는 세션이 같은 폴더의 신뢰된 세션 MCP 서버를 끊지 않음 | D (A) | agent-isolation-t05, agent-isolation-t08과 같은 MCP 기능입니다. 파일은 `mcp/service.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.21-7 | #9311 | `work-custody` 기록에 전달 내용을 중복해서 쓰지 않음 | A | compaction-original(`session-manager.ts`). PR 파일 목록 확인됨. detached-child-answer는 이 기록 종류의 이름을 건너뛰기 목록에 씁니다(패치 줄 확인됨) |
| 2026.12.21-7 | #9312 | 쉬는 세션과 실패한 압축 뒤에 메모리를 놓음 | A | compaction-port(`compaction/compaction.ts`), compaction-recovery(`agent-session.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-7 | #9313 | 터미널 도구 카드의 그림 메모리를 놓음 | E | 터미널 화면만 바뀝니다 |
| 2026.12.21-7 | #9315 | 로그 회전 잠금 변경을 차례로 처리 | E | 로그 파일 내부 처리입니다 |
| 2026.12.21-7 | #9316 | 실패한 `compaction_end`를 보내기 전에 `isCompacting`을 끔. 압축 중 RPC `set_model`은 미룸 | A (C) | compaction-recovery가 같은 실패 `compaction_end` 블록을 고칩니다(패치 확인됨). compaction-port도 `agent-session.ts`를 고칩니다. 게이트웨이는 `src/work-watch.ts:991`, `src/hub.ts:4105`, `src/hub.ts:3830`에서 씁니다 |
| 2026.12.21-7 | #9320 | 요약 공급자가 503 등으로 실패하면 설정된 대체 모델로 요약 | A (D) | compaction-recovery가 같은 `_runDefaultCompaction` 호출 블록을 고칩니다(패치와 `senpi-188:packages/coding-agent/src/core/agent-session.ts:13013-13060` 확인됨). provider-failover와 목적이 비슷합니다 |
| 2026.12.21-7 | #9321 | 바쁜 호스트의 메모리 정리 대기를 2분으로 제한하고 압박 때 쉬는 세션 메모리를 놓음 | A | rpc-port(`session-command-router.ts`), update-background(`session-registry.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-7 | #9322 | 셸 종료가 실패해도 떨어져 나간 자식 프로세스에 종료 신호를 보냄 | A | command-keeper와 같은 셸 종료 기능입니다. 파일은 `packages/pty/src/registry.ts`로 겹치지 않습니다. PR 파일 목록 확인됨. 실제 충돌은 추정입니다 |
| 2026.12.21-7 | #9325 | 끊긴 프로세스의 세션 잠금 임시 파일을 치움 | E | 잠금 내부 정리입니다. 게이트웨이는 `.jsonl.lock` 파일을 읽지 않습니다(grep 0건 확인됨) |
| 2026.12.21-7 | #9327 | 10MB 넘는 base64에서 토큰 계산이 넘치지 않음. 쉬는 세션의 메모리 한도 조정 | A | compaction-recovery(`agent-session.ts`), update-background(`session-registry.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-7 | #9332 | MCP 호출마다 중단 신호를 나눠 메모리 누수를 막음 | E | `mcp/tool-client.ts` 내부 정리입니다. 우리 패치 파일이 아닙니다. PR 파일 목록 확인됨 |
| 2026.12.21-6 | #9307 | 동시에 셸을 만들 때 개수 한도를 바로 예약하고 종료 오류를 세션별로 나눔 | A | command-keeper와 같은 셸 관리 기능입니다. 파일은 `packages/pty/src/registry.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.21-4 | #9299 | 모델 중계 서버가 thinking 제어를 거절해도 Claude 세션을 계속함 | E | 여기서 gateway는 모델 중계 서버입니다. 파일은 `ai/src/api/anthropic-messages.ts`이고 우리 패치와 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.21-3 | 번호 없음 | `/settings`에서 팁 표시를 끄고 켬 | E | 터미널 화면만 바뀝니다 |
| 2026.12.21-3 | #9235 | 대화 전환과 확장 다시 읽기 뒤 이전 세션 참조를 놓음 | A | agent-isolation-t05, agent-isolation-t08(`mcp/index.ts`). PR 파일 목록 확인됨 |
| 2026.12.21-2 | #9104 | Windows eval이 함께 배포한 셸을 씀 | E | Windows 전용입니다 |
| 2026.12.21-2 | #9257 | 사용자, 답, 도구 결과, 사용자 정의 메시지의 순서를 전달과 세션 복구 뒤에도 지킴 | A (C) | compaction-original, update-background(`agent-session.ts`의 메시지 전달 경로). 표식 있는 전달 코드는 `senpi-188:packages/coding-agent/src/core/agent-session.ts:1706`에서 확인됨. 게이트웨이는 `src/work-watch.ts:978`, `src/hub.ts:4017`에서 `message_end`를 씁니다. 이 수정의 코드 위치는 추정입니다 |
| 2026.12.21-2 | #9269 | 끝난 세션의 Claude 구독 이어가기 상태를 메모리에서 지움 | E | 메모리 정리입니다. `session-reattach.ts` 등 3개 파일은 우리 패치 파일이 아닙니다. PR 파일 목록 확인됨 |
| 2026.12.21-2 | #9271 | Windows 셸 찾기의 빌드 수정 | E | Windows 전용입니다 |
| 2026.12.20-15 | #9260 | 첫 시작 때 전체 실행본을 다른 디스크로 복사하지 않음 | E | 시작 속도만 바뀝니다. 직접 만든 엔진에서의 동작은 아래에서 다시 확인합니다 |
| 2026.12.20-13 | #9255 | 팁 기록 저장이 첫 답을 늦추지 않음 | E | 터미널 팁입니다 |
| 2026.12.20-12 | #8687 | `/goal-wake lanes`로 하위 작업 결과만 기다림. 기본 동작은 같음 | A | agent-isolation-t17(`goal/index.ts`). PR 파일 목록 확인됨. 게이트웨이는 이 명령을 쓰지 않습니다(확인됨) |
| 2026.12.20-12 | #9188 | Windows Bash 선택을 분리 | E | Windows 전용입니다 |
| 2026.12.20-12 | #9214 | 전체 화면으로 돌아올 때 새 화면을 다시 지우지 않음 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-12 | #9227 | 답의 첫 글자를 기다림 없이 보임 | E | 터미널 화면의 표시입니다(추정) |
| 2026.12.20-12 | #9229 | `/goal-wake`를 내장 명령 이름으로 예약하고 설정 복원 때 옛 기록을 다시 읽지 않음 | A | agent-isolation-t17과 같은 goal 기능입니다. 명령 이름은 `senpi-188:packages/coding-agent/src/core/extensions/builtin/command-names.ts:18`에서 확인됨. 같은 파일 변경은 추정입니다 |
| 2026.12.20-12 | #9239 | 공급자 실행 전에 거절된 재시도가 대기 상태와 다음 재시도 횟수를 남기지 않음 | A (C) | account-hold-recheck, fallback-restore(같은 `agent-session.ts` 파일). PR 파일 목록 확인됨. 게이트웨이는 `src/work-watch.ts:1012`의 `auto_retry_end`와 `src/hub.ts:3831`의 `retryAttempt`를 씁니다 |
| 2026.12.20-12 | #9242 | 중단과 일시 정지 뒤 터미널 상태를 되돌림 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | 번호 없음 | eval 이름 처리기가 `scope.lifecycle`로 자원 수명을 정함 | E | 추가 API입니다. 게이트웨이는 쓰지 않습니다(grep 0건 확인됨) |
| 2026.12.20-11 | #9085 | 압축 뒤 도구 호출과 공급자 오류를 빈 답으로 세지 않음 | A | compaction-recovery와 같은 압축 뒤 복구 기능입니다. 파일은 `degradation-monitor.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.20-11 | 번호 없음 | 터미널 대화 전환 때 폴더 신뢰 창이 이전 세션을 붙잡지 않음 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | #9156 | 세션 이름 바꾸기 입력이 기존 이름 뒤에 붙음 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | #9170 | 크기를 바꾼 첫 화면에서 현재 메시지를 보임 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | #9175 | 전체 화면을 멈출 때 셸 기록에 대화를 중복하지 않음 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | #9185 | 선택 화면에서 페이지 키가 동작 | E | 터미널 화면만 바뀝니다 |
| 2026.12.20-11 | #9180 | ChatGPT 요금제 한도가 차도 크레딧으로 다음 요청을 낼 수 있으면 차단을 풂 | A (D) | extra-usage-release(`limit-store.ts`, `usage-cache.ts`, `usage-capacity.ts`, `usage-endpoints.ts`, `usage-poller.ts` 5개 모두). PR #9186 파일 목록 확인됨 |
| 2026.12.20-11 | #9201 | 기한 뒤에 취소를 확인한 도구 자식 프로세스가 다음 일을 계속 맡음 | E | 우리 패치는 `tool-child` 파일을 고치지 않습니다(확인됨). 게이트웨이 계약 변화도 적혀 있지 않습니다 |
| 2026.12.20-10 | #9107 | Windows 셸 묶음의 진입점과 릴리스 정보 | E | Windows 전용입니다 |
| 2026.12.20-10 | #9119 | Windows 셸 검사 작업 | E | Windows CI입니다 |
| 2026.12.20-9 | 번호 없음 | 확장이 도구 없이 eval 이름을 등록하는 `registerEvalBinding` 추가 | A | agent-tool-authority, agent-isolation-t09(`extensions/types.ts`). `senpi-188:packages/coding-agent/src/core/extensions/types.ts:3332`에서 확인됨. 게이트웨이는 쓰지 않습니다(grep 0건) |
| 2026.12.20-9 | #9089 | 긴급 압축이 메시지를 지울 때마다 긴 기록을 다시 훑지 않음 | A | compaction-port와 같은 긴급 줄이기 기능입니다. 파일은 `overflow-retry.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.20-7 | #9068 | 붙어 있는 RPC 클라이언트가 자기 세션의 자식 프로세스 목록을 봄 | A | update-background(`method-classes.ts`, `session-registry.ts`, `session-router-routing.ts`), command-keeper(`session-spawn-attestation.ts`), table-model-missing(`session-registry-types.ts`), agent-isolation-t02(`host-capabilities.ts`). PR 파일 목록 확인됨. 게이트웨이는 새 명령을 쓰지 않습니다 |
| 2026.12.20-6 | #9073 | RPC 호출자가 `retryFallback.retryReasons`로 모델 전환 이유를 제한 | A | table-model-missing, opus-5-6(`retry-fallback/settings.ts`), rpc-port(`connection-handler.ts`, `rpc-input-validation.ts`), update-background(`host-capabilities.ts`). PR 파일 목록 확인됨. 게이트웨이 `src`·`host`는 이 필드를 쓰지 않습니다 |
| 2026.12.20-6 | #9074 | 모델별 Claude 한도가 같은 계정의 다른 모델을 막지 않음 | A (C, D) | extra-usage-release(`limit-store.ts`, `usage-capacity.ts`). PR 파일 목록 확인됨. 게이트웨이는 `src/accounts/service.ts:113`, `src/accounts/service.ts:121`에서 계정 차단 여부를 읽습니다 |
| 2026.12.20-5 | #9071 | 한 모델 중계 서버 안의 한 공급사가 이름 없는 한도에 걸리면 다른 공급사로 이어감 | A (D) | fallback-restore, account-hold-recheck, table-model-missing(같은 `agent-session.ts` 파일). PR 파일 목록 확인됨. 여기서 gateway는 모델 중계 서버입니다 |
| 2026.12.20-3 | #9060 #9061 | 모델별 Claude 한도를 계정 전체 차단으로 저장하지 않음 | D (A) | extra-usage-release와 같은 계정 차단 기능입니다. 파일은 `failover.ts`로 겹치지 않습니다. PR 파일 목록 확인됨 |
| 2026.12.20 | #8988 | 맞지 않는 내장 grep 모듈이 있으면 경고하고 ripgrep을 씀 | E | 모듈 버전이 맞지 않을 때만 쓰는 대체 경로입니다. 정상 설치의 동작은 같습니다 |
| 2026.12.20 | #3149 | 물러난 확장 실행기가 낡은 문맥 오류를 알리지 않음. 진짜 오류는 계속 알림 | A | compaction-port, compaction-recovery, agent-isolation-t09, agent-isolation-t17(`extensions/runner.ts`). `senpi-188:packages/coding-agent/src/core/extensions/runner.ts:1685-1690`에서 확인됨 |

## B 흡수 후보

없음. 비슷해 보이지만 대신할 수 없는 항목은 다음과 같습니다.

- #9320과 provider-failover·compaction-recovery: 새 대체 경로는 압축 확장이 결과를 주지 않을 때의 기본 경로에만 있습니다(`senpi-188:packages/coding-agent/src/core/agent-session.ts:13007-13060`, 확인됨). provider-failover는 압축 확장의 요약 경로를 고칩니다(`host/omo-check/patches/README.md:1077-1099`, 확인됨).
- #9180과 extra-usage-release: #9180은 `chatgpt-subscription`만 다룹니다(`senpi-188:packages/coding-agent/src/core/subscription-limits/usage-capacity.ts:23-28`, 확인됨). 우리 패치는 Claude 추가 사용량을 다룹니다(`host/omo-check/patches/README.md:110-154`, 확인됨).
- #9239와 버그 660(보류된 재시도가 계속 예정으로 보임): 버그 660의 원인은 게이트웨이 코드입니다(`docs/patch-notes-next.md:1809`, 확인됨). 엔진 수정으로 없어지지 않습니다.
- #9074·#9060과 버그 420(Claude 계정이 모두 막힘으로 판정됨): 그 기록은 계정 2의 5시간 한도를 원인으로 추정합니다(`docs/patch-notes-next.md:589`). 모델별 한도라는 근거가 없어 같은 문제로 보지 않았습니다.

## D 운영 동작 변화

주 분류나 부 분류가 D인 항목입니다. 이전 동작은 변경 기록과 PR 설명을 따랐습니다.

- #9376: 이전에는 `~/.omo` 아래 검색이 거절될 수 있었습니다. 이제 일반 폴더는 검색하고 신원 파일은 계속 거절합니다.
- #9268: 이전에는 요약 전체를 매번 다시 썼습니다. 이제 덧붙이는 방식도 고를 수 있습니다. 기본 동작은 그대로입니다.
- #9367: 이전에는 `todo` 설명과 응답이 길었습니다. 이제 짧아져 토큰을 덜 씁니다.
- #9361: 이전에는 모양이 틀린 `todo` 호출을 거절했습니다. 이제 뜻이 분명하면 고쳐서 처리하고 짧게 알립니다.
- #8856: 이전에는 신뢰하지 않는 세션이 붙으면 신뢰된 세션의 프로젝트 MCP 호출이 실패했습니다. 이제 계속 동작합니다.
- #9320: 이전에는 요약 공급자가 503을 내면 압축이 실패하고 다음 입력도 막힐 수 있었습니다. 이제 기본 경로에서 대체 모델로 요약합니다.
- #9180: 이전에는 ChatGPT 요금제 한도가 차면 초기화까지 기다렸습니다. 이제 새 사용량 조회에서 크레딧을 확인하면 바로 보냅니다. 크레딧이 쓰일 수 있습니다.
- #9074, #9060: 이전에는 한 Claude 모델의 주간 한도가 계정 전체를 막을 수 있었습니다. 이제 그 모델만 막습니다.
- #9071: 이전에는 모델 중계 서버의 한 공급사 한도로 그 서버 전체를 건너뛰었습니다. 이제 다른 공급사로 이어갑니다. 구독 계정만 쓰면 영향이 없습니다(추정).

context.md의 D 감시 목록:

- 대체 모델 규칙은 #9071, #9073, #9320이 다시 바꿉니다.
- 신뢰 결정이 없는 세션의 MCP는 #8856이 관련됩니다. 신뢰하지 않는다는 기본값은 바뀌지 않습니다.
- `.omo/evidence` 자동 삭제, 질문 중 입력(`typed_message`), `deep` 통합, 기본 모델 변경, `deadlineUnsettled`, 인계 뒤 자동 재개, `settings.json` 해석 실패를 바꾼다고 적은 항목은 없습니다(본문 확인됨).

## main이 다시 확인할 것

- #9320: 게이트웨이 세션이 기본 요약 경로로 들어가는 경우와 운영 대체 목록을 확인해야 합니다. 운영 설정은 열지 않았습니다.
- #9257: 수정 PR 가운데 #9275만 조회했고 시험만 들어 있었습니다. 코드 수정으로 보이는 #9262의 파일 목록은 조회 상한 때문에 확인하지 못했습니다.
- `registerEvalBinding`: 도구를 만들지 않고 eval에 기능을 더합니다. 등록 에이전트의 도구 제한(agent-tool-authority, agent-isolation-t19)이 이 경로도 막는지 확인해야 합니다.
- #9322, #9307: command-keeper가 넘긴 셸을 새 종료 처리가 끝내지 않는지 확인해야 합니다. 같은 파일은 고치지 않습니다.
- #9260, #9368, #9369: 직접 만든 엔진에서도 실행본 복사가 우리 빌드를 쓰는지 확인해야 합니다. child-engine과 compile-cache-env의 동작에 영향을 줄 수 있습니다(추정).
- #9311: `work-custody` 기록의 내용이 바뀝니다. detached-child-answer가 이름만 보는지 확인해야 합니다. 게이트웨이의 활동 판정은 이 기록을 활동으로 세지 않습니다(`src/engine/session-activity.ts:22`, 확인됨).
- #9201, #9229, #9252, #9341, #9347, #9349, #9357, #9362: PR 파일 목록을 조회하지 않았습니다. 분류는 본문과 목표 소스를 따랐습니다.
