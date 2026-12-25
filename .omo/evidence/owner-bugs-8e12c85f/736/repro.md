# 버그 736 재현과 입증 (작업 8e12c85f)

- 실행 기록: `before.txt`(탐침 두 개, 2026-12-24 20:46 KST)와 `before-guards.txt`(가드 시험). 커밋은 c129defc5입니다. a12e735cc에 문서 파일 3개만 더한 커밋입니다.
- 엔진: OMO 5.1.188 / senpi 2026.12.23-4, 빌드 `5.1.188-zgw.1`. 줄 번호는 이 트리의 패치를 모두 적용한 엔진 소스 기준입니다. 경로는 omo 저장소의 `packages/` 아래이고, `[senpi]`는 senpi 저장소입니다.
- 작성자 검색의 원출력: `writers.txt`(검색 S1~S8). 탐침: `source-probe.ts`, `takeover-probe.ts`, `run.sh`.

## 1. 판정

| 항목 | 판정 |
| --- | --- |
| 증상: 새 엔진으로 옮긴 실행이 `paused`(`session_shutdown`)로 남고, `attach`와 `start`로 풀리지 않으며, 옛 프로세스가 끝나야 이어짐 | REPRODUCED |
| 접은 뒤 옛 엔진이 실행 파일과 사건 기록에 쓰지 않음 | 입증됨. 작성자를 모두 읽었고 늦은 경우를 재현했습니다. |
| 접은 뒤 옛 엔진이 하위 작업 기록에 쓰지 않음 | PARTLY. host-session 하위 작업만 관측했습니다. 나머지는 7절입니다. |

## 2. 일어난 순서 (`before.txt`의 줄 번호)

실제 엔진 두 개, 시나리오 `wait-for-exit`:
1. 26줄: 실행은 `running`, lease는 옛 엔진의 pid입니다. 하위 작업은 `running`, `host-session`, `host_pid`는 옛 엔진입니다.
2. 57~58줄: 옛 엔진이 `dag.run.paused`(`session_shutdown`, seq 7)를 쓰고 실행 파일에 `previousLeaseHolderPid`를 남깁니다.
3. 59~62줄: 옛 엔진이 하위 작업 기록을 `rpc_detached`(`host_pid` 없음)로 바꾸고 `suspended` 사건을 씁니다. 옛 엔진의 마지막 쓰기입니다.
4. 63줄: `session_closed`(`handoff_parked`)가 옵니다.
5. 64~65줄: 새 엔진이 세션을 열고 하위 작업을 다시 붙입니다(`host_pid`가 새 엔진). 옛 엔진은 살아 있습니다.
6. 28~29줄: `attach`는 `attached`, `start`는 같은 실행을 돌려줍니다. 실행은 `paused` 그대로입니다.
7. 30줄, 67~73줄: 하위 작업이 접은 뒤에 끝납니다. 끝을 기록한 것은 새 엔진입니다. 실행은 여전히 `paused`이고 다음 노드는 시작하지 않습니다.
8. 75~80줄, 31줄: 옛 엔진을 SIGKILL로 끝냅니다. 1초 안에 새 엔진이 lease를 잡고 `dag.run.resumed`(seq 9)를 씁니다.
9. 33~34줄: 실행이 끝납니다. 두 하위 작업은 한 번씩만 시작했습니다. 접은 뒤 옛 쪽 쓰기는 0건입니다(4.7초).

시나리오 `released-mark`(108~116줄): 접은 뒤 표시를 손으로 지웠습니다. 옛 엔진이 살아 있는데 새 엔진이 이어받았습니다(112줄). 하위 작업은 다시 시작하지 않았습니다. 옛 쪽 쓰기는 0건입니다(3.9초, 옛 엔진은 끝까지 살아 있음).

소스 탐침(7~23줄): 실제 스케줄러, 복구, 저널에 가짜 작업 관리자를 붙였습니다. 접은 뒤 늦은 재시도 타이머, lease 해제, 늦게 끝난 하위 작업을 일으켰습니다. 옛 호스트의 쓰기는 0건이고 두 파일의 바이트가 같습니다(9, 14줄). 옛 호스트가 살아 있으면 새 호스트는 `skipped:live_lease`입니다(10, 15줄).

