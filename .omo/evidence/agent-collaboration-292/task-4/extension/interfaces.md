# T4 확장 소비 접점

## COMMAND21 최종 production 연결 (현재 판정)

아래의 부분 인계·NOT_READY 기록은 역사다. 현재 기준은
`ed56c7e86f5fd23caf3a66d9e2d7b9821052652a`,
tree `9e706638342e63aa0c5bf970277cf463651b3fa2`이다.
최종 구현/시험 19개 해시는 `source-final-r2.json`이다.
계획 P/N/S 및 293/294 참조 해시는 아래 원 표를 보존한다.

| 제공자 -> 소비자 | 현재 구현 서명/데이터 | 호환, 소유자, 검증 |
| --- | --- | --- |
| T3 mutable -> T4 actual SDK callbacks | readWithIdentity(parts)의 bytes/identity 전체, write({segments,bytes,expectedIdentity,beforeMutation}) | core080c7063 그대로 소비. ancestry를 포함한 identity를 분해/복제하지 않고 전달. 파일교체 guard와 실제 native BOM/CRLF/multi/legacy edit 통과 |
| SDK -> T4 file definitions | createReadToolDefinition/createWriteToolDefinition/createEditToolDefinition, createReadOnlyTools, withFileMutationQueue | 같은 SDK 인스턴스. 등록 definition의 schema/prepare/render/result는 보존. user read의 selectedReadFolder도 공개 composed factory로 유지. private queue import/이중 lock 없음 |
| agent-control/task-control -> T4 snapshot service | CollaborationSnapshots.install(api,{sdk,cwd,policy?}) | production session_start가 실제 handler와 세 파일 도구를 설치. fixture가 대신 설치하지 않음. agent private outputs와 main readonly 수락 완료 |
| T4 -> T5/T6/T8 | 기존 bind/current/revoke RPC, runtimeInfo().ownedInFlight, identity().ownedInFlight | capability 폐기 뒤 identity=null이어도 runtime 진단으로 실제 helper 수를 조회. counter는 권한/epoch가 아님. 실제 취소 pending-read drain 통과 |
| registered result -> snapshot | 기존 단일 SnapshotCall/Result, operationKey/bindingDigest/CAS ticket | 실제 registered write/edit가 만든16 bytes를 봉인. requestRevision91/ownerInputRevision7, immutable retry, 부분 파일 실패, frozen queued mutation0 통과 |
| read-only binding -> 기존 일반 도구 | assertGeneralTool():void | readonly/retired/frozen lifetime만 검사. work/history/precomment/list 실제 execute와 native hook 양쪽에 적용. main work/history 내부 HTTP0, 새 capability policy 없음 |

해결한 충돌: exclusive publish를 overwrite로 쓰던 대안은 채택하지 않았고,
승인된 mutable core를 실제 연결했다. 사용자 branch는 native 기본 operations를 유지한다.
협업 mkdir callback은 경로/fence만 확인하고 실제 디렉터리 생성은 core.write의
동일 beforeMutation 안에서 수행한다. 지식 lock과 현재 binding을 실제 mutation 직전에 다시 본다.

현재 증거: `native-final-r2.json`, `mutation-final-r2.json`, `operations-final.log`.
이전 거절 판정의 두 누락(미제공 mutable core, production writer/snapshot 미설치)은
현재 구현·native 수락으로 닫았다. 독립 검토 승인은 부모가 기존 검토자에게 받는다.

후속 소유 접점은 여전히 T5/T6 live Hub provisioning, nonce custody, 최종 HTTP/domain
authorization과 path-stage multipart transport, T8 durable result intent/settle이다.
`files.stage(path)` transport는 현재 실패로 닫혀 있으며 성공을 합성하지 않는다.
stable id/convId list hunk도 T5 소유다. 이들은 이번 native file component의 성공을
운영 권한이나 전체 협업 출하로 확대하는 근거가 아니다.

## COMMAND21 현재 상태 (2026-11-08, 아래 과거 기록보다 우선)

