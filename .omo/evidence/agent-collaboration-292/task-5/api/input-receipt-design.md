# B1 canonical client input receipt

제품 seam 변경 전에 기록한다. 부모 B1을 반영한 현재 선택이다.
native inputId:counter와 clientInputId를 연결할 필요는 없다.
T5 binding.inputId는 승인 C4/N6의 gateway clientInputId를 유지한다.

## 실제 제공 표면

설치 SDK dist 기준:

- `core/agent-session.js:4712-4718`: userMessage에 실제
  `clientMessageIdentity(options)`를 보존한다.
- `core/agent-session.js:2628-2671`: user/assistant/toolResult를
  `sessionManager.appendOwnedMessage`로 영속화하고 exact entryId의
  `entry_appended`를 RPC에 내보낸다. 영속화 실패는 entry를 남기지 않는다.
- `core/session-manager.d.ts:289,569-591,649`: extension의
  ReadonlySessionManager에 getLeafId/getEntry/getBranch/getEntries가 공개되어 있다.
- `modes/rpc/connection-handler.js:1516-1517`: get_entries는 같은 native
  SessionManager의 entry/leaf를 읽는 공개 RPC다.
- 기존 T4 execute는 실제 같은 native manager와 registered toolCallId를 받는다.

## 선택한 증명

gateway-controlled bind는 canonical clientInputId에 대해 pending capability만
설치한다. 새 adapter의 `inputEvidence:"client_entry"`는 trusted bind RPC 내부
필드다. 모델 인수나 HTTP public payload에 넣지 않는다. 기존 T4의 직접 native
event binding 계약은 별도 내부 소비자에게 그대로 남기고 T5는 이 새 모드만 쓴다.

실제 execute에서 현재 manager의 **현재 leaf에서 부모 링크를 따라간다**.
동일 toolCallId/name이 들어 있는 exact assistant entry가 그 경로에 있어야 한다.
그 entry의 user 조상은 exact binding.inputId를 clientInputId로 가져야 한다.
도구 이후 다른 user entry가 있거나 다른 branch에 있으면 거절한다.
receipt는 `{clientInputId,inputEntryId,toolEntryId}`다.
이것은 최신 user의 내용을 추측하는 방식이 아니라, 특정 도구 entry의 직접
조상 경로를 검증하고 새 입력이 그 경로를 바꿨으면 거절하는 방식이다.
일치하는 본문·시각·native counter 또는 전역 마지막 entry로 결합하지 않는다.

그때만 consumed를 표시한다. queued/handled/rejected 입력은 user+tool ancestry가
없으므로 capability를 소비하지 못한다. gateway verifier는 공개 get_entries로
같은 leaf/entry/input 조상을 다시 확인하고 extension receipt와 대조한다.
현재 Hub session/incarnation/generation/ownerInputRevision·Store binding을
nonce claim 및 최종 transaction/release 직전 다시 검사한다.

settle/abort/retire는 client capability와 receipt를 폐기한다. 이미 폐기된 canonical
inputId는 같은 manager에서 다시 bind할 수 없다. 다른 manager/foreign client ID,
interleaved owner 입력과 늦은 bind/execute도 거절한다.
서명·nonce·logicalCallId 및 기존 submission key의 의미는 바꾸지 않는다.

## 검증 입력

실제 native contract의 원 binding_missing/request0을 같은 도구 요청의 GREEN과
대조한다. 새 unit은 counter와 client UUID가 다르도록 두고 explicit leaf/parent
관계를 사용한다. queued/handled(소비 entry 없음), foreign branch, interleaved user,
settle/abort 뒤 rebind는 deterministic 입력으로 거절한다.
기존 same-ID unit12는 historical wire-only이며 native 수락이 아니다.
추가 raw proof/receipt에는 host path·secret·conversation 본문을 기록하지 않는다.

## B3 실제 owner 경계의 별도 관찰

`src/agent/api.ts:390-392`의 실제 caller 인수는 boolean trusted뿐이다.
`src/main.ts:658-662`는 /api/agents를 사용자 cookie/기기/owner 판정 전에 넘긴다.
이는 listener 분류이며 exact owner principal이 아니다. model도 같은 로컬 listener에
접근할 수 있다. 이 boolean으로 OwnerPrincipal이나 고정 installation owner를
발명하지 않는다. 별도 owner release 포트 구현은 가능하지만 실제 ingress의
owner 증거 제공 없이 이를 제품 성공으로 연결할 수 없다.
부모가 지정한 기존 owner/Decision 인증 포트의 실제 principal 전달이 필요하다.

추가 대조:
`src/main.ts:709-766`의 device credential 검사는 agent route 반환 뒤에 있다.
`DecisionService.handleHttp(req)`도 caller principal을 인수로 받지 않는다
(`src/decisions.ts:639`).
현재 src에서 OwnerPrincipal/ownerRef/credentialRevision의 실구현은 없고,
ownerPrincipalRef는 Store의 이미 검증된 caller용 문자열 인수와 hold/stage DTO에만 있다.
따라서 Store에 owner read 메서드를 추가하는 것만으로 실제 owner 인증이 생기지 않는다.

필요한 최소 기존-owner 경계는 다음 두 동작이다. 실제 제공자는 owner/Decision
인증을 소유하는 부모/T7 및 공용294 ingress다.

```ts
resolveAuthenticatedOwner(request, transport): Promise<OwnerPrincipal | null>;
assertOwnerControlsConversation(transaction, principal, conversationId): void;
```

principal은 계획 S4.4의 실제 ownerRef/client/credentialRevision/sessionRef를 포함하고
credential 취소·revision과 grantee 대화 관리 관계를 같은 release 경계에서 재검사해야 한다.
그 제공 후 T5의 별도 owner read/release는 native binding 없이 exact request/artifact/grant,
grant revision·lifecycle·hold를 검증하고 최종 bytes release와 revoke를 직렬화할 수 있다.
현재는 owner route503을 실제 다운로드 PASS로 세지 않는다. 이 포트 부재를
native raw GET 다운로드까지 막는 이유로 사용하지 않는다.
