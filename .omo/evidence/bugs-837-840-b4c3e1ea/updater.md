# 버그 837. 시작하지 못한 업데이트 요청 회수

## 확인됨

기준은 `2cf61d5c9`, 작업 브랜치는 `fix/lane-updater-b4c3e1ea`입니다. 맥에서 Bun 1.4.2를 썼습니다. 원시 출력은 `updater/`에 있습니다.

- 원본 `src/update/request.ts:216-223,246-253`은 사본과 요청을 남기고 이전 상태를 실패로 덮었습니다. 응답에는 원인만 담았습니다. 예외는 응답으로 바꾸지 않았습니다. `updater/red.txt`에서 77개 통과, 13개 실패입니다.
- `updater-repro.ts`는 실제 `requestUpdate`, `launchUpdater`, `updaterJob`을 씁니다. 버전 조회와 사본 내용만 대역입니다. 원본은 지정 작업트리에서 `git -C "$HOME/Developer/zigmini-gateway-wt/lane-updater-b4c3e1ea" archive 2cf61d5c9 src package.json assets | tar -xf - -C .updater-837.9vAJ1f/base`로 꺼냈습니다.
- 실제 launchd에서 `dev.zgwtest.b4c3e1ea.updater` 접두사로 설정 형식 오류와 다른 plist 등록을 만들었습니다. 후자는 프로세스 없이 등록만 했습니다. 프로세스가 있으면 버그 835의 사전 확인에서 거절합니다. 두 원인 각각 이전 성공 기록 유무를 바꿨습니다. `mac-before.txt` 네 줄 모두 500 `helper_failed`, `same:false`, 사본 한 개입니다. `same`은 이름과 원본 바이트 비교이고 크기와 SHA-256도 출력했습니다.

### 시작 실패와 응답 유실

- 맥 `src/cli/launchd.ts:637-681`에서 다른 서비스 등록, 설정 오류, 외부 소유 plist, 다른 경로 등록, 이미 도는 도우미는 새 작업 등록 전입니다. 파일 쓰기도 예외가 날 수 있습니다. `bootstrap`은 첫 시도 뒤 최대 아홉 번 더 등록합니다(`:392-400`). 오류가 늦게 오면 파일이 이미 바뀌었을 수 있습니다.
- 윈도우 `src/supervisor/commands.ts:394-424`에서 연결이 없으면 새 작업을 보내지 않습니다. `src/supervisor/core.ts:401-407`의 중복 거절은 새 프로세스를 만들기 전입니다. 반대로 `:249-265`는 프로세스를 먼저 등록하고 시작 시각 조회와 저장을 나중에 합니다. `src/supervisor/control.ts:106-115`의 10초 제한, 응답 손실, 저장 실패는 시작 실패의 증거가 아닙니다.
- `src/update/helper.ts:140-192`에서 도우미는 `pack`부터 단계를 쓰고 마지막에 결과를 씁니다. `src/update/cli.ts:263-274`는 같은 번호로 끝난 요청만 건너뜁니다. 성공 기록만 복구하고 새 요청을 남기면 다음 로그인 때 새 요청이 실행될 수 있습니다.
- 웹 `web/update.js:78-91`, `web/app.js:5622-5656`은 오류 응답의 `message`를 표시합니다. `web/app.js:5585-5588`은 재연결 때 상태도 표시합니다. 앱 `GatewayUpdate.kt:26-41`과 `AppModel.kt:2985-3025`는 오류 문장을 표시하고 대기 상태를 풉니다. `src/update/cli.ts:91-134`는 202일 때만 결과를 기다립니다. 다른 오류는 표준 오류로 출력합니다.

### 수정 내용과 판단 기준

