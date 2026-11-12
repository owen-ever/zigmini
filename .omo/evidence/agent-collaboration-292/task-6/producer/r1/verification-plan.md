# R1 원인 검증과 최소 수정 범위

CONFIRMED: 동일 작성자 프로세스는 chatgpt-subscription/gpt-6-astra다.
기존 source-manifest.json hash c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0은
그대로다. 이전 결과와 DoneClaim은 수정하지 않는다.

SOURCE FINDING / 아직 runtime 미확인:
collaboration-session.ts의 native bind ACK 뒤에 Store claim이 있다.
그 사이 실제 owner bind가 peer inputId를 retired에 넣을 수 있다.
queued Store activation이 동일 inputId로 재진입하면 native bind가 거절할 수 있다.
리뷰의 설명을 관찰된 재현으로 승계하지 않는다.

## RED

기존 admission native fixture의 세 번째 실제 요청과 bind ACK barrier를
재사용한다. 새 owner-race 모드에서 generation 변경 대신 실제 target owner
입력을 보낸다. provider의 owner barrier가 도달한 뒤 원 peer bind ACK를 풀고
Store state=queued, peer prompt0, 현재 owner identity를 확인한다.
owner settle 뒤 같은 activation/inputId의 실행을 요구한다. bind_conflict와
prompt 증가0이 실제 관찰되면 그 결과를 RED로 보존한다. 고정 sleep이나
임의 consumed 주입은 없다.

명령: bun test test/contract/agent-collaboration-admission.contract.test.ts -t R1
기존 heavy test slot, 부모 resource-observed.sh, clean isolated HOME/runtime/
cache, 실제 USER/LOGNAME, 300초 inner limit와 별도 monitor를 사용한다.
원 monitor 전체 출력은 종료 즉시 이 r1 디렉터리에 direct apply_patch로 보존한다.

## 수정 판단

관찰 뒤 native/Store 양쪽의 never-dispatched 근거가 있을 때만 정확한 예약을
해제할 수 있게 한다. 단순 consumed=false, 본문 비교, 새 inputId, retired set
전체 초기화는 근거가 아니다. Store claim 이후 실제 전송 전에도 unknown일 수
있으므로 native dispatch-arm을 이미 넘은 ID는 재사용할 수 없어야 한다.
owner/foreign binding은 정확한 identity 대조로 격리한다. native 준비/해제는
기존 trusted extension RPC만 사용한다.

예상 수정은 collaboration-session.ts와 host/omo-bridge/agent-collaboration.ts의
좁은 bind/reservation lifecycle이다. 필요한 경우 해당 Hub/Store 접점만 수정한다.
기존 admission fixture/contract와 direct guard/mutation에 누락 사례만 추가한다.
공통 HMAC, SDK, sibling, T7 owner credential, external294는 수정하지 않는다.

## GREEN 및 영향 검사

- 해당 R1 native 계약과 기존 admission unit/contract: 동일 queued activation이
  owner settle 뒤 정확히 한 번 소비되고 실제 등록된 tool 인증까지 통과한다.
- native 단위 guard: 미dispatch 예약만 exact release; consumed, armed/queued,
  unknown, owner 및 foreign identity release/bind를 거절한다.
- bun run typecheck.
- bun run test:mutation agent-collaboration-admission: fresh seed, control0,
  assertion kills, survivor0, watcher>=20%; 변경된 session/native source를 감시한다.
- bind/retire의 실제 소비자인 기존 API unit/native의 queued·owner-steer·abort·
  late-bind 거절은 영향받으므로 해당 API 명령만 재검증한다.
- pending-main-users/work-routing은 바꾸지 않으며 V1 PRE 복구를 위한 재실행은
  하지 않는다. full test:all/scanner/commit은 하지 않는다.

모든 fixture의 소유 process/Store/listener와 mutation child를 종료하고 root를
Trash로 옮긴다. 앞선 manifest와 증거를 보존한 새 before/after hash·결과·
resource/cleanup·manifest를 쓴다. producer/command22-r1-handoff.json은 source/test
freeze와 cleanup 뒤 마지막 파일로 작성한다. 전체 공동/owner/T7/T8은 OPEN이다.

## 실제 확인과 검증 입력 보정

RED는 mon_DRFHBYQMZZP2XS7D에서 실제 재현했다. 실제 owner 입력이 도달했고
원 activation은 queued·peer prompt0이었다. owner settle 뒤 재승인에서도
queued 상태와 prompt 증가0이 남아 exact-input assertion이 실패했다.
수정 뒤 mon_9BZ5ETWZT6EPX1WF는 R1 포함32/0이다. 같은 activation/inputId의
consumed entry118fe3a0 및 quiesced 영수증을 원문에 보존했다.

API 회귀는31/0이 아니라 **31 pass / 1 fail**이었다. 실패는 기존
agent-collaboration-api-peer.ts가 authored client-entry binding에 새 reservation을
주지 않아 reservation_required로 거절된 것이다. 이 transport fixture에만
reservation 및 arm을 추가한다. 원 file policy·foreign lock assertion은 그대로다.
나머지31개 입력은 불변이므로 성공 증거를 재사용하고 해당 시험명만 재실행한다.

첫 R1 mutation은 seed4172299971, runner exit0이다. 그러나 결과와 attempt에
동일한 큰 assertion 출력을 두 번 넣어 terminal tool의50 KiB tail budget을 넘었다.
첫 bash_output에 "earlier output dropped"가 있으며 PRE와 결과 앞부분이 없다.
원 로그는 그대로 보존한다. 완료된 log의 추가 조회는 no new output이었다.
이 사실을 성공한 전체 자원 증거로 바꾸거나 PRE를 합성하지 않는다.
새 출력은 mutant별 원 assertion을 한 번만 출력하고 result/attempt는 요약으로
만든다. 감시·변이·판정은 줄이지 않는다. 이 수정된 시험 입력으로 새 seed를
실행하고 원 PRE/POST 전체를 보존한다. 이 기록 문제는 V1 복구와 별개다.

최종 native/product 입력은 바뀌지 않았다. 새 실행 범위는 위 private peer stage
사례, typecheck, 출력 보정 뒤 fresh mutation뿐이다. 같은 직접/native 시험은
다시 실행하지 않는다.
