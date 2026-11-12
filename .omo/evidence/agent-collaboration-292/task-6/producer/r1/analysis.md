# R1 작성자 판정

**R1_FIXED_READY_FOR_REVIEW / FULL_JOINT_OPEN**

원 리뷰의 source hypothesis를 runtime 사실로 승계하지 않았다.
2026-11-08T19:38:35Z~19:38:42Z의 `red.raw.log`는 실제 등록 native/HTTP/
Hub/Store에서 다음 순서를 관찰했다.

1. peer bind가 native에 설치되고 ACK만 barrier에서 보류됐다.
2. 실제 target owner 입력과 provider barrier가 실행됐다.
3. peer의 Store activation은 queued였고 해당 peer prompt는0이었다.
4. owner settle 뒤 동일 activation/inputId가 재승인되지 않아 queued·prompt0을
   유지했다. exact input assertion이 실패했다.

이는 관찰된 실패다. 원인의 native retired-ID 분기와 pre-claim bind 순서는
`src/agent/collaboration-session.ts:78-105`,
`host/omo-bridge/agent-collaboration.ts:167-235`에서 확인했다.

## 선택한 최소 프로토콜

기존 trusted bind에 authored reservation ID를 붙였다. 이는 모델 인수·권한 grant·
새 activation/input ID가 아니다. native는 reserved/armed/released 상태를
그 정확한 ticket에 결합한다.

- **arm**은 Store claim이 끝난 뒤, Hub prompt 전에만 수행한다.
- bind/claim 실패 시 gateway는 callback의 성공 여부를 추측하지 않는다.
  실제 Store activation의 queued/null binding/exact inputId 또는 미dispatch
  read continuation의 queued/null target·dispatch receipt를 확인한다.
- 위 미전송 근거가 있을 때만 정확한 reservation release를 요청한다.
- native는 동일 identity/session, reserved 상태와 실제 entry 부재를 확인한다.
  armed 상태는 consumed=false여도 해제하지 않는다. Store commit 뒤 callback
  예외도 해제하지 않는다. unknown을 queued로 바꾸지 않는다.
- 현재 owner binding이 다른 객체라면 그대로 둔다. 정확한 미전송 peer ID만
  재예약할 수 있게 하며 기존 ticket은 released tombstone으로 남긴다.
- 재예약은 새 reservation ticket과 동일 managed identity를 요구한다.
  activation/inputId를 돌려 unknown을 숨기지 않는다. retired set 전체 초기화,
  임의 재시도, 타이머나 owner 권한의 대체는 없다.
- arm 전에는 collaboration tool capability를 얻지 못한다.

Store claim을 앞당겨 queued를 attempted/unknown으로 감추거나, 단순
consumed=false만으로 retired ID를 지우는 대안은 쓰지 않았다.
별도 dispatcher/session/authority ledger도 만들지 않았다.

## 실제 GREEN

`green.raw.log`의 최종 직접 명령은32 pass/0 fail이다. 기존 admission 검증과
R1 native 경쟁 및8개 reservation guard를 포함한다.

R1의 실제 activation은765c8ee7-6d51-4a80-ad41-7d6cbf39b7c4,
inputId는d62dc137-ea10-4e72-a520-3e9ce9cda582였다. owner 실행 중 같은
activation이 queued·peer prompt0을 유지했다. exact release는 owner native
identity를 바꾸지 않았다. owner settle 뒤 **같은 inputId**가 한 번 prompt됐고,
native entry118fe3a0, main.input95, main.input.consumed100,
quiesced=true가 연결됐다. `results.json`과 `frames.jsonl`에 원 ID/순서와
reservation receipt를 보존했다. counter를 예측하거나 consumed를 주입하지 않았다.

음성 검증은 armed/unconsumed/unknown, persisted entry, foreign identity,
owner 재분류, arm 전 tool capture, Store commit 전후 callback 실패를 구분한다.
그 unit 사례는 프로토콜 경계 시험이며 실제 native R1 증거를 대체하지 않는다.

## 최종 검증과 재사용

- 직접 admission unit/native:32/0, `green.raw.log`.
- typecheck:exit0, `api-target-type.raw.log`.
- source mutation:seed1502641645, control15 모두0, assertion kills15,
  survivors0. watcher15/보수적 사례39=38.46%.
  gateway/native 변경 입력을 포함하며 `mutation-frozen.raw.log`의 PRE/POST는
  모두 원문이다. 각 실제 변이와 assertion은 `mutation-results.json`에 있다.
- API 회귀 첫 실행31 pass/1 fail. 새 예약이 없는 기존 peer transport fixture만
  고쳤다. 해당 사례 재실행1/0이며 나머지31개는 입력 불변 증거를 재사용한다.
  기존 owner-steer/abort/late-bind 거절과 private-file/foreign-lock assertion을
  줄이지 않았다.
- 첫 R1 mutation의 output tail 절단과 PRE 누락은 `mutation.raw.log`에 그대로
  남겼다. 그 로그를 완전한 자원 증거로 쓰지 않는다. 출력 중복만 고친 새
  mutation 실행의 원 PRE/POST를 최종 증거로 사용한다.

V1 work-routing PRE 복구는 st_01a1bc99 소유다. 해당 시험을 다시 실행하거나
기존 영수증을 바꾸지 않았고 그 복구를 기다리지 않았다. full test:all/scanner,
commit/merge/push, SDK/전역 설정/설치, sibling·운영 접근, 재위임은 없었다.

## Freeze·정리·남은 책임

새 manifest는 `final-manifest.json`, SHA-256은
`6e0f7238f61642e07f68990800c7e402c0b4f9e78e3c57920da79061ce7bdc93`이다.
원 c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0
manifest와 DoneClaim 및 이전 결과는 바꾸지 않았다. R1 차이는 제품2개,
시험/fixture6개이며 hash delta를 기록했다.

모든 실행은 종료했고 소유 프로세스/listener/root는 남지 않았다. native 및
mutation/supervisor/command root의 Trash와 실제 process remaining=[] 영수증은
`resources-cleanup.json`에 있다. 부모 node_modules 링크와 source/실패 증거는
보존했다. LSP의 기존 tsserver.js 부재는 그대로이며 실제 tsc를 통과했다.

전체293/294/owner/T7/T8 및 공동 수락은 OPEN이다. 실제 authority/outcome,
document/owner admission adapter, representation/release, owner purpose ingress,
explicit result/outbox 포트는 원 `../interfaces.md`와 동일하다.
이 인계는 R1 작성자 수정·직접 검증 결과이며 독립 재검토 승인 주장이 아니다.

자체 검토: native 예약 lifecycle과 gateway 미전송 판정의 책임을 분리했다.
외부 ticket/identity는 기존 parser를 통과한다. 예약 action은 명시 분기하며
타입 억제·any·non-null assertion·일회용 framework를 추가하지 않았다.
helper는 두 capture 경계에서 공유한다. 새 파일128 pure LOC, gateway183,
native fixture235이며 기존 큰 native controller는 승인된 좁은 변경만 했다.
기존 machine error/identity assertion을 유지했고 prose pinning·고정 sleep이 없다.
로그는 상태·ID·영수증만 추가하며 실제 대화나 secret을 기록하지 않았다.