- `src/update/request.ts:195-294`는 첫 조회부터 복구 완료까지 홈별 잠금을 유지합니다. 사본 이름이 겹치면 이전 사본을 건드리지 않습니다. 사본은 SQLite가 직접 만듭니다. 생성한 사본과 실제 교체된 파일만 원상 복구합니다. 이전 파일은 바이트로 읽고, 파일이 원래 없었을 때만 삭제합니다. `src/update/state.ts:99-118`은 임시 파일 쓰기나 교체가 실패하면 쓰던 파일을 지웁니다.
- `deps.launch()`의 오류 반환과 예외를 함께 처리합니다. `deps.helper()`의 답을 받은 다음 상태를 다시 읽습니다. 같은 요청의 `queued`이고 작업이 멈췄으면 세 파일을 복구하고 500 `helper_failed`와 번역한 사유를 보냅니다. `pack` 등 새 단계나 결과가 있으면 이미 끝났어도 유지합니다. 실행 중이고 시작 응답만 잃었을 때도 유지하고 202로 답합니다.
- 두 사전 확인에서 실행 중이거나 모르면 409이며 사본을 만들지 않습니다. 마지막에 이전 작업 때문에 실행 자체를 거절하는 경우도 구분합니다. 첫 수정안에서 두 시험 모두 409 대신 202였습니다(`red-previous.txt`). 시작 함수가 문자열만 주므로 윈도우의 정확한 중복 코드와 맥의 `updaterRunning` 두 언어 문장을 원래 사전으로 대조합니다. 같은 요청이 아직 `queued`일 때만 이 거절에 대해 복구하고 409로 답합니다.
- 시작 오류 뒤 실행 여부가 `unknown`이고 상태가 여전히 `queued`이면 500으로 답하되 실행 가능성을 배제할 수 없어 파일을 지우지 않습니다. 상태가 다른 번호이거나 읽히지 않아도 덮지 않습니다. 프로세스가 강제로 끝나거나 복구 쓰기 자체가 실패하는 상황까지 보장하지 않습니다.
- `src/update/state.ts:132-139`, `src/main.ts:1246-1248,1257-1259,1558`은 내부 검사에는 대기를 보이고, 시작 판정 중의 대기만 감시자와 상태 조회 양쪽에서 숨깁니다. 감시자의 이전 결과 번호는 그대로입니다. 철회된 요청은 이벤트를 내지 않습니다. 실패 응답 때 계정 서비스의 보류 작업 재개를 요청합니다.
- 새 시험 15개 중 14개가 변이 감시입니다(`test/unit/update-helper.guards.ts`). 복구 8건, SQLite 이름 충돌 1건, 동시 요청·감시·재시도 1건, 실행 여부 4건입니다. `test/unit/update-helper.test.ts`에서 웹과 CLI에 같은 실패 응답을 줬습니다. 기존 무기록 시험과 `test/unit/update-text.guards.ts`의 두 언어 시험은 실패 결과 대신 응답 문장과 파일 부재를 확인합니다.

### 실행 명령

작업트리에서 `bun run heavy build --clean-env -- bun install --frozen-lockfile`로 설치했습니다. 아래 명령은 `bun run heavy test --clean-env -- env TMPDIR="$PWD/.updater-837.9vAJ1f" ZIGMINI_HOME="$PWD/.updater-837.9vAJ1f/isolated" ZGW_HOME="$PWD/.updater-837.9vAJ1f/isolated"` 뒤에 붙였습니다. 변이만 `test` 대신 `mutation`입니다. 실행마다 앞뒤에 `df -k ~`와 `ps -Ao pid,rss,comm`으로 여유 공간과 fseventsd를 봤습니다. 출력에서 홈을 `~`로 바꿨습니다.

```sh
bun test ./test/unit/update-helper.test.ts ./test/unit/update-text.test.ts
bun .omo/evidence/bugs-837-840-b4c3e1ea/updater-repro.ts .updater-837.9vAJ1f/base 39137
bun test ./test/unit/update-helper.test.ts -t "bug-837-restore-the-exact-records-after-previous"
sh -c 'set -e; bun test ./test/unit/update-*.test.ts ./test/unit/updater-rerun.test.ts; bun .omo/evidence/bugs-837-840-b4c3e1ea/updater-repro.ts . 39137; bun run typecheck'
TMPDIR=/private/tmp/zgw-b4c3e1ea.qzY9Nk ZGW_TEST_EVIDENCE_DIR="$HOME/Documents/zigmini-output/records-b4c3e1ea/updater" sh -c 'bun test ./test/contract/update-background.contract.test.ts ./test/contract/update-command-keeper.contract.test.ts ./test/contract/update-step-handoff.contract.test.ts ./test/contract/schema-update-handoff.contract.test.ts && bun test ./test/contract/update-restart-continuity.contract.test.ts'
ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/bugs-837-840-b4c3e1ea/updater" sh -c 'bun scripts/mutation-run.ts --list && bun scripts/mutation-run.ts'
ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/bugs-837-840-b4c3e1ea/updater" sh -c 'bun scripts/mutation-run.ts --list && bun scripts/mutation-run.ts update-helper.test.ts'
```

### 검증 중 수정

