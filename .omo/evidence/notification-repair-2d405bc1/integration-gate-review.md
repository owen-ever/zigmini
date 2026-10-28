# Final independent integration gate

- Date: 2026-10-26 KST.
- Reviewer: `st_01a1765f`, locked review worktree at `ee4524fa`.
- This is the reviewer response, not a dev delivery claim.

**APPROVE — 로컬 통합 준비 상태를 승인합니다. 신뢰도: 높음. 차단 사항: 없음(`blockers: []`).**

원래 목적은 전체 답장 저장의 HTTP 500 원인을 제거하고, 두 알림 선택기를 기존 설정의 Manual 앞으로 옮기면서 전달된 UI·보안·다이어그램을 보존하는 것입니다. 검토한 `ee4524fa`는 이 목적을 충족합니다.

### 목표별 판정

| 기준 | 판정·근거 |
|---|---|
| C196: 실제 overflow 원인 제거 | PASS. `src/notification-history.ts:8`은 유한 JSONL 스냅샷을 읽습니다. 활성화에서 과거 세션 개방·전체 이력 RPC를 제거했으며 오류를 성공으로 바꾸지 않습니다. 수정 전 실패와 실제 native 계약의 수정 후 영수증이 대응합니다. |
| C197: 두 선택기 위치 | PASS. `Screens.kt:476`에서 Manual 앞에 배치하고 작업 상태에서는 제거했습니다. **지정된 PNG 8장을 모두 직접 열었습니다.** 일반·150% 글꼴의 하단 캡처에서 선택기, Manual, 보안 허용 값, 닫기를 확인했습니다. |
| CPRESERVE: 알림 계약 | PASS. 기본값·인증·게이트웨이 소유권·실패 저장·revision·중복 억제·ACK 경로와 관련 계약/모델 테스트를 읽었습니다. 관련 구현은 incoming dev와 동일합니다. |
| CRECOVERY: 제어·보안 복구 | PASS. `src/work.ts:755`는 미해결 명령이 있는 종료 작업을 계속 reconcile합니다. 활성 main ledger, 권한 증거, 보안 receipt 복구 경로를 보존합니다. |
| CUI: 전달된 변경 보존 | PASS. 헤더 크기 예약·상태 말줄임·`confirmationBadge`, 웹 64px/다이어그램 48px 여백과 보안·다이어그램 구현이 유지됩니다. 관련 없는 배치 수정은 없습니다. |
| CTEST: 검사·입력 동일성 | PASS. 원본 알림 제품 패치와 최종 패치의 stable patch-id가 같습니다(`99662003…`). 원본 두 커밋도 조상으로 남습니다. `AppVersionTest.kt:112` 수정은 스크롤만 추가하고 기존 단언을 유지합니다. |
| C205: 보안 범위 | 기록된 후보까지 PASS. 정식 검사기·입력 목록·통과 영수증을 대조했습니다. PR 1–19의 정확한 루트만 제외하며 공유 객체와 PR 20/21은 포함합니다. **최종 인계 문서 검사는 부모 단계로 남습니다.** |

대표 동작 세 가지인 앱의 두 모드 저장, 웹→앱 동기화, 재시작 후 유지의 코드·캡처·영수증을 대조했습니다. 경계 조건도 유한 스냅샷/동시 append, ENOENT와 손상 구분, baseline 실패 시 설정 유지, 동시 요청/revision 변경, 종료 작업의 늦은 답장·ACK 복구까지 확인했습니다.

APK SHA-256과 소스 5개 해시는 `integration-result.json`과 일치합니다. 보존 영수증은 Android **593건·실패 0·기존 skip 1**, 타입 검사와 웹 가드 **77건**, 재사용 가능한 backend **unit 2618건·contract 152건**의 성공을 기록합니다. backend와 해당 mutation 입력의 바이트 동일성을 확인했으며 성공한 검사는 재실행하지 않았습니다.

### 비차단 관찰·검증 한계

- 두 스킬은 제공되지 않아 명시된 기준으로 직접 검토했습니다. 자기검증형 테스트나 불필요한 제품 추출·정규화는 발견하지 못했습니다. 상태 화면 부재만 검사하는 테스트는 있지만, 요청된 위치 제약을 검사하고 실제 위치·동작 테스트가 보완합니다. 기존 알림 리뷰에는 두 관점의 명시적 체크표가 없고, incoming UI 리뷰에는 있습니다.
- 보안 mutation의 “16/16 제거” 중 **2건은 timeout 판정**입니다. assertion으로 16건 모두 검출했다고 해석하면 안 됩니다.
- 파일 교체 경쟁은 정적 검토입니다. 최종 실행 결과는 보존 영수증 기준이며, 이번 리뷰에서 실행·설치하지 않았습니다. LSP는 TypeScript 설치 탐색 실패로 사용할 수 없었습니다.
- 184는 미확인, 198 사용자 카드 잘림은 기존 범위 밖, 202는 기록 전용으로 유지됩니다. 중간 스크롤 캡처의 화면 경계를 새 잘림 결함으로 판단하지 않았습니다.

주요 증거는 `~/Developer/zigmini-notification-repair-2d405bc1/.omo/evidence/notification-repair-2d405bc1/`의 `integration-handoff.md`, `integration-result.json`, `integration-final-qa.md`, 검사·실패·mutation 영수증, `integration-artifacts.txt`의 APK와 PNG 8장입니다. incoming UI의 `.omo/evidence/ui-185-199-dev/gate-review.md`와 `docs/security-check.md`도 대조했습니다.

**최종 증거 보안검사와 dev 머지·push는 부모 작업이며, 이 판정은 그 완료를 주장하지 않습니다. 파일은 작성하지 않았습니다.**
