# dev에 넣기 전 검사 (작업 85c26181)

2026-12-26 KST, 맥. 시험한 커밋은 `f653b0e47`이고 `origin/dev` `6d8b9190b`를 포함합니다. 무거운 명령은 모두 헤비슬롯에서 돌렸습니다. Android 코드는 바꾸지 않아서 Android 테스트는 돌리지 않았습니다.

| 검사 | 결과 |
| --- | --- |
| 전수 테스트: 타입 검사와 단위 테스트 | 파일 514개, 9,222개 통과, 실패 0, 건너뜀 12 |
| 전수 테스트: 계약 테스트 | 파일 142개, 590개 통과, 실패 0, 건너뜀 12 |
| 엔진 패치 `bun run test:engine-source` | 파일 102개, 2,073개 통과, 실패 0, 건너뜀 0 |
| 잠긴 기능 `bun run test:parked` | 파일 41개, 231개 통과, 실패 0 |
| 타입 검사 `bun run typecheck` | 통과(전수 테스트에도 들어 있음) |
| 뮤테이션 `bun run test:mutation`(파일마다 새 무작위 시드) | 고른 파일 28개 모두 통과, 변이 831개, 생존 0개 |
| 뮤테이션 기준 줄 | 4,827개, 대상 코드를 찾지 못한 것 0개 |

`test:engine-source`는 836의 변경만 합친 트리에서 돌렸습니다. 그 뒤에 합친 833, 834, 835는 엔진 패치와 `test/engine-source`를 바꾸지 않았습니다. 엔진 패치 테스트가 직접 쓰는 제품 파일 가운데 그 뒤에 바뀐 것도 없습니다(검색으로 확인). `test:parked`는 세 갈래를 모두 합친 트리에서 돌렸습니다. 도는 동안 바뀐 파일은 문서와 증거뿐입니다.

## 전수 테스트를 두 번에 나눠 돌린 이유

`bun run heavy test -- bun run test:all`을 19:51 KST에 시작했습니다. 타입 검사와 단위 테스트는 모두 통과했습니다. 이어진 계약 테스트에서 2개가 실패했습니다(`accounts-attention-gateway`, `accounts-partial-block`).

- 실패한 이유: 두 테스트의 게이트웨이가 포트 8701을 열려다 `EADDRINUSE`로 끝났습니다. 두 테스트는 부모의 환경 변수를 그대로 물려받습니다. 이 작업 세션에는 운영 게이트웨이의 `ZGW_LAN_PORT=8701`이 있었습니다. 실행할 때 `--clean-env`를 빠뜨려서 그 값이 테스트까지 갔습니다. 운영 게이트웨이가 이미 쓰는 포트라 테스트가 열지 못했고, 운영 게이트웨이는 바뀌지 않았습니다.
- 한 일: 그 실행을 멈추고, 같은 커밋의 같은 폴더에서 계약 테스트 전체를 `--clean-env`로 처음부터 다시 돌렸습니다. 테스트와 제품 코드는 고치지 않았습니다.
- 그래서 `test:all`이 한 번에 끝까지 통과한 실행은 없습니다. `test:all`의 세 부분(타입 검사, 단위, 계약)이 같은 커밋에서 각각 통과했습니다.

## 건너뛴 테스트

- 단위 테스트 12개는 윈도우 전용입니다. `windows-heavy` 7개와 `windows-keeper` 4개는 윈도우 10에서 따로 돌려 통과했습니다(`keeper.md`). `windows-restore` 1개는 이번에 돌리지 않았습니다. 그 테스트가 보는 `src/runtime/open-files.ts`는 바꾸지 않았습니다.
- 계약 테스트 11개는 옛 엔진 5.1.79가 있어야 돕니다(`ZGW_STORE_OLD_ENGINE`). 1개는 옛 배포판의 꾸러미가 있어야 돕니다(`ZGW_SCHEMA_BASELINE_PACKAGE`). 공유 저장소의 형식을 올리는 테스트이고, 이번에 그 코드는 바꾸지 않았습니다.

## 뮤테이션의 시드

| 파일 | 시드 | 변이 | 생존 |
| --- | --- | --- | --- |
| `access-restart` | 1655977815 | 20 | 0 |
| `accounts-api` | 2092391290 | 135 | 0 |
| `accounts-change-notice` | 1060061515 | 17 | 0 |
| `accounts-service` | 1624793095 | 248 | 0 |
| `bridge-plist-sync` | 1117219805 | 20 | 0 |
| `cli-access` | 948572116 | 20 | 0 |
| `cli-doctor` | 1834385302 | 20 | 0 |
| `cli-launchd` | 1551992007 | 20 | 0 |
| `command-keeper` | 198020824 | 16 | 0 |
| `doctor-active-slot` | 1625989910 | 6 | 0 |
| `engine-source-text-is-no-path` | 368643533 | 4 | 0 |
| `heavy-use` | 1226264532 | 32 | 0 |
| `housekeeping-auto-clean` | 1724564215 | 20 | 0 |
| `onboarding-server` | 972352311 | 24 | 0 |
| `schema-guard` | 1098162066 | 16 | 0 |
| `service-watch` | 2121153980 | 20 | 0 |
| `settings-text` | 897387444 | 8 | 0 |
| `setup-wizard` | 1922621961 | 24 | 0 |
| `update-handoff-health` | 1351261560 | 12 | 0 |
| `update-helper` | 1562572702 | 20 | 0 |
| `update-text` | 2025196578 | 8 | 0 |
| `updater-rerun` | 1751532124 | 9 | 0 |
| `voice-install` | 555318861 | 16 | 0 |
| `windows-doctor` | 1262215782 | 16 | 0 |
| `windows-heavy` | 2065206701 | 32 | 0 |
| `windows-keeper` | 1704541125 | 16 | 0 |
| `windows-restore` | 1709397922 | 16 | 0 |
| `windows-services` | 1787587427 | 16 | 0 |

변이의 목록과 결과는 `.omo/evidence/mutation/`의 같은 시드 이름을 가진 파일에 있습니다. 하위 작업이 개발 중에 돌린 뮤테이션(실패한 실행 포함)은 `keeper.md`, `updater.md`, `engine.md`에 있습니다.