구현 기준 `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`,
tree `e8b2859fbdeeab0cd8f6e48d22e00e9ebbf04ca2`.
최종 소비자 파일 해시는 `frozen-source.json`이다. P/N/S 및 상대 293/294 계획 해시는
아래 원 표와 같다. 공통 proof 두 파일과 T3 file-core 해시는 제공 영수증과 동일하다.

| 제공자 -> 소비자 | 현재 데이터/경계 | 판정, 소유자, 증거 |
| --- | --- | --- |
| T3 read/publish -> T4 snapshot | 단일 SnapshotResult, private work path, immutable claim/complete | 실제 소비. agent-collaboration-files.ts:62-149. recovery-native.json의 실제 registered result와 SDK queue barrier, recovery-mutation.json |
| T3 mutable descriptor operation -> T4 SDK write/edit | 동일 이름 overwrite/create, read identity CAS, 조상/leaf no-follow, syscall 전 fence | NOT_READY. core-required.md의 정확한 최소 포트가 없다. T3/부모 단일 작성자 배정 필요 |
| T4 controller -> T4 file adapter | zgw.agent_snapshot RPC, installSnapshots, track/assertWritable, drain | 서비스와 RPC 등록은 구현. production agent-control의 실제 file definitions 설치는 아직 미연결. fixture 설치를 운영 설치로 주장하지 않음 |
| T4 -> T5/T6 | trusted bind/current identity/revoke | 기존 접점 유지. 취소 뒤 retired peer를 owner input 이전까지 보존. 운영 provisioning/authorization은 T5/T6 |
| T4 -> T8 | frozen result operation과 immutable snapshot receipt | actual result execute에서 CAS ticket91과 owner revision7 분리 확인. durable prepared resultId/terminal settlement는 T8 |
| 기존 목록 -> T5 | stable id/convId | 이전에 보고한 src/agent/list.ts 최소 hunk는 여전히 이 작성자 범위 밖 |

공유 충돌 해결: read/publish로 native overwrite를 흉내 내지 않았다. T3/Store와
S8.3은 수정하지 않고 실제 제공 연산만 소비했다. 새로운 snapshot DTO는 만들지 않았다.
native fixture는 실제 SDK context/execute/settle과 real T3 bytes를 사용한다.
다만 output 생산은 core.publish fixture이고 registered writer가 아니므로 Q14/Q16의
전체 파일 수락과 fullT4는 NOT_READY다. 필요한 의존성은 mutable core 한 접점이며
293 전체나 T3 전체의 완료를 선행조건으로 추가하지 않는다.

아래는 복구 전 원 접점 기록이다. 과거 provider 대기는 현재 대기가 아니다.

상태: 독립 등록/identity 실제 native 증거 있음. 파일 연결과 최종 통합은 미완료.
기준 구현 `bc45299dddf0831916e558162f8c17d19d9d03f3` 위 미커밋 변경이다.
참조 P `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`,
N `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`,
S `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
상대 293 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`,
294 `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`.
이 문서의 API는 운영 provision이나 자원 권한을 만들지 않는다.

## 구현된 신뢰 경계

`host/omo-bridge/agent-collaboration.ts`의
`registerAgentCollaboration(api, send?)`는 interactive main/agent만 등록한다.
같은 API 객체의 재호출은 같은 controller를 반환한다.
agent-control/task-control은 같은 등록 함수를 사용한다.
public sessionContext는 노출 범위만 정한다. trusted bind 없이는 호출을 거절한다.

T5/T6가 사용할 gateway-controlled extension RPC:

- `zgw.agent_collaboration_runtime`: 실제 적용 definition SHA/fingerprint 및 runtime 정보.
- `zgw.agent_collaboration_bind`: private secret, 기존 ManagedCallIdentity,
  기존 CollaborationBinding, execution request/root, read-only일 때 exact read를 설치한다.
  native manager/session id/path와 실제 적용 definition SHA를 대조한다.
  공개 모델 도구, metadata, text로 이 값을 만들지 않는다.
- `zgw.agent_collaboration_identity`: 현재 설치된 identity와 applied snapshot 상태.
- `zgw.agent_collaboration_revoke`: 현재 capability를 즉시 폐기한다.

