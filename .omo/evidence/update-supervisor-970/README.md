# 버그 970: 업데이트 뒤 감독 프로그램이 옛 버전으로 남음 (작업 827bae42, 2026-12-31 KST)

감독 프로그램은 윈도우에서 게이트웨이와 브리지를 켜고 지켜보는 프로그램입니다. 업데이트 도우미는 패키지를 새 버전으로 바꾸고 서비스를 다시 켜는 프로세스입니다.

## 늦게 불러오는 자리 (dev 20466b7ac)

도우미의 단계가 쓰는 자리는 셋이고, 모두 `src/supervisor/commands.ts`를 부릅니다.

| 자리 | 단계 |
| --- | --- |
| `src/update/cli.ts:200` | 다시 시작, 정지, 시작 |
| `src/update/cli.ts:279` | 감독 프로그램 교체 |
| `src/cli/launchd.ts:84` (`gatewayPort`) | 상태 확인 |

도우미가 쓰지 않는 자리: `launchd.ts`의 `service-watch.ts`(맥의 감시 프로세스), `src/update/handoff-system.ts:25`와 `src/update/engine-store.ts:544`(새 버전의 새 프로세스), `doctor.ts`, `access.ts`, `rotate-main.ts`, `pair.ts`, `src/cli/main.ts:213`(다른 명령), `src/engine/rpc-socket.ts`와 `src/engine/sdk.ts`(버전마다 다른 엔진 폴더의 파일).

## 고치기 전과 뒤 (맥, Bun 1.4.2)

`red-green.txt`: `test/unit/update-package-swap.guards.ts`를 고치기 전 소스(dev 20466b7ac)와 고친 소스에 차례로 돌린 결과입니다. 여섯 시험이 앞에서는 모두 실패하고 뒤에서는 모두 통과합니다. 처음 만든 시험은 고치기 전 소스에서도 통과했습니다. 새 버전에 넣은 이름을 아무도 쓰지 않아 Bun이 그 불러오기를 지웠기 때문입니다. 실제 코드처럼 함수 안에서 쓰게 고친 뒤에야 로그와 같은 `SyntaxError: Export named ... not found`가 났습니다.

## 윈도우 (Bun 1.5.0, 떼어 낸 설치)

한 계정에 이미 쓰고 있는 설치가 있어서, 폴더, 포트, 등록 이름, Bun 폴더를 모두 나눈 설치에서만 돌렸습니다. 나눠 쓰는 자리는 `isolation-audit.md`에 있습니다. 사용자 PATH와 방화벽 규칙을 바꾸는 명령은 쓰지 않았습니다. 꾸러미는 `tools/make-packages.ts`가, 순서는 `tools/windows-check.ts`가 만듭니다. 이름은 실제 고장처럼 감독 프로그램 쪽 세 파일만 어긋나게 했습니다.

| 파일(`windows/`) | 시작 → 대상 | 본 것 |
| --- | --- | --- |
| `1-old-code-rollback.txt` | 고치기 전 → 이름이 어긋나고 게이트웨이가 켜지지 않음 | 되돌리기의 정지와 시작이 같은 오류로 실패. 도우미는 코드 1로 죽고 결과를 적지 못함 |
| `2-old-code-new-names.txt` | 고치기 전 → 이름만 어긋남 | 새 게이트웨이는 잘 떴지만 상태 확인에서 실패. 되돌리기도 끝내지 못함. 설치는 옛 버전, 도는 게이트웨이는 새 버전 |
| `3-doctor-old-supervisor.txt` | 옛 감독 프로그램 + 고친 패키지 | `doctor`가 경고 |
| `4-doctor-after-stop-and-start.txt` | 껐다 켬 | 경고가 사라짐 |
| `5-fixed-code-update.txt` | 고친 코드 → 이름이 어긋남 | 감독 프로그램까지 새 버전 |
| `6-fixed-code-rollback.txt` | 고친 코드 → 이름이 어긋나고 게이트웨이가 켜지지 않음 | 되돌리기가 끝까지 감 |
| `7-doctor-while-updating.txt` | 업데이트가 마무리되는 동안 | 경고하지 않고 할 일이 없다고 알림 |
| `8-fixed-code-supervisor-not-replaced.txt` | 고친 코드 → 감독 프로그램만 켜지지 않음 | 업데이트는 성공, `supervisorError`에 까닭. `doctor`가 두 버전을 알림 |

