# 최종 판정

- **recommendation: REJECT — 전체 준비 완료는 차단 상태입니다.**
- **LOCAL IMPLEMENTATION/EVIDENCE: APPROVE — 검토한 동결 코드와 완료된 로컬 검증 증거에 한정합니다.** 새 코드 차단 사항은 발견하지 못했습니다. 최종 문서·검토 결과를 포함하는 예정된 보충 보안검사는 아직 완료 증거에 포함하지 않습니다.

전체 이력 보안검사는 **규칙 적중 합계 14,922건으로 실패**했고, 정확한 후보·소스의 CI도 미실행입니다. 배포 허가 부재는 코드 결함이 아니라 별도의 실행 경계입니다.

경로 약칭:
- `R`: `~/Developer/zigmini-engine-5144-readiness`
- `E`: `R/.omo/evidence/engine-5144-readiness`
- `P`: `~/Developer/zigmini-omo-check-5377caaa/.omo/evidence/omo-5144-5377caaa`
- `C`: `~/Developer/zigmini-engine-5144-lab/omo/5.1.44-zgw`

## blockers

기준 식별자 `C1`~`C8`은 `E/plan.md`의 완료 조건 번호입니다.

### B1. 전체 이력 보안과 전체 검사 통과 조건이 충족되지 않았습니다

- **violatedCriterion:** `C4` — 전체 authoritative ref 입력에서 미해결 발견 0건, `C5` — 최종 `test:all` 종료 코드 0.
- **관측:** canonical Git 객체 검사가 14,922건을 보고하며 실패했습니다. 최종 전체 실행도 단위 2,433개 통과·1개 실패, 종료 코드 1입니다. 별도 계약 132개 통과는 이 실패를 해소하지 않습니다.
- **evidencePointer:** `E/security-history-initial.log:14`, `E/candidate-full-suite-attempt2.log:2974-2984`, `test/unit/private-strings.test.ts:38-41`.
- **최소 후속 조치:** 기존 입력과 규칙을 유지하고, `E/history-decision-plan.md`의 별도 허가 범위를 결정한 뒤 미해결 적중을 해소하고 해당 게이트를 검증해야 합니다. 이 검토는 이력 재작성·ref 삭제·강제 push를 요구하거나 허가하지 않습니다.

**14,922는 고유 위치나 비밀의 개수가 아닙니다.** 같은 홈 경로에서 private-term 1건, private-list 2건, user-home-path 1건이 합계 4건으로 기록되는 사례를 원본 로그에서 확인했습니다.

### B2. 정확한 후보·소스의 CI 결과가 없습니다

- **violatedCriterion:** `C8` — 미해결 CI 조건이 있으면 전체 완료를 선언할 수 없습니다.
- **관측:** 후보 CI는 실행하지 않았으며 beta.7의 예외를 이번 후보에 적용하지 않았습니다.
- **evidencePointer:** `E/verification.md:36`, `docs/operator.md:98-105`.
- **최소 후속 조치:** 별도 허가 후 정확한 통합 소스와 후보 입력에 대한 필수 CI 결과를 확보해야 합니다. 로컬 통과를 CI 통과로 바꾸어 기록하면 안 됩니다.

## originalIntent / desiredOutcome / userOutcomeReview

- **originalIntent:** 운영을 바꾸지 않고 격리 브랜치에서 사전검증 차단 원인을 해결하며, 고정된 5.1.44 후보의 출처·동작·보안 범위를 입증하는 것입니다.
- **desiredOutcome:** 알림·재로드 계약의 정당한 수정, 기존 열한 동작의 보존, 실제 후보 실행 증거, 완전한 보안 입력과 숨김없는 실패 기록입니다.
- **userOutcomeReview:** 로컬 구현과 후보 검증은 이 목적에 부합합니다. 다만 사용자가 최종적으로 원한 통합·업데이트 준비 완료에는 도달하지 못했습니다. 보고서도 이를 통과로 포장하지 않았습니다.

## 목표별 판정

