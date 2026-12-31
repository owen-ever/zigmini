# 버그 965: 하위 작업의 세션에 뿌리 작업이 적히지 않음 (작업 310cfef5, 2026-12-31 KST)

엔진 `0.0.6-beta`에서 고쳤습니다. 같은 엔진에 버그 968(엔진이 원래 OMO의 업데이트를 안내함)의 패치도 들어 있습니다. dev 머지, npm 발행, 운영 엔진의 교체는 하지 않았습니다.

## 원인

하위 작업 도구(omo `packages/senpi-task/src/runners/engine-spawned-by.ts`)는 엔진의 버전 이름을 읽어, 하위 세션에 부모와 뿌리 작업(`spawnedBy`)을 넘길 수 있는지 정합니다. 이 규칙은 `날짜-숫자` 뒤에 `+...`만 받았습니다. 우리 이름 `2026.12.23-4.zigmini.0.0.5-beta`는 읽지 못해서 `spawnedBy`를 뺐습니다. 엔진 `5.1.188-zgw.1`부터 그랬습니다.

## 고친 방법

- 버전 이름은 그대로 두고 판독 규칙을 고쳤습니다(엔진 패치 `spawned-by-version`).
- 이름을 `+` 모양으로 바꾸지 않은 까닭: npm은 `2026.12.23-4`와 `2026.12.23-4+zigmini...`를 같은 버전으로 봅니다. Bun은 `+` 뒤만 다른 이름 둘을 같은 버전으로 봅니다.
- 엔진을 묶을 때마다 판독 함수에 그 엔진의 이름을 물어봅니다. 읽지 못하면 묶기를 멈춥니다(`host/omo-check/source/build.ts`의 `assertNameRead`).

## 새 엔진

| 것 | 값 |
| --- | --- |
| 번호 | `0.0.6-beta`, revision 7 |
| sha256 | `b7ed065cd2f2819f2431fedaeab5ad1c80043613872e724516b3c51b0e61c2cc` |
| 크기 | 39,480,026바이트 |
| 자리 | 이 맥의 공유 캐시 `zgw-engine-artifact/`. 발행하지 않았습니다 |
| `0.0.5-beta`와 다른 것 | 패치 두 개(`spawned-by-version`, `updated-with-zigmini`)가 더 있습니다. 외부 꾸러미 232개, 원본 커밋, 묶은 도구는 같습니다 |

## 고치기 전과 뒤

`test/contract/child-root-session.contract.test.ts`는 실제 엔진과 가짜 모델로 진짜 하위 작업을 띄웁니다.

| 확인 | `0.0.5-beta` | 같은 엔진의 사본에 규칙만 고친 것 | `0.0.6-beta` |
| --- | --- | --- | --- |
| 하위 세션의 첫 줄에 부모, 뿌리, 작업 ID가 있음 | 실패: 없음 | 통과 | 통과 |
| 하위 작업의 무거운 명령이 뿌리 작업의 카드에 나옴, 순서를 옮김, 부모와 형제가 취소함, 다른 작업의 취소는 거절됨 | 실패: 줄에 있는 명령을 뿌리 작업의 것으로 세지 않음 | 통과 | 통과 |
| `task.allowedProviders`를 켜도 하위 작업의 시작을 거절하지 않음 | 실패: 거절함 | 통과 | 통과 |

첫 실행의 실패 두 개는 버그의 증거로 쓰지 않았습니다. 시험이 틀린 슬롯 폴더를 봐서 시간 초과가 났습니다. 하위 작업은 `ZIGMINI_HOME`을 받지 않는 엔진 데몬에서 돌기 때문입니다. 시험을 고친 뒤의 결과가 위의 표입니다.

## 그 밖의 시험 (`0.0.6-beta`)

| 시험 | 결과 |
| --- | --- |
| 타입 검사 | 통과 |
| 엔진 단위 시험 11개 파일 | 190개 통과, 실패 0 |
| 엔진 원본 시험 전체(`test:engine-source`) | 108개 파일 통과, 실패 0 |
| `0.0.5-beta`의 세션을 `0.0.6-beta`가 이어받음(`engine-handoff-chain`) | 2개 통과, 건너뜀 0 |
| 하위 작업을 띄우는 다른 계약 시험 7개 파일(`detached-child-answer`, `stop-session`, `sub-task-rules`, `category-models`, `dag-send-steer`, `work-card-models`, `handoff-paused-child`) | 37개 통과, 실패 0 |

### `test:parked` (잠긴 기능의 시험)

2026-12-31 14:06~14:24 KST 무렵, `bf86d391a`. 41개 파일의 시험 197개 가운데 196개가 통과하고 **1개가 실패했습니다**. 다시 돌려 통과로 바꾸지 않았습니다.

