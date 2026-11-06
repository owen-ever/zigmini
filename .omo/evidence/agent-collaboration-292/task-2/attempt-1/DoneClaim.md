# T2 DoneClaim - BLOCKED before product edits

## 판정

**DoneClaim: blocked. T2 구현 완료가 아닙니다.**

CONFIRMED: command_seq6의 T2 선행 확인을 마쳤으나, 필수 저장 계약이 허용 경로 밖의 공유 타입 변경을 요구합니다. 사용자 지시의 "required shared type/migration scope exceeds your explicit paths" 중단 조건을 적용했습니다. 제품과 시험은 수정하지 않았습니다. 독립적으로 끝낸 것은 승인 입력 확인, T1 커밋 대조, 기존 Store/공유 소비 경계 조사입니다.

작업 폴더는 `~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc`, 브랜치는 `feat/collaboration292-wave1-5b22e7fc`입니다. 실제 프로세스 환경은 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`입니다. API fallback, 모델 probe, 재위임은 없었습니다.

## 정확한 차단 지점

### B1. 필수 decision route의 공유 DTO

CONFIRMED:

- 규범 보충서 N3와 불변 승인 계약 `interfaces/proposal-command3.approved.md:158`은 저장된 decision의 `answerRoute:"collaboration_stage"`를 요구합니다. 같은 문서 `:152`는 decision 답/submission/revision의 소유자를 기존 decisions/decision.operation으로 고정합니다.
- 현재 `src/store.ts:266`의 `DecisionRoute`는 `live_response | follow_up_command`뿐입니다. `src/store.ts:675`의 기존 decisions DDL CHECK도 이 두 값만 받습니다. 이 둘은 T2 허용 경로 안에 있습니다.
- 그러나 `src/protocol.ts:119`의 `DecisionInfo.answerRoute`도 두 값만 허용합니다. 이 파일은 wave1-t2.md의 편집 경로에 없습니다.
- `src/decisions.ts:167-194`의 `info(decision): DecisionInfo`는 `...decision`을 반환합니다. Store route만 확장하면 이 기존 반환 계약에 새 literal을 대입할 수 없습니다.

필요한 최소 외부 hunk는 `src/protocol.ts:119`의 `DecisionInfo.answerRoute`에 `collaboration_stage`를 추가하는 것입니다. Store migration은 기존 CHECK를 원자적으로 확장하고 기존 decisions/events를 보존해야 합니다. HTTP owner 답이나 dispatcher 구현을 이 요청에 포함하려는 것이 아닙니다.

이 판정은 읽은 타입/DDL/반환 경로의 직접 대조입니다. 아직 존재하지 않는 수정본에 대한 compiler 실행 실패를 꾸며 기록하지 않습니다. `null`, `follow_up_command`, 별도 payload-only route로 대체하면 승인된 계약을 바꿉니다. 타입 assertion이나 별도 decision 원장으로 우회하지 않았습니다.

### B2. artifact hold의 공유 record/receipt 경계

CONFIRMED:

- 규범 보충서 N2/N5와 불변 승인 계약 `:269-299`는 기존 hold record의 artifact variant 및 별도 review/continuation 상태를 요구합니다. `:299`는 기존 Store hold metadata/receipt union 확장을 명시합니다.
- `src/security-allow.ts:4-16`은 `source:"message"|"answer"`와 기존 `HeldStatus`만 허용합니다. `:38-46`의 `SecurityReceipt` 및 `SecurityHoldRecord`도 message/answer 전용입니다. 이 파일은 T2 허용 경로 밖입니다.
- `src/store.ts:780-867`은 그 공유 타입으로 기존 `security_holds`를 읽고 씁니다. `writeSecurityHold`는 기존 status를 decisions status에 매핑합니다.
- `src/security-check.ts:196-205`의 기존 재시작 복구는 `securityHolds()`에서 읽은 pending/processing row를 message payload 유실/dispatch 불확실로 처리합니다. artifact review를 이 상태로 위장하면 안 됩니다.

부모가 배정할 공유 경계는 `src/security-allow.ts:4-46`의 artifact record/receipt variant와 그 기존 소비부의 source 구분입니다. Store의 legacy selector를 명시적으로 분리하는 방식은 검토할 수 있으나, 현재 승인문이 요구한 공유 union 확장을 임의로 payload 우회로 바꾸지 않았습니다. `src/security-check.ts`의 HTTP/reader 기능 전체를 T2로 가져오지 않습니다.

## T1 선행 조건

CONFIRMED: `task-1/finalization.json`의 실제 커밋은 `2ee7792c3480abfc0bbfb033ee36734f94f212f1`이며 현재 HEAD와 같습니다. 부모 커밋은 검증 당시 기반 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`입니다. 실제 commit object 및 25개 변경 경로를 읽었고 영수증의 경로 집합과 일치했습니다.

CONFIRMED: `task-1/verification.md:3`은 `AdversarialVerify: confirmed`입니다. 그 문서의 일곱 신규 source blob은 실제 T1 commit tree 및 finalization receipt와 모두 일치하며 해당 worktree 파일의 HEAD diff도 없습니다. 정확한 값은 `state.json`에 있습니다.