| 목표 | 판정 | 검토 결과 |
|---|---|---|
| `C1` 알림 계약 | 충족 | 테스트 소유 확장이 notify를 발생시킵니다. 명령 전에 구독하고 세션·토큰·메서드를 연결합니다. 메시지·레벨 단언, handled 응답, 모델 요청 수 불변을 유지합니다. |
| `C2` 재로드 | 충족 | 파일 해시가 요구된 `abad04e656143584df2bf658514d0b8371837a757ae53f02d90d6b2613f6a900`과 정확히 같습니다. optional idleMs의 숫자·유한·비음수 검사와 나머지 상태 보존 단언을 확인했습니다. |
| `C3` 후보·설치·패키지 | 충족 | 매니페스트·패치 3개가 preflight와 바이트 단위로 같습니다. 실제 후보의 patched 파일 62개 해시를 직접 대조했습니다. compat·핀 기대값·패키지 포함 증거도 일치합니다. |
| 실제 후보 런타임 | 충족, 범위 제한 | 실제 dist의 합성 경계 검사와 실제 RPC 계약을 구분했습니다. SDK 거부 어댑터의 합성 경계는 실제 제공자 검증이 아닙니다. |
| 신규 mutation 감시 | 충족 | 실제 클라이언트 소스 변이 복사본을 로드합니다. 보수적으로 변경 행동·runner 케이스까지 포함해도 감시 비율은 25%입니다. |
| `C4` 보안 | 부분 충족 | 제출 파일 검사는 통과했습니다. 전체 ref 입력은 유지했지만 전체 이력 검사는 실패했습니다. 최종 인계 파일 보충 검사도 남습니다. |
| `C5` 전체 검사·실패 보존 | 부분 충족 | 실패·재시도·기준 엔진을 정확히 구분했습니다. 전체 명령의 통과 조건은 미충족입니다. |
| `C6` 단일 최종 검토 | 충족 | 이번 독립 검토로 수행했습니다. 추가 검토자를 요구하지 않습니다. |
| `C7` 정리 | 기록상 충족 | 하네스의 종료·소유 프로세스 회수 경로와 cleanup 계약 증거를 확인했습니다. 전체 종료 후 census는 실행자 기록에 의존합니다. |
| `C8` 후속 결정 | 미해결 조건 명시 | 보안·CI·통합·발행·설치 업데이트를 분리했습니다. 새 릴리스 번호나 versionCode 변경은 없습니다. |
| 명령 2 문서 변경 | 충족 | 기존 버그 80에 현재 보고와 미래 요구사항을 기록했고, 2026-10-14의 버전·원인 가설은 과거 기록으로 구분했습니다. |

세 패치 전체를 읽었습니다. gateway-port의 입력 식별·큐 재개·권한 상관관계, image-replay, question-capability, phantom-attach, request-rules의 비동기 hook, compaction-model·refusal·preservation·intent·idle, turn-stats의 기존 동작을 보존하는 변경을 확인했습니다. 단순히 파일 수가 62개라는 이유로 보존을 승인하지 않았습니다.

## QA 증거 감사

| 검사 | 확인한 원본 결과 | 해석 |
|---|---|---|
| 기준 `.8` 알림·재로드·클라이언트 guard | `E/baseline-notify-reload.log`: 12/0, exit 0 | 기준 엔진의 별도 비교입니다. |
| 기존 설치기 재현·smoke | `E/installer-candidate.log`: 원본·결과 62개 검증, RPC smoke, exit 0 | 새 설치기나 운영 선택 변경이 아닙니다. |
| 실제 후보 압축 | `E/candidate-dist-compaction-attempt3.log`: 87/0, exit 0 | 실패·취소·stale·pending·remote 전송 후 실패·자동 재개 금지 단언을 확인했습니다. |
| 최종 전체 실행 | `E/candidate-full-suite-attempt2.log`: 타입 단계 완료, 단위 2433/1, exit 1 | 유일한 실패는 전체 이력 보안입니다. |
| 별도 후보 계약 | `E/candidate-contract-suite.log`: 132/0, exit 0 | 전체 실행에서 도달하지 못한 계약 범위를 보완합니다. |
| mutation | `E/final-mutation.log`, `E/mutation/*.json`: seed 2344381302, 47개 검출, 생존 0, exit 0 | 네 suite의 로그와 JSON 결과가 일치합니다. |
| 패키지 dry-run | `E/candidate-package.log`: 213개 파일, 필수 후보 입력 포함, 위반 없음, exit 0 | 발행된 패키지의 증거는 아닙니다. |
| 제출 파일·npm/APK-source | `E/submitted-security-final.log`: 2/0, exit 0 | 당시 입력에 대한 통과입니다. 이후 문서와 이 검토 결과까지 검사했다는 뜻은 아닙니다. |

추가로 확인한 사항입니다.

- 후보 매니페스트 SHA-256은 요구된 `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`입니다. 패치 3개와 재로드 파일은 preserved preflight와 직접 비교했습니다.
- 후보 package.json·bun.lock·launcher의 세 해시도 원래 lab과 같습니다.
- source identity에는 2,611개 평가 기록이 있습니다. 새 `session-entry-file.js`와 실제 package export인 `openai-prompt-cache.js`, estimate 모듈의 후보 해시를 직접 대조했습니다. **47개 고유 모듈 전수 대조는 리드의 기록이며, 이번 검토에서 그 전수 집계를 독립 재실행했다고 주장하지 않습니다.**
- notification mutation은 `src/omo/client.ts:244`를 실제로 삭제한 복사본에서 실패했습니다. control은 31ms에 통과했고, 변이는 1,046ms에 해당 guard의 `notify_delivery_timeout`으로 검출됐습니다. 테스트 성공을 고정 지연에 의존시키지 않았습니다. 실제 전체 mutation 실행 상한은 파일 300초·전체 900초로 기록되어 있습니다.
- remote manifest를 직접 집계하면 heads 92·tags 36·pull refs 21, 실제 ref 149개입니다. 전체 173행에는 HEAD와 peeled 행이 포함됩니다. 원격 획득 전후 일치 자체는 보존된 receipt에 근거하며, 이번 검토에서 네트워크 조회나 mirror 재검사를 하지 않았습니다.
- 스캐너·규칙·allowlist·등록 해시 파일은 보안 로그에 기록된 해시와 같습니다. 변경은 실패 집계와 위치 비식별화이며, 탐지·입력·발견 0개 단언을 약화하지 않았습니다.

