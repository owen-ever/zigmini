# 엔진 5.1.44 재개 준비 — 검토용 실행 증거

## 범위와 기준

- 명령 9에 따른 로컬 준비입니다. 엔진 업데이트 전체 완료가 아닙니다.
- 소스: `~/Developer/zigmini-engine-5144-readiness`, `fix/engine-5144-readiness`.
- fetch와 인계 전 원격 목록 대조에서 확인한 dev:
  `d2342c19053e191ff817da22e30bb4e34bbe28c7`.
- 통과한 전체 실행의 입력 tree:
  `9ff7458e257a5f849fccfba2de3d346832cb5e3e`. 새 커밋은 없습니다.
- 원래 staged tree `e83d227e1034d4030b46a6d43cee04cfdf8f8f9a`와 모든 과거 실패를 보존했습니다.
  전체 보존본과 비교 과정은 `plan.md`에 있습니다.
- 런타임: macOS arm64, Bun 1.4.2, Node v26.9.0.
- 실제 설치 엔진은 `5.1.35-zgw.8`, 시험 후보는 `5.1.44-zgw`입니다.
  후보는 원래 11개 동작, 패치 3개와 바인딩 62개를 유지합니다.
- 후보 manifest SHA-256:
  `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
- 실제 비공개 목록 SHA-256:
  `f167490b61868e7849bcd6a1dd41efe4e441734def8cddd6bdf8ac4d253dbd09`.
  목록 값은 기록하지 않았습니다. 실제 USER·LOGNAME을 유지했습니다.

## 실제 검사 결과

| 항목 | 실제 명령·경계 | 결과 | 증거 |
| --- | --- | --- | --- |
| 최신 dev 보존 | 기존 staged tree와 최신 dev의 무커밋 삼방향 결합 | 기존 변경 79개와 겹친 문서 5개를 의도대로 결합. UI·Android·알림·도식·보안 제품 코드 보존 | `plan.md`, `comparison-join.md`, 최신 dev 대비 diff |
| 타입·단위·후보 전체 계약 | `bun run test:all`, 명시적 후보 실행 파일 | 타입 통과, 단위 2621/0, 계약 152/0, 종료 0 | `full-suite-final.log` |
| 도식 실제 전달 회귀 | `bun run typecheck`와 `bun test test/contract/diagrams.contract.test.ts` | 타입 통과, 18/0, 종료 0. native·bridge·gateway·인증된 웹/앱, 참조·재연결·CLI 정리 확인 | `diagram-pin-scoped.log` |
| 실제 후보 dist 합성 실행 | 기존 compaction 검사, 후보 source root, idle baseline 1 | 87/0, 종료 0. 평가 기록 2611개, 실제 모듈 47개의 SHA 대조 불일치 0 | `candidate-dist.log`, `candidate-dist/*.json` |
| 설치 API 재현 | 보존 pristine 복제본에 기존 installStock/buildPatched/verifyHashes/smokeEngine | 원본 62개·패치 후 62개 해시 일치. RPC handshake·session·extension probe 통과. 종료 0 | `installer-reproduction.log` |
| 패키지 입력 | 기존 packDryRun/findPackViolations | 219개 파일, 6,470,342바이트. 위반·후보 입력 누락 0, 종료 0. 발행 아님 | `package.log` |
| 새 시드 변이 | 기존 실행기, engine-adapter/engine-install/engine-revision/omo-status-notify | 시드 1758933808, 16+16+14+1=47개 검출, 생존 0. 네 묶음 통과 | `mutation.log`, `mutation/*.json` |
| 실행 당시 canonical 보안 | 실제 목록, 전체 mirror에서 버그 205 보존 시작점, 당시 staged 파일·pack/APK 소스 | 세 검사 모두 통과. 발견 0 | `full-suite-final.log`, `remote-scope.json` |

변이 47개 중 알림 억제 한 개는 기존 `notify_delivery_timeout` 이벤트 대기 기한 가드가 검출했습니다.
이를 일반 값 비교 단언이나 실행기 강제 종료로 바꾸어 설명하지 않습니다.
실행기 결과는 `timedOut=0`, `notRun=0`입니다.
소스 코드 복제본의 변이를 실행했으며 입력값만 바꾼 검사가 아닙니다.

설치 재현은 기존에 보존한 pristine을 사용했습니다. 새 registry 다운로드를 주장하지 않습니다.
별도 재현 후보의 package.json, bun.lock과 launcher 해시는 원본 후보와 각각 일치했습니다.
원래 후보와 기존 소유 runtime 후보는 변경하지 않았습니다.
이 검사에서 installEngine이나 운영 current 링크 변경을 호출하지 않았습니다.

## 보안 범위

새 mirror는 `~/Developer/zigmini-engine-5144-resume9-history.git`입니다.
획득 전후 및 인계 전 원격 목록이 같았습니다. 173행 중 실제 ref는 149개입니다.
기존 `gitObjectScope`가 포함 130개·보류 19개와 HEAD를 정했습니다.
정확한 PR 1~19 head/merge 시작점만 보류합니다. 공유 객체, 다른 ref와 HEAD는 계속 검사합니다.
검출기·등록 해시·비공개 목록·허용 목록은 최신 dev 그대로입니다.

과거 전체 입력의 14,922건은 중복될 수 있는 규칙 탐지 합계이며 그대로 실패 기록입니다.
새 승인 범위의 통과를 과거 이력 삭제·정리나 GitHub 전체 표면 해소라고 설명하지 않습니다.
Support 문의 제출은 계속 보류합니다.

## 보존한 실패와 실행 오류

1. `full-suite.log`: 타입 통과, 단위 2621/0, 계약 138/2, 종료 1.
   옛 5.1.35-zgw.8 고정 조건이 후보를 거부했습니다. 버그 213입니다.
2. `diagram-pin.log`: 복합 명령을 슬롯 안에 묶지 않아 계약 단계가 후보 변수가 없는
   부모 환경에서 실행됐습니다. 시작 전 명시적 후보 조건에서 거부됐으며 후보 판정으로 쓰지 않습니다.
3. `diagram-pin-values.log`와 `diagram-pin-exact.log`: 올바른 격리 환경의 실제 값과
   같은 선택 함수의 종료 0을 확인했습니다.
4. 명령 전체를 슬롯 안에 묶은 도식 재실행과 수정 후 전체 재실행은 별도 로그로 통과했습니다.
   자세한 원인·범위는 `diagram-pin-repair.md`에 있습니다.
5. 이전 preflight와 2026-10-23의 실패·통과·검토는
   `.omo/evidence/engine-5144-readiness/`의 역사적 증거입니다. 이번 결과로 덮어쓰지 않습니다.

수정한 `requireDiagramEngine`은 기존 저장소 pin과 manifest revision으로 정확한 build ID를 정합니다.
명시적 ZGW_OMO_BIN, realpath의 불변 build 경로와 실제 보고 버전 확인을 유지합니다.
기존 도식·인증·전달·재연결 단언을 삭제하거나 약화하지 않았습니다.
다른 제품 코드의 변경은 candidate compat이며, 버그 80은 문서만 보존했습니다.

## 최종 증거 검사와 독립 검토

이 문서와 새 로그·JSON을 모두 스테이징한 뒤 canonical 제출 파일 검사를 실행합니다.
검사 영수증은 검사 중인 입력을 바꾸지 않도록 저장소 밖에 둡니다.

- 검토 전 영수증: `~/Developer/zigmini-engine-5144-lab/evidence/resume9-pre-review-security.log`.
- 독립 검토 결과: `gate-review.md`.
- 검토 결과·인계 문서까지 포함한 최종 영수증:
  `~/Developer/zigmini-engine-5144-lab/evidence/resume9-final-security.log`.

위 결과는 각 영수증과 실제 검토 판정으로 확인합니다.
본문에 아직 생성되지 않은 영수증의 통과를 미리 기록하지 않습니다.
검토는 읽기 전용 전용 worktree에서 한 명이 수행하며, 실제 실행 증거는 리드가 수집했습니다.

## 한계와 후속 권한

실제 제공자 호출, SDK의 실서비스 신뢰성, 운영 장기 안정성이나 기존 운영 요약 장애의 해소는 주장하지 않습니다.
합성 SDK refusal 경계는 기존 fixture대로 합성 결과를 공급합니다.
UI·Android 코드는 최신 dev와 동일하며 별도 새 화면 구현·APK 빌드·폰 설치를 하지 않았습니다.

커밋·dev 통합·push, 정확한 후보/통합 소스의 CI, 릴리스 버전 배정·PR·발행,
운영 설치와 업데이트는 별도 결정입니다. beta.7의 과거 CI 예외를 재사용하지 않습니다.
원래 후보와 증거·mirror는 보존합니다. 시험용 새 설치 복제본과 비교·검토 worktree,
소유 임시 실행 환경은 사용이 끝난 뒤 정리합니다.