## 3. 원인과 작성자 목록

원인:
1. 옛 엔진의 종료 멈춤이 자기 pid를 `previousLeaseHolderPid`로 남깁니다(`senpi-task/src/dag/recovery-shutdown.ts:29`, `run-lease.ts:157-160`). 확인됨(재현)
2. 새 엔진은 그 pid가 살아 있으면 남이 쥔 실행으로 봅니다(`run-lease.ts:115-127`, `recovery-claim.ts:97-99`). 확인됨(재현)
3. 새 엔진은 1초마다 그 pid만 봅니다. 끝나면 다시 복구합니다(`omo-senpi/src/components/task/dag-recovery-sweeps.ts:44-75`, `senpi-task/src/dag/recovery-lease-watch.ts:28`, `:56-67`). 확인됨(재현)
4. `attach`는 읽기만 합니다(`components/task/dag-tool.ts:176-187`). `start`는 `pending`인 실행만 시작합니다(`dag-scheduler-registry.ts:88-98`). 확인됨(코드)
5. 옛 프로세스가 오래 남는 것은 하위 작업의 세션이 옛 엔진 안에서 돌기 때문입니다. 추정(기록을 쓴 프로세스는 두 엔진뿐이었습니다, 35줄)

실행 파일과 사건 기록의 작성자(S1~S5). 실제 쓰기는 `senpi-task/src/dag/store.ts`의 `appendEvent`, `writeCheckpoint`, `writeResult`, `writeKey`, `pruneExpired`뿐입니다.

| 작성자 | 위치 | 접은 뒤 옛 프로세스에서 도는가 |
| --- | --- | --- |
| A. 스케줄러의 사건 추가(시작, 전이, 부착, 완료, 취소, 자동 재시도) | `scheduler-frontier.ts:28,66,76,78,130,146`, `scheduler-context.ts:123`, `scheduler-task-attachment.ts:25,28`, `scheduler-admission.ts:234,264`, `scheduler-cancellation.ts:50`, `scheduler-self-resume.ts:121`, `scheduler-pending-revival.ts:172`, `infrastructure-retry.ts:105` | 아니오. `scheduler.ts:203-216`이 타이머와 구독을 끊고, `dag-runtime-shutdown.ts:53-55`가 루프의 끝을 기다린 뒤 59줄에서 멈춤을 씁니다. 확인됨(재현) |
| B. 종료 멈춤 | `recovery-shutdown.ts:18,29`, `run-acquisition.ts:222` | 이것이 마지막 쓰기입니다. 단 처리기가 10초를 넘으면 senpi는 기다리지 않고 세션을 닫습니다(`[senpi] coding-agent/src/core/settings-manager.ts:149`, `core/extensions/handler-budget.ts:1-5`). 그때는 `session_closed` 뒤에 멈춤이 쓰입니다. 확인됨(코드), 재현 안 함 |
| C. 복구와 이어받기 | `recovery.ts:251,312,371,411,439,512,522`, `recovery-install.ts:63`, `recovery-completed-node.ts:66,78`, `recovery-claim.ts:24,72`, `journal.ts:185` | 아니오. 세션 시작과 lease 감시에서만 돌고, 감시는 종료의 첫 단계에서 닫힙니다(`dag-runtime-shutdown.ts:25`, `dag-recovery-sweeps.ts:101-105`). 같은 세션을 옛 엔진에서 다시 열면 돕니다. 확인됨(코드) |
| D. 세션의 도구와 명령(시작, 수정, 재시도, 보내기, 취소, 사용자 Stop) | `manager.ts:495,496,511,665,666`, `node-retry.ts:87,141,152`, `node-send.ts:55,127,135,136`, `node-control-context.ts:112,123`, `run-reentry.ts:74`, `paused-controls.ts:37,80,119,140,173`, `paused-child-recovery.ts:28,47`, `held-trigger.ts:38`, `components/task/dag-run-cancel.ts:46`, `dag-run-pause-source.ts:45,106` | 아니오. 세션이 닫혀 부를 것이 없고 등록도 풀립니다(`dag-runtime.ts:592-605`). 확인됨(코드) |
| E. 되살린 하위 작업의 감시자 | `node-send-revive.ts:133-147,173,185,209` | 종료가 끊지 않습니다. 다만 이미 끝난 실행에만 걸리고, 그런 실행은 종료 멈춤의 대상이 아닙니다(`run-acquisition.ts:24`, `:92-95`). 이 증상의 실행과는 다른 경우입니다. 확인됨(코드), 재현 안 함 |
| F. 스케줄러 실패 처리 | `components/task/dag-scheduler-registry.ts:76-84`, `dag-scheduler-failure.ts:64,136,140,145` | 아니오. 실행이 `running`일 때만 씁니다(`run-acquisition.ts:87-90`, `dag-scheduler-failure.ts:164-174`). 확인됨(코드), 재현 안 함 |
| G. lease 해제 | `run-lease.ts:133-140` | 아니오. `leaseHolderPid`가 자기일 때만 씁니다. 확인됨(재현) |
| H. 보존 기간 청소 | `components/task/dag-retention-sweep.ts:20,26,40`, `store.ts:302-335` | 아니오. 끝난 지 오래된 실행만 지웁니다. 확인됨(코드) |

