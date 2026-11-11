# F2 코드 리뷰 차단 결함 수정 증거 (gap/f2fix-56c69b17, 기준 a1eb7413)

자세한 실행 로그는 같은 폴더의 `*.log`에 있습니다(저장소의 `.gitignore`로 커밋하지 않음).

## 결함 1: 버려진(`void`) 협업 디스패치의 거부가 처리되지 않음

- 원인: `src/hub.ts` `dispatchCollaboration`의 `.catch`가 `CollaborationStoreError`가 아닌 오류를 다시 던졌습니다. 모든 호출부는 `void this.dispatchCollaboration(...)`입니다. `ensureSession`의 `stale_open_session`이나 RPC 실패가 처리되지 않은 거부가 됩니다.
- 수정: `src/hub.ts:743-760`. 엔진 세대 변경, 엔진 미준비, `MaintenanceError`, `DISPATCH_NOT_READY`(`src/hub.ts:255`)는 info 로그만 남기고 끝냅니다. 입력은 claim되지 않았으므로 queued로 남고 다음 ready/settle 디스패치가 보냅니다. 그 밖의 오류는 `console.error`로 남기고 `agent.collaboration.blocked {code}`를 기록합니다(저장소 오류는 그 코드, 나머지는 `dispatch_failed`). 마지막 `.catch`가 wake 단계의 오류도 로그로 남겨, 약속이 거부되지 않게 합니다.
- 실패 전/통과 후 테스트:
  - `test/unit/agent-collaboration-stop.test.ts` "F2-1 a dispatch whose get_state RPC fails ...", "F2-1 a dispatch whose session open goes stale ...": 기준 소스에서는 `rpc_get_state_failed`, `stale_open_session`이 처리되지 않은 오류로 실패했습니다(`fail-before-unit.log`).
  - `test/contract/agent-collaboration-stop.contract.test.ts` "F2-1 real engine: a failed get_state RPC ...": 기준 소스에서는 처리되지 않은 오류와 timeout으로 실패했습니다(`fail-before-contract.log`).

## 결함 2: 사용자 정지가 협업 요청을 끝내지 못함

- 원인: `src/hub.ts` `interrupt()`는 abort만 했습니다. 취소가 기록되지 않아 `settleMainTurn`의 `cancelInterrupted`가 false였고, aborted 실행은 settle되지 않았습니다. 활성화가 consumed·미quiesced로 남아 삭제 게이트(`store.agentCollaborationBusy`)와 다음 협업 입력의 claim(`conversation_busy`)을 막았습니다. 루트 요청자(main)가 회신을 읽던 실행도 실행 요청이 없어 같은 이유로 남았습니다.
- 수정:
  - `src/store.ts:1704` `cancelStoppedAgentExecution`: 현재 바인딩의 미settle 실행이 연 요청을 실행 중이면, 그 요청 트리를 현재 revision으로 소유자 취소합니다(이유 `owner_stopped`).
  - `src/hub.ts:2541-2559` `interrupt()`: 현재 턴의 입력이 그 활성화일 때 위 취소를 먼저 기록합니다. 그다음 `interruptCancelledCollaboration()`으로 abort하므로, 기존 cancel settle 경로가 한 번만 끝냅니다.
  - `src/store.ts:1716` `agentReplyWithoutExecution`과 `src/hub.ts:1613`: 루트 요청자에게 온 회신의 aborted 실행도 settle합니다.
- 실패 전/통과 후 테스트:
  - 유닛 "F2-2 a user stop of a running peer execution ...", "F2-2 a stop records nothing ...", "F2-2 only a reply to a root requester ...": 기준 소스에는 저장소 경로가 없어 실패했습니다.
  - 계약 "F2-2 real engine: a user stop of A's collaboration run ...", "F2-2 real engine: a user stop of main reading a root reply ...": 기준 소스에서는 요청이 running으로, 회신이 consumed·미settle로 남아 timeout으로 실패했습니다.

## 요청 목록 GET 인증 (소견)

변경하지 않았습니다. 이 워크트리에는 292 계획 문서와 F2.md가 없습니다. 코드 주석(`src/agent/collaboration.ts:117-118`)과 기존 테스트 T11(`test/unit/agent-collaboration-owner-api.test.ts`)이 목록을 신뢰 포트 전용(owner 인증 없음)으로 정해 두었습니다. 웹 목록 호출(`web/collaboration.js`의 `listingRequest`)도 nonce 없이 GET합니다.

## 뮤테이션

- 새 파일 `test/mutation/agent-collaboration-stop.test.ts`: 대상 8곳에 변이를 2개씩 두고, 실행마다 새 무작위 시드로 1개씩 고릅니다.
  - seed 513905619: 변이 8, 잡음 8, 생존 0, 감시 테스트 5/5
  - seed 846439189(전체 실행): 변이 8, 잡음 8, 생존 0, 감시 테스트 5/5
- 새 테스트 케이스는 8개(유닛 5, 계약 3)이고, 그중 뮤테이션 감시 5개(62.5%)입니다. EQUIVALENT 제외는 없습니다.
- `bun test test/mutation/agent-collaboration-*.test.ts`: 22 pass, 0 fail. 파일별 seed는 `verify-mutation-all.log`의 `MUTATION_SEED`에 있습니다.

## 검증

- `bun run typecheck`: 종료 코드 0
- `bun test test/unit/agent-collaboration-*.test.ts test/unit/hub.test.ts`: 469 pass, 0 fail
- `bun test test/contract/agent-collaboration-*.contract.test.ts`: 29 pass, 0 fail
