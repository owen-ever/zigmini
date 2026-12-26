# dev에 넣기 전 검사 (작업 b4c3e1ea)

2026-12-26 KST, 맥. 무거운 명령은 모두 헤비슬롯에서 돌렸습니다. Android 코드는 바꾸지 않아서 Android 테스트는 돌리지 않았습니다.

| 검사 | 결과 |
| --- | --- |
| 전수 테스트 | 커밋 `78f53f505`(origin/dev `2cf61d5c9` 포함), 22:48 KST에 시작. `bun run heavy test --clean-env -- bun run test:all`: 9,876개 통과, 실패 0, 건너뜀 24. 한 번에 통과. 뒤의 origin/dev도 그대로 |
| 엔진 소스 `bun run test:engine-source` | 커밋 `78f53f505`: 실행 102번, 2,073개 통과, 실패 0, 건너뜀 0 |
| 뮤테이션 `bun run test:mutation`(파일마다 새 무작위 시드) | 고른 파일 39개 모두 통과, 변이 590개, 생존 0개 |
| 뮤테이션 기준 줄 | 4,843개, 대상 코드를 찾지 못한 것 0개 |
| 606의 증거: 계약 테스트 `accounts-attention-gateway`, `accounts-partial-block`을 `--clean-env` 없이 | 3개 통과, 실패 0. 이 세션에는 운영 게이트웨이의 `ZGW_LAN_PORT`가 있음 |

- `test:engine-source`는 `host/omo-check/source/`를 바꾼 브랜치가 돌려야 하는 검사입니다. 두 번 돌렸습니다. 첫 실행도 통과했지만 쓰지 않습니다. 이 검사는 `src/supervisor/`를 간접으로 읽는데, 도는 동안 그 폴더의 파일을 고쳤기 때문입니다. 위의 결과는 최종 커밋에서 다시 돌린 것이고, 도는 동안 바뀐 파일은 없습니다.
- `test:parked`(잠긴 기능)는 돌리지 않았습니다. 등록 에이전트 코드와 엔진 패치를 바꾸지 않았습니다.

## 뮤테이션

| 파일 | 시드 | 변이 | 생존 |
| --- | --- | --- | --- |
| `access-restart` | 1217432591 | 20 | 0 |
| `app-download` | 7346875 | 16 | 0 |
| `bridge-plist-sync` | 1512587111 | 20 | 0 |
| `cli-access` | 578581766 | 20 | 0 |
| `cli-doctor` | 135757241 | 20 | 0 |
| `cli-launchd` | 675630189 | 20 | 0 |
| `cli-pair` | 513634735 | 16 | 0 |
| `cli-setup` | 490884030 | 20 | 0 |
| `consent` | 2059594610 | 16 | 0 |
| `doctor-active-slot` | 1892424289 | 6 | 0 |
| `engine-build` | 771764921 | 8 | 0 |
| `engine-image-replay` | 1677082974 | 3 | 0 |
| `engine-phantom-attach` | 835414235 | 10 | 0 |
| `engine-question-capability` | 1046468571 | 10 | 0 |
| `engine-revision` | 1919290383 | 20 | 0 |
| `gateway-hosts` | 2011509340 | 20 | 0 |
| `harness-mcp-isolation` | 1575072451 | 4 | 0 |
| `harness-stop` | 668263008 | 4 | 0 |
| `onboarding-server` | 1195892266 | 24 | 0 |
| `production-env` | 1604335618 | 10 | 0 |
| `schema-guard` | 1287315491 | 16 | 0 |
| `security-baseline` | 407966301 | 20 | 0 |
| `security-scan-cli` | 205081374 | 32 | 0 |
| `service-watch` | 1656925152 | 20 | 0 |
| `settings-text` | 87033469 | 8 | 0 |
| `setup-wizard` | 223137549 | 24 | 0 |
| `supervisor` | 1249329922 | 16 | 0 |
| `temp-folders-left` | 168601909 | 6 | 0 |
| `update-handoff-health` | 152231531 | 12 | 0 |
| `update-helper` | 398681012 | 20 | 0 |
| `update-text` | 518885085 | 8 | 0 |
| `updater-rerun` | 488841398 | 9 | 0 |
| `voice-install` | 868508113 | 16 | 0 |
| `windows-doctor` | 32148414 | 16 | 0 |
| `windows-phone` | 1709896737 | 16 | 0 |
| `windows-restore` | 1898151341 | 16 | 0 |
| `windows-services` | 1822931095 | 16 | 0 |
| `windows-setup` | 2139349386 | 16 | 0 |
| `windows-testbase` | 2061985721 | 16 | 0 |

그 뒤 업데이트 요청 코드의 모든 변이를 한 번 더 돌렸습니다(`update-helper`, 시드 1041582460). 406개 가운데 1개가 살아남았습니다. 앞 기록을 "없음"이 아닌 이유로 읽지 못할 때 멈추는 조건(`undoRecord()`)이었습니다. 이 조건이 없으면 읽지 못한 기록을 없던 것으로 보고 지울 수 있습니다. 감시 시험 `bug-837-a-record-that-cannot-be-read-is-left-alone-and-not-taken-for-missing`을 더했고, 그 줄의 변이를 모두 잡습니다. 감독 프로그램에서 바꾼 줄의 변이도 모두 잡았습니다.

새 시험은 64개이고, 그 가운데 42개(66%)를 뮤테이션으로 감시합니다: 엔진 5개 중 4개, 명령 26개 중 11개, 업데이트 15개 중 14개, 테스트 15개 중 10개, 합친 뒤에 더한 3개 중 3개. 예외 목록에 새로 넣은 변이는 하나입니다(`cli-launchd`의 `getuid` 기본값 501. 윈도우에만 없고 윈도우는 그 값을 쓰지 않음).

변이의 목록과 결과는 `.omo/evidence/mutation/`의 같은 시드 이름을 가진 파일에 있습니다. 갈래가 개발 중에 돌린 것(실패한 실행 포함)은 `engine.md`, `cli.md`, `updater.md`, `tests.md`에 있습니다.

## 그 밖에 적어 둘 것

- 준비하던 중 Git 보안검사 훅이 제 명령 하나를 거절했습니다. 훅 폴더 설정을 읽는 줄이 있었기 때문입니다. 그 값은 필요하지 않아서 읽지 않았습니다. 훅은 끄거나 바꾸지 않았습니다.
