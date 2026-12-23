# senpi 변경 기록 검토 A 구간 (작업 2beb4aee)

- 범위: `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md` 674-995줄. 2026.12.19-12부터 2026.12.18-5까지입니다.
- 항목 수: 62 (`- `로 시작하는 줄). 표의 행 수: 62.
- 빈 버전(항목 없음): 2026.12.19-12, 2026.12.19-11, 2026.12.19-3, 2026.12.18-6.
- 겹침 확인: `SCRATCH/maps/filemap.json`의 `src`와 `patches`를 썼습니다. PR 40건은 바뀐 파일 목록을 조회했습니다. 나머지는 senpi-164의 `changes.md`, 원본 코드, 항목 문장으로 판단했습니다.
- 표기: 주 분류를 먼저 쓰고 부 분류를 대괄호에 씁니다. 표의 `확인됨`은 겹치는 파일이나 인용한 줄을 직접 확인했다는 뜻입니다. 운영에 미칠 영향은 시험하지 않았으므로 모두 `추정`입니다.
- `agent-session 묶음`은 `packages/coding-agent/src/core/agent-session.ts`를 고치는 우리 패치 24개입니다. 표에는 그중 기능이 가까운 패치 이름을 적습니다.

## 요약

| 분류 | 수 |
|---|---|
| A 겹침 | 25 |
| B 흡수 | 1 |
| C 계약 | 4 |
| D 기본값 | 19 |
| E 무관 | 13 |
| 합계 | 62 |

큰 위험은 다음과 같습니다.

1. #8994 재시도 취소와 대기 입력: 재시도를 취소하면 원래 요청을 다시 보내지 않고 대기 입력으로 새 차례를 시작합니다. 전체 중단이면 압축 뒤에도 입력을 대기열에 남깁니다. settle-order, resume-release-barrier, run-resume-repeat, account-hold-recheck가 같은 파일을 고칩니다. 게이트웨이는 `agent_settled`로 다음 입력을 정합니다(`src/work.ts:1593`, `src/hub.ts:4138`). 파일 겹침은 확인됨, 순서 영향은 추정입니다.
2. #8975 세션 ID 중복 거절: 이미 열린 세션과 ID가 같은 다른 파일을 경로로 열면 `session_id_in_use`로 거절합니다. 게이트웨이는 `src/work.ts:1078`에서 경로로 엽니다. `src/omo/generations.ts:94-95`는 `session_held`와 `session_path_in_use`만 기다립니다. 새 거절은 기다리지 않고 실패합니다. 코드는 확인됨, 운영에서 같은 ID의 파일 두 개가 생기는지는 추정입니다.
3. #8978 호스트 종료 원인 표시: 차례 사이에 호스트가 멈춰도 `session_abort`에 `system`과 `host_shutdown`이 붙습니다. goal과 loop는 사용자 중단으로 멈추지 않습니다. restart-contract, required-question-safe-point, command-keeper, agent-isolation-t17과 겹칩니다. 게이트웨이 확장은 `host/omo-bridge/agent-control.ts:1484`에서 이 이벤트를 받습니다. 겹침은 확인됨, 영향은 추정입니다.
4. #9005·#8971 세션 열기와 잠금: 같은 세션을 여는 요청을 줄 세우고, 죽은 호스트의 잠금을 회수합니다. 둘 다 `session-router-open.ts`를 바꿉니다. restart-contract, rpc-port, update-background를 다시 맞춰야 합니다. 겹침은 확인됨, 충돌 정도는 추정입니다.
5. #8985·#8982·#8976 압축 저장: 요약 후보 검사, 중복 저장, 취소된 요약의 저장 시점이 바뀝니다. compaction-port, compaction-recovery, compaction-original, compaction-original-payload와 겹칩니다. 겹침은 확인됨, 충돌 정도는 추정입니다.
6. #8960 재시작 뒤 자동 이어하기: 일을 하지 못한 시도는 3회 한도에서 뺍니다. 그래서 전보다 자동 이어하기를 더 할 수 있습니다. 재시작 뒤 자동 재개를 막는 restart-contract와 목적이 부딪힐 수 있습니다. 엔진 동작은 PR 설명으로 확인됨, 부딪힘은 추정입니다.

