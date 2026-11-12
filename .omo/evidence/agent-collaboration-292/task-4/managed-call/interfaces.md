# 공용 managed-call 접점

상태: 구현 후보와 직접 검증 완료. 부모의 독립 확인 전이며 외부 제공 가능 SHA를 발표하지 않는다. T4 확장 소비부는 시작하지 않았다.

## 고정 참조

- 원 승인 계획 SHA256: `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- 현재 실행 계획 SHA256: `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`.
- 계약 보충서 SHA256: `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`.
- 불변 승인 S SHA256: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- 코드 기반: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`, tree `6a148f6ac476b62bbdc510dcd068e9a2cf052664`.
- 구현은 미커밋이다. 아래 파일 SHA256은 검증 입력 식별자이며 제공 커밋 SHA가 아니다. 전체 목록은 `execution.json.sourceFiles`이다.

| 제공자 / 소비자 | 계획 / 구현 식별 | 경로와 계약 | 호환·충돌·수정 소유자 | 검증 사례 |
| --- | --- | --- | --- | --- |
| 292 T4 / 292·293·294 bridge adapter | S `1cfefd5f`, command10 / `a79e36370ae77600ee6999188f9128af22b63ee822d4cbffa42f03b2a90e0e6c` | `host/omo-bridge/managed-call.ts:22-45`, `buildManagedCallProof(context,request)` | 승인 native context·현재 실행 identity·HMAC 의미 유지. 이번 작성자만 공용 모듈을 변경. 소비부 연결 없음 | 실제 SDK registered execute, foreign manager, aborted/retired/changed input 거절 |
| 292 T4 / 292·293·294 gateway adapter | S `1cfefd5f`, command10 / `8e04d1f16aedd0b59fe1ff1ef9a9bffa57078ab8973f4196465e7500810eccc8` | `src/agent/managed-call.ts:37-57,124-144`, `verifyManagedCall(request,bindingResolver)` / `VerifiedManagedCall` | 현재 binding과 단일 nonce claim만 요구하는 동기 포트. router/Store/294 authorizer import 없음. 자원 권한 없음 | method/route/query/operation/body/identity/secret 변조, nonce replay, concurrent delivery |
| 승인 T2 Store / 후속 292 adapter | 원 계획 `d544fc8b`, T2 `2d2afe7982f4a0330c55122601ca2008baeae889` / 현재 기반 `e52ed56c` | `src/agent/collaboration-types.ts:8-21`의 identity projection | `gatewayGeneration:string`을 보존했다. convEpoch·sessionIncarnation은 lifecycleEpoch와 별개이며 새 counter/writer가 아니다. T2 수정·재실행 없음. 후속 projection은 부모가 배정 | 모든 identity 필드 개별 mismatch; fresh nonce에서 logicalCallId 유지 |
| 공용 모듈 / 외부 293·294 | 부모 준비문서의 상대 계획 293 `0e231d6f`, 294 `9c9f264c` / 제공 구현 SHA 미확정 | 293 export/reader, 294 access/outcome은 본 모듈 밖 | 외부 구현 소비·인증 복제·authority fallback 없음. 외부 파일 수정자는 각 소유자. 공용 helper 변경은 부모를 통해 한 작성자에게 배정 | 이번 증거는 실제 외부 adapter 또는 J06/J07 전체 통합 합격이 아님 |

## 구체화한 wire/port

`ManagedCallProof`는 `{version:1,identity,nonce,bodySha256,mac}`이다. nonce·digest·mac은 소문자 64자리 hex이며 nonce는 전송별 새 32바이트 값이다. HMAC key는 private `KeyObject`의 32바이트 secret이다. HMAC-SHA256의 canonical JSON tuple은 domain, version, 명시한 identity 필드 순서, method, query를 포함한 origin-form route, operation, 실제 bytes의 digest, nonce다. 이는 승인된 HMAC/nonce/digest 계약의 직렬화이며 별도 인증 경로가 아니다.

builder의 `context`는 모델 인수가 아니다. trusted bind가 고정한 실제 native manager 객체, private key, host의 현재 identity 포트를 사용한다. `identity`의 sessionPath/durableSessionId는 실제 guarded manager와 대조한다. inputId/toolCallId는 native 입력/execute에서, logicalCallId는 기존 operation 원장에서 연결해야 한다. 일반 `sessionContext` metadata에 key나 control identity를 넣으면 안 된다.

resolver의 인수는 untrusted selector다. resolver는 그것을 복사해 돌려주는 함수가 아니라 현재 Hub/native binding과 저장된 logical operation 대응을 조회해야 한다. native handshake와 live identity RPC 검증 후만 해당 key를 제공해야 한다. 폐기·회전 후 대응 불명은 null로 거절하며 caller가 unknown 원장을 보존한다. nonce claim은 동기·원자 동작이고 해당 binding이 살아 있는 동안 사용한 nonce를 잊지 않는다. binding retirement와 같은 소유자에서 직렬화한다.

`VerifiedManagedCall`은 신원 snapshot이다. 소비자는 최종 commit/release 직전에 현재 binding과 자기 domain revision·grant·authority를 다시 검사한다. proof가 새 logical request를 생성하거나 owner 승인을 대신하지 않는다. 기존 submission key와 logicalCallId 대응·재시도 보존은 후속 292 원장 연결 책임이다.

## 이번 native 증명의 범위

`test/fixtures/managed-call-native.ts`는 설치 SDK의 실제 `SessionManager`, `DefaultResourceLoader`, `createAgentSession`, native `input` event 및 registered tool execute를 사용한다. provider만 로컬 scripted 구현이다. callback에 hand-constructed ctx를 전달하지 않는다. 실제 session/input/tool ID와 SDK/runner 해시는 `native.json`에 있다. session incarnation·logical ID·epoch의 trusted fixture 제공 출처도 별도로 표시했다.

두 번째 실제 native 세션의 context는 거절되고, 첫 세션 dispose 뒤 guarded getter는 실제 `StaleExtensionContextError`를 발생시킨다. 가짜 hook 호출만으로 native 보장을 주장하지 않는다.

이번 실제 SDK 증명에는 허용 범위 밖의 생산 hunk가 필요하지 않았다. **생산 provisioning/wiring은 여전히 미구현**이다. 후속 작업은 기존 Hub bind/handshake와 live identity 조회, bridge input/tool 컨텍스트, request adapter의 resolver/nonce custody, 도메인 최종 재검사를 연결해야 한다. 운영 endpoint 전체 또는 bearer 발급 경로가 안전하다는 주장은 하지 않는다. snapshot-boundary 준비는 이 공용 모듈 생산의 선행 조건으로 쓰지 않았다.