- 실패: `test/contract/agent-list-tool.contract.test.ts:51`. 에이전트를 지우는 요청이 200이 아니라 409를 받았습니다.
- 이미 기록된 버그 342입니다. 2026-11-13과 11-19에 같은 시험이 같은 줄에서 같은 값으로 실패했습니다. 원인은 아직 추정이고, 담당이 없습니다.
- 이 브랜치 때문이 아닙니다. 이 시험은 엔진 대신 가짜 응답기(`startAgentRpc`)를 쓰므로 엔진 `0.0.6-beta`가 돌지 않습니다. 이 브랜치는 `src/`와 이 시험, 시험 도구를 바꾸지 않았습니다(`git diff ea43f3782..HEAD`).

### 최신 dev를 합친 코드

최신 dev(`ea43f3782`)를 합친 코드(`bf86d391a`)에서도 타입 검사, 계약 시험 3개, 엔진 단위 시험 190개, 문서를 읽는 시험 128개가 통과했습니다. dev는 헤비슬롯 코드를 바꿨고 엔진 파일은 바꾸지 않았습니다.

## 격리한 설치에서의 되돌리기, 업데이트, 재설치

2026-12-31 13:54~13:58 KST, 실행 20261231045454. 홈, 포트, launchd 접두사, `BUN_INSTALL`을 운영과 나눴습니다. `scripts/fresh-install-check.ts`의 함수를 쓰는 임시 스크립트로 돌렸고, 스크립트는 지웠습니다. 결과는 `engine-change.json`에 있습니다.

기준은 npm에서 받은 4.0.1-beta(엔진 `0.0.5-beta`)입니다. 새 버전은 이 브랜치(`bf86d391a`)로 만든 시험용 꾸러미입니다. 엔진 `0.0.6-beta`는 올리지 않았으므로 `ZIGMINI_ENGINE_ARTIFACT`로 이 맥의 파일을 썼습니다. 단계마다 가짜 모델에 말을 하나씩 걸었습니다.

| 단계 | 엔진 | 결과 |
| --- | --- | --- |
| 4.0.1-beta 설치 | `0.0.5-beta` | 준비됨. 말 1개 |
| 일부러 깨뜨린 새 버전으로 업데이트 | `0.0.6-beta`를 설치한 뒤 `0.0.5-beta`로 돌아옴 | 업데이트가 실패하고 스스로 되돌아옴(`rolledBack: true`). 말 2개 |
| 새 버전으로 업데이트 | `0.0.6-beta` | 성공. 말 3개 |
| 재설치 안내의 순서(`zigmini stop`, `~/.zigmini/omo` 삭제, `zigmini setup`) | `0.0.6-beta`를 다시 설치 | 성공. 말 4개 |

- 네 단계 모두 같은 엔진 세션이 이어졌습니다. 앞의 말이 엔진 세션과 게이트웨이의 기록에 모두 있고, 닉네임도 남았습니다.
- 끝난 뒤 남은 라벨, plist, 프로세스, 포트, 폴더는 0개입니다.
- 마지막 `zigmini doctor`는 "`bun.lock`에 zigmini가 2번 있습니다" 하나로 실패했습니다. 엔진과 관계없습니다. npm에서 깐 뒤 파일 꾸러미를 덮어 설치하면 Bun 1.4.2가 줄을 두 개 남깁니다(버그 513의 기록에 있는 동작). 임시 Bun 폴더에서 다시 봤습니다. npm에서 npm으로 업데이트하면 줄이 1개이고 정상입니다. 파일로 덮으면 2개입니다. 사용자는 npm에서 업데이트하므로 이 상태가 되지 않습니다.
- 첫 실행(20261231043113)은 되돌리기 전에 멈췄습니다. 스크립트가 말이 든 파일을 하나로 잘못 봤습니다. 엔진 세션의 첫 줄로 찾게 고쳤습니다.

## 뮤테이션

| 대상 | 시드 | 변이 | 잡음 |
| --- | --- | --- | --- |
| 판독 규칙과 엔진의 이름을 짓는 줄 | 565816190 | 7(만들 수 있는 것 모두) | 7 |
| 엔진을 묶을 때의 확인 | 614289623 | 4(바뀐 줄의 것 모두) | 4 |

제외한 변이는 없습니다. 기록은 `mutation/`에 있습니다.

## 버전 이름을 읽는 자리

"돌려 봄"은 그 함수를 우리 이름으로 직접 불렀다는 뜻입니다.

