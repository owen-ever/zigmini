# T5 실제 native 입력 연결의 미제공 포트

**B1 검토 후 정정:** 아래 native counter mapping 부재는 사실이지만,
그 mapping이 반드시 필요하다는 결론은 철회한다. 승인 C4/N6의 canonical input은
gateway clientInputId다. 실제 consumed user entry와 정확한 tool-call 조상 관계를
공개 SDK에서 증명할 수 있으므로 엔진 변경 없이 최소 adapter를 구현한다.
현재 선택과 불변식은 `input-receipt-design.md`를 따른다. 과거 RED/조사는 보존한다.

2026-11-08. CONFIRMED. 기준 구현
`04a712d2981edb75434cdec0369a099ced67f24b`.

## T4 입력 신원 포트

실제 설치 SDK의
`~/.zigmini/omo/5.1.51-zgw.4/node_modules/@code-yeongyu/senpi/dist/core/agent-session.js:4523-4524`
는 extension inputId를 `durableSessionId:++counter`로 만든다.
`runner.js:2077-2083`의 input 이벤트에는 inputId와 text/source가 있지만
Hub가 보낸 clientInputId가 없다.

현재 T4 `host/omo-bridge/agent-collaboration.ts`의 `bind(data)`는
입력 전에 exact identity.inputId를 받아야 하고, `input(event)`는
`event.inputId === bound.identity.inputId`일 때만 consumed를 켠다.
`zgw.agent_collaboration_runtime`에는 현재 native input 관측값이 없고,
bind는 항상 consumed=false로 만든다.
Hub `prompt`의 clientInputId(UUID)는 SDK 내부 inputId와 다르다.
실제 registered main 실행 결과는 `binding_missing`이며 요청 row0이다.
근거: RED monitor mon_8H0D476ZGPB780V4,
연결 후 monitor mon_J7JP0ECPJ4ZN167R.

**필요한 제공자 계약:** T4/native가 실제 input 이벤트와 gateway clientInputId를
상관시킨 admission receipt를 제공해야 한다. 예:

```ts
type NativeManagedInputReceipt = {
  readonly sessionPath: string;
  readonly durableSessionId: string;
  readonly sessionIncarnation: string;
  readonly clientInputId: string;
  readonly nativeInputId: string;
  readonly disposition: "consumed";
};
```

이 값은 모델 인수가 아니어야 한다. 실제 SDK admission에서 상관관계를 얻어야 하며
text 비교, counter 예측, 최신 입력 추측 또는 copied HTTP identity로 만들지 않는다.
제공된 exact receipt와 gateway-controlled secret을 bind할 때, 이미 소비된
그 native input에만 capability를 설치하는 포트가 필요하다. owner steer/settle/
abort/retire 뒤에는 설치를 거절해야 한다. nonce/verifier는 기존 공통 helper 그대로다.
정확한 포트명과 signature는 T4/native 제공자가 정한다.

T5의 bridge 수정 허용은 HTTP/path-stage 소비뿐이다. 위 lifecycle/bind 계약은
수정하지 않았다. unit의 scripted wire는 인증 helper/Store를 검증하는 보조 입력이며,
실제 native 수락이나 이 누락의 해결 증거가 아니다.

## 별도 포트

- T6: 실제 consumed collaboration activation의 server-owned binding/current request/root
  제공. queued를 consumed로 강제하지 않는다.
- T8: `prepareAgentResult(...)`/`zgw.agent_snapshot` 뒤 같은 tool 호출에 즉시 반환할
  durable result intent와 예약 resultId. 현재 `commitAgentResult`는 실제 settle을
  요구하므로 result HTTP가 자기 tool settle을 기다리면 교착된다.
- 웹 artifact: 현재 `AgentArtifacts.readGranted(input, CollaborationBinding)`는 native
  실행 binding을 요구한다. trusted agent route의 owner participant 권한을 검증하고
  같은 request grant/revision에 release를 claim하는 owner read 포트가 필요하다.
  옛 native binding을 owner 권한으로 위조하지 않는다.
- 293: `describeSelectedAttachmentForTransfer`, `exportSelectedAttachment`,
  같은 transaction의 `assertSelectedExportEligible`, `readAuthorizedDocument`의
  실제 metadata/bytes/representation/release 제공.
