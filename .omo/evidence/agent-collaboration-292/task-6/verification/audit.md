# T6 구성요소 검증 판정

CONFIRMED: 기능 구성요소는 PASS다. 필수 실행 증거 묶음은 NeedsFix다.
제품 결함은 확인하지 못했다. work-routing 원 PRE 출력 누락은 검증자의
증거 수집 결함이며 작성자 소스 결함으로 분류하지 않는다.

## 기준과 재사용

고정 기준은 `136036896203db74f661c2dd6adb8894b61dceb8`와 producer manifest
`c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0`다.
manifest의 소스·시험 20개 및 지원 입력 7개의 SHA-256을 실제 파일과 대조했다.
검증 전후 src/host/test와 package/lock/Bun/TypeScript 설정 1177개 파일의
path/hash 스냅샷은 같았다. branch ref와 HEAD도 선언된 기준과 같았다.
다른 작업의 소스나 293 tip은 가져오지 않았다.

| 검사 | 신규/재사용 | 실제 결과 | 원 증거 |
| --- | --- | --- | --- |
| pending-main-users | 신규 | 8 pass / 0 fail / exit0 | pending-main-users.raw.log |
| work-routing | 신규 | 13 pass / 0 fail / exit0 | work-routing.raw.log |
| admission unit + contract | 재사용 | 23 pass / 0 fail / exit0 | ../producer/direct-frozen.raw.log:1-82 |
| API unit + contract | 재사용 | 32 pass / 0 fail / exit0 | ../producer/api-frozen.raw.log:1-280 |
| typecheck | 재사용 | exit0 | ../producer/type-cleanup-final.raw.log:1-40 |
| admission source mutation | 재사용 | seed276409329, controls8, assertion kills8, survivors0, exit0 | ../producer/mutation-cleanup-final.raw.log:1-60 및 mutation-results.json |

API 32개 중 지정 contract 파일의 native 사례는 1개이며 나머지 31개는
인증/입력/파일 경계 unit 사례다. 별도의 contract 단독 실행을 했다고 세지 않는다.
생산자는 실제 T6 bind 변경에 맞춰 owner barrier fixture를 보정한 뒤 이 회귀를
실행했다. 최종 mutation cleanup 보정만 나중에 바뀌었고 관련 제품/native/API
입력은 동일하다. 해당 재사용 사유는 ../producer/verification-plan.md의
마지막 두 절 및 source-manifest.json의 reusedEvidence와 일치한다.
동일한 통과 검사나 변경 없는 T1/T2/T5 전체 검사는 반복하지 않았다.

## 실제 native 경로 대조

원 direct 로그의 ADMISSION_RESULTS를 파싱한 값은
../producer/native-results.json의 report와 일치했다. frames.jsonl에는 prompt
5개와 native event 104개가 있다. 실제 target은 rpc-1이고 owner 입력 다음
peer 입력 2개가 순서대로 실행됐다. routing handle은 이 시험 기록 안에서만
해석했으며 현재 세션이나 다른 실행의 handle로 재사용하지 않았다.

| 의무 | 실제 관찰과 독립 대조 | 근거 |
| --- | --- | --- |
| owner barrier 동안 queued, 소비 아님 | 실제 scripted owner barrier를 연 뒤 등록된 main 도구가 HTTP202 요청 2개를 만든다. dispatch 호출 뒤 peer prompt0과 queued/queued assertion을 확인했다. | test/fixtures/agent-collaboration-admission-native.ts:89-108; direct-frozen.raw.log:45-64 |
| release 뒤 단일 prompt, FIFO | 첫 release 뒤 첫 input만 소비되고 두 번째는 queued다. 첫 peer settle 후 두 번째 input이 실행된다. peer prompt ID 배열은 정확히 두 ID이며 generation 경합 뒤에도 추가 prompt가 없다. | 같은 fixture:111-139,158-173; frames.jsonl:3-4,49-86 |
| exact source/input/native entry | 아래 두 영수증의 inputId/activation/inputSeq/source/entry/durable session이 일치한다. 실제 get_entries 응답에서 해당 entry의 clientInputId를 검사한다. | 같은 fixture:124-130,141-153; native-results.json:25-108 |
| consumed-before-ACK | 실제 prompt transport가 반환한 ACK를 보류한 동안 exact main.input.consumed 이벤트와 consumed 상태를 확인한다. ACK 해제 뒤 같은 input을 재소비하지 않는다. | 같은 fixture:59-63,111-137; admission.guards.ts:142-160 |
| prior settle 거절 | 실제 관측된 이전 owner agent_settled를 peer barrier 중 재전달해도 quiesced=false와 두 번째 queued가 유지된다. | 같은 fixture:118-123; native-results.json:22 |
| 동일 본문/다른 ID와 forged entry 거절 | 실제 native 기록의 exact ID를 확인하고 다른 ID 조회는 null이다. Store 사례는 fabricated entry와 stale generation/revision을 거절한다. | 같은 fixture:124-130; test/unit/agent-collaboration-admission.guards.ts:65-138 |
| 같은 대화 동시 모델 턴0 | native agent_start/agent_settled frame을 다시 순회했을 때 중복 start0이고 target의 마지막 실행은 settled다. 다른 대화의 독립 턴은 금지 대상으로 세지 않는다. | frames.jsonl:14-15,49-86; native-results.json:24 |
| slash/control/envelope가 owner command로 실행되지 않음 | 실제 peer fixture가 control-looking 입력을 JSON 데이터로 보내고 등록된 recipient 도구가 원 request 상태를 읽는다. owner message는 최초 1개뿐이다. | 같은 fixture:92-94,148-157; src/hub.ts:628-650 |
| stale/forged 인증과 입력 거절 | origin/bearer/body/proof/parent tamper, retired/queued/interleaved input, owner steer, directed revoke 및 실제 untrusted listener를 대조했다. | api-frozen.raw.log:23-84,252-266; API contract의 registered native 사례 |

