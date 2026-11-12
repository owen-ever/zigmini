# T2 AdversarialVerify

- **recommendation: REJECT**
- **AdversarialVerify: needs-fix**
- **failure_class: implementation_missing**
- **normalized_failure_signature: `T2/store_contract_absent+runtime_evidence_not_run`**
- 별도 조정 사항: **needs-human-review — 공유 타입 변경 소유권 배정**
- 검증일: 2026-11-05
- 실제 환경: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`

현재 산출물은 T2 구현이 아니라 **구현 전 중단 보고**입니다. 테스트 실패를 발견한 판정이 아니라, 필수 구현과 실행 증거가 없음을 확인한 판정입니다.

## 주요 blockers

| ID / violatedCriterion | 관찰 | evidencePointer |
|---|---|---|
| B1 / **T2 Acceptance, C-3, N2** | 협업 타입·Store 구현·단위 및 변이 시험이 없습니다. 기존 제품 파일은 T1 HEAD와 같습니다. | `src/agent/collaboration-types.ts`, `test/unit/agent-collaboration-store.test.ts`, `.guards.ts`, `test/mutation/agent-collaboration-store.test.ts`: 직접 읽기 모두 ENOENT. `task-2/state.json:69-72` |
| B2 / **wave1-t2 검증 1–4** | 관련 시험·typecheck·mutation을 실행하지 않았습니다. 감시 비율 ≥20%, fresh seed, survivors=0을 입증하지 못합니다. | `task-2/state.json:73-79`, `task-2/mutation.json:2-10`; `task-2/unit.log` 및 실패/최종 시험 로그 없음 |
| B3 / **T2 QA happy/failure, Q-03/Q-04/Q-09 및 Store 경합 수락** | 실제 SQLite rows/events, 동시 admission, migration rollback, reopen, result/cancel CAS 증거가 없습니다. | `task-2/state.json:71-78`: `db_observations:null`, `concurrent_writer_proof:"not_run"` |

위 `task-2/`는 `.omo/evidence/agent-collaboration-292/task-2/`입니다.

## originalIntent / desiredOutcome / userOutcomeReview

**originalIntent:** 승인된 협업 계약의 T2 저장 경계를 구현하고, 요약 문구가 아닌 실제 소스·SQLite 단언·명령 종료·변이 결과로 독립 판정하는 것입니다.

**desiredOutcome:** 원자적 admission, 중복·순환 거절, 단조 revision과 정확한 activation/result/cancel CAS, 재시작 영속성, N2–N6 저장 필드와 continuation 경계가 검증된 Store 기반입니다.

**userOutcomeReview:** 아직 제공되지 않았습니다. `DoneClaim.md:5-7`도 구현 완료가 아니라고 명시하며, 실제 파일 상태가 이에 부합합니다. T1 성공을 T2 성공으로 승계할 수 없습니다.

## 다섯 게이트

| 게이트 | 판정과 확인 범위 |
|---|---|
| **G1. 계획 대응** | **미충족.** 주 계획 전체, 보충서 전체, 불변 계약 전체와 T2 brief를 읽었습니다. 요구사항은 확인했지만 대응 구현이 없습니다. |
| **G2. 시험·타입·변이** | **미충족.** 존재하는 `commands.log` 전체는 Git·해시 조회와 도구 오류 기록입니다. T2 테스트 종료 코드가 없습니다. mutation의 seed·survivors·비율은 모두 null입니다. |
| **G3. 실제 데이터·동시성** | **미충족.** DB를 열지 않았고 rows/events 관찰도 없습니다. rollback·재열기·경합을 PASS로 판단할 자료가 없습니다. |
| **G4. 적대적 사례** | **부분 확인.** 현재 HEAD/blob 및 dirty 상태, 성공 주장 부풀림 여부는 확인했습니다. malformed input/schema, stale revision, late ACK/result, cancellation, unknown 비재실행은 미검증입니다. |
| **G5. 자원 정리** | **무실행 영수증만 확인.** `cleanup.json`은 비어 있지 않지만 runtime 자원을 만들지 않았다는 기록입니다. 실제 T2 DB·fixture·변이 자원 정리의 증거는 아닙니다. 자원 누수를 발견했다는 뜻도 아닙니다. |

## 공유 경계 중단 사유의 독립 확인

생산자가 보고한 두 공유 경계 문제는 실제 소스에 있습니다.

1. **N3의 `collaboration_stage` route**
   - `src/store.ts:266`과 `:675`는 두 기존 route만 허용합니다.
   - `src/protocol.ts:119`도 같은 두 literal만 허용합니다.
   - `src/decisions.ts:167-194`는 `Decision`을 펼쳐 `DecisionInfo`로 반환합니다.
   - 따라서 Store route 확장에는 protocol 공유 타입의 정렬이 필요합니다. **실행한 compiler 오류가 아니라 소스 계약 대조 결과**입니다.

2. **N2/N5의 artifact hold variant**
   - `src/security-allow.ts:4-16,38-46`은 message/answer 전용입니다.
   - `src/store.ts:780-867`은 이 타입과 기존 상태 매핑을 사용합니다.
   - `src/security-check.ts:196-205`는 기존 pending/processing hold를 재시작 때 실패·불확실 상태로 처리합니다.
   - artifact review를 기존 message 상태로 위장하지 않도록 공유 union과 소비 경계의 소유권을 배정해야 합니다.

이 문제는 **부모의 공유 hunk 배정 대상**이지, 293/294 전체 완료를 기다려야 한다는 근거가 아닙니다.

## stale_state·dirty_worktree·문서

읽기 전용 Git·해시 명령은 정상 종료했습니다.

- HEAD: `2ee7792c3480abfc0bbfb033ee36734f94f212f1`
- 부모: `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`
- 브랜치: `feat/collaboration292-wave1-5b22e7fc`
- `src`, `test`, CHANGELOG, 예정 노트의 HEAD diff는 없습니다.
- Store/protocol/decisions/security 파일 다섯 개의 실제 blob은 `DoneClaim.md`의 기준값과 일치합니다.
- 미추적 항목은 T1 finalization, T2 증거 디렉터리, node_modules였습니다. 보존했습니다.
- 불변 계약 SHA는 승인값 `1cfefd5f…dcc0de`와 일치합니다.
- 실제 주 계획 SHA는 `92b4e20e…c6d6865`로 검토 영수증 `9d216b91…ab799e7`과 다릅니다. **계약 변경이라고 확정하지 않았으며, 차이 설명은 별도 NOTE로 남깁니다.**

`CHANGELOG.md:6`, `docs/patch-notes-next.md:1094-1101`은 T1 준비와 협업 미구현을 명시합니다. 읽은 T2 보고와 문서에는 API/native/293/294 완료 주장이 없습니다. **T2 `docs.md`는 ENOENT**입니다.

## remove-ai-slops / programming 관점

제공된 사용 가능 skill 목록에는 두 skill이 없어 요청문에 명시된 기준을 직접 적용했습니다.

실제 T2 생산 코드·시험 diff가 없으므로 과잉 시험, 삭제만 검증하는 시험, 동어반복·구현 모사 시험, 불필요한 추출·파싱·정규화는 발견하지 않았습니다. 이는 구현 품질 승인이나 시험 적합성 입증이 아닙니다.

별도 T2 코드 리뷰 보고서·manual QA matrix·notepad 경로는 제공되지 않았습니다. 따라서 코드 리뷰 보고서가 같은 관점과 overfit 기준을 다뤘는지도 확인할 수 없습니다.

## checked / not-checked scope

**직접 확인한 산출물**
- 통합 트리의 `wave1-t2.md`, 주 계획, 규범 보충서, 불변 승인 계약 전체.
- T2 `DoneClaim.md`, `state.json`, `commands.log`, `mutation.json`, `cleanup.json` 전체.
- T1 `finalization.json`, `verification.md` — 선행 영수증으로만 확인.
- 위 공유 타입·Store·보안 복구 소스 구간, 문서 구간, 실제 HEAD/diff/blob/hash.
- 필수 신규 타입·시험 파일과 T2 docs의 부재.

**미확인**
- T2 모든 runtime 수락, 실제 SQLite 전이와 정리.
- T1 시험의 재실행 또는 전면 재검증.
- 전체 peers, API/native/브라우저/Android, PDF helper, 전체 기능 QA.
- 별도 코드 리뷰·manual QA·notepad 산출물.

## 조치와 cleanup

현재 거절 근거는 추가 runtime probe 없이 확정됩니다. 존재하지 않는 시험을 실행해 모듈 부재 로그를 만드는 것으로 보완할 수 없습니다. **부모가 공유 hunk 소유권을 배정하고, 실행자가 T2 구현과 지정된 bounded clean-environment 검증 증거를 제출한 뒤 재판정해야 합니다.**

이번 검증에서는 파일을 쓰지 않았으며 DB·서버·listener·브라우저·provider·임시 root를 만들지 않았습니다. 시작한 읽기 전용 shell 명령은 모두 종료했습니다. 운영 DB/API/settings, sibling 수정, commit/push/merge는 없습니다.

읽기 전용 지시에 따라 보고 파일은 생성하지 않았습니다. 부모가 이 응답을 `task-2/verification.md`로 보존할 수 있습니다.
