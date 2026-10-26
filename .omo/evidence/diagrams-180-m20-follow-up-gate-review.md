# M20 수정분 최종 검토

- recommendation: **APPROVE — 로컬 기능 구현 인수에 한정**
- blockers: []
- 검토일: 2026-10-23. 작업 78cbbf36, 명령 1~4.
- 기준 경로: `~/Developer/zigmini-diagrams-78cbbf36`.
- 기존 `.omo/evidence/diagrams-180-gate-review.md`의 REJECT와 seed `846306719`는 수정하거나 삭제하지 않았습니다. 이 후속 보고서가 M20 수정 이후의 판정입니다.

## originalIntent / desiredOutcome / userOutcomeReview

웹과 Android 채팅 안에서 실제 흐름도·구조도를 읽고 원문·복사·참조·스트리밍·기록·인증 경계를 유지하는 기능입니다. 이전 검토의 production/source 및 실제 승인 캡처 17개에 대한 결과와 한계를 그대로 재사용합니다. 이번 검토는 그때의 유일한 로컬 차단 사유 M20의 수정분만 확인했습니다. 새 기능·검사 범위를 추가하지 않았습니다.

## M20 해소 근거

- 확인한 수정: `test/fixtures/diagram-mutation.ts`가 기존 `GUARDS`를 가져와 각 mutant마다 각 guard를 별도 `runMutant` 호출로 실행합니다. 공용 runner의 기존 `only: guard.name` 선택자를 사용하므로 한 guard의 실패가 다른 guard의 실행을 생략시키지 않습니다. 네 이름은 서로 다른 선택 대상입니다.
- 원본 control 검사를 유지합니다. 실제 변이 실행에는 남은 전체 60초 예산과 사례별 최대 10초를 전달하며 timeout verdict를 실패시킵니다. 모든 guard 결과를 수집한 뒤 mutant의 검출 여부를 계산합니다.
- `.omo/evidence/diagrams-180/delivery-mutation-m20.json` 전체를 읽었습니다. seed `2127636664`, exit 0, 실제 source before/after 네 쌍 각각에 네 기존 사례의 이름·verdict·killedBy가 있습니다. 합계 **16회**, 고유 일반 사례 **4개**, 참여율 **4/18 = 22.2%**입니다. 각 mutant에 최소 한 개의 검출 결과가 있고 survivingMutants는 0입니다.
- 특히 이전에 생략됐던 `diagram user source retains its original role`의 결과가 네 mutant 모두에 있습니다. role 반전과 source 절단에서는 실제 값 비교 assertion이 이를 검출합니다. 따라서 단순한 등록 수나 원본 control 실행 수를 참여율로 센 결과가 아닙니다.
- 개별 guard의 `survived`는 그 사례가 해당 변이를 검출하지 않았다는 뜻이며, mutant 전체 생존과 혼동하지 않았습니다.
- 공용 `mutation-child.ts`와 `mutation.ts`의 tracked diff가 없음을 확인했습니다. `git diff --check`도 통과했습니다. 일반 계약 사례·assertion·production에 대한 기존 검토를 다시 열거나 바꾸지 않았습니다.
- 부모의 typecheck exit 0는 새 receipt의 `typecheckExitCode: 0`으로 확인했습니다. 이 reviewer가 compiler나 변이 검사를 재실행한 것은 아닙니다.

## 코드·테스트 품질 관점

이전 검토와 동일하게 제공되지 않은 `remove-ai-slops`·`programming` skill의 요청상 기준을 직접 적용했습니다. 수정은 실행 누락을 고치는 기존 guard 반복뿐입니다. 새 테스트·production 추출·parser 복제·문구 snapshot·assertion 약화·불필요한 abstraction은 없습니다. 사례별 결과를 기록하므로 이전 실행 비율의 false confidence가 해소됩니다.

`final-gates.md`, `delivery-handoff.md`, `local-handoff.md`가 이전 3/18 오류·REJECT를 보존하면서 새 4/18 증거를 구분하는지도 확인했습니다. 별도 reviewer를 추가하지 않았습니다.

## 별도 이력 보안 실패 — 변경 없음

**실제-origin 전체 이력 고정 검사 14922건, 0 pass/1 fail은 그대로 FAILED입니다. dev 통합·발행 준비 완료가 아닙니다.** 이 로컬 APPROVE가 해당 실패를 면제하지 않습니다.

초기 환경의 7631건, 복사된 로컬 ref의 4개 위치, 실제-origin 전체 이력의 14922건은 별도 입력·결과입니다. main이 확인한 이전 beta.7 통과 입력 39 refs(heads 3, tags 36)는 새 whole-origin 입력(heads 92, tags 36, other 21 및 HEAD/peeled 항목)과 다릅니다. 모든 탐지가 같은 원인이라거나 도식 변경이 14922건을 만들었다고 결론 내리지 않습니다.

원격 작업·이력 검사·private 값 조회·이력 정리는 하지 않았습니다.

## checked artifact paths / exact evidence gaps

이번에 읽은 경로는 모두 위 clone 기준입니다.

- `test/fixtures/diagram-mutation.ts`
- `.omo/evidence/diagrams-180/delivery-mutation-m20.json` 전체
- `.omo/evidence/diagrams-180/final-gates.md`
- `.omo/evidence/diagrams-180/delivery-handoff.md`
- `.omo/evidence/diagrams-180/local-handoff.md`

이전 source·17개 실제 캡처·전체 검사 및 원시 UI 증거에 대한 확인 범위와 한계는 원래 REJECT 보고서에 유지합니다. 이번에 통과한 UI·전체 테스트·변이·이력 검사를 반복하지 않았습니다. M20 판정은 수정 코드와 사례별 실제 실행 receipt를 대조한 결과입니다.

후속 문서와 이 보고서에 대한 부모의 최종 security scan은 별도 마무리 항목입니다. 이 reviewer가 실행했거나 통과했다고 쓰지 않습니다. 기존 82-input scanner 결과의 binary skipped 한계도 이전 보고서대로 유지합니다.

이 세션에 JS eval/toolkit status 도구가 없으므로 기존과 같은 fallback evidence 경로에 후속 보고서를 작성했습니다. 원래 보고서는 보존했습니다.
