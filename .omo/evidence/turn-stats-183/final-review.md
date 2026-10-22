# 최종 게이트 보고서

**recommendation: APPROVE**
**confidence: 높음 — 아래 증거 범위와 한계를 전제로 합니다.**
**blockers: []**

명시된 성공 기준을 위반하는 구현 결함이나 누락된 필수 산출물을 찾지 못했습니다. 파일은 변경하지 않았습니다. 이 보고서의 저장과 최종 dev merge/push는 부모 작업입니다.

## 검토 대상과 사용자 결과

- 리뷰 HEAD: `0813823aa44f27c9fdbb987be0c89a651a42583c`
- 리뷰 tree: `07dfbb75be10b1cb98654dbad7f1cea609e2af33`
- 비교 기준: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99`
- 위 식별자와 깨끗한 detached 상태를 직접 확인했습니다.

**originalIntent:** 엔진이 측정한 완료 턴의 생성 속도, 모델 처리 시간, 캐시 적중률을 웹과 Android에서 해당 답변의 별도 정보로 제공하는 것입니다.

**desiredOutcome:** 본문·복사·참조·알림을 오염시키지 않고, 재접속과 재생 이후에도 정확한 답변에만 통계가 표시되며, 다른 대화나 게이트웨이의 값이 섞이지 않는 결과입니다.

**userOutcomeReview:** 검토한 구현과 실제 화면 캡처가 이 결과에 부합합니다. 운영 반영이나 실제 폰 설치가 완료되었다는 판정은 아닙니다.

이하 `E`는 `.omo/evidence/turn-stats-183/`, `O`는 `~/Developer/zigmini-tps-4e82ccb4`입니다.

## 목표·QA 판정

| 기준 | 판정과 직접 확인한 근거 |
|---|---|
| 엔진 측정 의미 | PASS. 설치된 candidate8의 `tps.js`와 패치를 읽었습니다. 기존 생성 구간과 500ms 하한을 보존하고, 모델 처리 구간에서 도구 시간을 제외합니다. 캐시 미측정을 0으로 만들지 않습니다. |
| 구조화 전송과 정확한 결합 | PASS. `src/hub.ts:1732`의 현재 세션 소유권 검사, `src/turn-stats.ts:24`의 경계 파싱, `src/store.ts:995`의 대화·영속 세션·턴·timestamp·응답 순번 결합과 트랜잭션 중복 방지를 확인했습니다. |
| 웹·Android 표시 | PASS. 웹 1440/390/320 캡처와 Android 기본 글꼴·확대 글꼴·재접속 캡처를 직접 보았습니다. 통계가 별도 표시되고 없는 값은 생략됩니다. `web/turn-stats.js:15`, Android `Screens.kt:1021`, Compose 복사 테스트도 확인했습니다. |
| 인증·게이트웨이 격리 | PASS, 기록된 범위 내. 실제 native 계약은 인증 없는 HTTP/WS 거부와 재접속 이력을 검사합니다. Android의 실제 AppModel 격리 테스트와 성공 XML을 확인했습니다. 두 게이트웨이 부분은 HTTP interceptor 기반이며 실서버 두 개의 동시 QA는 아닙니다. |
| 결합 후보·기존 기능 보존 | PASS. manifest는 기존 10개 패치 뒤에 TPS만 추가합니다. manifest·TPS 패치·실제 설치 TPS·prepared-launcher 증거 파일의 SHA-256을 직접 재계산해 기록과 일치함을 확인했습니다. |
| 보안·범위 준수 | PASS. 승인된 DEX 수정은 형식 해석과 선언 증거에 한정됩니다. 별도 호스트 및 private 등록값 검출은 유지됩니다. 규칙·allowlist·공유 mutation runner·출시 버전·compat 파일의 기준 대비 변경이 없음을 확인했습니다. |

### 대표 시나리오 3개

1. **정상 완료:** native RPC 통계가 정확한 최종 답변의 저장 이벤트와 인증된 클라이언트에 전달됩니다.
   근거: `test/contract/turn-stats.contract.test.ts`, `E/candidate8/parent-resolution.md`.

2. **도구를 거친 응답:** 모델 구간과 출력량을 합산하되 도구 실행 시간은 제외합니다.
   근거: `test/unit/engine-turn-stats.guards.ts:111`, 해당 engine mutation receipt.

3. **실제 화면과 재접속:** 전체·부분·미측정 값이 구분되고 재생 후 중복 줄이 생기지 않습니다.
   근거: `E/browser/report.json`, `O/E/browser/{desktop,mobile,narrow}.png`, `O/E/android-{default,large-bottom,reconnect}.png`, Android 테스트 XML.

### 경계 시나리오 5개

| 시나리오 | 근거와 결과 |
|---|---|
| 값 누락 | 엔진 usage 누락 및 다음 no-usage 턴에서 통계를 상속하지 않습니다. engine guards와 native 계약에 포함됩니다. |
| 잘못된 값 | 비유한 수, 문자열 수치, 잘못된 identity·순번·범위를 거부하거나 클라이언트에서 생략합니다. gateway/web/Android guards를 확인했습니다. |
| 같은 timestamp | 응답 순번으로 구분합니다. 본문 없는 최종 응답에 앞선 도구 응답의 통계를 붙이지 않는 검사가 있습니다. `test/unit/hub.test.ts:256` 이후. |
| 재시도·오류·중단 | 엔진 완료 조건과 gateway 결합 조건에서 성공 통계를 억제합니다. `engine-turn-stats.guards.ts:176–203`, `hub.test.ts:233`. |
| 교차 실행·재생 | 실제 두 native 세션 계약, 저장소 재연결 중복 검사, 웹 pending/history 결합, Android 게이트웨이 전환 검사가 있습니다. |

## 실행 증거와 유효 범위

기존 성공 검사를 재실행하지 않고 산출물을 재사용했습니다.

- **통합 검사:** `E/final-test-all.md`의 typecheck, unit 2,432개, contract 132개 통과 기록을 확인했습니다. 그 검사 트리와 현재 HEAD를 비교했으며, 이후 변경은 기록된 테스트 보완·증거·문서와 승인된 probe 예약 범위 변경입니다.
- **Android:** `E/android-final.md`의 522개 통과·기존 live-only 1개 skip 기록을 확인했습니다. 실제 `TurnStatsScreenTest`, `GatewayIsolationTest`, core `TurnStatsTest` XML도 읽었습니다.
- **Mutation:** `E/final-mutation.md`의 103/103 bundle 및 1,474개 검출 집계를 확인하고, engine/gateway 개별 mutation 결과와 Android 119개 검출 목록을 직접 읽었습니다. 개별 timeout 검출 8개를 bundle timeout 0개와 구분합니다.
- **APK 보안:** 원본 APK와 frozen APK의 SHA-256을 직접 계산해 둘 다 `f9113fdc…cefd3`임을 확인했습니다. 실제 scanner JSON은 발견 0건입니다. JSON의 `skipped`는 일반 텍스트 검사 경로이며, `scripts/secret-scan.ts:268`에서 별도 바이너리/private 검사를 실행하므로 APK 전체 검사 생략을 뜻하지 않습니다.
- **최종 이력 보안:** 현재 HEAD 검사 PASS는 부모의 완료 통보 `mon_H27Q3BJ53XY30J5V/bash206`, exit 0을 근거로 반영했습니다. 이를 독립 재실행했다고 주장하지 않습니다.

### 실제 구독 호출

`E/live-provider/attempt-4-authorization.md`, `attempt-4.json`, `attempt-4-analysis.md`와 probe/오프라인 계약 코드를 확인했습니다.

승인된 네 번째 호출은 SDK query 1회, 출력 419토큰, 정상 종료이며 모델 처리 시간 `488.2093329999998ms`와 캐시 `0%`가 저장 통계와 일치합니다. **실제 구독 호출에서 숫자 TPS를 관측한 증거는 아닙니다.** 500ms 미만 구간의 생략 동작을 입증합니다. 숫자 TPS는 제어된 엔진 검사, native synthetic SSE 및 실제 UI 캡처가 담당합니다.

세 번째 호출의 644토큰 초과 실패는 보존되어 있습니다. 추가 호출은 하지 않았습니다.

## 직접 수행한 programming·overfit/slop 검토

candidate8의 `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, TypeScript 참조를 읽고 diff·제품 코드·테스트에 직접 적용했습니다.

