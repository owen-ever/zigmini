# 맥에서 3.2.0-beta를 새 코드로 올린 것 (작업 b4c3e1ea)

2026-12-26 22:33 KST, 맥, 서비스 Bun 1.4.2. 격리된 홈, 고유한 launchd 이름, 포트 18640~18648, 가짜 모델만 썼습니다.

- 방법: 저장소의 발행 전 검사(`scripts/fresh-install-check.ts --release-gate`)의 업데이트 부분입니다. 임시 사본에서 세 가지만 바꿨습니다: 업데이트 부분만 돌림, 홈 폴더를 `~/Developer/zq`에 둠, 새 엔진 파일을 이 맥에서 줌(`ZIGMINI_ENGINE_ARTIFACT`). 엔진은 어디에도 올리지 않았습니다.
- 시작: npm의 `zigmini@3.2.0-beta`. `setup`이 발행된 엔진 `5.1.188-zgw`를 npm에서 받아 설치했습니다.
- 끝: `zigmini update`가 21.6초 만에 성공했습니다. 되돌리지 않았습니다. `omo/current`의 `engine.json`은 `0.0.2-beta`이고, 설치 영수증의 sha256은 새 엔진 파일(`e3ee…`)입니다.
- 10단계가 모두 통과했습니다: [`output.txt`](mac-from-3.2.0/output.txt), [`result.json`](mac-from-3.2.0/result.json).
- 운영의 `com.zigmini.*` 작업 네 개의 목록과 프로세스 번호는 전후가 같았습니다.

이 실행 뒤에 바뀐 제품 코드는 세 파일입니다: `src/supervisor/`의 윈도우 전용 두 파일과 `src/update/request.ts`의 실패 문장. 업데이트가 엔진을 고르는 코드는 같습니다.

정리: 스크립트가 launchd 작업, 프로세스, 폴더를 지웠습니다. 대화 기록과 사용량 기록은 `~/Documents/zigmini-output/records-b4c3e1ea/mac/`로 옮겼습니다.