CONFIRMED(영수증 재사용): T1 finalization의 기본 `./bin/zigmini scan "$PWD"` 기록은 exit 0, source baseline, revision 4, freshness verified, findings 0입니다. T2에서 보안검사를 다시 돌리거나 운영 API를 호출하지 않았습니다. 이 기록을 새 T2 구현의 보안검사 성공으로 확대하지 않습니다.

## 참조 계약과 접점표

아래 모든 행의 버전 묶음:

- 원 계획: `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- 검토 계획 영수증: `9d216b918c7c8661c2bf180ebbb9b746207c7f951a65731a036fc97faab799e7`.
- 이번 실제 주 계획 파일: `92b4e20e61774ab096f130f5e238c16b554734e9525a972850345afc9c6d6865`. 검토 영수증과 다릅니다. 차이 원인을 checkbox 갱신이라고 단정하지 않았습니다.
- 규범 보충서: `8fb5028b68d0fc4a03b38d4171caf89daae3c307bf3bfcf1c2afa02a53277a5c`.
- 불변 승인 계약: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`. 실제 해시 일치입니다.
- 상대 293 참조 계획: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- 상대 294 참조 계획: `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`.
- 구현 기준: T1 commit `2ee7792c3480abfc0bbfb033ee36734f94f212f1`. 변경 blob은 없습니다.

| 제공자 -> 소비자 | 경로/데이터 및 기준 blob | 호환/수정 소유자 | 실제 확인 및 미실행 수락 |
| --- | --- | --- | --- |
| 292 Store -> 기존 DecisionInfo 소비부 | `src/store.ts` `259a3b8eefb6e088a96d5770b732965952486ae0`; `src/protocol.ts` `53cb80661e623b69fc4b8ad0e4fdf001145404b6`; `answerRoute` | 현재 타입에 필수 literal 없음. Store는 T2, protocol 외부 hunk는 부모 배정 필요 | B1 소스 대조. J03-b/c의 Store CAS 미실행 |
| 기존 security hold -> 292 artifact review/continuation | `src/security-allow.ts` `8f02f7e4355f4af413d696532e01ac03933f615a`; `src/security-check.ts` `453be708158a7fd3f9c6e765dc435c667554977b` | 기존 타입은 message/answer 전용. 공유 타입과 소비부 변경 소유권 필요 | B2 소스 대조. J04/J05 Store 증거 미실행 |
| 293 eligibility, 294 access/outcome -> 292 transaction | N2/N6의 동기 소비 포트와 실제 epoch | 이번 구현/결합 없음. 상대 전체 완료를 선행조건으로 요구하지 않음 | 계약 읽기만. 실제 exporter/authority/reader 성공 주장 없음 |

## 검증, 미실행 범위, 정리

실제 명령과 종료 기록은 `commands.log`입니다. Git 읽기 명령은 exit 0입니다. 첫 pager 출력은 commit 검증 증거로 쓰지 않았고 `git --no-pager show`의 실제 결과로 대체했습니다. LSP는 설치된 TypeScript에 tsserver.js가 없어 초기화 실패했습니다. JSON 증거 작성 뒤 자동 진단도 Biome 실행 파일 부재로 사용할 수 없었습니다. 패키지나 설정을 바꾸지 않았습니다.

T2 unit/typecheck/mutation, concurrent SQLite writer, DB reopen/rollback, CAS, grant/stage/hold continuation 시험은 모두 **미실행**입니다. `state.json`의 DB 관찰은 null이며 행 수 0이나 PASS로 위장하지 않습니다. 감시 비율과 mutation survivor도 null입니다. 기존 T1 시험을 반복하거나 그 결과를 T2 증거로 대체하지 않았습니다.

| 적대적 항목 | 판정 |
| --- | --- |
| stale_state | T1 commit/blob/HEAD 대조 완료. 주 계획 실제 해시 차이는 별도로 명시 |
| dirty_worktree | 시작 시 미추적 T1 finalization receipt와 node_modules만 관찰. 둘 다 보존. 제품/시험 HEAD diff 없음 |
| misleading_success_output | T2 완료/시험 PASS/DB 결과를 주장하지 않음. 타입 충돌은 소스 판정이며 실행 오류가 아님 |
| schema/input malformed, cancellation/late delivery | 구현 전 중단으로 미실행 |
| fixture timeout/cleanup | fixture와 임시 DB를 시작하지 않음. 세부 영수증은 cleanup.json |
| browser/prompt injection/native/provider | Store lane 밖이며 실행하지 않음 |

작성 파일은 이 문서, `state.json`, `commands.log`, `mutation.json`, `cleanup.json`뿐입니다. 제품 타입/Store/시험 변경, commit/push/merge, dev/main, 버전/릴리스, sibling worktree 수정은 없습니다. CHANGELOG와 패치 노트는 지정된 문서자의 소유로 그대로 두었습니다.

재개에 필요한 것은 위 공유 hunk의 편집 소유권/통합 순서 배정입니다. 범위를 넓히는 대신 정확한 외부 계약 차단을 반환합니다. 기존 T1 산출물과 모든 독립 확인 결과를 보존했습니다.