lease를 주기적으로 갱신하는 코드는 없습니다. 실행의 lease는 pid 하나입니다(S8). `lifecycle/admission-lease.ts:226`의 갱신은 다른 파일입니다. 확인됨(코드)

하위 작업 기록의 작성자(S6, S7). 실제 쓰기는 `senpi-task/src/store/record-write.ts:51,76,78`과 `store/event-log.ts:27`입니다. 부르는 곳은 225곳입니다(manager 74, lifecycle 74, task 28, steering 27, workpool 12, completion 5, store 3, team 2). 한 곳씩이 아니라 무엇이 부르는지로 나눠 판정했습니다.

| 부르는 것 | 접은 뒤 옛 프로세스에서 도는가 |
| --- | --- |
| 종료 때 떼어 놓기(`lifecycle/shutdown.ts:71-72`, `:133-137`) | 옛 엔진의 마지막 쓰기입니다(59~62줄). 확인됨(재현, host-session) |
| 하위 작업의 끝과 결과 기록 | 아니오. 떼어 놓을 때 소유를 버립니다(`shutdown.ts:105`). 늦게 끝난 하위 작업은 새 엔진이 기록했습니다(67~73줄). 확인됨(재현, host-session). 다른 종류는 관측하지 않았습니다. |
| 완료 알림의 재시도(`completion/notifier.ts:52-93`) | 타이머는 남을 수 있습니다(8회까지, 간격 30초까지). 전달이 성공해야 기록을 씁니다(`:86-90`). 은퇴한 조정자는 받지 않습니다(`components/task/parent-notifier.ts:78`, `extension/compose.ts:187`). 확인됨(코드), 재현 안 함 |
| 수명주기 타이머 | 아니오. 종료가 멈춥니다(`lifecycle/create.ts:47-73`, `components/task/event-bridge.ts:304`, `:320`). 확인됨(코드) |
| 세션의 도구(steering, workpool, team) | 추정. 한 곳씩 읽지 않았습니다. |
| 시작 중이던 하위 작업(`manager/manager.ts:1330`) | 5초만 기다립니다. 늦은 시작은 소유 확인에서 걸린다고 주석에 있습니다. 재현 안 함 |

## 4. 엔진 업그레이드로 달라진 것

