# 버그 831: 취소한 전수 테스트의 임시 폴더가 남는 문제의 재현

- 실행: 2026-12-26 14:51~14:56 KST, 작업 414d0829. 기준은 dev `90339ff23`, Bun 1.4.2입니다.
- 공용 헤비슬롯 한 자리 안에서 재현 스크립트 하나가 모든 경우를 차례로 돌렸습니다. 스크립트가 띄운 안쪽 헤비슬롯은 격리 홈(`ZIGMINI_HOME`)의 슬롯 폴더를 썼습니다. 취소는 안쪽 명령에만 보냈습니다.
- 경우마다 저장소 사본을 새로 만들었습니다. `test:all`은 원래 명령에서 `tsc --noEmit`만 `true`로 바꿨습니다. 그래서 프로세스 순서는 원래와 같습니다: 헤비슬롯 → `bun run` → `tree-check.ts` → `sh` → `test-split.ts` → `bun test`.
- 동기 테스트는 `Bun.spawnSync(["/bin/sleep", "1"])`, 비동기 테스트는 `await Bun.sleep(1000)`입니다. 테스트 2개가 통과한 뒤 `bun host/heavy-slot.ts cancel <PID>`를 불렀습니다.
- 7번은 저장소의 `test/unit/deploy-script.test.ts`를 그대로 썼고, 이 파일이 시작된 순간에 취소했습니다. 처음에는 사본에 `Dockerfile`, `compose.yaml`, `bun.lock`, `web`이 빠져서 테스트가 바로 실패했습니다. 그 결과는 버리고, 파일을 넣어 다시 돌렸습니다.
- 5번과 6번은 같은 소스의 `runHeavy()`를 직접 불러 `graceMs`(60초)와 `limitMs`(6초)만 바꿨습니다.

## 결과

| 경우 | 종료 코드 | 신호부터 끝까지 | 신호 뒤에 끝난 테스트 | `TEST_SPLIT temp removed` | 임시 폴더 | 남은 프로세스 |
| --- | --- | --- | --- | --- | --- | --- |
| 1. 동기 30개, 취소 | 143 | 10,523ms | 9 | 없음 | 남음 | 0 |
| 2. 비동기 30개, 취소 | 143 | 332ms | 0 | 있음 | 지워짐 | 0 |
| 3. 동기 6개, 취소 | 143 | 3,970ms | 4 | 있음 | 지워짐 | 0 |
| 4. 동기 30개, 취소, `test/preload.ts`에서 `useTestCompileCache(afterAll)`만 뺌 | 143 | 575ms | 0 | 있음 | 지워짐 | 0 |
| 5. 동기 30개, 취소, `graceMs` 60초 | 143 | 31,157ms | 28 | 있음 | 지워짐 | 0 |
| 6. 동기 30개, 시간 상한 6초 | 124 | 약 10초 | 9 | 없음 | 남음 | 0 |
| 7. 실제 `deploy-script.test.ts`, 취소 | 143 | 10,204ms | 6 | 없음 | 남음 | 0 |

- 1번, 6번, 7번에서 남은 폴더 안에는 `zgw-compile-cache-*`와 `zgw-test-no-tailscale-*`가 있었습니다. SIGTERM 처리기는 앞의 폴더를 가장 먼저 지웁니다. 그래서 처리기가 돌지 않은 것을 알 수 있습니다.
- `TREE_CHECK result` 줄은 일곱 경우 모두 없습니다. `tree-check.ts`는 신호를 받으면 바로 끝나기 때문입니다.
- 6번의 시간은 따로 재지 못했습니다. 상한 줄 뒤에 끝난 테스트 9개의 시간 합(9.4초)으로 적었습니다.

## 1번의 기록

    TEST_SPLIT temp /tmp/zgw-test-wB1J9H
    (pass) sync 0 [1146.61ms]
    (pass) sync 1 [1096.49ms]
    HEAVY_CANCELLED: the owner cancelled this heavy slot command; its whole command tree stops.
    (pass) sync 2 [528.92ms]
    error: script "test:all" exited with code 143
    (pass) sync 3 [1142.97ms]
    ...
    (pass) sync 10 [1125.59ms]

`sync 2`는 신호가 자식 `sleep`을 끝내서 짧습니다. 그 뒤의 테스트는 새 자식을 띄우므로 끝까지 돕니다.

## 처음 본 사례의 기록 (작업 8fe87398, 14:44:10~14:44:20 KST)

    test/unit/deploy-script.test.ts:
    HEAVY_CANCELLED: 주인이 헤비슬롯 명령을 취소해 명령 트리 전체를 멈춥니다.
    error: script "test:all" exited with code 143
    (fail) deploy.sh guard: frozen-install-runs-before-checks [1020.31ms]
    (pass) deploy.sh guard: failed-install-stops-before-checks-and-docker [230.14ms]
    (pass) deploy.sh guard: default-health-wait-outlasts-a-slow-recovery-with-progress [3285.91ms]
    (pass) deploy.sh guard: health-wait-ends-at-the-limit-and-the-rollback-waits-as-long [2583.68ms]
    (pass) deploy.sh guard: unchanged-deploy-checks-health-for-3-seconds-before-rebuilding [1600.55ms]
    (pass) a rolled-back container that becomes ready inside the wait reports the rollback as done and still exits 1 [1528.34ms]
    error: script "heavy" exited with code 143

`TEST_SPLIT temp removed`와 `TREE_CHECK result` 줄은 없습니다. 첫 실패는 취소 신호가 그 테스트의 자식 `deploy.sh`를 끝내서 생겼습니다. 남은 폴더에는 `zgw-compile-cache-*`와 `zgw-deploy-*`가 있었습니다. 재현 7번에서도 같은 테스트 6개가 같은 결과(실패 1개, 통과 5개)로 돌았고, 같은 폴더가 남았습니다.
