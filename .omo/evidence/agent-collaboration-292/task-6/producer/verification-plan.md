# T6 직접 구현 검증 계획

CONFIRMED: 실제 프로세스는 chatgpt-subscription/gpt-6-astra다. 기준은
136036896203db74f661c2dd6adb8894b61dceb8, tree
b8872215a7d14185a55df1069fb8833745a93dd6이다. 부모의 원 승인
d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8과
현재 주 계획 c043f1d0a6d93b5f046e3a160acc3b4989132a05dfc7450c40dc7a3db1fc6d92,
보충 계약 N5/N6/N7 및 승인 제안 전체를 읽었다. command10 소유권 override를 적용한다.

## 최소 변경

- src/hub.ts: 기존 prompt를 authored input의 공통 진입점으로 사용한다.
  owner command만 해석한다. queued 통지, owner admission 종료, 실제 settle 뒤
  단일 대화 dispatch를 깨운다. native 상태와 장부 정합 뒤 FIFO/CAS를 수행한다.
- src/store.ts: 기존 agent lifecycle/activation/operation 원장을 사용한다.
  세 typed source를 main input/소비/ACK/turn/recovery에 보존한다.
  정확한 native clientInputId와 entry만 소비 영수증으로 인정한다.
- src/protocol.ts: gateway/delegated 출처를 추가한다.
- src/agent/collaboration-session.ts 및 collaboration.ts:
  현재 Hub lease와 request/root/activation의 trusted binding을 연결한다.
  접수 handler는 결과나 대상 실행을 기다리지 않는다.
- 필요하면 src/agent/collaboration-admission.ts에 공유 typed input 해석만 둔다.
  별도 router/session/authority 원장을 만들지 않는다.
- host/omo-bridge/agent-collaboration.ts 및 agent-control.ts:
  peer input을 literal로 유지하고 실제 client entry로 현재 capability를 확인한다.
  설치 SDK, 공통 managed-call, file-core, sibling 작업은 수정하지 않는다.
- 직접 시험/fixture/guard/mutation은 지정된 admission 파일들만 만든다.
  기존 T5 queued-only assertion이 의도된 dispatch로 stale이면 해당 fixture만
  deterministic owner barrier로 맞추고 동일 검증 증거를 부모에게 넘긴다.

기존 Hub/Store는 이미 250 pure LOC를 넘는다. 이번 소유권은 같은 transaction과
입력 불변식의 좁은 변경이며 대규모 분할은 허용 범위 밖이다. 새 fixture는
역할별로 나누고 기존 기능의 이름 변경이나 공용 cleanup 재작성은 하지 않는다.
LSP는 TypeScript 7.0.2에 tsserver.js가 없어 initialize 실패했다. 설치하지 않고
전체 tsc로 진단한다.

## RED 및 직접 수락

RED: 현재 Store.mainTurn/mainConsumedSource는 협업-only main.input을 user로
해석한다. isolated Store에 실제 admission intent와 exact input ID를 기록한
직접 guard가 agent_collaboration 출처를 요구하여 실패해야 한다. 같은 text의
다른 clientInputId는 소비되지 않아야 한다. 제품 수정 전에 이 guard를 실행한다.

native proof는 기존 startHarness의 실제 설치 SDK/bridge/등록 확장, 실제
HTTP/Hub/Store를 사용한다. inference만 localhost scripted provider다.
새 fixture는 실행 전에 exact event/barrier를 구독한다.

1. 대상 owner provider barrier 동안 실제 등록 main 도구로 요청 두 개를 접수한다.
   둘은 queued이며 대상 prompt/동시 실행 추가는 0이다.
2. owner 해제와 실제 agent_settled·ledger/tool 정합 뒤 첫 요청만 dispatch한다.
   첫 요청 해제 뒤 두 번째가 실행된다. inputId·activation·entry는 모두 정확하다.
3. 실제 prompt ACK만 barrier로 보류하여 consumed-before-ACK를 증명한다.
   늦은 ACK/이전 settle은 소비 상태를 되돌리거나 두 번째 dispatch를 만들지 않는다.
4. 같은 본문·다른 ID, slash/envelope injection, stale generation/owner revision,
   취소·blocked eligibility는 직접 Store/Hub guards 및 native frame으로 검증한다.