### 실패와 편차 보존

원래 preflight의 기준 131/1과 후보 129/3을 원본 로그에서 확인했습니다. 실제 dist의 첫 실행 2/85, 두 번째 72/15, 세 번째 87/0도 별도로 남아 있습니다. 첫 전체 실행의 잘못된 `GIT_INDEX_FILE` 환경과 중단 기록을 성공으로 세지 않았습니다.

보안 로그의 비식별화 후 해시는 기록된 `a9dd668e…cabb5`와 같습니다. 최초 로그 필터 실패의 출력은 보존되지 않았다는 한계도 명시되어 있습니다. 공유 경로에 작성됐다가 이동한 보고서와 후보 복사 방식의 편차 역시 숨기지 않았습니다.

## remove-ai-slops / programming 점검

허용된 경로에서 두 스킬 파일을 사용할 수 없어 요청에 명시된 기준을 직접 적용했습니다.

- 신규 guard는 실제 WebSocket과 제품 `OmoClient` 사이의 이벤트 전달을 검증합니다. 자기 mock의 반환값만 확인하는 테스트가 아닙니다.
- statement-deletion은 제품 회귀를 만드는 변이 연산입니다. “코드를 삭제했는지”만 확인하는 삭제 전용 테스트가 아닙니다.
- 문구 snapshot, 제거 요청 재진술, 동어반복·구현 모사 테스트, 불필요한 생산 코드 추출은 추가되지 않았습니다.
- 후보 fixture 수정은 명시적으로 선택한 설치의 누락 의존성과 package export를 읽는 데 한정됩니다. 기존 sparse 모드와 행동 단언을 유지합니다.
- 새 범용 parser·normalizer나 범위 밖 추상화는 없습니다. 핀 검사는 버전 값에 한정됩니다.

`P/review.md`에도 같은 스킬 관점과 과적합·불필요 테스트·생산 코드 추출 기준이 명시돼 있습니다. 다만 그 보고서는 preflight 범위입니다. 이번 신규 계약·guard·fixture 변경은 해당 보고서로 대신하지 않고 직접 검토했습니다. 별도 현재 code-review 파일과 notepad 경로는 제공되지 않았습니다. 명명된 필수 산출물이 아니므로 추가 차단 사유로 삼지 않습니다.

## 명령 2와 남은 증거 공백

`docs/patch-notes-next.md:307-345`는 가로 드래그 인식부터 종료·취소까지 세로 스크롤을 잠그고 이후 복구해야 한다는 요구를 기록합니다. 현재 원인·폰 버전은 미확인이고 재현 전·미배정·미착수·버전 미정입니다. `CHANGELOG.md:7-11`도 문서 변경으로만 설명합니다.

14,922건을 고유 위치로 설명하던 문구는 현재 readiness 증거에서 정정됐습니다. 규칙·건수·원본 로그는 유지됩니다. 동결 tree `77d14c1b…ff10d`와 비교해 제품·테스트·엔진 입력·Android 변경은 없었습니다. 이 문서 변경을 이유로 전체 suite를 다시 실행할 필요는 없습니다.

정확히 남은 공백은 다음과 같습니다.

1. **최종 문서·cleanup 기록·이 검토 결과를 포함한 보충 canonical 제출 파일 검사 결과**는 아직 없습니다.
2. **정확한 후보·통합 소스의 CI 결과**가 없습니다.
3. **전체 이력 발견 0건의 결과**가 없습니다.
4. 실제 제공자 안정성, 장기 운영, 이전 설치 엔진의 요약 실패 원인 해결은 이번 증거가 입증하지 않습니다.

확인한 주요 경로는 위 로그·JSON·보고서 외에 `E/plan.md`, 조사·구현 보고서들, `E/cleanup.md`, 세 후보 패치와 매니페스트, 변경 계약·guard·mutation 파일, `test/fixtures/engine-compaction-preservation.ts`, `test/fixtures/mutation.ts`, `test/contract/harness.ts`, `src/omo/client.ts`, `src/engine/install.ts`, `scripts/private-strings.ts`, paired README/operator 문서입니다.

이번 검토에서는 파일·Git·해시를 읽기만 했습니다. 테스트·빌드·CI·제공자·운영 서비스·DB를 실행하거나 접근하지 않았고 파일도 작성하지 않았습니다. **로컬 변경은 수용 가능하지만, B1과 B2가 남아 전체 readiness 권고는 REJECT입니다.**
