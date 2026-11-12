# T5 API 고정 인계

**판정: 독립 native ingress/file transport 구현·직접 검증·정리 완료.
전체 T5는 NOT_READY다. B3 owner principal 제공 경계와 공동 수락은 열려 있다.**

이 문서 작성 이후 소스·시험을 수정하지 않는다. 부모는 아래 고정 입력으로
결합 typecheck와 목록 endpoint 검증을 수행할 수 있다. 이 인계는 전체 T5 체크박스,
dev/main 병합, 배포 또는 독립 검토 승인을 의미하지 않는다.

## 기준과 정확한 입력

- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-api-5b22e7fc`.
- 브랜치: `feat/collaboration292-api-5b22e7fc`.
- 기준: `04a712d2981edb75434cdec0369a099ced67f24b`,
  tree `9f5e9f68731538b9f7a05f9f182947e9caaa49bc`.
- 원 승인 계획:
  `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
  승인 제안:
  `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- **`source-final.json`**: 소스·시험16개, 불변 T2/T3/T4 제공자6개,
  실제 SDK 입력/장부/reader 제공 파일6개의 정확한 SHA256.
  실제 파일과 manifest 값의 일치를 확인했다.
- 실제 eval: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
  시작 전과 최종 고정 때 같은 값을 관측했다. 계정 라벨은 주장하지 않는다.

## 구현과 직접 증거

| 제공한 행동 | 실제 구현 | 직접 증거 |
| --- | --- | --- |
| strict authenticated ingress | `src/agent/collaboration.ts:94-163`, `collaboration-session.ts:33-149` | 실제 main tool→HTTP202→Store request/양쪽 queued event. agent question202, agent task 거절 |
| 실제 native input 증명 | `host/omo-bridge/agent-collaboration.ts:160-262`, `collaboration-session.ts:88-112` | canonical clientInputId와 exact consumed user entry, 동일 tool-call ancestor를 실제 native get_entries와 대조. counter/text/latest-user 추측 없음 |
| secret/nonce/논리 호출 수명 | `collaboration-session.ts:37-72,119-149` | shared bearer만으로 binding 발급 불가. nonce replay403, native retirement403, payload 변경409, wire key 재매핑 unknown409 |
| owner 입력 교차와 폐기 | Hub lease, control의 retired client input 및 agent abort hook | 실제 서명된 요청을 barrier에서 보류한 뒤 owner 입력을 넣음. 옛 요청403, 새 queued capability consumed=false, 실제 abort/settle 뒤 identity null 및 late bind 거절 |
| 파일 stage | `agent-collaboration-files.ts:101-152`, `agent-collaboration.ts:280-304`, API:171-190 | actual SDK read/policy/queue→정확한 multipart bytes→T3 seal. gateway가 caller host path를 읽지 않음 |
| private output 정책 | file adapter:117-137 | B2 원 연결에서 agent_path_outside_knowledge RED. logical policy와 실제 private descriptor/lock fence를 분리한 뒤 GREEN. foreign-lock 거절 유지 |
| request-specific raw download | API:201-213 | 실제 agent registered read→GET→자기 request grant→원11 bytes/SHA 일치. 실제 다른 participant 요청403 및 다른 grantee의 실제 grant403 |
| read retry release 한 번 | API:206, session mapping:129-149 | 첫 성공 후 같은 tool/logical call의 fresh nonce 재시도는 read_already_started409, release row1. 기존 random read ID를 되살린 변이가200으로 실패 |
| 기존 흐름 보존 | 원 Store/types/core/common helper 무수정, 좁은 Hub/main 연결 | 기존 control64개 통과. 요청 접수는 대상 모델을 기다리거나 별도 session을 열지 않음. queued를 consumed/terminal로 만들지 않음 |

native fixture는 실제 설치 SDK와 production main/agent 확장을 사용한다.
추론만 localhost scripted provider다. native 상태·등록 도구·HTTP·Hub·Store·파일 bytes를
가짜 성공값으로 바꾸지 않았다. unit wire fixture는 unit 전용이고 native 수락으로 세지 않는다.
B2의 별도 transport 시험은 실제 SDK reader·거절 policy fixture·descriptor core·HTTP를
검증하며 T6 실제 dispatcher 수락을 대신하지 않는다.

## 최종 검사

| 검사 | 결과 | 고정 영수증 |
| --- | --- | --- |
| 지정 unit+contract | **32 pass / 0 fail**, exit0 | `native-final.json`; mon_Y66T1YQWXC4ED709, 16:06:36Z~16:06:45Z |
| 영향받은 기존 extension/control unit | **64 pass / 0 fail**, exit0 | `resources-final.log`; mon_Y9TPKD3XDHR6WNSD, 15:49:09Z |
| fresh 실제 source mutation | **seed111960831, 생성10/탐지10/생존0/동등0**, exit0 | `mutation-final.json`; mon_Q9GB0VAXQQ9P6029, 16:06:45Z~16:06:47Z |
| watcher 비율 | **10/44=22.7%** | unit31 + native 시나리오12 + mutation1로 보수적 계산 |
| 증거 일치 | source/provider22개 hash 및 native 원문·mutation delta 일치 | `source-final.json`, `native-final.json`, `mutation-final.json` |
| 자체 변경 공백·구문 | diff --check exit0, Bun 구문 검사 통과 | 세션 tool 기록 및 `execution.md` |
| 전체 타입/결합 목록 endpoint | **미실행, 부모 후속 단계 소유** | Command21 및 list freeze 통지 |

mutation은 각 guard의 control이 exit0인 뒤 실제 source 비교·조건·반환을 바꿨다.
모든 kill은 `expect(received).toBe(expected)`의 값 차이다. import/compiler/crash/
timeout을 kill로 세지 않았고 제외·허용 완화가 없다. 같은 seed와 고정 소스로 재현한다.

## 실패와 판단 정정

`execution.md`에 최초 native binding_missing/request0, 구문 오류, multipart header
초기화 순서 실패, B2 정책 RED, raw retry의409 기대/200 관측, mutation control의
읽기 전용 scripts 의존성 누락, pressure2 사전 차단을 보존했다.
중간 성공 seed1649909871/1032812768도 최종 seed와 구분했다.

초기에는 native counter mapping이 꼭 필요하다고 잘못 판단했다. 부모 B1에 따라
원 C4의 clientInputId 의미를 다시 대조했고, 공개 persisted entry/tool ancestry로
엔진 변경 없이 해결했다. `input-receipt-design.md`가 현재 증명과 불변식이다.
`provider-required.md`의 과거 counter 결론은 명시적으로 철회된 이력이다.
검토 st_01a1bbbe의 live-input NOT_READY는 checkpoint로 보존하며 최종 승인을 주장하지 않는다.

## B3: 아직 제공할 수 없는 owner 다운로드

**허용된 owner 다운로드 성공 및 owner revoked/held 공동 수락은 제공하지 않았다.**
기존 `/api/agents/...` caller는 `AgentApi.handle(req, trusted:boolean)`뿐이다
(`src/agent/api.ts:390-392`). main은 이 route를 사용자/device owner 판정 전에 넘긴다
(`src/main.ts:658-662,709-766`). `DecisionService.handleHttp(req)`에도 caller principal이
없다(`src/decisions.ts:639`). listener boolean이나 main/model/shared bearer를
OwnerPrincipal로 바꾸지 않았다.

필요한 최소 제공 입력은 실제 credential 검증으로 만든
`OwnerPrincipal {ownerRef,client,credentialRevision,sessionRef}`와 해당 grantee 대화의
관리 권한을 같은 release 경계에서 재검사하는 포트다:

```text
resolveAuthenticatedOwner(request, transport) -> OwnerPrincipal | null
assertOwnerControlsConversation(transaction, principal, conversationId)
```

제공자는 owner/Decision 인증을 소유하는 부모/T7 및 공용294 ingress다.
그 뒤 별도의 owner read/release가 exact request/artifact/grant/revision/lifecycle/hold를
검사하고 revoke와 직렬화해야 한다. 현재 artifactId web branch는 fail-closed503이며,
옛 native binding이나 가짜 owner/grant를 사용하지 않는다. 기존 path= 코드는 유지했다.
세션 todo의 이 항목은 **미구현 외부 경계로 인계**했으며 feature 완료로 바꾸지 않았다.
독립 native grant 다운로드의200 수락과 이 미완료 owner 수락을 구분한다.

## 후속·공동 제공자 경계

- T6: 기존 queued 입력을 실제 소비하는 typed dispatcher와 active
  collaboration input/activation/request/root의 server-owned context 연결.
  이번 요청 HTTP는 접수까지만 수행하며 이를 강제 consumed로 만들지 않는다.
- T8: 실제 snapshot/prepare 뒤 즉시 반환할 durable result intent와 예약 resultId,
  실제 settle 후 terminal commit. result endpoint는 이 제공부 없이 성공을
  합성하지 않으며 자기 native tool의 settle을 기다리지 않는다.
- T7: owner answer/review/resume/revoke ingress. 모델/native/CLI 우회 답은 만들지 않았다.
- 293 Command22: **제공 코드 존재, 미통합**. tip
  `18eaaecd97844607e78dd10550636e10c6f8bb6c`의 standalone export/receipt/동일 Database
  eligibility가 보고됐다. metadata-only preflight는 미정렬이며 reader는
  owner_attachment 전용, collaboration_artifact는501이다.
  정확한 signatures·서로 다른 source/metadata root·남은 포트는 `provider-command22.md`.
- 294: 실제 access/authority/outcome 제공부와 공동 release 검사가 필요하다.
  현재 standalone292 성공을 결합 권한 수락으로 표시하지 않는다.

293의 전체574경로 tip을 merge/cherry-pick/copy/import하지 않았다.
상대 전체 기능 완료를 이 노드의 선행조건으로 새로 만들지도 않았다.
공동 PDF·첨부·owner 권한 수락은 여전히 OPEN이다.

## 구조 검토

1. 책임은 HTTP 경계(228 pure LOC), session 증명(144), 기존 native capability/file adapter로 나눴다.
2. 외부 JSON/RPC는 strict parser와 현재 native 증거에서 좁힌다. 새 public source/grant/authority selector가 없다.
3. 새 domain variant는 명시 switch와 never 경계로 처리했다.
4. 새 any annotation, unsafe cast, non-null assertion, suppression을 넣지 않았다.
5. current binding/nonce/revision 검사는 실제 위조·경합을 막는 경계이며 타입이 보장하는 값을 장식적으로 다시 검사한 것이 아니다.
6. 범용 인증/권한/파일 framework를 만들지 않았다. clientInvocation proof 경계는 등록된 도구 호출들이 공유한다.
7. RED→GREEN과 실제 source mutation으로 회귀를 잠갔다. 자연어 문구 고정 시험은 없다.
8. SDK의 기존 execute 인수 계약을 유지했고 새 자체 함수는 세 인수 이하로 두었다.
9. 삭제·setter 이후 장식적 getter 검증을 추가하지 않았다. hash/digest는 요청된 입력·bytes 동일성 증거다.
10. 새 부정형 boolean 이름을 넣지 않았다. 거절 결과와 retired 상태는 실제 상태 이름이다.
11. 제품 logger를 추가하지 않았다. 시험 출력은 content-safe HTTP/native/seed/자원 영수증이다.

기존 Hub/main/AgentApi와 control은 원래 큰 파일이며 허용된 hunk만 바꿨다.
bridge control312/file adapter261은 명시된 소유 범위 때문에 SIZE_OK 사유를 남겼다.
새 guard244는 경고 구간이다. 무관한 기존 구조를 분리하지 않았다.
LSP는 TypeScript7.0.2의 tsserver.js 부재로 사용할 수 없었고 설치하지 않았다.
이는 타입 통과의 대체 주장이 아니다.

## 정리와 부모 인계

`resources-final.log`에 실제 clean env, heavy kind, PRE/POST disk/memory/swap/
pressure/fseventsd/개별 Bun, 종료 코드, 소유 root Trash를 기록했다.
native 하네스는 소유 session/process를 종료했고 HTTP 서버·Store·SDK queue는
finally에서 정리됐다. mutation fixture root도 Trash했다. 기존 mutation-run의
wrapper 정리는 그 제공 도구가 수행했다. 소유 실행·감시·자식 작업이 남아 있지 않다.

node_modules 링크, 목록 lane 파일, 다른 작업의 프로세스/증거는 보존했다.
목록 lane의 frozen5개 입력과 수정된 clean-env 증거는 부모가 재사용하며,
강화 endpoint와 전체 typecheck는 결합 단계에 남긴다. 목록 unit/mutation은 재실행하지 않았다.
커밋·merge·push·버전·공유 릴리스 문서·운영 DB/service·설치·브라우저·실제 모델 추론은 하지 않았다.

**최종 인계 입력:** 이 DoneClaim, source-final.json, native-final.json,
mutation-final.json, resources-final.log, interfaces.md, provider-command22.md.
이 문서 이후 소스·시험 편집을 중단한다. 부모는 B3/공동 포트를 닫기 전
전체 T5를 완료 처리하지 않는다.