- 첫 수정본에서 사본 파일을 미리 만들었습니다. `green.txt`는 164개 통과, 첫 SQLite 사본 생성 1개 실패입니다. `set -e`로 그 뒤의 맥 재현과 타입 검사는 시작하지 않았습니다. `mutation.txt`의 도우미 시드 1073171999는 대조 시험에서 같은 이유로 실패해 변이를 실행하지 않았습니다. 문구 시드 1881253097은 8개를 모두 잡았습니다.
- `collision-probe.txt` 첫 부분의 `bun -e` 명령으로 확인했습니다. `openSync`와 `writeFileSync` 어느 쪽으로 빈 파일을 만들어도 이 맥의 `VACUUM INTO`는 `SQLITE_ERROR output file already exists`로 거절했습니다. 게이트웨이가 이 경로의 유일한 생성자라 홈별 잠금 안에서 기존 파일을 확인하고 미리 만들지 않도록 고쳤습니다. 같은 단위·맥·타입 명령과 도우미 변이만 다시 요청했습니다.

### 최종 결과

- `verified.txt:185-194`: 단위 8개 파일 165개 통과, 실패 0개. `bun run typecheck` 종료 0입니다. 실제 맥 네 경우 모두 500 `helper_failed`, 영어 안내와 원인, `same:true`, 사본 0개입니다. 이전 기록이 있으면 요청 196바이트, 상태 255바이트와 두 해시가 모두 같습니다. 없으면 두 파일 모두 없습니다. 시험 작업을 내리고 임시 plist와 홈을 지웠습니다.
- `contract.txt:189-216`: 4개 파일 25개 통과, 재시작 단독 파일 2개 통과, 실패 0개입니다. `schema-update-handoff.contract.test.ts`의 beta7/schema10 실물 교체 1건은 기준·후보 패키지와 엔진, 출력 위치의 다섯 입력을 받지 않아 기존 `test.if` 조건으로 실행되지 않았습니다. 계약 시험은 도우미 사본 예약 조건 수정과 병행했습니다. 이 시험은 해당 사본 경로를 직접 실행하지 않습니다. 수정 뒤 실제 SQLite 검사는 단위 시험으로 통과했습니다.
- `mutation-helper.txt:18,25-47`: 514개 파일에서 앵커 4,832개를 검사했습니다. 누락 0개, 읽지 못한 파일 0개입니다. 도우미 시드 926592631은 20개 중 20개, 문구 시드 1881253097은 8개 중 8개를 잡았습니다. 생존 0개입니다. 개별 변이와 잡은 시험은 `updater/*-seed*.json`에 있습니다. 동등 변이를 추가하지 않았습니다.
- 안드로이드는 `Gateway.kt:161-163`이 500 본문도 전달하는 것까지 코드로만 확인했습니다. 실제 폰과 브라우저는 실행하지 않았습니다. 실제 윈도우는 상위 작업이 `bun updater-repro.ts <소스 폴더> <격리 포트>`로 확인합니다. 이 작업은 전체 시험, 커밋, 머지, 배포를 하지 않았습니다.
- 정리: 실행기가 모두 끝났습니다. `launchctl print`에서 시험 이름은 등록되지 않았고 임시 경로를 쓰는 프로세스도 없었습니다. 원본 사본과 시험 임시 폴더 두 곳을 삭제했습니다. 계약 시험 하네스가 `~/Documents/zigmini-output/records-b4c3e1ea/updater/`에 보존한 세션 폴더 20개와 관련 기록을 남겼습니다. 삭제 대상 안에 별도로 옮길 대화·사용량 기록은 없었습니다. `git diff --check`는 통과했습니다.

### 별도 문제

윈도우 감독 프로그램이 자식 생성 예외를 잡은 뒤 정상 반환합니다(`src/supervisor/core.ts:249-259,401-407`). 이때 `afterEnd`의 저장도 성공하면 `runOnce`가 성공으로 응답할 수 있습니다. 코드로 확인했고 실제 윈도우 생성 실패는 유발하지 않았습니다. `src/supervisor/**`는 다른 작업의 범위라 고치지 않았습니다.

## 추정

감독 프로그램의 생성 예외가 정상 응답으로 전달되면 게이트웨이는 202로 답하고 실제 도우미 없이 대기 상태가 남을 수 있습니다.

## 문안 제안

- CHANGELOG: 업데이트 도우미 시작 실패가 지난 결과를 덮고 불필요한 DB 사본을 남기던 문제를 고쳤습니다. 새 요청만 회수하고 실패 이유를 바로 표시합니다. 이전 작업은 필요 없습니다.
- 사용 설명서: 업데이트 도우미가 시작되지 않으면 이전 업데이트 기록은 그대로 남고 이번 DB 사본은 삭제됩니다. 표시된 원인을 해결한 뒤 다시 업데이트하세요.
- Manual: If the update helper cannot start, Zigmini keeps the previous update records and removes the new database copy. Fix the problem shown in the error message, then try again.
