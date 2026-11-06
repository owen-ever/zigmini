# command18 접점표

CONFIRMED 기준:

- P 실행 계획: `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`.
- N 규범 계약: `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`.
- S 승인 원문: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- K 단일 snapshot 채택본: `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18`.
- BASE 구현 commit: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`.
- STORE 최종 파일 SHA256: `49b3b9084b7bbd3385fa93f0cd5c37a2d7f08f25456ed2c6e04a148224403b8d`.
- ARTIFACTS 최종 파일 SHA256: `40c3dcd26594d93559bad992ffb3a921f48be6031b1b719ab7c07d3b4d75356f`.
- 변경은 미커밋이다. 각 행의 STORE/ARTIFACTS는 위 exact working-file SHA이며 commit SHA가 아니다.
- 293 상대 계획: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- 294 상대 계획: `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`.

| 계획·구현 기준 | 제공자 → 소비자 | 경로/API/이벤트/데이터 | 호환·충돌 및 수정 소유자 | 검증·정확한 남은 선행조건 |
| --- | --- | --- | --- | --- |
| P/N/S/K, BASE+STORE | Store → artifacts/T8 | `src/store.ts:1428-1502`, prepareAgentResult, payload.files + reader/release + consumed reply | T3 단독 hunk 완료. 새 DTO/migration/권한 없음. prepare 반환 shape 호환 | raw/revoked/held original·fresh/text-only child/manifest child 직접 시험 PASS. 새 SDK 검증으로 확대하지 않음 |
| P/N/S/K, BASE+STORE+ARTIFACTS | Store → artifacts/T5 | `assertAgentStage:1093-1097`, agent_path logical outputs | T3. begin/claim/seal/admission 공통 검사. 서비스의 직접 입력 전용 중복 검사 제거 | 단계별 거절4, ordinary source 허용, 선행 독립 사본 유지, 실제 provider barrier PASS |
| P/N/S/K, BASE+STORE | Store → raw/held reader | `assertAgentReadExecution:1536`, release receipt, result_preparing | T3. 기존 resolver와 current binding/lifecycle/CAS 유지 | raw freeze payload0, late hold 생성0, 열린 hold의 prepare 차단, 기존 held parent cancel fence PASS. 이미 열린 hold와 성공 prepare 동시 상태는 공개 Store 전이로 만들 수 없어 강제 주입하지 않음 |
| P/N/S/K, BASE+ARTIFACTS | T3 bytes core → T4/T8 | AgentContentFiles.read/publish, AgentArtifacts.prepareResult | T3 독립 파일 코어 보존. 단일 snapshot 계약 수락. 별도 response schema 없음 | 실제 bytes 봉인·commit·requester readback·scoped materialization 금지 PASS. native SnapshotResult 소비 완료 아님 |
| P/N/S/K, BASE; T4 구현 SHA 미제공 | T4 → T3/T8 | `host/omo-bridge/agent-collaboration.ts`의 단일 SnapshotResult, `zgw.agent_snapshot` | T4 소유. 현재 T3 트리에 파일/실제 생산자가 없음. 이 작업은 B1 파일을 수정하거나 기다리지 않음 | 해당 타입 export, authenticated ticket/current session RPC, immutable snapshotKey claim/complete receipt, 같은 SDK queue 실제 producer가 필요. writer/snapshot 및 transport unknown 수락은 미실행 |
| P/N/S/K, BASE; T9 구현 SHA 미제공 | T9 → cold snapshot | 기존 Hub admission/lifecycle lease 및 exact quiescence | T9 소유. 새 lease API/counter를 T3가 만들지 않음 | activation/attach/rotate/delete와 배타적인 실제 lease 및 복사 전후 epoch 검증 포트 필요. PID 부재/시간 경과로 대신하지 않음 |
| P/N/S/K, BASE+STORE+ARTIFACTS; 293 계획 위 참조 | 293 → stage/read | StageBytes, `gate.assertSelectedExportEligible(tx,origin)`, `readAuthorizedDocument` | exporter/parser는293, grant/hold/release는292. fixture provider는 실제 제공자가 아님 | selected Send-bound grant metadata/export와 동일 tx의 동기 eligibility; text/pages/OCR bounded reader·release callback·PDF sentinel/coverage 필요 |
| P/N/S/K, BASE+STORE; 294 계획 위 참조 | 294 → Store/T3 | `gate.access(tx,agentId)`, `assertTransferAuthority(tx,stage)`, permissionOutcome | 294 authority/access 소유. 새 권한/가짜 epoch/standalone fallback 없음 | 실제 accessState/authorityEpoch/policyRevision·exact authority/outcome 및 revoke-all provider 필요. fixture gate PASS는 공동 수락 아님 |
| P/N/S/K, BASE+STORE | T8 → result execute/Store | prepare→durable intent/reserved resultId→native settle→terminal commit | T8 별도 소유. T3는 prepare 반환/commit resultId 생성 위치를 바꾸지 않음 | body/status/manifest/binding/operation durable intent, 예약된 동일 resultId, 실제 agent_settled·ownedInFlight0 연결 필요 |

선택한 결정: 파일명별 taint 저장소 대신 기존 Store의 정확한 실행·release·reply 기록을
같은 writer transaction에서 합친다. Set으로 중복을 제거하고 child를 반복 탐색한다.
파일명 변경과 text-only reply가 계보를 지우지 못하며, 같은 root의 미소비 결과는 확대하지 않는다.

해결한 충돌: 과거 local Store read-only 문구는 K의 최종 T3 배정으로 대체했다.
T8 결과 응답·정산 문제는 소유권대로 남겼다. 상대 코드 변경·새 public schema·가짜 SDK 성공은 없다.
본 표는 원 P의 100% 전체 수락 게이트를 면제하지 않는다.
