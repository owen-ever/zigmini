# 버그 984 확인 기록 (작업 4f2a71d0, 2026-12-31 KST)

대상: 브랜치 `fix/windows-engine-memory-4f2a71d0`, 바탕 758eef25c. 엔진은 0.0.5-beta(OMO 5.1.188)입니다. 모두 맥에서 돌렸습니다. 진짜 윈도우 PC에서는 아직 확인하지 않았습니다.

## 엔진이 스스로 알리는 번호 (코드로 확인)

엔진 0.0.5-beta의 `@code-yeongyu/senpi/dist/bundle/session-worker.js`에서 읽었습니다. 파일 이름은 묶이기 전의 것입니다.

| 자리 | 내용 |
| --- | --- |
| `rpc-public-key.js`, `RpcPublicEndpoint.publish` | 엔진이 `<에이전트 폴더>/rpc/keys/<launch_id>`에 `pid: process.pid`를 적음. 윈도우용 분기가 있음 |
| `host-internal-transport.js`, `internalHostTransport` | 감독 프로세스 없이 뜬 엔진은 윈도우에서도 이 기록을 만듦 |
| `rpc-auth-client.js`, `authenticate` | 윈도우에서는 답에 `auth`가 없으면 `host_identity_unproven`으로 연결을 거절함. 키 기록이 없어도 거절함 |

그래서 윈도우의 브리지가 연결한 엔진에는 이 기록이 있어야 합니다. 작업 90cca97d의 PC에서 `omo=ready`였으므로 연결은 되었습니다.

쓰지 않은 값: 연결 답의 `instanceId`는 임의의 값이고 번호가 없습니다. `drain-watch.json`과 `host.pid`는 감독 프로세스만 적습니다. `host-alive.json`에는 시각만 있습니다.

## 고치기 전 실패 (바탕 758eef25c에 새 시험만 복사)

`bun test test/contract/engine-memory.contract.test.ts -t "bug 984"`

- launcher 66202: 15,663,728바이트. 엔진 66207: 231,670,816바이트.
- 고치기 전 코드가 읽은 값: `pid` 66202, `footprintBytes` 15,663,728. launcher의 값입니다.
- `Expected: 66207, Received: 66202`, 1 fail.

시험의 launcher는 엔진 패키지의 진짜 `omo.js`입니다. `process.execve`만 없애서, 윈도우와 같은 `runChild` 길로 엔진을 자식으로 띄웁니다(`test/fixtures/waiting-launcher.ts`).

## 고친 뒤 통과

- `bun run typecheck`: 종료 코드 0.
- 단위 시험 10개 파일: 128 pass, 0 fail.
- 계약 시험 5개 파일(engine-memory, engine-drain-folder, engine-rpc-auth, bridge-continuity, update-restart-continuity): 18 pass, 0 fail.
- launcher 67360(15,483,480바이트) 아래의 엔진 67361: 읽은 값 `pid` 67361, 187,958,304바이트.
- 그 엔진을 SIGKILL로 끝낸 뒤 새로 뜬 launcher 67387 아래의 엔진 67388: 읽은 값 `pid` 67388, 144,540,656바이트.
- 보통의 맥 모양(launcher가 엔진이 됨)도 그대로입니다. 두 엔진이 함께 돌 때의 값과 메모리 기록 두 줄이 맞습니다.

## 뮤테이션 (새 시드, 바뀐 줄을 감시하는 시험만)

`bun run test:mutation --base 758eef25c`: 시험 파일 570개 가운데 2개를 골랐습니다. 모든 시험의 기준 줄 5,483개가 코드에 있습니다(missing 0).

| 시험 | 시드 | 잡은 변이 | 살아남은 변이 |
| --- | --- | --- | --- |
| engine-memory(`engine-process.ts` 포함) | 1093932872 | 24/24 | 0 |
| engine-rpc-socket | 1885268595 | 16/16 | 0 |

변이 목록은 `.omo/evidence/mutation/`의 같은 시드 파일에 있습니다. 새 시험 5개 가운데 4개가 뮤테이션 감시 시험입니다.

## 확인하지 못한 것

- 진짜 윈도우 PC에서 `enginePid`가 엔진의 번호인지.
- launcher만 따로 죽었을 때와 유지보수 다시 켜기에서 윈도우에 엔진이 남는지. 코드로만 보았습니다.