## 항목 표

| 버전 | PR·이슈 번호 | 항목(한 줄 요약) | 분류 | 근거(겹치는 패치 이름, 게이트웨이 파일:줄, 또는 무관 이유) |
|---|---|---|---|---|
| 2026.12.19-10 | #9052 | GitHub 릴리스의 설치 잠금 파일을 써도 npm이 미발행 작업공간 버전을 받으려 하지 않음 | E | 설치·배포 도구. 자체 빌드 때만 참고 |
| 2026.12.19-9 | #9049 | 터미널의 실행 중·입력 대기 표시를 화면 모드 전환 뒤에도 유지 | E | 터미널 화면 |
| 2026.12.19-8 | #9020 | 에이전트 SDK, MCP SDK, HTTP, 스키마 등 의존성 갱신 | D | Claude 구독과 MCP가 쓰는 라이브러리가 바뀜. senpi-164의 MCP SDK 1.32.2, undici 8.14.1, typebox 1.4.10 확인됨. 동작 차이는 추정 |
| 2026.12.19-8 | #9022 | CLI를 Bun 1.5.0으로 빌드·시험하고 린트도 Bun으로 실행 | E | 빌드 도구. 엔진을 직접 빌드할 때는 다시 확인 필요 |
| 2026.12.19-8 | #8909 | 세션을 바꾼 뒤 이전 세션을 메모리에서 바로 놓음 | A [D] | command-keeper, table-model-missing, update-background (`core/agent-session-runtime.ts`), 확인됨 |
| 2026.12.19-8 | #9017 | MCP 서버가 두 번째 전송 실패 뒤에도 재연결을 계속함 | D | `mcp/connection.ts`, `mcp/reconnect.ts`를 고치는 패치 없음(확인됨). 끊긴 MCP가 더 잘 복구됨 |
| 2026.12.19-8 | #9022 | 윈도우의 Bun 1.5.0에서 비공개 파이프 쌍 전달 지원 | E | 윈도우 전용 |
| 2026.12.19-8 | #9032 | 구독용 에이전트 SDK를 0.3.337로 유지 | D | Claude 구독 SDK 판. senpi-old 0.3.321, senpi-164 0.3.337, senpi-188 0.3.355 확인됨 |
| 2026.12.19-8 | #9041 | 빈 신뢰 묶음을 Bun에 CA 파일로 주지 않고, 오래된 신뢰 설정을 호스트 자식에 넘기지 않음 | D | `engine-trust/*`, `host-lifecycle-launch.ts`를 고치는 패치 없음(확인됨). compile-cache-env와 git-guard-env는 다른 파일로 자식 환경을 다룸 |
| 2026.12.19-7 | #9013 | 문서만 바꾼 커밋의 사전 검사를 빠르게 함 | E | senpi 개발 도구 |
| 2026.12.19-7 | #9010 | 소리 끈 파일·명령·RPC 감시를 재시작 뒤에도 끈 상태로 둠 | A [D] | command-keeper(`terminal/restore.ts`), agent-isolation-t13(`terminal/restore-handlers.ts`), 확인됨 |
| 2026.12.19-7 | #9012, #9014 | 화면용 `details`를 한중일 토큰 추정에서 빼 이른 자동 압축을 막음 | D | `compaction/estimate-cache-key.ts`를 고치는 패치 없음(확인됨). 자동 압축 시점이 바뀜 |
| 2026.12.19-6 | #9005 | 호스트 재시작이 느릴 때 세션 붙기가 복원을 기다림 | A [C] | restart-contract, rpc-port, update-background (`session-router-open.ts`), 확인됨. `open_session` 사용처 `src/work.ts:1078` |
| 2026.12.19-6 | #9007 | `omo --attach`가 시간 초과된 `get_entries` 읽기를 다시 시도함 | E | 터미널 붙기 화면(`modes/interactive/attach*.ts`)만 바뀜. 게이트웨이는 자체 클라이언트를 씀 |
| 2026.12.19-6 | #9009 | 붙기 충돌 시험이 임시 소켓 폴더를 남기지 않음 | E | 시험 전용 |
| 2026.12.19-5 | #9002 | 긴 도구 출력의 마지막 줄을 고르는 시간과 메모리 감소 | D | `core/tools/truncate.ts` 개선. 이 파일을 고치는 패치 없음(확인됨). 결과 형식 변화는 적혀 있지 않음 |
| 2026.12.19-5 | #8994 | 재시도 취소 때 원래 요청을 다시 보내지 않고, 전체 중단이면 입력을 대기열에 둠 | A [C, D] | agent-session 묶음(settle-order, resume-release-barrier, run-resume-repeat, account-hold-recheck), agent-isolation-t17(`goal/index.ts`), compaction-port(`extensions/types.ts`), 확인됨. `src/work.ts:1593`, `src/hub.ts:4138` |
| 2026.12.19-5 | #9001 | Bash 결과에 들어갈 수 있는 마지막 줄을 넣고 잘림을 바르게 알림 | E | 직접 실행용 `core/bash-executor.ts`만 바뀜. 게이트웨이는 RPC `bash`를 쓰지 않음(grep 0건, 확인됨). 에이전트 bash 도구와 무관하다는 판단은 추정 |
| 2026.12.19-5 | #9004 | 큰 Bash 기록을 화면에 그릴 때 전체를 다시 만들지 않음 | E | 터미널 화면(`interactive/components/bash-execution.ts`) |
| 2026.12.19-4 | #8985 | 미리 만든 요약이 있을 때 긴 세션의 차례 끝 지연 감소 | A [D] | compaction-port, compaction-recovery, compaction-original, compaction-original-payload (`compaction/index.ts`, `rejected-recovery.ts`, `session-manager.ts`), 확인됨 |
| 2026.12.19-4 | #8990 | 신뢰 기록이 클 때 반복되는 상태 읽기 비용 감소 | D | `trust-manager.ts`를 고치는 패치 없음(확인됨). 신뢰 기본값은 그대로이고 매번 파일을 다시 읽음 |
| 2026.12.19-4 | #8991 | 권한 규칙이 많을 때 상태 읽기 비용 감소 | A [D] | thinking-scope(`settings-manager.ts`), 확인됨. RPC 모양은 그대로 |
| 2026.12.19-2 | #8984 | 재시도 취소나 대체 모델 실패 뒤 세션이 실행 중으로 남지 않음 | A [C] | update-background(`lifecycle-session-binding.ts`), 확인됨. 게이트웨이는 lifecycle의 `running`을 판정에 씀: `src/work-watch.ts:170-180` |
| 2026.12.19 | #8435 | 확장 대화창을 바꾸거나 닫으면 대기 표시를 지움 | E | `modes/interactive`만 바뀜. RPC 질문 카드 경로가 아님(확인됨) |
| 2026.12.19 | #8968 | 첫 실행의 실행 사본 준비 시간 감소 | D | `runtime-snapshot/*`를 고치는 패치 없음(확인됨). 첫 시작이 빨라질 수 있음 |
| 2026.12.19 | #8972 | `retire_session` 요청이 겹치면 하나만 `alreadyRetired: false`를 받음 | E | 게이트웨이 미사용(grep 0건, 확인됨) |
| 2026.12.19 | #8975 | 이미 쓰는 세션 ID를 가진 다른 파일의 열기를 거절 | A [C] | restart-contract, rpc-port, update-background(`session-router-open.ts`), table-model-missing(`session-registry-types.ts`), 확인됨. `src/work.ts:1078`, `src/omo/generations.ts:94-95` |
| 2026.12.19 | #8976 | 취소됐거나 오래된 요약을 기록에 쓰기 전에 버림 | A [D] | agent-session 묶음(compaction-port, compaction-recovery, compaction-original, compaction-long-context), 확인됨 |
| 2026.12.19 | #8977 | 묶음 Node 첫 실행의 Codemode 변환을 미리 준비 | E | 묶음 Node 실행과 배포 포장용. 게이트웨이는 엔진을 Bun으로 띄움 |
| 2026.12.19 | #8978 | 호스트 종료 때 goal을 유지하고 거짓 loop 중지 알림을 없앰 | A [C, D] | restart-contract, required-question-safe-point, command-keeper, rpc-port(`session-router-close.ts`), agent-isolation-t17(goal, loop), update-background(`worker-session-registry.ts`), 확인됨. `host/omo-bridge/agent-control.ts:1484` |
| 2026.12.19 | #8980 | 짧은 입력과 요약의 토큰 추정 비용 감소 | D | 추정 계산의 성능 개선. 저장된 추정값의 확인 방법이 바뀜. 겹치는 패치는 찾지 못함(추정) |
| 2026.12.19 | #8982 | 세션이 쉬기 시작할 때 끝난 요약을 한 번만 저장 | B [A] | 버그 74(같은 압축 기록이 세션 파일에 2~3번 쓰임)와 같은 증상. compaction-port, compaction-recovery, compaction-original과 파일 겹침 확인됨. 같은 원인인지는 추정 |
| 2026.12.19 | #8983 | 읽기 도구가 접근을 한 번만 확인하고 받은 바이트로 그림을 판정 | D | `core/tools/read-core.ts`를 고치는 패치 없음(확인됨). 이름이 같은 로컬 파일이 원격 읽기를 바꾸지 않음 |
| 2026.12.18-12 | #8931 | 저장된 신뢰 결정을 쓰기 잠금 없이 읽음 | D | `trust-manager.ts`를 고치는 패치 없음(확인됨). 신뢰 기본값은 그대로이고 시작이 잠금을 기다리지 않음 |
| 2026.12.18-12 | #8963 | 메모리 전용 RPC 세션은 제어 수신함 파일을 만들지 않음 | A | rpc-port, rpc-login, agent-tool-authority, agent-isolation-t02·t03·t18 (`connection-handler.ts`), 확인됨 |
| 2026.12.18-12 | #8965 | 확장이 큰 세션의 전체 기록을 읽을 때 디스크 요청 감소 | A [D] | compaction-original(`session-manager.ts`), 확인됨 |
| 2026.12.18-12 | #8967 | 큰 글 파일의 일부만 읽을 때 메모리와 지연 감소 | D | `read-core.ts`, `read-text.ts`, `truncate.ts`를 고치는 패치 없음(확인됨). 읽기 도구 성능 |
| 2026.12.18-12 | #8971 | 잠금을 잡은 채 죽은 호스트 뒤에 새 호스트가 세션을 다시 열 수 있음 | A [C] | restart-contract, rpc-port, update-background(`session-router-open.ts`), 확인됨. `open_session` 사용처 `src/work.ts:1078` |
| 2026.12.18-11 | #8930 | RPC 상태에 세션이 조용한지와 막는 이유(`quiescence`)를 추가 | A [C] | rpc-port, compaction-original(`rpc-session-state.ts`, `rpc-session-state-types.ts`), 확인됨. `get_state` 사용처 `src/work.ts:1383`, `src/hub.ts:1169-1170`. 필드 추가 |
| 2026.12.18-11 | #8936 | 세션 목록과 상태에 Git 작업 폴더와 브랜치를 추가 | A [C] | restart-contract, rpc-port, update-background(`session-router-open.ts`), table-model-missing(`session-registry-types.ts`), 확인됨. `src/work.ts:546`, `host/omo-bridge/bridge.ts:217`. 필드 추가 |
| 2026.12.18-11 | #8932 | 구독 도구 넘김 문구가 결과 전달 방법을 설명하고 숨기라는 말을 뺌 | A [D] | agent-isolation-t09(`anthropic-subscription/tools.ts`), 확인됨. 게이트웨이에 이 문구를 읽는 코드 없음(grep 0건) |
| 2026.12.18-11 | #8935 | 같은 호스트를 동시에 확인할 때 잠금 소유자가 SQLite를 기다리며 막히지 않음 | D | `host-ensure.ts`, `host-ensure-lock.ts`를 고치는 패치 없음(확인됨). 엔진 하위 호스트 시작 지연이 줄 수 있음(추정) |
| 2026.12.18-11 | #8939 | 호스트 재사용 때 큰 임시 폴더를 읽는 시간 감소 | D | `host-scratch-scan.ts` 등을 고치는 패치 없음(확인됨). 임시 폴더가 큰 맥에서 하위 호스트 시작이 빨라질 수 있음(추정) |
| 2026.12.18-11 | #8950 | 부모가 취소한 하위 작업의 물려받은 Stop을 차례 없이 풂 | A [D] | run-resume-repeat(`run-holds.ts`), resume-release-barrier와 agent-session 묶음, rpc-port, update-background(`method-classes.ts`), agent-isolation-t18, 확인됨. `cancel_for_run`은 게이트웨이 미사용(grep 0건) |
| 2026.12.18-11 | #8956 | 큰 세션을 다시 열 때 복구 지문을 읽는 중에 계산 | D | `session-transcript-*.ts`, `session-entry-file.ts`를 고치는 패치 없음(확인됨). 다시 열기 성능 |
| 2026.12.18-11 | #8958 | 큰 압축 세션을 여는 동안 타이머와 소켓을 멈추지 않음 | A [D] | compaction-original(`session-manager.ts`), 확인됨 |
| 2026.12.18-11 | #8960 | 일을 하기 전에 끝난 이어하기 시도를 재시작 한도에서 뺌 | D [A] | 한도 3회(senpi-164:packages/coding-agent/src/core/host-restart-continuation.ts:21) 확인됨. 이 파일을 고치는 패치 없음. restart-contract와 기능이 가까움(추정) |
| 2026.12.18-11 | #8962 | 상태 만들기에서 없는 `externalAdmission`을 처리하고 시험 기준을 맞춤 | A | rpc-port, compaction-original(`rpc-session-state.ts`). 항목에 적힌 함수 이름으로 판단했으므로 추정 |
| 2026.12.18-10 | #8943 | 한도를 넘은 세션을 열 때 첫 사용자 입력을 찾으려고 전체를 다시 읽지 않음 | A [D] | compaction-original(`session-manager.ts`), compaction-original-payload와 thinking-scope(`sdk.ts`), agent-session 묶음, 확인됨. 원래 입력 보호 기능과 직접 가까움 |
| 2026.12.18-10 | #8947 | 큰 도구 결과가 있는 세션을 열 때 임시 메모리 감소 | D | `session-entry-file.ts`를 고치는 패치 없음(확인됨). 세션 열기 성능 |
| 2026.12.18-10 | #8948 | bash의 빈 `GIT_PAGER`와 `PAGER` 기본값을 `cat`으로 통일 | A [D] | agent-isolation-t07(`terminal/tools/bash.ts`), 확인됨 |
| 2026.12.18-9 | #8934 | 큰 압축 세션을 색인하면서 내장 상태를 함께 복원 | A [D] | compaction-original(`session-manager.ts`), command-keeper와 update-background(`agent-session-runtime.ts`), thinking-scope(`sdk.ts`), 확인됨 |
| 2026.12.18-9 | #8938 | 넘어온 확장 상태가 없으면 세션 파일을 두 번 읽지 않음 | D | `session-move/extension-state.ts`를 고치는 패치 없음(확인됨). 세션 열기 성능 |
| 2026.12.18-8 | #8918 | 여러 RPC 세션이 동시에 이벤트를 보낼 때 멈춤 감소 | D | `session-event-writer-*.ts`를 고치는 패치 없음(확인됨). 항목은 표준 출력을 말하지만 같은 쓰기 모듈을 여러 세션 호스트도 씀. 소켓에서의 효과는 추정 |
| 2026.12.18-8 | #8919 | 세션 가지를 옮길 때 긴 가지의 요약 준비 시간 감소 | E | 가지 이동 기능. 게이트웨이 미사용(`navigate_tree` grep 0건, 확인됨) |
| 2026.12.18-8 | #8922 | 압축 뒤 기록이 매우 긴 세션을 다시 열 때 스택 넘침 수정 | A [D] | compaction-original(`session-manager.ts`), 확인됨 |
| 2026.12.18-7 | oh-my-openagent#17047 | `compaction.enabled: false`이면 문맥 줄이기용 선제 압축도 멈춤 | A [C, D] | compaction-port, compaction-recovery(`context-reduction-lifecycle.ts`, senpi-164 148-154줄), 확인됨. 이 설정 사용처 `test/contract/cold-session-controls.contract.test.ts:24` |
| 2026.12.18-5 | #8905 | `host ensure`가 바쁜 호스트 옆에 두 번째 호스트를 띄우지 않고 `foreign_writer`로 거절 | C [D] | `test/contract/daemon-compile-cache.contract.test.ts:64`가 `host ensure`를 씀. 거절 코드를 읽는 게이트웨이 코드는 없음, 확인됨 |
| 2026.12.18-5 | #8906 | 멈춘 호스트를 다시 `host_stalled`로 거절 | C | `test/contract/daemon-compile-cache.contract.test.ts:64`. 거절 코드만 바뀜, 확인됨 |
| 2026.12.18-5 | #8908 | 등록 포인터가 사라진 살아 있는 호스트를 `host ensure`가 찾음 | C [D] | `test/contract/daemon-compile-cache.contract.test.ts:64`, 확인됨 |
| 2026.12.18-5 | #8910 | 닫힌 세션의 상주 데이터 폴더를 다시 만들지 않음 | A [D] | compaction-original(`session-manager.ts`), agent-session 묶음, 확인됨 |
| 2026.12.18-5 | #8911 | 감독 프로세스가 연결을 받는 조용한 외부 호스트를 다시 `foreign_writer`로 거절 | C | `test/contract/daemon-compile-cache.contract.test.ts:64`. 거절 코드만 바뀜, 확인됨 |

