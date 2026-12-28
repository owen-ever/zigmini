# 버그 837~840과 606, 537의 새 사례 재현 (작업 ebbff7ac)

- 실행: 2026-12-26 KST, 맥, Bun 1.4.2. 기준은 dev `8e405f88b`입니다. 코드는 고치지 않았습니다.
- 임시 홈과 가짜 `launchctl`만 썼습니다. 운영 홈, 운영 DB, 운영 게이트웨이, launchd에는 요청을 보내지 않았습니다.
- 모델은 부르지 않았습니다. 2절의 로그인 제공자는 가짜입니다.

## 1. 저장소의 함수를 임시 홈에서 부른 결과 (837, 838, 839, 840)

저장소의 `requestUpdate`, `startCommand`, `statusCommand`, `restartCommand`, `mergeConfigEnv`, `precheck`, `installArtifact`를 그대로 불렀습니다. 바깥 프로그램을 부르는 자리만 가짜입니다.

### 837: 도우미를 띄우지 못함

앞선 업데이트의 성공 기록(`uOLD`)이 있는 홈에서 새 업데이트를 요청했습니다.

| 도우미 시작 | 응답 | 전의 기록 | 뒤의 기록 | 남은 DB 사본 | `request.json` |
| --- | --- | --- | --- | --- | --- |
| 실패 | 500 `helper_failed` | `uOLD`, 끝남, 성공 | 새 번호, 끝남, 실패. "Could not start the update helper: …" | 1개 | 남음 |
| 성공(대조) | 202 | `uOLD`, 끝남, 성공 | 새 번호, 대기 | 1개(되돌리기에 씀) | 남음(도우미가 읽음) |

### 838: `ZGW_PORT`를 `config.env`에만 적음

`config.env`에 `ZGW_PORT=18700`, `ZGW_LAN_PORT=18701`, `ZGW_OMO_PORT=18790`을 적었습니다. 터미널의 환경 변수에는 포트가 없습니다. 맥의 명령입니다.

| 본 것 | 결과 |
| --- | --- |
| `start`가 게이트웨이의 등록 파일에 적은 포트 | 18700 |
| `start`가 상태를 물은 주소 | `http://127.0.0.1:8700/api/health` |
| `start`의 안내 | "Ready: http://127.0.0.1:8700" |
| `status`가 상태를 물은 주소 | `http://127.0.0.1:8700/api/health` |
| 터미널에도 `ZGW_PORT=18700`이 있을 때의 주소(대조) | `http://127.0.0.1:18700/api/health` |
| `setup`이 `config.env`에 다시 적는 앱 포트(`setup` 전체가 아니라 적을 내용을 만드는 두 함수를 부름) | **8701**(18701이 바뀜) |

### 840: `config.env`의 포트를 18800으로 바꾼 뒤

| 명령 | 다시 쓴 등록 파일 | 등록 파일의 포트 |
| --- | --- | --- |
| `zigmini restart` (종료 코드 0) | 없음 | 18700 (옛 값) |
| 그다음 `zigmini start` | 브리지, 게이트웨이 | 18800 |

### 839: 번호가 같고 내용이 다른 엔진

| 지금 엔진 | 새 버전의 엔진 | 업데이트가 엔진을 바꾸나 |
| --- | --- | --- |
| `0.0.1-beta`(`47db5ff7…`) | `0.0.1-beta`(`ff94bf8b…`) | **아니요** (`engineChanged: false`) |
| `5.1.188-zgw`(발행된 3.2.0-beta) | `0.0.1-beta` | 예 |
| `0.0.1-beta` | `0.0.2-beta`, revision 3 | 예 |

옛 파일로 만든 `0.0.1-beta` 폴더가 있는 곳에서 새 파일의 설치기를 불렀습니다. 설치기는 `engine_hash_mismatch:zigmini-artifact.json`으로 멈췄습니다. 옛 폴더는 고치지 않았습니다.

운영자의 윈도우 시험 설치에서 파일 네 개를 읽었습니다. 읽기만 했고, 그 설치를 멈추거나 바꾸지 않았습니다.

| 읽은 것 | 값 |
| --- | --- |
| 설치된 꾸러미 | `3.2.0-beta.20261226` |
| `omo/current`가 가리키는 엔진 | `0.0.1-beta` (2026-12-26 08:14 KST에 설치) |
| 그 엔진의 `zigmini-artifact.json` | `47db5ff7053ac15aae222e70905f984b95508cdad56f098c83e7dec723f71620` |
| 꾸러미가 고정한 엔진 | 같은 `47db5ff7…` |

매니페스트의 git 기록에서 `0.0.1-beta`라는 번호를 가진 파일은 네 개입니다: `9130616c…`(`e904c07be`), `3f0c1b96…`(`4e062162e`), `47db5ff7…`(`c25676d6e`), `ff94bf8b…`(`837fc98ac`).

## 2. 테스트를 직접 돌린 결과 (606, 537)

헤비슬롯에서 `--clean-env`로 한 번 돌렸습니다. 파일마다 빈 `TMPDIR`을 주고, 끝난 뒤 남은 것을 셌습니다. 포트 충돌은 운영 포트 대신 재현 스크립트가 연 포트로 만들었습니다.

| 돌린 것 | 결과 | `TMPDIR`에 남은 폴더 |
| --- | --- | --- |
| `accounts-attention-gateway`, `accounts-partial-block`. `ZGW_LAN_PORT`는 이미 쓰는 포트 | **2개 실패**: "Failed to start server. Is port … in use?", `EADDRINUSE` | `senpi-rpc-host-locks-501` |
| 같은 두 파일, `ZGW_LAN_PORT` 없음 | 3개 통과 | `senpi-rpc-host-locks-501`, `senpi-computer-skill-*` |
| `update-text.test.ts` | 15개 통과 | `zgw-update-text-test-*` 2개 |
| `engine-image-replay.test.ts` | 6개 통과 | `zgw-image-replay-*` 5개 |
| `engine-phantom-attach.test.ts` | 6개 통과 | `zgw-phantom-attach-*` 5개 |
| `engine-question-capability.test.ts` | 8개 통과 | `zgw-question-capability-*` 7개 |

- 이 작업 세션의 환경에는 `ZGW_LAN_PORT`와 `ZGW_LAN_HOST`가 있습니다. 606번의 처음 사례인 `SENPI_RPC_INTERNAL_KEY_STDIN`은 없습니다. 이름만 보았습니다.
- 디스크 여유는 전후 모두 141.9GiB였습니다. fseventsd의 메모리는 15.5MB에서 16.2MB가 됐습니다.

## 3. 확인하지 못한 것

- 837: 실제 launchd와 실제 윈도우의 감독 프로그램으로는 돌리지 않았습니다.
- 838, 840: 윈도우의 `doctor`, `update`, `pair`, `restart`는 이 작업에서 돌리지 않았습니다. 코드로만 보았습니다. 윈도우의 `start`는 작업 85c26181이 실제로 보았습니다([`windows-e2e.md`](../bugs-833-836-85c26181/windows-e2e.md)의 마지막 문단).
- 839: 엔진 폴더를 옮기고 새 엔진을 넣는 방법은 윈도우에서 해 보지 않았습니다.
- 606: 작업 85c26181은 두 테스트가 실패한 뒤 실행을 멈췄습니다. 같은 이유로 실패하는 계약 테스트가 더 있는지는 모릅니다.

## 4. 정리

재현이 만든 임시 폴더를 지웠습니다. 지우기 전에 대화 기록과 토큰 사용량 기록을 찾았고 없었습니다. 재현이 띄운 프로세스는 남지 않았습니다.
