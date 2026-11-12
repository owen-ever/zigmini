# task-8-android 결과 (2차)

이번 실행은 시험용 `HOST_SELECTOR_TESTING` 선택기 빌드를 사용했습니다. 배포용 선택기는 열지 않았고, `assets/document-reader`도 바꾸지 않았습니다. 첫 번째 결과는 `history/`에 보존했습니다.

## 통과

- CONFIRMED: Q02. 등록된 앱에서 HTML, MD, TXT를 선택했습니다. 상태 값, 실제 다운로드, 원본의 SHA256이 같습니다. (`r2/q15-result.json`, `r2/12-q02-three-chips.png`)
- CONFIRMED: 미등록, 브라우저 Origin, 위조 토큰 요청은 401이며 호스트 정보가 없습니다.
- CONFIRMED: Q03. 텍스트 PDF와 스캔 PDF의 표식이 도구 결과에 들어 있습니다. 실제 모델은 호출하지 않았습니다. Android에서는 ocr 경로만 실행했습니다. (`r2/model-log.json`)
- CONFIRMED: Q15. 보류 메시지를 앱에서 승인했고 첨부와 함께 전달됐습니다. (`r2/19-held-approved.png`)
- CONFIRMED: 이전 커밋 `81416c5b`의 게이트웨이를 격리 실행했습니다. 미지원 안내가 표시되고 휴대폰 이미지는 전송됩니다. (`r2/20-older-gateway-unsupported.png`, `r2/21-image-sent.png`) 브리지와 엔진은 현재 트리 것입니다.
- CONFIRMED: 선택 중단과 기기 해제 사례를 통과했습니다. (`r2/11-after-interrupted-selection.png`, `r2/23-after-device-revoke.png`)

## 제품 결함 (고치지 않았습니다)

1. D1, CONFIRMED: 문서 메시지를 보낸 뒤 입력 상태가 풀리지 않습니다. 첨부 표시가 남고 전송과 Mac 파일 버튼이 비활성으로 남습니다. 앱을 다시 시작해야 풀립니다. `AppModel.kt:811`은 `message.user`의 `submissionId`를 요구하지만 서버 프레임에는 이 값이 없습니다. (`r2/trace.json`, `r2/stuck-after-q02.png`)
2. D2, CONFIRMED: 재연결 뒤 파일 시트에 `invalid_token`이 표시되고 파일이 나열되지 않습니다. 다시 시도해도 복구되지 않습니다. `AppModel.kt:740`은 `picker`만 비우고 `directory`를 유지하며, `AppModel.kt:1446`이 옛 토큰을 씁니다. (`r2/14b-sheet-after-reconnect.png`)

## 계획과 다른 점

- 휴대폰 화면에는 대화 전환 기능이 없습니다. 대신 게이트웨이 전환을 시험했습니다. 초안은 다른 게이트웨이로 새지 않았고, 돌아왔을 때 복원되지도 않았습니다. (`r2/22-switched-back.png`)
- D1 이후에는 다음 시나리오를 진행하려고 앱을 다시 시작했습니다.
- 새 시험 케이스가 없어 뮤테이션 대상이 없습니다.

## 다음 결정

상위 작업에서 D1과 D2의 수정 담당을 정해야 합니다. 소유 SDK와 AVD는 수정 후 재확인을 위해 남겨 두었습니다.

해시, 명령, 정리 상태는 `done-claim.json`에 있습니다.
