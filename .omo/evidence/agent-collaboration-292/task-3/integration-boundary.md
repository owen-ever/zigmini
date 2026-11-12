# T3 현재 구현과 남은 접점

상태: command18에서 배정된 Store 계보·펜스와 artifacts 소비 연결을 구현했다.
독립 검토 승인, 실제 native 포트 수락, 협업 전체 또는 T3 전체 완료는 아니다.
이 문서의 과거 Store read-only/PROPOSED 배정 설명은 부모
`interfaces/snapshot-boundary-accepted.md:221-231`로 대체됐다.

## 실제 로컬 인터페이스

- `src/agent/file-core.ts`의 `AgentContentFiles(root)`는 trusted runtime root를 열어 보유한다.
  `read(segments)`는 descriptor-relative no-follow, regular/nlink=1, bounded read,
  전후 identity/size/mtime/ctime와 조상 연결을 검사한다.
  `publish({directory,name,bytes,immutable,exact?})`는 전체 쓰기·fsync·close 뒤
  descriptor-relative exclusive rename을 사용한다. 실패한 pending 파일은 승인 manifest가 아니다.
  `Symbol.dispose`는 root descriptor를 닫는다.
- 같은 코어를 기존 `AgentApi` 사용자 업로드와 `AgentArtifacts`가 실제 사용한다.
  이름 정제, 180-byte 제한, 번호 suffix와 occupied-symlink 거절을 보존한다.
- `AgentArtifacts.stage(transferId, provider)`는 Store claim 이후에만 provider를 호출한다.
  provider는 이미 고정된 서버 stage를 받으며 bytes/name/mediaType을 준다.
  이것은 transport-neutral 내부 byte port이지 별도 snapshot RPC 응답이 아니다.
  attachment provider fixture는 실제 293 exporter가 아니다.
- `prepareResult({requestId,expectedRevision,files},binding)`는 받은 bounded bytes를
  봉인·readback한 뒤 기존 Store의 결과 준비를 사용한다. mutable outputs host path를 읽지 않는다.
- `readGranted(input,binding)`는 Store의 시작·최종 release fence를 실제 사용하고 reader를 정산한다.
- `importSource(input,binding)`는 committed source_copy만 독립 source로 쓰고,
  실제 이름·path·digest를 `agent.collaboration.materialized` event에 기록한다.
  표시 origin은 dev/ino/birthtime identity로 같은 사본인지 대조한다.
  이는 rename/복원과 동명 새 upload를 구분하기 위한 표시 metadata이며 scope나 권한을 만들지 않는다.
  scoped_document는 knowledge에 쓰지 않는다. 일반 파일 목록은 이 event의 origin을 표시한다.
- `trash(artifactId)`는 보호된 Store tombstone을 먼저 얻고 bytes를 별도 artifact Trash로 옮긴다.
  물리 이동 실패는 성공이 아니며 같은 tombstone 재시도에서 원 digest를 유지한다.

## command18에서 제공한 Store hunk

기준 `e52ed56c4e35b0df9db20bc988f86622ea90bf18` 위 최소 Store hunk만 변경했다.
공통 타입, migration, 새 권한·생애 counter, T8 prepare 반환 shape는 변경하지 않았다.
정확한 구현 입력은 `command18-inputs.json`의 SHA256/blob이며 커밋은 없다.

1. `Store.deriveOutputLineage` (`src/store.ts:1428-1477`)는 writer transaction 안에서
   직접 payload.files, 동일 consumed activation binding의 reader와 실제 release claim,
   실제 consumed child reply의 committed manifest 및 child 입력 계보를 합친다.
   held는 원 reader operation과 저장된 releaseReceiptId를 실제 release seq에 join한다.
   fresh target binding은 원 execution 소유권을 바꾸지 않는다.
   같은 root의 읽지 않은 child, reader 시작, 이전 owner 턴의 release는 포함하지 않는다.
   grant revoke나 ACK 유실은 이미 claim한 계보를 지우지 않는다.
   child 파일이 없어도 입력 계보를 반복 탐색하며 고정 깊이 제한은 없다.