| 자리 | 하는 일 | 우리 이름에서의 결과 | 근거 |
| --- | --- | --- | --- |
| omo `engine-spawned-by.ts` | 하위 세션에 `spawnedBy`를 넘길지, `task.allowedProviders`를 지킬 수 있는지 정함 | 읽지 못했음. 고침 | 돌려 봄 |
| senpi `core/engine-build-identity.ts` | 엔진 호스트를 다시 쓸지, 넘겨줄지 정함 | 앞의 날짜와 숫자를 읽음. 문제없음 | 코드 |
| senpi `utils/version-check.ts` | 엔진의 자기 업데이트 확인 | 아래 "자기 업데이트 확인"에 적음 | 돌려 봄 |
| senpi `utils/changelog.ts` | 변경 기록의 표시 | 표시에만 씀 | 코드 |
| omo 실행기의 `passesEngineParity`, `sameVersion` | 묶인 두 꾸러미가 짝인지 봄 | 글자가 같은지만 봄. 문제없음 | 코드 |
| omo `device-service-core`의 `compareVersions` | 기기 서비스가 요구하는 가장 낮은 엔진(5.1.62)과 비교 | 더 새것으로 봄. 거절하지 않음 | 돌려 봄 |
| omo 스레드 도구의 `engineCurrent`, `engineOutdated` | 스레드의 엔진이 설치된 것보다 옛것인지 봄 | 읽음. 바탕이 같은 지그미니 엔진 둘은 같은 것으로 봄 | 돌려 봄 |
| omo SDK의 `installedEngineVersion` | 설정 안내에 엔진 번호를 보여 줌 | 표시에만 씀 | 코드 |
| 게이트웨이 `src/engine/build-id.ts` | 업데이트와 엔진 교체의 판정 | 폴더 이름과 번호가 같은지만 봄. 문제없음 | 단위 시험 |
| 게이트웨이 `src/engine/artifact.ts`, `artifact-install.ts` | 받은 엔진이 고정한 것인지 봄 | 글자가 같은지만 봄. 문제없음 | 단위 시험 |
| 게이트웨이 `src/update/request.ts`, `helper.ts` | 업데이트의 사전 확인, 되돌리기의 앞 엔진 | 폴더 이름을 씀. 문제없음 | 코드 |
| 게이트웨이 `src/cli/setup.ts`, `doctor.ts` | 설치된 엔진이 고정한 것인지 봄 | 폴더 이름을 씀. 문제없음 | 코드 |
| `src/engine/compat.json` | 원래 엔진의 버전만 적음 | 우리 이름이 없음 | 코드 |
| 게이트웨이 `src/version.ts`, 웹 설정 | 엔진 이름을 보여 줌 | 표시에만 씀 | 코드 |
| Android 앱 | 엔진 이름을 읽는 곳을 찾지 못함 | 해당 없음 | 검색 |

### 자기 업데이트 확인

- main, 작업, 하위 작업에서는 돌지 않습니다. 엔진을 터미널에서 직접 띄울 때만 돕니다.
- `0.0.5-beta`에서는 npm의 `omo-ai`가 더 새것이면 `npm i -g omo-ai@beta`를 안내했습니다. 이 안내는 버그 968이고, `0.0.6-beta`에서는 나오지 않습니다(다음 절).

## 버그 968의 확인 목록 (묶은 엔진)

목록은 `../engine-update-968-9bc7933e/README.md`에 있습니다. 가짜 npm은 모든 요청에 5.1.190을 답했습니다.

| 번호 | `0.0.5-beta` | `0.0.6-beta` |
| --- | --- | --- |
| 1. 터미널 화면 | 4.8초 뒤 "Update Available" 상자와 `npm i -g omo-ai@beta`. dist-tags를 물음 | 30초 동안 상자 없음. dist-tags를 묻지 않음 |
| 2. `omo update` | npm을 묻고 `bun install`을 시작함. 폴더의 파일이 바뀜 | 두 언어의 안내, 종료 코드 1, 파일 그대로. `--dry-run`과 `--help`도 같음 |
| 3. SDK의 `install.update` | 표시가 없으면 업데이트할 명령을 답함 | 표시가 없으면 `unsupported`, 있으면 `sender_not_allowed` |
| 4. `omo doctor` | `Latest: 5.1.190`, `Update: npm i -g omo-ai@beta` | `Update: zigmini update`, `Latest` 없음 |
| 5. `omo-ai@beta`라는 글 | `package-paths.js`, `omo-onboarding-scan.js`, 변경 기록 | 변경 기록에만 있음 |
| 6. 기능 파일이 빠짐 | 보지 않음 | `/search`가 `zigmini stop`으로 시작하는 순서를 안내함 |
| 7. 실제 윈도우 | 하지 않음 | 하지 않음. main이 때를 정함 |

6번은 목록에 적힌 `plugin/runtime`이 아니라 `plugin/extensions/omo-memory-commands.js`를 지워서 봤습니다. 재설치 안내는 `plugin/extensions/omo.js`만 쓰고, 이 파일은 같은 폴더의 기능 파일을 읽지 못할 때 안내를 보여 줍니다.