bind의 inputId는 실제 native input event와 같을 때만 consumed로 전환한다.
다른 input/abort/settle/shutdown은 이전 capability를 버린다.
각 execute의 toolCallId는 SDK 인수이며 logicalCallId는 실제 native
`[durableSessionId, assistantEntryId, contentOrdinal]`이다.
T5 resolver는 이 mapping을 자기 operation 원장에 연결해야 한다.
새 nonce는 기존 buildManagedCallProof에만 전달하며 별도 signer는 없다.
identity/proof는 권한이 아니다. T5/T6는 live Hub identity, current binding,
one-use nonce custody와 최종 domain commit/release를 구현해야 한다.

POST body의 operation은 request/result/requests/cancel 또는 files.stage/list/read이다.
`sourceSessionPath/toolCallId/context`는 확장이 작성하며 모델 schema에 없다.
header `x-zgw-managed-proof`는 공통 proof JSON이고 method/route/exact body bytes에 묶인다.
재전송은 fresh nonce와 같은 logical operation을 사용한다.
결과 준비는 freeze하되 terminal commit을 기다려 SDK settle을 교착시키지 않는다.
T8의 durable prepared receipt를 그대로 전달할 예정이며 결과 완료를 합성하지 않는다.

## 아직 연결되지 않은 파일 경계

SnapshotTicket/Call/Result/Port는 채택 단일 DTO를 export한다.
snapshotCapture는 frozen result operation/binding/paths를 대조하며
requestRevision을 ownerInputRevision과 비교하지 않는다.
아직 실제 `zgw.agent_snapshot` handler나 코어 소비는 제공하지 않는다.
현재 collaboration native files와 path stage는 실패하며 성공 stub이 아니다.

부모가 제공할 결합 기준은 T3 commit
`93b4b3caf2e4b3e266547b1818bf6b54be2fa363`의
`AgentContentFiles.read/publish/[Symbol.dispose]`를 포함해야 한다.
mutable SDK write/edit의 identity 및 immutable snapshot claim/complete 경계는
그 실제 소스를 읽은 뒤 연결한다. sibling absolute import/copy는 하지 않는다.

## 부모에게 배정이 필요한 기존 목록 hunk

`src/agent/list.ts:3-20`은 현재 T4 쓰기 허용 범위 밖이다.
정확한 기존 signature:
`agentList(agents: readonly {id,definition}[], visible: readonly {id,agentId?}[]): AgentListEntry[]`.
현재 AgentListEntry는 name/description/link만 반환한다.
C2의 stable `id`, `convId` 추가는 이 producer와 직접 guard에서 필요하다.
task-control의 zgw_agent_list는 서버 결과를 그대로 전달하므로 별도 재구성하지 않는다.
이 목록 필드 미제공을 registration 성공으로 감추지 않는다.

| 제공자 → 소비자 | 데이터/경로 | 호환·소유자 | 사례와 증거 |
| --- | --- | --- | --- |
| 공통 auth → T4/T5 | buildManagedCallProof, ManagedCallIdentity | bc45299d 그대로 read-only | 기존 공통 인증 증거 재사용; 새 native execute는 extension-frames.json |
| T4 → T5/T6 | 위 bind/current/revoke RPC | T4 미커밋 구현, 운영 provision은 부모 배정 | missing/foreign/stale bind unit; 실제 main/agent native input/execute/settle |
| T3 → T4 | file-core, private outputs와 snapshot receipt | 93b4b3ca 제공 안내, 결합 receipt 대기 | 실제 native write/edit/snapshot은 NOT_READY |
| T4 → 설정 저장 | collaboration.targets, validateCollaborationTargets | raw YAML 설정, 기본[], 방향별 ID; UI는 T11 | create/save/defaults의 self/unknown 차단 시험 추가 |
| 기존 list → T4 main tool | id/convId 추가 | 부모/T5에게 필요한 최소 hunk | 기존 name/description/link 유지 + stable selector 회귀 필요 |
| 294 → 최종 adapters | authorityEpoch/access | 외부 소유, 새 counter 없음 | 현재 통합 완료 주장 없음 |