- 삭제만 확인하는 테스트, 요청된 제거 자체만 고정하는 테스트, 자기 결과를 기대값으로 다시 계산하는 핵심 assertion은 발견하지 못했습니다.
- 제어된 시계의 기대 수치, 실제 저장소 결합, 실제 native 전송 및 Compose 복사는 서로 다른 실패를 검출합니다. mutation 숫자만으로 충분하다고 판단하지 않았습니다.
- 웹의 함수 소스 추출 테스트와 Android bytecode 위치 기반 동등 변이 목록은 구현 변경에 민감한 **유지보수 NOTE**입니다. 실제 화면·통합 증거가 별도로 있어 해당 테스트만으로 결과를 주장하지 않습니다.
- TUI footer 바이트 동일성 assertion은 동작 검사보다 구현에 더 강하게 결합된 NOTE입니다. 별도의 stock-versus-patched 실행 비교도 있습니다.
- TPS 파싱은 engine/client 경계에 있고, 불필요한 정규화·제품 fallback·새 의존성은 추가되지 않았습니다. DEX 파서는 승인된 보안 선행 수정 범위입니다.
- 기존 대형 hub/store와 긴 엔진 완료 조건의 복잡성은 남습니다. 이번 성공 기준 위반이나 범위 확대의 근거는 아닙니다.

`E/candidate8/package.md`의 자체 검토와 `verification.md`는 패키징 범위이며, 전체 overfit 분류를 명시적으로 검토한 별도 TPS code-review 보고서는 확인되지 않았습니다. 별도 notepad 경로도 제공되지 않았습니다. 이번 보고서가 요청된 단일 최종 독립 검토를 수행하며, 이전 보고서가 같은 검토를 했다고 대신 주장하지 않습니다.

## 정확한 잔여 한계

- 전체 후보 트리·launcher graph를 새로 재계산하지 않았습니다. 좁은 파일 해시 검증과 기존 provenance를 구분합니다.
- 전체 검사 terminal 원문을 모두 재열람하거나 모든 mutation 결과를 독립 재집계하지 않았습니다.
- UI 캡처 값은 synthetic이며 실제 provider 화면이 아닙니다.
- 실제 두 게이트웨이 동시 연결 및 실제 폰 QA는 주장하지 않습니다.
- 기존 steering timeout의 원인은 미확정이며, 변경 없는 isolated/final 통과 기록과 함께 보존되어 있습니다.
- 버그 184/185는 지시대로 기록만 유지합니다.

**최종 판정: APPROVE. 현재 고정 HEAD의 부모 소유 최종 dev merge/push를 막을 구현 blocker는 없습니다.**
