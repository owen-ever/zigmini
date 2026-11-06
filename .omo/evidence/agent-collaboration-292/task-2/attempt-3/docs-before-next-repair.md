# T2 문서 인수 근거

## 범위와 기준

CHANGELOG `Unreleased`에는 T2 Store 수정만 기록했습니다. `docs/patch-notes-next.md`에서는 기존 improvement292 항목만 갱신했습니다. 이 문서는 `DoneClaim.md`와 그 옆 `attempt-3/` 증거를 사용해 실제 확인된 Store 동작과 미연결 범위를 기록합니다.

구현자 보고는 B1/B2 Store 수정과 로컬 검증 완료를 주장하지만, 전체 T2 독립 승인이나 E1 문서 인수 완료를 주장하지 않습니다. 별도 수리 지침 파일 `task-2/wave1-t2-repair.md`는 지정 경로에서 찾지 못했습니다. 문서 작성은 현재 DoneClaim, 실행 로그, 승인 계약 및 통합 계획에 확인 가능한 근거로 제한했습니다.

## 확인된 동작

- **B1:** 취소된 요청의 reader가 정산된 뒤 동일 Store 경로의 늦은 content release는 `read_cancelled`로 거절됩니다. release event와 content claim은 0입니다. 수정 전에는 실제 취소 전이(`cancel_requested`에서 `cancelled`, revision 4) 뒤에도 예외가 발생하지 않아 회귀 시험이 실패했습니다.
- **B2:** 정확히 소비된 child reply는 유효 parent 관계로 결과 준비에 사용될 수 있습니다. Store는 결과와 manifest를 commit하고 parent 귀속 read grant와 reply 한 개를 기록합니다. 무관한 parent, stale revision, 이전 binding, 변경된 current binding 및 복원 epoch는 거절됩니다.
- 제품 변경은 공통 grant 검사와 parent continuation 판정의 두 Store hunk입니다. 다른 제품 파일의 blob은 attempt-2와 동일하다고 구현자 상태 기록이 보고합니다.

## 검증 증거

- `attempt-3/red.log`: 5 pass / 2 fail. B1의 누락 예외와 B2의 `result_conflict`를 수정 전에 재현했습니다.
- `attempt-3/green.log`: 직접 Store 시험 41 pass / 0 fail. B1 늦은 release 거절과 B2 결과·manifest commit 및 부정 경로를 확인했습니다.
- `attempt-3/typecheck.log`: `bun run typecheck` 통과(`tsc --noEmit`).
- `attempt-3/mutation.log`, `attempt-3/mutation.json`: 새 seed `2215332850`, 변이 21개 killed, 생존 0개, 동등 변이 제외 0개. 구현자 기록의 서로 다른 감시자는 11/42입니다.
- `attempt-3/state.json`과 `attempt-3/commands.json`: 수정 경로, 테스트 결과, 실행 범위와 남은 인수를 기록합니다.

이는 구현자 로컬 Store·타입·변이 검증입니다. 독립 T2 검토, 전체 `test:all`, Android 또는 사용자 가시 경로 검증을 뜻하지 않습니다.

## 명시적으로 미연결·미검증

이 증분은 Store 경계에 한정됩니다. 293 첨부 export와 파일/document reader, 294 permission adapter, Hub/API/UI wiring, sealed file/PDF/OCR/native/HTTP/provider 경로, 그리고 전체 협업 end-to-end 동작은 제공되거나 검증됐다고 기록하지 않습니다. 293/294 adapter와 후속 소유자 통합은 별도 의존성입니다. T2 독립 인수와 E1 문서 인수 역시 이 근거만으로 완료되지 않습니다. bug295는 범위 밖이며 다음 정상 통합에서 대조합니다.

## 출처

- `.omo/evidence/agent-collaboration-292/task-2/DoneClaim.md`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/red.log`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/green.log`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/typecheck.log`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/mutation.log`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/mutation.json`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/state.json`
- `.omo/evidence/agent-collaboration-292/task-2/attempt-3/commands.json`