`0-before.txt`와 `9-after.txt`는 쓰고 있는 설치의 값입니다. 프로세스 번호와 시작 시각, PATH, 자동 시작 등록, 시작 메뉴, 방화벽 규칙, 설정 파일이 같습니다. 시험용 폴더와 프로세스는 지웠습니다. 시험용 설치에는 대화가 없었습니다.

4번에서 `zigmini start` 대신 `start`가 안에서 부르는 켜기 함수를 썼습니다. `start`는 나눠 쓰는 PATH를 바꾸기 때문입니다.

## 옛 버전이 새 결과를 읽을 때

`v4.0.0-beta`의 `src/update/state.ts`와 `web/update.js`에 `supervisorError`가 있는 결과를 넣었습니다. 성공으로 읽고, 알림은 한 번이고, 웹의 글은 그 항목이 없을 때와 같습니다. 앱(`VersionNotice.kt`, `GatewayUpdate.kt`)은 필요한 항목만 이름으로 읽습니다. 앱은 코드로만 확인했습니다.

## 버전 사이에 어긋나는 이름

`names-between-versions.txt`: 배포된 버전에서 이 브랜치와 다음 버전(4.0.1-beta로 나갈 dev `ea43f3782`)으로 올릴 때를 계산했습니다. 3.3.0-beta에서만 노트에 적힌 다섯 이름이 어긋나고, 3.3.1-beta부터는 없습니다. 다음 버전에서 이 브랜치로 올릴 때도 없습니다.

## 마지막 확인

계약 시험은 dev `ea43f3782`(다음 버전의 묶음)를 합친 `959b99b98`에서, 나머지는 4.0.1-beta가 들어간 dev `c9351bfd7`을 합친 `6395fe048`에서 돌렸습니다. 두 dev 사이에는 문서와 버전 번호만 바뀌었습니다. 그 뒤에 코드에서 바꾼 것은 주석 한 줄이고, 그 줄이 들어간 상태로 돌렸습니다.

| 확인 | 결과 |
| --- | --- |
| 업데이트, 감독 프로그램, doctor의 단위 시험 10개 파일 | 254개 통과 |
| 타입 검사 | 통과 |
| 문서를 읽는 시험 8개 파일 | 115개 통과 |
| 업데이트 계약 시험 6개 파일 | 30개 통과, 1개 건너뜀. 건너뛴 시험은 옛 beta7 꾸러미를 직접 줄 때만 돕니다 |
| 바뀐 줄의 뮤테이션(새 시드) | 17개 파일, 변이 278개 중 278개를 잡음 |

감독 프로그램을 직접 돌리는 계약 시험은 저장소에 없습니다. 대신 `test/unit/supervisor.test.ts`가 실제 감독 프로그램을 맥에서 띄워 봅니다. 업데이트 계약 시험도 도우미를 부르지는 않고, 새 버전의 전환 명령을 봅니다. 도우미 전체를 돌리는 것은 새 시험과 윈도우 확인입니다.

계약 시험은 짧은 `TMPDIR`(`/tmp/zgw-test-*`)로 돌려야 합니다. 긴 경로로 직접 돌리면 `keeper_socket_path_too_long` 때문에 `update-command-keeper`의 네 시험이 실패합니다. `scripts/test-split.ts`는 짧은 폴더를 알아서 씁니다.

## 뮤테이션

첫 실행(시드 1909646861)에서 12개 중 4개가 살아남았습니다. "정지"의 실패를 알리는 줄은 진짜 빈틈이어서 시험을 하나 더했습니다. 나머지 셋은 `helperCommand`의 고치지 않은 줄이고, 그 함수를 통째로 감시하는 `updater-rerun`이 모두 잡습니다(시드 652924495, 7개 중 7개). 그래서 새 시험은 고친 줄만 감시합니다. `supervisor`(시드 1551832829, 10개), `windows-doctor`(시드 856931978, 9개), `update-helper`(시드 1291641641, 3개)에서는 고친 줄의 변이만 골라 전부 돌렸고 모두 잡았습니다.

마지막 실행은 `2026-12-31T045237.560Z-mutation-select.json`이 고른 17개 파일입니다. 결과 파일은 `.omo/evidence/mutation/2026-12-31T04*`입니다. 새로 쓴 감시 시험 14개는 모두 뮤테이션 감시 시험입니다.
