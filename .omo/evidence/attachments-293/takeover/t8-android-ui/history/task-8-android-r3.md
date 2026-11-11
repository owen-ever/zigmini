# task-8-android 결과 (3차, 결함 수정)

이전 결과는 `history/`에 보존했습니다. 에뮬레이터 재실행은 시험용 `HOST_SELECTOR_TESTING` 선택기 빌드를 사용했습니다.

## 완료

- CONFIRMED: D1을 고쳤습니다. `src/hub.ts`가 문서 메시지의 실시간 `message.user` 프레임에 `submissionId`를 넣습니다. 앱은 재시작 없이 입력 상태가 풀립니다. (`r3/15-q02-sent.png`)
- CONFIRMED: D2를 고쳤습니다. `AppModel.kt`가 다음 명시적 동작 때 새 선택기로 같은 위치까지 다시 이동합니다. 파일을 자동으로 선택하지 않습니다. (`r3/14b-sheet-after-reconnect.png`)
- CONFIRMED: 수정 전 실패와 수정 후 통과를 확인했습니다. D1은 Hub와 실제 WebSocket 경로에서, D2는 실제 `AppModel` 시험에서 확인했습니다. (`r3/red-*.log`, `r3/green-*.log`)
- CONFIRMED: 에뮬레이터에서 영향받는 시나리오만 한 번 다시 실행해 통과했습니다. Q02, 문서 전송과 입력 해제, 재연결입니다.
- CONFIRMED: `./android/build.sh test` 종료 코드 0, 시험 702건, 실패 0건입니다.
- CONFIRMED: 뮤테이션 시드 1418298352, 변이 12개, 생존 0개입니다.

## 판단

- D1은 서버에서 고쳤습니다. 저장 메시지와 요청 해시를 바꾸지 않으려고 `src/attachments/service.ts`는 고치지 않고 실시간 프레임에만 값을 넣었습니다.
- D1은 앱 코드 결함이 아니어서 `AppModel` 시험으로는 실패를 재현할 수 없습니다. 그래서 Hub와 실제 WebSocket 경로에서 재현했습니다.
- 웹도 같은 값에 의존합니다(`web/app.js:2105`, `web/app.js:2108`). 웹은 고치지 않았고 실행하지도 않았습니다. GUESS: 같은 서버 수정으로 풀릴 것입니다.

## 남은 문제

- 새 시험 9건 중 뮤테이션 감시는 1건(11%)으로 기준 20%에 못 미칩니다. `src/hub.ts` 수정에는 시드 변이가 없습니다.
- `r3/14c-selected-after-reconnect.png`는 앱이 "Selection outcome pending"을 표시하는 순간의 화면입니다. 게이트웨이 상태는 ready였지만, 이후 앱의 첨부 표시는 확인하지 않았습니다.
- 실시간 프레임을 놓친 뒤 같은 제출을 재시도하면 서버가 새 메시지를 보내지 않으므로 입력 잠금이 남습니다. 지시에 따라 중복 처리는 바꾸지 않았습니다.

## 임시 폴더

소유가 확인되지 않은 폴더는 건드리지 않았습니다. 마지막 확인 때 이름을 아는 5개는 이미 없었습니다. 여섯 번째 폴더는 이름을 기록하지 못했습니다. 자세한 내용은 `done-claim.json`에 있습니다.