- 294: 실제 `AgentAccessView`, exact authority/outcome. standalone292는 이 결합 수락이
  아니며 미제공 authorizer의 성공이나 가짜 epoch/grant를 만들지 않는다.
- T7: authenticated OwnerPrincipal 및 purpose answer/revoke/review/resume ingress.

전체 T5 acceptance는 OPEN이다. 파일 전송·strict HTTP·단독 Store 접수 등 독립 구현과
정적/집중 검사만 계속하며, 외부 소유 코드를 수정하거나 성공 stub으로 막지 않는다.

## 부모의 최소 seam 확장 승인 후 공개 SDK 재조사

CONFIRMED: 부모는 같은 writer에게 기존 control/agent-control/task-control/Hub의
최소 입력 관측 seam을 허용했다. 엔진 설치본·package·pin 변경은 허용하지 않았다.
아래 공개 표면을 직접 읽었다. 엔진 표면끼리 없는 상관관계를 시각·순서로 추정하지 않았다.

| 실제 설치본의 dist 상대 경로 | 공개 증거 | 부족한 값 |
| --- | --- | --- |
| core/extensions/types.d.ts:1643-1663 | InputEvent와 InputDispositionEvent의 native inputId; disposition은 handled/queued/started/rejected | clientInputId와 consumed transcript entry 없음 |
| core/extensions/runner.js:2070-2083 | 실제 input 객체는 inputId/text/images/source/streamingBehavior로 생성 | 호출자의 client identity 없음 |
| core/agent-session.js:4447-4465,4523-4524 | input hook 직전 별도 native counter ID를 생성하여 disposition에 전달 | clientMessageIdentity(options)와 함께 노출하는 receipt 없음 |
| core/agent-session.js:4712-4718 | 실제 userMessage에 clientMessageIdentity(options)를 넣음 | native inputId는 message에 넣지 않음 |
| core/client-message-identity.d.ts:5-21 | clientInputId/clientMessageId/clientTurnId와 prepared input | native inputId 없음 |
| modes/rpc/client-admission-record.js:21-43 | durable admission은 client identity/fingerprint/disposition/state를 저장 | native extension inputId 없음 |
| core/extensions/session-control-types.d.ts:46-75,132-155 | admitExternalMessage의 delivery_id/turn_epoch 및 별도 session_control_delivery custom message | owner prompt inputId 상관관계가 아님 |

추가로 공개 extensions/*.d.ts 전체에서 clientInputId/clientMessageId/admission을
검색했다. 별도 SessionControlActions 외 exact mapping 포트는 없었다.
`message_end`는 AgentMessage이며 client ID를 관측할 수 있지만 직전/latest inputId와
연결하는 방식은 interleaved input에서 증명이 아니므로 사용하지 않는다.
queued/started disposition을 실제 consumed로 승격하지 않는다.

### 가장 작은 엔진 제공 계약

기존 공개 input 이벤트에 해당 admission의 `clientInputId`를 함께 전달하고,
실제 user message를 native가 소비·영속화한 지점에 다음 receipt를 공개해야 한다.

```ts
type ManagedInputConsumed = {
  readonly nativeInputId: string;
  readonly clientInputId: string;
  readonly durableSessionId: string;
  readonly entryId: string;
};
```

source는 RPC admission의 clientMessageIdentity와 **동일 호출의** native inputId다.
queue/steer/followUp에서도 해당 prepared input이 원 값을 보존해야 한다.
거절·handled·queued만 된 입력에는 consumed receipt를 만들지 않는다.
extension은 해당 실제 receipt를 관측한 현재 native manager 안에서만 gateway bind를
수락하고, Hub는 그 clientInputId의 기존 main.input 및 같은 durable entry를 대조한다.
owner interleave, settle, abort, session retirement 뒤 늦은 bind는 거절한다.
기존 HMAC/proof/nonce 및 도메인 권한 계약은 바뀌지 않는다.

이 계약은 필요한 최소 제공 요청이며 현재 존재하는 API라고 주장하지 않는다.
설치 엔진을 수정하지 않았고 native counter를 예측하지 않았다.
T5 control hook을 먼저 바꿔 가짜 receipt를 만드는 구현도 하지 않았다.
정확한 엔진 제공 및 후보 검증은 부모의 별도 scope 결정이 필요하다.

위 문장은 counter mapping을 필수로 본 당시의 결론이다. B1 이후 그 요구를
T5 blocker나 엔진 변경 요청으로 유지하지 않는다.