- 증상과 원인 세 단계는 5.1.188에 그대로 있습니다. 확인됨(재현)
- 5.1.188은 스케줄러가 물러난 뒤에 멈춤을 쓰고(`components/task/dag-runtime-shutdown.ts:46-59`), 새 엔진이 세션 시작 때 떼어진 하위 작업을 다시 붙입니다(64~65줄). 확인됨(코드, 재현)
- 5.1.79와는 비교하지 않았습니다. 5.1.79는 묶인 파일뿐이라 같은 줄을 찾지 못했습니다.

## 5. 권하는 수정

엔진 소스 패치 하나입니다(omo, 목록의 끝). 옛 엔진이 손을 뗐다고 직접 적게 합니다.
1. 옛 엔진: `senpi-task/src/dag/recovery-shutdown.ts`에 `releaseShutdownPause(parentSessionId)`를 더하고 `recovery.ts`의 `DagRecovery`로 냅니다. 실행 잠금 안에서 다시 읽습니다. 실행이 `paused`이고(사용자 Stop 아님), 표시가 자기 pid이고, 활성 노드의 하위 작업이 모두 끝났거나 `rpc_detached`(`host_pid` 없음)일 때만 표시를 지웁니다. 아니면 그대로 둡니다.
2. 부르는 곳: `omo-senpi/src/components/task/index.ts`의 `wireDagLifecycle`. 지금은 실행 멈춤(`:394-397`)이 하위 작업 떼어 놓기(`event-bridge.ts:299-384`)보다 먼저입니다. 해제는 떼어 놓기 뒤, `runtime.dispose()`(`:424`) 앞이어야 합니다. `dag-runtime.ts`의 `DagRuntime`에 메서드를 더합니다.
3. 새 엔진: lease 감시가 pid만 봅니다(`recovery-lease-watch.ts:56-67`). 표시가 지워진 것도 보고 다시 복구하게 합니다(`dag-recovery-sweeps.ts`의 `watchLiveLease`). 세션 시작 복구는 그대로 두어도 표시 없는 실행을 가져갑니다(112줄).

약해지면 안 되는 것:
- 옛 엔진이 하위 작업을 아직 쥐고 있으면 새 엔진은 기다립니다(`run-lease.ts:87-97`).
- 표시를 지우기 전에 죽은 옛 엔진의 실행은 지금처럼 이어받습니다.
- 멈춤 뒤 옛 엔진은 실행에 쓰지 않습니다.
- 새 엔진이 하위 작업을 붙이지 못했고 되살릴 약속도 없을 때 이어받으면 노드가 `resume_task_orphaned`로 실패합니다(`recovery.ts:381-383`, 21줄). 이어받기는 하위 작업 대조 뒤(`index.ts:402-407`)에만 일어나야 하고, 그런 노드는 실패시키지 말고 기다려야 합니다.
- 사용자 Stop으로 멈춘 실행은 자동으로 가져가지 않습니다.
- 패치 없는 옛 엔진(지금 설치된 것)은 표시를 남깁니다. 이 버전으로 가는 첫 업데이트는 나아지지 않습니다.

버린 대안:
- 게이트웨이가 `session_closed`(`handoff_parked`) 뒤에 실행 파일을 고침. 엔진 저장소에 둘째 작성자가 생기고, 닫힘이 멈춤보다 먼저 올 수 있습니다(3절 B).
- 새 엔진만 고쳐 "멈춤이 있고 하위 작업이 모두 떼어짐"을 보고 가져감. 첫 업데이트부터 듣습니다. 그러나 옛 엔진의 메모리 안 일을 기록만으로 짐작하고, 입증 범위가 host-session뿐입니다.
- 옛 엔진을 더 빨리 끝냄(버그 704의 길). 시간만 줄입니다.

실패하는 가드: `test/engine-source/workflow-takeover.guards.ts`. 고칠 동작 2개는 실패합니다(`before-guards.txt` 35, 60줄, 까닭은 18, 43줄의 `skipped:live_lease`). 지켜야 할 동작 4개는 통과합니다(61~64줄).

## 6. 작업 7a5c98a4와 겹치는 곳

