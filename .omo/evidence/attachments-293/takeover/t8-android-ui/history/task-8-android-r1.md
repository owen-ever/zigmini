# task-8-android 결과

## 완료

- CONFIRMED: Q15 휴대폰 이미지 첨부를 실제 앱과 소유 에뮬레이터에서 확인했습니다. 시스템 사진 선택기로 고른 이미지가 업로드(200)되고 대화에 표시됐습니다. (`03-image-sent.png`, `06-image-sent.png`, `q15-trace.json`)
- CONFIRMED: 기능 협상이 없으면 앱은 미지원 안내를 표시하고 Mac 파일 버튼을 비활성화합니다. 빈 성공으로 처리하지 않습니다. (`02-unmodified-gateway-unsupported.png`)
- CONFIRMED: 재연결 때 지원 상태와 미지원 상태가 양방향으로 다시 협상됩니다. (`05-injected-capability-enabled.png`, `08-reconnected-unsupported.png`)
- CONFIRMED: 앱 포트의 미등록, 브라우저 Origin, 위조 토큰 요청은 모두 401 `device_not_approved`이며 호스트 정보가 없습니다. 이 요청은 Mac의 시험 도구가 보냈습니다. (`q15-result.json`)
- CONFIRMED: `./android/build.sh test` 종료 코드 0, 시험 698건, 실패 0건입니다.

## 미완료

- Q02의 HTML, MD, TXT 선택과 digest 일치
- Q03의 Android 경로
- 기기 해제, 선택 중단, 대화 전환 실패 사례
- Q15 행의 보류 메시지 승인

## 차단 사유

1. CONFIRMED: 배포용 `host-selector`는 `getpwuid`로 홈을 정합니다(`host/document-reader/HostSelector.swift:43-53`). 격리 HOME이 적용되지 않으므로 선택기를 열면 실제 계정의 폴더가 나열됩니다. 그래서 선택기를 열지 않았습니다.
2. CONFIRMED: 게이트웨이 `state.snapshot`에 `capabilities`가 없습니다(`src/main.ts:534-536`). 앱은 `capabilities.hostFileAttachments`를 요구합니다(`android/core/src/main/kotlin/dev/zigmini/core/HostDocuments.kt:12-17`). 수정하지 않은 게이트웨이에서는 Mac 파일 버튼이 항상 비활성입니다. 제품 결함이며 쓰기 범위 밖이라 고치지 않았습니다.
   GUESS: 웹도 같은 조건을 쓰므로(`web/attachments.js:35`) 같은 상태일 것입니다. 웹은 이번에 실행하지 않았습니다.

## 다음 결정

상위 작업에서 다음 두 가지를 정해야 합니다.

1. 결함 2의 수정 담당을 정합니다.
2. 결함 1의 시험 방법을 고릅니다. 시험 빌드 사용, 실제 Downloads에 시험 파일 배치, 별도 macOS 계정 중 하나입니다.

## 제한

- 지원 상태 화면은 중계기가 `capabilities`를 넣어 만든 것입니다.
- 이전 버전 게이트웨이 빌드는 실행하지 않았습니다. 미지원 상태는 현재 게이트웨이의 실제 응답입니다.
- 새 시험 케이스가 없어 뮤테이션 대상이 없습니다.

전체 근거, 해시, 정리 상태는 `done-claim.json`에 있습니다.
