# T5 API 접점표

전체 T5 수락은 OPEN이다. 현재 독립 API/transport 구현은 최종 고정했다.
정확한 파일 해시는 `source-final.json`에 있다.
`inputs-before-final-check.json`은 B1 이전 checkpoint로 보존한다.

공통 기준:
- P: 원 승인 계획 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- S: 승인 제안 `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- B: 결합 구현 `04a712d2981edb75434cdec0369a099ced67f24b`.
- T5 파일은 B 위 미커밋이며 각 행의 구현 기준은 source-final.json의 실제 SHA256이다.

| 참조·구현 | 제공자 → 소비자 | 경로/데이터 | 호환·충돌과 수정 소유자 | 검증 |
| --- | --- | --- | --- | --- |
| P/S/B, managed-call 두 파일 해시 | T4 공통 helper → T5 | verifyManagedCall/buildManagedCallProof; exact bytes/method/route/nonce | 원 모듈 무수정. 동기 resolver와 같은 session owner가 nonce를 claim | wire nonce/replay/body/proof guards. 실제 native ingress 수락은 별도 미완료 |
| P/S/B, Store/types 해시 | T2 Store → T5 | acceptAgentRequest/cancelAgentRequest/listAgentRequests, server binding | submission key는 durableSessionId/toolCallId/request 유지. logical mapping과 stable operationId는 기존 내부 event. queued는 consumed 아님 | 집중32 PASS. 실제 main task/agent question→HTTP→Store queued; native-final.json |
| P/S/B, file-core/artifacts 해시 | T3 → T5 | stage, seal, readGranted, request grant/release | 원 코어 무수정. HTTP는 bytes만 전달; gateway host path reader 없음 | 실제 native upload202/download200의11 bytes/SHA 일치. 같은 read retry는409·release1 |
| P/S/B, bridge 변경 해시 | T4 SDK queue/reader → T5 path transport | installStage, native read policy, exact multipart body, raw GET | 같은 SDK queue/actual operations 소비. private physical path는 해당 logical path의 policy로 검사하고 실제 descriptor와 lock은 별도 fence | B2 실제 SDK/policy/multipart RED→GREEN. 기존 control64 PASS. T6 실행 수락으로 확대하지 않음 |
| P/S/B, Hub/session 변경 해시 | 실제 Hub/native → T5 인증 | native session list/state/extension identity/transcript, secret custody | B1 해결: canonical clientInputId와 exact user entry/tool ancestor를 증명한다. native counter mapping은 필요하지 않음. 설치 엔진 무변경 | 실제 binding_missing RED→GREEN. queued/교차 입력/abort/late bind 및 source mutation; input-receipt-design.md, native-final.json |
| P/S/B, Hub 변경 해시 | T5 Store 접수 → Hub → T6 | committed message.collaboration의 queued 알림 | 실제 broadcast만 수행. 별도 session/open/consumed/terminal을 만들지 않음. typed dispatcher는 T6 | 실제 main→A/A→B queued, 대상의 자동 session open0. T6 dispatch0 유지 |
| P/S/B, AgentApi 변경 해시 | trusted agent route → owner download | artifactId/requestId 및 participant/grant 검사 | B3 OPEN: 기존 route는 listener boolean뿐이며 실제 owner principal이 없다. 이를 owner 권한으로 위조하지 않음. 기존 path= 유지 | owner allowed/revoked/held 수락 없음. 필요한 owner/Decision 입력은 input-receipt-design.md |
| P/S/B, result route | T4 snapshot/T3 prepare → T8 | prepare/snapshot/예약 resultId/settle | T8 durable intent 부재로 result 성공을 합성하지 않음. tool이 자기 settle을 기다리지 않음 | 현재 result 성공 수락 없음 |
| P/S/B, P293 0e231d6f, 제공18eaaecd97844607e78dd10550636e10c6f8bb6c | 293 → T5 첨부/표현 | exportSelectedAttachment/SelectedAttachmentExport/assertSelectedExportEligible/readAuthorizedDocument | Command22: 일부 standalone 코드가 있지만 미통합. metadata preflight 미정렬, eligibility는 same Database 필수, collaboration_artifact reader501 | provider-command22.md. 공동 PDF/authority 수락 없음. 상대 트리 import/수정 없음 |
| P/S/B | 294 → T5 결합 권한 | AgentAccessView/authority/outcome | 현재 standalone292만 존재. epoch0, 가짜 grant, 결합-mode fallback 없음 | joint294 수락 없음 |
| P/S/B | T7 owner ingress → T5/T8/T10 | OwnerPrincipal, purpose 답/review/resume/revoke | 모델/native/CLI owner-answer 우회 없음. 이 lane에서 미구현 owner 권한을 만들지 않음 | 해당 공동 수락은 OPEN |

목록 lane의 `src/agent/list.ts`와 agent-list-tool 시험은 이 표의 작성·검증 소유권 밖이다.
부모가 최종 source freeze 이후 강화 endpoint와 typecheck를 결합 단계에서 확인한다.