2. `prepareAgentResult` (`src/store.ts:1486-1497`)는 그 집합으로 모든 명시 파일의
   storageClass와 정렬·중복 제거된 inputArtifactIds를 고정한다.
   기존 검증된 binding에서 producedBy를 계속 작성한다.
3. `assertAgentStage` (`src/store.ts:1093-1097`)는 originRequestId가 있는
   논리 outputs만 같은 계보로 재검사한다. begin/claim/seal/admission이 이미 이 경계를
   호출한다. ordinary source와 앞서 commit한 독립 사본은 유지한다.
   artifacts의 직접 입력 전용 중복 검사는 제거하고 Store의 전체 계보 검사로 통합했다.
4. `assertAgentReadExecution` (`src/store.ts:1536`)에 result_preparing fence를 추가했다.
   raw release, held 생성·resume·dispatch·최종 release가 같은 검사를 소비한다.
   열린 held dependency는 prepare 자체를 막으므로 불가능한 DB 상태를 만들어
   late held release 성공/실패를 꾸미지 않았다. late scanner의 hold 생성도 막는다.
   실제 fresh held release 귀속과 parent 취소 fence는 직접 시험했다.

직접 증거는 `command18-red.log`, `command18-fresh-red.log`,
`command18-checks.log`이다. 실제 bytes 봉인·commit·readback·scoped source copy 금지와
provider promise barrier 중 scoped release가 먼저 일어난 stage 거절까지 확인했다.

## 실제 제공이 필요한 포트

| 제공자/소비자 | 고정 계약 및 현재 상태 | 미실행 수락 |
| --- | --- | --- |
| T4 → T3/T8 | 부모 snapshot 단일 계약은 채택됐다. T3 트리에 `host/omo-bridge/agent-collaboration.ts`와 실제 SnapshotResult 생산자는 없다. 해당 단일 타입 export와 authenticated ticket/RPC 및 claim/complete receipt를 제공해야 연결 가능하다. 기존 bytes 내부 함수는 native snapshot 수락 증거가 아니다. | 실제 SDK writer/snapshot 경합, snapshotKey의 durable claim/complete receipt 소비 |
| T9 → cold reader | lifecycle lease와 exact quiescence. caller-selected host reader를 만들지 않았다. | cold rename/attach/rotate/delete와 lease 경합 |
| T3 Store → T3/T5/T8 | 위 서버 계보와 stage/release fence 구현 및 직접 시험 완료. Store 단일 작성자는 T3이다. T8 prepare 반환 shape는 동일하다. | 실제 native 결과·회신 및 T8 durable result intent 통합은 별도 |
| 293 → T3/T5 | metadata/export 및 같은 Store transaction의 eligibility. fixture ledger와 byte provider만 시험했다. | 실제 원 grant 선택·회수와 export, J03 실제 채널 |
| 293 → scoped reader | bounded text/pages/OCR와 release callback. raw bytes만 현재 구현했다. | J04의 실제 PDF sentinel/coverage/held-resume |
| 294 → Store/T3 | access/outcome·authority provider. 기존 CollaborationGate를 그대로 소비한다. 성공 stub 또는 standalone fallback을 추가하지 않았다. | 실제 revoke-all/authority epoch·permission outcome |
| T8 → result execute | 채택본 마지막 절대로 durable body/status/manifest/binding/operation intent와 예약 resultId, 실제 settle 뒤 terminal commit을 T8이 연결해야 한다. T3가 응답 shape나 resultId 예약 지점을 바꾸지 않았다. | 실제 registered result 도구 종료·settle·terminal 영수증 |

각 행의 계획 기준:
292 원 승인 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`,
실행 `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`,
규범 부록 `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`,
S 승인 계약 `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
상대 계획은 293 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`,
294 `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`이며
실제 제공 구현 SHA는 미확정이다.