exact input 영수증:

- request `3df0cb3e-c25e-448b-9a22-d60554842c3e`,
  activation `df38565b-4ab8-4188-8d69-c19602123356`,
  input `bda72f92-cd9f-4fe2-9c92-bdb7b5d92c26`,
  journal38, native entry `0c0c355f`.
- request `d7c52427-7acb-4337-8934-23c60b225ef1`,
  activation `6916fb59-7961-4c98-8552-65a9dd7c7d14`,
  input `bbf6f6bf-6a23-4146-af12-05b4fc70cb5c`,
  journal52, native entry `12fe3880`.
- 두 영수증의 durable session:
  `01a1bc93-9c5a-7567-bf76-5ba8e8414d49`.
  source는 모두 `agent_collaboration`이며 consumed와 quiesced=true다.

Store nextAgentInput/admitAgentInput의 FIFO, previous binding, owner revision,
pending owner 및 request/activation revision CAS를 읽었다(src/store.ts:960-1030).
Hub는 동일 conversation flight를 공유하고 actual native streaming/queue/
ownedInFlight0을 확인한다(src/hub.ts:586-660). 별도 peer steer/session router나
성공한 외부 권한을 이 검증에서 만들지 않았다.

## 기존 user/work 및 typed consumer

신규 pending-main-users는 sequence, 중복, 대화 격리, 재열기와 50k-event
사례를 통과했다. 신규 work-routing은 실제 authenticated HTTP work 시작/
report 응답 유실, cold-main source, 혼합 owner 입력, precomment, 권한 답,
질문 소유권, 일반 dialog, busy queue, disconnect ACK 사례를 통과했다.
work-routing.raw.log의 2026-11-08T19:22:00.334Z 원 trace에서 pure work
publication은 source=work_update, report_event_seq=8, terminate=true였다.
19:22:03.021Z 혼합 trace는 source=user/message_seq6, publication seq13,
terminate=false였으며 owner input_seq8의 소비와 turn.completed가 이어졌다.
본문·dialog 입력·tool-result 텍스트는 이 증거 파일에 복사하지 않았다.

permission/artifact typed source의 Store 사례는 PASS다. 두 source의 ACK를
owner 입력이나 실제 소비로 해석하지 않는다. permission exact tuple 변경,
정책 변경, duplicate continuation, denied/cancelled와 combined adapter 부재를
검사한다. artifact는 한 read-only fresh binding과 변경된 generation 거절을
검사한다. 이는 실제 294 owner outcome 또는 실제 293 PDF reader 성공이 아니다.

## 변이 감사

8개 production source 변경은 서로 다른 watched invariant를 겨냥한다.
seed276409329의 각 control exit는0이며 각 mutant 출력에 실제
`error: expect(`가 있다. compiler/import/timeout 실패는 없고 kill은8이다.
동등 변이 제외는 없으며 watcher8 / 보수적 새 사례30 =26.67%다.
mutation source와 supervisor root의 최종 Trash 영수증이 있다.
초기 실행이 기존 공용 runner rmSync 정리를 사용한 사실은 숨기지 않았다.

## 발견과 남은 범위

1. **V1 / NeedsFix / 검증자 소유:** work-routing 원 PRE 출력이 terminal
   응답의 앞부분 절단으로 누락됐다. exit0/13개 통과/POST/Trash는 실제
   출력으로 남았지만 필수 raw PRE를 대체하지 못한다. 실행 결과를
   test failure로 바꾸지도, 증거 묶음을 완전 PASS로 표시하지도 않는다.
   같은 통과 실행은 반복하지 않았다. 부모가 이 정확한 증거 누락을 인계받는다.
2. **역사적 제한:** producer red.raw.log와 type-initial.raw.log는 exit1과
   no-new-output만 남겼다. red.log에는 실제 source-origin assertion과
   PRE/POST가 있고 type-initial.md에는 진단 요약·이전 eval 참조가 있다.
   이 두 raw stub을 원 실패의 완전한 raw 출력이라고 주장하지 않는다.
   최종 typecheck의 실제 exit0 원 출력은 별도로 존재한다.
3. 실제 293 metadata/export/동일 Store eligibility/representation/reader lease,
   실제 294 access/outcome provider, B3 owner release, T7 owner ingress,
   T8 결과/outbox 및 J03~J07 공동 수락은 OPEN이다. 전체 T3/T5 완료,
   독립 gate review, Git/security gate, dev 통합을 주장하지 않는다.

접점표는 ../producer/interfaces.md이며 참조 원 승인/활성 계획/구현/manifest를
각 행에 연결한다. 실제 외부 포트를 허위 제공하지 않고 local core와 분리했다.
검증자가 해결한 제품 충돌은 없다. 부모 소유 릴리스 문서는 수정하지 않았다.
