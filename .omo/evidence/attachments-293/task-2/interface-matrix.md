# T2 접점과 증거

상태: **T2 로컬 구현·시험 확인. 독립 판정은 대기 중입니다.**

참조 승인 계획 SHA256은 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다. 실행 사본 SHA256은 `d8fb839a960d26ab4e9486cf13320ce2b0f44d19928f5071620dcfcd0e59bbc0`입니다. 현재 구현은 미커밋이며 정확한 파일 SHA256은 `done-claim.json`에 있습니다.

| 참조 계획 / 구현 | 제공자 → 소비자 | 경로·데이터·동작 | 호환·충돌·수정 소유자 | 검증 |
| --- | --- | --- | --- | --- |
| 293 승인 계획 / 현재 미커밋 T2 | 기존 Store → 첨부 Store | `src/store.ts:497,505,710,1314`: 같은 Database, bounded SQLite writer 대기, 기존 `acceptMainUser`의 중첩 트랜잭션 | 새 production 연결이나 별도 lifecycle 원장이 없습니다. T2 소유입니다. | `accepted-unit.log`: 두 writer 장벽, pending intent, 네 INSERT 경계 rollback |
| 같은 계획 / 현재 미커밋 T2 | T3 선택 → T2 | `src/attachments/store.ts:177,200`: operation digest, quota, 실제 sealed original 검사, SHA와 scope 불변 | `AttachmentGate.original`은 같은 연결의 동기 호출입니다. 테스트에서는 실제 fixture 파일을 읽고 hash를 계산합니다. T3 production descriptor adapter는 아직 연결하지 않았습니다. | Q07, 같은 이름·operation 재시도, byte/count quota, 원본 변경 거절 |
| 같은 계획 / 현재 미커밋 T2 | T4 준비 → T2 | `src/attachments/store.ts:212,235,243`: revision/job/preparation CAS, durable encoding, sealed-only 회복 | `preparationWork`는 내부 worker descriptor입니다. host 위치를 반환하지 않습니다. bound 이후 원본·준비 표현은 SQL trigger로 고정합니다. | 실제 close/reopen 인코딩 복원, 이전 worker 거절, SQL 변경 거절 |
| T1 고정 10파일 / baseline `81416c5b95443ec17cdfd0f981e6b9312c04757b` | T6 admission → T2 | `src/attachments/store.ts:324`: frozen attachmentAdmission과 별도 전체 message data를 함께 받음 | images/references/src/trust 및 추가 기존 필드를 보존합니다. origin과 문서 metadata만 서버가 작성합니다. T1 DTO를 고치지 않았습니다. | Q07, full-data equality, body/order/identity 충돌, 참조 union 및 전체 거절 |
| 292 계획 `d1f4fca9afe86c98703d4deb0826aecc22c9679651b5a3189f7de56f8ad2a73a` / 확정 `2d2afe7982f4a0330c55122601ca2008baeae889` | T2 evidence → 292 T4 composition | `src/attachments/store.ts:397,412`, `src/attachments/types.ts`: `SelectedAttachmentExport`와 `assertSelectedExportEligible(tx, receipt, gate): undefined` | 확인된 292 `AttachmentOrigin`과 구조가 일치합니다. composition root가 실제 gate를 closure로 연결하면 292의 2인자 callback에 맞습니다. DB identity와 열린 transaction을 확인합니다. 292 코드·성공 adapter를 가져오지 않았습니다. | 실제 export receipt 재검증, source revoke 후 거절, lifecycle epoch 거절. 실제 292 request 통합은 미검증입니다. |
| 293 C5 / 현재 미커밋 T2 | T9 lifecycle → T2 | `src/attachments/store.ts:426,446,468,477,489`: 정확한 grant 철회, uncertain delivery 보존, read lease, tombstone | physical Trash와 live dispatch publication은 T9/T6 소유입니다. T2는 bytes를 삭제하지 않습니다. 활성 grant/read/미확인 input이 있으면 tombstone을 거절합니다. | revoke/release 양쪽 순서, unknown input 보존, tombstone retry, Q11 실제 SIGKILL |
| 294 설계 전용 / 구현 없음 | 향후 실제 authority 원장 → T2 | `AttachmentCurrent.authority`, grant의 `recipient_authority_epoch` | optional typed port입니다. 별도 policy/lifecycle counter나 fake allow adapter가 없습니다. 294 결합 성공은 주장하지 않습니다. | 독립 제품 미연결; T2 standalone fixture만 실행 |

## 정확한 미해결 접점

1. **T1 타입 오류**: `test/unit/attachment-contract.test.ts:18`의 `expect(actual).toEqual(contracts.CONTRACTS)`가 TypeScript 7.0.2에서 TS2769입니다. 고정 파일 hash는 시작·종료 모두 baseline과 같습니다. 전체 `bun run typecheck`는 실패했고, T2 파일 및 transitive imports를 같은 compiler option으로 검사한 명령은 종료 0입니다. root/T1이 고정 계약 변경 절차를 소유합니다.
2. **조기 상태의 wire 표현**: T1 `test/fixtures/attachments/contracts/contracts.ts`의 `attachmentStatus`는 모든 상태에서 SHA, readMode, 양의 preparation revision을 요구합니다. 반면 snapshotting은 아직 SHA가 없고 sealed는 아직 readMode가 없습니다. T2의 `status`(`src/attachments/store.ts:276`)는 내부 projection이며 이때 null/0을 정확히 반환합니다. 가짜 hash·읽기 성공·준비 revision을 만들지 않았습니다. T6가 이 projection을 그대로 public wire로 내보내면 안 됩니다. root/T1/T6가 초기 상태 DTO를 확정해야 합니다. ready/bound admission과 accepted DTO는 이 모순에 의존하지 않습니다.
3. **실제 연결**: current/original/inspect는 필수 동기 port입니다. fixture의 원장은 실제 격리 SQLite이며 original은 실제 파일입니다. 이 fixture를 292 lifecycle, 294 policy, native seal/parser, 운영 보안 검사나 managed-call 구현으로 세지 않습니다. 실제 인증과 source-export bytes 서비스는 T6 및 292 T4가 연결합니다.

## 판정과 증거의 한계

- CONFIRMED: `accepted-unit.log` 30 pass / 0 fail 및 같은 명령의 T2 strict typecheck 종료 0.
- CONFIRMED: `accepted-mutation.log`, seed `3538743566`, 실제 소스 변이 10개 검출, 생존·timeout·제외 0개. 서로 다른 단위 사례 9/30개가 검출했습니다.
- CONFIRMED: `task-2-store.json`은 종료된 Q07 실제 SQLite의 첨부·grant·submission·event 관계입니다. source identity 열은 추출하지 않았습니다.
- CONFIRMED: `cleanup.json`의 소유 임시 root 258개는 원래 위치가 없고 Trash 목적지가 있습니다. writer 종료는 시험의 finally와 `child.exited`를 기다리는 경로로 확인했습니다.
- 기존 Store/pending 시험 파일은 먼저 읽었습니다. 그 harness는 `rmSync`를 사용하므로 이번 작업의 Trash 제약 아래 그대로 재실행하지 않았습니다. 기존 메시지·pending·close/reopen·마이그레이션 행동은 새 실제 Store 시험으로 검증했습니다. 기존 시험을 수정하거나 skip 표시하지 않았습니다.
- 운영 데이터·API·기본 보안 목록, 전체 test:all, Android, native PDF, HTTP/WS와 모델 의미 응답은 실행하지 않았습니다. 독립 reviewer의 확인 전에는 이 DoneClaim을 최종 인수로 취급하지 마십시오.
