# T6 접점표와 남은 제공 포트

CONFIRMED 기준:

- P: 원 승인 계획 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- A: 활성 계획 `c043f1d0a6d93b5f046e3a160acc3b4989132a05dfc7450c40dc7a3db1fc6d92`.
- B: 기준 구현 `136036896203db74f661c2dd6adb8894b61dceb8`.
- M: 최종 미커밋 소스 manifest `c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0`.
- 구현 참조 B+M은 새 커밋 SHA가 아니다. 293 tip18eaaecd는 가져오지 않았다.
- 각 행의 P/A/B/M은 위 정확한 hash와 SHA를 참조한다.

| 기준 | 제공자 -> 소비자 | 경로/API/이벤트/데이터 | 호환과 해결한 충돌 | 수정 소유자 | 검증 |
| --- | --- | --- | --- | --- | --- |
| P/A/B+M | Hub -> Store | src/hub.ts:586, src/store.ts:960/990, main.input, activation/input/client entry | 기존 owner/work source를 유지한다. peer-only user fallback을 제거했다. FIFO/owner revision/previous binding CAS를 사용한다. | T6 | direct-frozen.raw.log 23/0, native-results.json |
| P/A/B+M | Hub -> native extension -> T5 인증 | collaboration-session.ts bind/authenticate, requestId/rootId/activationId, real clientInputId | transport와 action 귀속을 별개로 보존한다. 기존 null context 고정 검사를 trusted current context로 맞췄다. | T6 | actual registered native owner/FIFO/ACK/generation receipts, api-frozen.raw.log 32/0 |
| P/A/B+M | 실제294 -> 292 dispatcher | Hub.acceptCollaborationPermission, CollaborationAuthority.provider, CollaborationGate.access/permissionOutcome | consumer와 exact tuple CAS는 구현했다. actual294 owner outcome/authority provider는 미제공이다. required mode 부재는503이며 standalone fallback은 없다. | 292 consumer T6 / provider294 | 직접 SQLite outcome guards; 실제294 공동 J06/J07는 OPEN |
| P/A/B+M | T7 owner/read 원장 -> Hub/Store -> 등록 reader | nextArtifactReadInput/admitArtifactRead/dispatchArtifactRead, artifactReadAdmission(ArtifactSecurityHold):CollaborationGate, readArguments 및 read-only binding | 단일 새 binding과 common journal을 같은 transaction으로 연결했다. capability 없는 항목은 실행하지 않는다. 실제 문서 서비스 등록과 owner ingress는 미제공이다. | T6 admission / T3·T5·293 reader / T7 owner | 직접 Store guards와 source mutation; 실제 PDF J04/J05는 OPEN |
| P/A/B+M | HTTP와 dispatcher -> shared policy | src/agent/collaboration-admission.ts | 원 requester의 directed policy와 recipient 실행 binding을 구별한다. T5 mutation anchor 한 개만 실제 이동 위치로 정렬했다. | T6 / 부모 통합 | API32/0, 새 admission mutation8 kills |
| P/A/B+M | T6 settle -> T8 | agent.collaboration.settled, inputSeq/consumedEntry/quiesced | exact input의 실제 정산만 기록한다. result completion/outbox를 만들지 않는다. | T6 정산 접점 / T8 결과 | native receipts의 quiesced=true; 전체 결과 수락 OPEN |

## 정확한 외부 포트

1. **294**: `CollaborationAuthority {mode:"authority",provider}`의 실제 provider.
   `access(tx,agentId)`는 현재 lifecycle/accessState/authorityEpoch/policyRevision을
   제공해야 한다. `permissionOutcome(tx,decisionId)`는 실제 저장된 owner
   decision/revision/outcome/logicalOperation/continuation/request/activation/
   originInputSeq/lifecycle/authority/policy를 제공해야 한다. 신규 권한 원장은 없다.
2. **문서/owner adapter**: `AgentCollaboration` 생성자의
   `artifactReadAdmission(hold: ArtifactSecurityHold): CollaborationGate`.
   실제 등록 reader와 owner/read 권한을 확인하는 adapter만 주입해야 한다.
   현재 생성 경로에는 없다. 기본 거절은 `document_representations_unavailable`.
   기존 files.read의 view 경로도 `document_representations` 503이다.
   이 gate를 임의 성공 callback으로 제공하는 것은 공동 수락이 아니다.
3. **293**: metadata-only export, selected export, 동일 Store eligibility,
   bounded representation 및 최종-release fence/reader lease. 이 작업은 그
   구현이나 설치를 가져오지 않았다.
4. **T7**: 실제 owner 인증, purpose별 answer/review/resume ingress와 의존 질문
   링크의 실제 생산. 기존 ordinary permission/question 경로를 대체하지 않았다.
5. **T8**: explicit result/manifest/terminal/outbox와 requester continuation의
   전체 정산. T6의 consumed/quiesced는 결과 완료의 증거가 아니다.

부모 검증 노드는 기존 pending-main-users/work-routing 회귀와 독립 검토를
진행한다. API 회귀는 같은 제품 입력의32/0 증거를 재사용할 수 있다.
CHANGELOG/patch notes와 Git/security gate도 부모 소유다.
소유 TCP listener는 남지 않았다. 마지막 native 실행의 폐쇄 port는
60805,60806,60807이며 cleanup.json에 실제 process receipt를 보존했다.