- 권하는 수정은 omo 저장소의 파일만 바꿉니다. 7a5c98a4가 바꾸는 `src/hub.ts`와 senpi의 `agent-loop.ts`, `agent.ts`, `agent-session.ts`, RPC `prompt`, `session-turn-attempt.ts`는 필요 없습니다.
- 겹칠 수 있는 곳은 `host/omo-check/source/series.json`(둘 다 끝에 더함)과 엔진 빌드의 개정 번호입니다.
- `index.ts`와 `event-bridge.ts`는 이미 `stop-session-work`와 `agent-isolation-t18` 패치가 바꿉니다. 새 패치는 그 뒤에 와야 합니다.

## 7. 확인하지 못한 것

- host-session이 아닌 하위 작업: in-process, child-process, 대기 중인 것, workpool, team, 하위 작업의 하위 작업.
- 접을 때 시작 중이던 하위 작업, 10초를 넘긴 종료 처리기, 멈춤과 떼어 놓기 사이에 죽는 옛 엔진.
- 하위 작업이 아직 도는 중에 죽는 옛 엔진. 재현에서는 하위 작업이 끝난 뒤에 죽였습니다.
- 긴 관찰. 접은 뒤 본 시간은 4.7초와 3.9초입니다. 완료 알림 재시도의 전체 간격은 보지 못했습니다.
- 같은 옛 프로세스의 다른 세션이 돌리는 수명주기, 옛 엔진에서 같은 세션을 다시 여는 경우.
- 옛 엔진 5.1.79(지금 운영 중인 것), 윈도우, 게이트웨이와 브리지를 거친 실제 업데이트. 재현은 엔진의 `zgw_handoff_session` 명령을 직접 불렀습니다.
- 이전 작업자의 `handoff.ts` 실행. 2026-12-24 19:22 KST에 프로세스 목록에 없었고, 그 스크립트는 결과 파일을 쓰지 않습니다. 회수한 것이 없습니다.

**판정: PROVEN (범위: 옛 엔진 5.1.188-zgw.1, host-session 하위 작업) — 옛 엔진은 실행 파일과 사건 기록에는 자기 `dag.run.paused`(`session_shutdown`) 쓰기 뒤로, 하위 작업 기록에는 그 작업의 `rpc_detached`(`host_pid` 없음) 전환과 `suspended` 사건 뒤로 쓰지 않습니다. 새 엔진이 믿을 표시는 이 두 기록이 함께 있는 것이고, `session_closed`(`handoff_parked`)는 표시가 아닙니다. 그 밖의 하위 작업 종류와 7절의 경우는 NOT PROVEN입니다(쓸 수 있는 후보: 10초를 넘긴 종료 처리기의 늦은 멈춤, 시작 중이던 하위 작업, 완료 알림 재시도).**

## 8. 고친 것 (패치 `workflow-takeover`, omo 목록의 끝)

옛 엔진은 종료의 마지막 단계에서 `previousLeaseHolderPid`를 지우고, 그 자리에 "놓았다"는 기록 `releasedLeaseHolderPid`를 남깁니다. 새 엔진은 이 기록이 있고 자기가 모든 하위 작업에 답할 수 있을 때 실행을 이어받습니다. 결과는 `after.txt`, 뮤테이션은 `mutation.txt`입니다.

5절의 권장안과 다르게 한 것:
1. 표시를 지우기만 하지 않고 `releasedLeaseHolderPid`를 남깁니다. 지우기만 하면 두 가지가 나빠집니다. 세션 분기(fork)는 기록된 소유자가 있는 실행만 이어받으므로 원본의 실행을 더는 이어받지 못합니다(`run-acquisition.ts`의 `forkSourceAdoption`). 새 엔진은 하위 작업을 아직 붙이지 못했을 때 기다릴 프로세스를 알 수 없습니다. 다음 lease가 이 기록을 지웁니다.
2. 해제는 `DagRecovery`의 메서드가 아니라 `recovery-shutdown.ts`의 함수입니다. 부르는 곳은 `index.ts`가 아니라 실행 시간 객체(`dag-runtime.ts`)의 `dispose()` 끝입니다. `dispose()`는 이미 마지막 종료 처리기라 `index.ts`는 바꾸지 않았습니다.