5. permission outcome은 현재294 provider의 exact outcome/link/revision/operation/
   continuation/request/activation/input/lifecycle/authority/policy 없이는 거절한다.
   단독292와 결합 capability 부재를 구별한다. 실제294 owner producer,
   artifact read exact-args/owner ingress/T8 결과는 외부 공동 수락으로 남긴다.

## 명령, 환경, 통과 기준

작성자가 다음을 실행한다.

- RED: bun test test/unit/agent-collaboration-admission.test.ts
- 최종 직접: bun test test/unit/agent-collaboration-admission.test.ts test/contract/agent-collaboration-admission.contract.test.ts
- 타입: bun run typecheck
- 변이: bun run test:mutation agent-collaboration-admission

최종 고정 입력에서 모두 exit0이어야 한다. 변이는 새 seed, 실제 source 변경,
control exit0, assertion kill, survivors0, 새 사례 대비 watcher 최소20%를 요구한다.
컴파일 실패·timeout은 kill로 세지 않는다. 일반 test/CI에는 변이를 넣지 않는다.
pending-main-users/work-routing/API 전체 회귀는 부모 검증 노드가 맡는다.
직접 수정이 필요한 해당 회귀만 작성자가 실행하고 중복 실행을 피한다.

각 실행은 env -i의 실제 USER/LOGNAME/PATH/SHELL, shared heavy 슬롯,
부모 ~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh를 사용한다.
슬롯 획득 뒤 HOME/runtime/cache/TMPDIR는 소유 임시 root로 격리한다.
native 파일은 300초, 타입은210초, mutation은300초 inner alarm으로 제한한다.
slot 대기는 inner work timeout과 분리한다. 시작과 동시에 completion monitor를
등록하며 원 등록/출력/종료 및 실제 PRE/POST 자원 관측을 즉시 보존한다.

## 정리와 인계

fixture finally는 소유 provider/SDK session/bridge/listener/Store를 닫는다.
소유 process 정리는 기존 harness를 쓰고 root는 정확한 경로 출력 뒤 Trash로
이동한다. raw frames는 secret·실제 대화 본문 없이 identity/상태/순서/결과만
기록한다. 실패 로그와 원 증거는 보존한다. 부모 node_modules 링크는 보존한다.
소스/test freeze 뒤 manifest를 작성하고 정리 후 DoneClaim.md를 마지막으로 쓴다.
전체 T3/T5/T7/T8 및 실제293/294/J 수락 완료로 확대하지 않는다.

## 최종 대조에서 발견한 독립 누락 보정

첫 고정 후보의 직접21/0, type exit0, mutation7/0, API32/0은 보존한다.
대조 결과 artifact-read typed source의 실제 공통 journal 진입이 빠져 있었다.
Store의 기존 dispatchArtifactRead CAS를 그대로 사용하여 exact fresh binding과
main.input을 같은 transaction에 기록하고, 같은 Hub dispatcher/prompt에 연결한다.
actual registered document/owner adapter의 artifactReadAdmission 포트가 없으면
document_representations_unavailable로 막고 다른 독립 request는 진행한다.
실제293 reader 성공을 만들거나 T7 owner ingress/T8 결과를 구현하지 않는다.
새 직접 Store 사례2개와 actual source watcher1개를 추가한다. 이 변경으로
직접 명령/type/mutation을 새 최종 입력에서 다시 실행한다. API 입력도 공유 bind가
달라졌으므로 해당32개만 다시 확인한다. 초기 원 성공 증거를 덮어쓰지 않는다.
native cleanup에서 종료 전에 gateway port를 기록하도록 바꾼다. 초기 출력0은
종료 후 Bun server.port 값이며 실제 열린 port라고 주장하지 않는다.

## 최종 정리 대조

기존 test/fixtures/mutation-safe.ts:10-19는 runner supervisor root를 rmSync로
정리한다. 앞의 초기 변이 실행들은 이 기존 동작을 사용했다. T6의 mutant source
root와 command root는 이미 Trash로 옮겼으며 원 결과는 보존했다.
공용 runner를 바꾸지 않고 admission mutation의 finally에서 모든 child 종료 뒤
정확한 ZGW_MUTATION_TMP root도 Trash로 옮긴다. stock removeTemp는 missing 경로를
허용하므로 부모 runner의 의미를 바꾸지 않는다. 이 정리 보정에는 mutation과
typecheck만 다시 실행한다. 제품/native/직접 unit/API 입력 hash는 불변이므로
동일 성공 증거를 재사용한다.