## B 흡수 후보

- #8982 → 버그 74(같은 압축 기록이 짧은 시간에 여러 번 저장됨). 버그 74의 중복 기록은 ID가 다르고 요약 내용은 같습니다. 상류의 재현도 같은 모양입니다. 요약 생성 완료와 `agent_settled`가 같은 요약을 각각 저장했습니다. 수정은 senpi-164:packages/coding-agent/src/core/extensions/builtin/compaction/index.ts:312-319에 있습니다.
- 같은 원인인지는 추정입니다. 버그 74는 더 오래된 엔진에서 발견됐고, 한 사례는 중복이 3건입니다. 상류 재현은 2건입니다.
- 이 항목으로 지울 수 있는 패치는 없습니다. 버그 74를 고치는 패치가 없기 때문입니다.
- 이 구간에서 우리 패치를 통째로 대신하는 항목은 찾지 못했습니다.

## D 운영 동작 변화

주 분류가 D인 항목입니다. 성능만 바뀐 항목은 마지막에 묶었습니다.

- #9012·#9014 자동 압축 시점. 이전: 화면용 `details`의 한글도 토큰으로 세어 일찍 압축할 수 있었습니다. 이후: 모델에 보내는 내용만 셉니다.
- #8960 재시작 뒤 이어하기. 이전: 일을 하지 못한 시도도 3회 한도에 들어갔습니다. 이후: 실제로 진행한 이어하기만 셉니다. 감시 목록의 "인계 뒤 자동 재개"에 해당합니다.
- #9017 MCP 재연결. 이전: 두 번째 전송 실패 뒤 재연결이 멈출 수 있었습니다. 이후: 계속 다시 시도하고, 정지한 서버는 정지한 채로 둡니다.
- #9041 CA 설정. 이전: 빈 신뢰 파일을 Bun이 CA로 읽으려 했습니다. 이후: 빈 파일은 넘기지 않습니다.
- #9020·#9032 구독 SDK. 이전(senpi-old): 0.3.321입니다. 이후(senpi-164): 0.3.337입니다. 최종 목표 senpi-188은 0.3.355입니다.
- #8983 읽기 도구. 이전: 이름이 같은 로컬 파일로 그림 여부를 정할 수 있었습니다. 이후: 실제로 읽은 바이트로 정합니다.
- #8931 신뢰 결정 읽기. 이전: 다른 쓰기 작업의 잠금을 기다렸습니다. 이후: 기다리지 않습니다.
- 성능만 바뀐 항목: #8918, #8935, #8938, #8939, #8947, #8956, #8967, #8968, #8980, #8990, #9002. 이전보다 지연이나 메모리 사용이 줄어듭니다. 효과의 크기는 이 맥에서 재지 않았습니다.