| 조건 | 어떻게 지키나 | 깨지면 실패하는 시험 (`workflow-takeover.guards.ts`) |
| --- | --- | --- |
| (1) 순서 | 멈춤이 쓰이고 런타임이 닫힌 뒤에만 놓습니다(`createShutdownRelease`). 실행 잠금 안에서 다시 읽고 한 번 씁니다. | "the engine lets go of a run as the last step ..." |
| (2) 범위, (a) 종류 | 도는 하위 작업이 모두 떼어진 host-session일 때만 놓습니다. 팀 작업, 실행이 소유하지 않은 작업(워크풀 포함), 읽을 수 없는 기록은 표시를 남깁니다. | "a running child ... keeps the run with the old host" 9개, "a node whose child cannot be read ..." |
| (2) 놓기 전에 죽음 | 표시가 남아 지금과 같습니다. | "a process that ends before the last step ...", "an old host that is gone before it let go ..." |
| (3) 고아 없음 | 복구의 소유자 규칙이 하위 작업마다 `childBacking`을 묻습니다. 답이 없는 작업이 있으면 옛 pid를 소유자로 보고 기다립니다. 세션 시작 복구와 감시가 같은 규칙을 씁니다. | "a released run whose child the next engine has not judged yet ...", "the engine's lifecycle owes a revival ..." |
| (4) 다시 쓰인 pid | 놓은 실행에서는 그 pid가 살아 있어도 이어받습니다. 답이 없는 작업이 있을 때만 지금처럼 기다립니다. | 첫 가드(옛 pid가 살아 있는 채로 이어받음) |
| (5) 패치 없는 옛 엔진 | 표시를 남기므로 지금처럼 끝나기를 기다립니다. | "the watch of a run that an engine without the release paused ..." |
| (b) 막 시작하던 작업 | 활성 노드에 현재 시도의 작업 기록이 없거나, 작업이 `pending`이거나 옛 프로세스 소유이면 표시를 남깁니다. 재시도를 기다리는 노드는 막지 않습니다. | "that was just starting", "whose new attempt has no child yet", "a run that waits for a retry ..." |
| (c) 10초를 넘긴 종료 | 멈춤이 늦으면 멈춤 바로 뒤에 놓습니다. 새 엔진의 감시는 pid뿐 아니라 소유자 규칙을 1초마다 다시 묻습니다. | "a pause that is written after the session closed ...", "a watch that began on the running run ..." |

**이 버전으로 가는 첫 업데이트는 나아지지 않습니다.** 지금 도는 옛 엔진에는 이 패치가 없어 표시를 남기고, 새 엔진은 지금처럼 옛 프로세스가 끝나기를 기다립니다. 두 엔진이 모두 이 패치를 가진 다음 업데이트부터 듣습니다.

아직 확인하지 못한 것:
- 이 패치로 빌드한 실제 엔진. 시나리오 `released-by-engine`은 써 두었고 `after.txt` 5절에 명령이 있습니다. 패치 없는 엔진에서는 예상대로 실패했습니다(`engine-check-before.txt`). 하위 작업과 실행이 끝난 뒤 옛 엔진의 작업 확장이 걸어 둔 타이머 3개가 모두 끝날 때까지 옛 쪽 쓰기는 0건이었습니다.
- host-session이 아닌 하위 작업. 입증되지 않았으므로 표시를 남깁니다. 이런 실행은 지금처럼 기다립니다.
- 하위 작업 떼어 놓기 자체가 10초를 넘는 경우. 그때는 런타임이 먼저 닫혀 표시가 남고, 지금처럼 기다립니다(코드로 확인, 재현 안 함).
- 패치 없는 엔진으로 되돌린 경우. 그 엔진은 `releasedLeaseHolderPid`를 모르므로 놓인 실행을 바로 가져갑니다. 3번 조건의 기다림은 없습니다(코드로 확인, 재현 안 함).
