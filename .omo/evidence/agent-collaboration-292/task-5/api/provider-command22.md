# Command22 제공자 목록 갱신

이 통지는 인터페이스 현황이며 현재 작업 순서나 통합 허가가 아니다.
부모가 실제 소스를 해당 commit과 대조했다는 Command22 영수증을 소비한다.
이 lane은 상대 제품·시험을 다시 실행하거나 import하지 않았다.

- 구현 tip: `18eaaecd97844607e78dd10550636e10c6f8bb6c`.
- 브랜치: `feat/attachments293-wave1-441e6fd3`, 아직 push되지 않음.
- 소스: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`.
- 별도 metadata root:
  `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/evidence/attachments-293/preparation/interface-matrix.md`.
  이 표를 읽었다. 2026-11-06 startup/Command7/Command13의 역사와
  2026-11-08 Command22의 현재 제공 범위를 혼동하지 않는다.

| 참조 계획·구현 | 실제 제공자 → 292 소비자 | 현재 실제 포트 | 남은 정확한 결합 경계 |
| --- | --- | --- | --- |
| P293 0e231d6f, 구현18eaaecd; P292 원 승인 d544fc8b | 293 export → T5/T3 stage | `service.ts:626 exportSelectedAttachment({source:{convId,recipient:{kind,id}},attachmentId,targetAgentId,operationKey})` → bytes/sha256/format/name/receipt | available-but-unintegrated. 현재 T5 트리에 없다. managed identity·exact transfer authority와 bytes 전 metadata preflight를 소비 adapter에서 정렬해야 한다 |
| 같은 계획·구현 | 293 receipt → 292 admission transaction | `types.ts:81 SelectedAttachmentExport`에 source grant/revision/epochs/message/digest/name | standalone 반환 타입은 제공됐다. `describeSelectedAttachmentForTransfer`의 정확한 공개 method는9개 파일에서 부모가 찾지 못했다. 선행 metadata-only authority 결합은 미해결 |
| 같은 계획·구현 | 293 eligibility → 292 Store gate | `service.ts:635` → `store.ts:521 assertSelectedExportEligible` | 같은 Database 객체와 `tx.inTransaction`이 필수다. 별도 DB 연결/복제 Store로 대신하지 않는다 |
| 같은 계획·구현 | 293 reader → 292 request-granted document read | `service.ts:467 readAuthorizedDocument` | 현재 owner_attachment 전용이다. `resourceRef.kind=collaboration_artifact`는469행에서501을 던진다. 292 grant/start/release/hold adapter와 공동 PDF 수락은 없다 |

standalone T6 서비스가 독립 검증됐다는 보고는 292와의 공동 수락이 아니다.
원81416c5b부터 tip까지574개 경로(증거422개), backend/Store/Hub,
native/document assets, Android/web/housekeeping이 포함된다. tip commit 하나도
provider3개 파일만의 commit이 아니라 web cleanup label 변경이다.
따라서 전체 tip/조상 merge, cherry-pick, copy, 절대 sibling-path import는 하지 않는다.
부모가 나중에 범위가 제한된 제공자 통합과 검증을 배정한다.

이전 “현재 292 소비 트리에 제공되지 않음” 이력은 보존한다.
현재 분류는 **일부 standalone 제공 코드 존재 / 292 미통합 / 필수 공동 포트 미완료**다.
T5의 attachment metadata 및 document representation503을 결합 성공으로 바꾸지 않았다.
294 authority/outcome, T7 owner principal, T6 typed dispatch와 T8 result intent는
여전히 각 제공자 소유이며 이 통지로 제공됐다고 보지 않는다.