부 분류가 D인 항목 중 운영자가 알아볼 만한 것은 다음과 같습니다.

- #8948 백그라운드 bash. 이전: Git 출력이 페이지 보기에서 멈출 수 있었습니다. 이후: `cat`을 써서 끝납니다. 직접 정한 값은 그대로 씁니다.
- #8978 엔진 종료. 이전: 진행 중인 goal이 사용자 중단으로 막힐 수 있었습니다. 이후: goal이 활성 상태로 남습니다.
- oh-my-openagent#17047 압축 끄기. 이전: 설정을 꺼도 선제 압축이 차례를 멈췄습니다. 이후: 설정을 끄면 멈추지 않습니다.

감시 목록의 나머지 항목은 이 구간에 없습니다. `.omo/evidence` 자동 삭제, GPT 한도 뒤 Claude 대체, `typed_message`, 신뢰 기본값, `deep` 통합, 기본 모델, 하위 작업 대체 순서, `deadlineUnsettled`, `settings.json` 해석 실패가 여기에 해당합니다. 이 판단은 674-995줄 전체를 읽고 했습니다.

## main이 다시 확인할 것

1. #8982와 버그 74가 같은 원인인지 확인해야 합니다. 새 엔진에서 쉬는 시점의 요약 저장을 재현하면 됩니다.
2. #8975의 `session_id_in_use`가 게이트웨이의 세션 교체나 복구에서 나올 수 있는지 확인해야 합니다. ID가 같은 세션 파일 사본이 있으면 열기가 실패합니다.
3. #8994와 #8984 뒤에도 `agent_settled`와 lifecycle의 순서가 게이트웨이 가정과 맞는지 계약 시험이 필요합니다. settle-order와 update-background를 옮길 때 함께 봐야 합니다.
4. #8960과 #8978이 restart-contract의 "재시작 뒤 스스로 재개하지 않음"과 맞는지 확인해야 합니다.
5. #8930의 `quiescence`가 게이트웨이의 `ownedQuiet`(`src/work-watch.ts:175-181`)를 대신할 수 있는지는 후속 검토 대상입니다. 이번 이관에 꼭 필요하지는 않습니다.
6. #9022와 #9052는 분류로는 무관합니다. 하지만 가안 1은 엔진을 직접 빌드합니다. Bun 1.5.x와 설치 잠금 조건을 빌드 계획에서 확인해야 합니다.
7. PR 조회 상한 40건 때문에 #9001, #9002, #9004, #8906, #8911, #8919, #8939, #8947, #8967, #8968, #8977, #8980, #8983은 senpi-164의 `changes.md`로 판단했습니다. #8962는 항목 문장으로만 판단했습니다.
