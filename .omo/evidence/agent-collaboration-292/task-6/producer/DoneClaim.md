# T6 작성자 인계

**LOCAL_CORE_CONFIRMED / FULL_JOINT_NOT_READY**

CONFIRMED: 이 파일은 소스·시험 freeze, 모든 실행 종료, 소유 자원 정리와
manifest 작성 뒤 마지막으로 작성했다. 이후 제품·시험·증거를 편집하지 않는다.
실제 실행 모델은 `chatgpt-subscription/gpt-6-astra`였다. 계정 라벨을 추정하지
않았다. 설치·paid API·재위임·운영 DB/API·commit/merge/push/배포는 하지 않았다.

## 고정 입력

- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-admission-5b22e7fc`.
- 브랜치: `feat/collaboration292-admission-5b22e7fc`.
- 기준 commit: `136036896203db74f661c2dd6adb8894b61dceb8`.
- 기준 tree: `b8872215a7d14185a55df1069fb8833745a93dd6`.
- 최종20개 소스·시험 파일: `source-manifest.json`.
- manifest SHA-256:
  `c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0`.
- 원 승인 계획:
  `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- 활성 계획:
  `c043f1d0a6d93b5f046e3a160acc3b4989132a05dfc7450c40dc7a3db1fc6d92`.
- 승인 제안 전체:
  `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- 실제 SDK: omo-ai5.1.51, senpi2026.10.27-1, 고정5.1.51-zgw.4 경로.
  실제 package/agent-session.js hash와 부모 resource wrapper hash는 manifest에 있다.

부모 workspace와 node_modules symlink는 보존했다. 새 implementation commit은
없으며 기준 commit과 미커밋 파일 hash를 구현 출처로 함께 사용해야 한다.

## 완료한 로컬 행동

1. Hub의 기존 prompt 경로에 authored input을 통합했다. owner command만
   해석하고 peer/control-looking text는 JSON data로 전달한다. 별도 session
   router나 peer steer를 만들지 않았다.
2. Store FIFO 선택, owner 우선순위, request/activation revision과 previous
   binding CAS를 연결했다. native binding 대기 중 generation 변경은 queued를
   보존하며 prompt하지 않는다.
3. user/work_update를 보존하고 agent_collaboration, agent_tool_permission,
   collaboration_artifact_read를 journal/source/소비/settle/recovery에서
   구분한다. peer-only 입력의 user fallback을 제거했다.
4. 실제 native clientInputId와 저장된 entry/durable session을 소비 영수증으로
   기록한다. ACK, 같은 본문, 다른 ID, 이전 settle을 소비로 바꾸지 않는다.
   activation.inputSeq는 실제 main.input journal을 가리킨다.
5. T5 trusted binding을 실제 request/root/activation context와 맞췄다.
   peer 파일 도구는 실제 transcript input으로 capability를 확인한다.
6. 292 dispatcher의 permission outcome consumer와 한 번의 continuation
   배정을 구현했다. exact decision/revision/operation/continuation/request/
   activation/input/lifecycle/authority/policy를 재검사한다.
7. artifact-read의 기존 Store CAS와 단일 read-only fresh binding을 공통
   journal/prompt에 연결했다. 실제 document/owner adapter 부재는503이며
   단독 모드나 owner 입력으로 우회하지 않는다. 실제 PDF release 성공은 아니다.
8. 공통 directed policy를 별도 작은 admission 모듈에서 HTTP와 dispatcher가
   함께 사용한다. 기존 T5 queued-only fixture는 실제 owner barrier를 추가해
   본래 API 의무를 유지했다. mutation anchor 한 개만 실제 이동 위치로 맞췄다.

주요 앵커: `src/hub.ts:545,586,2184,2188`,
`src/store.ts:960,990,1868,1973,1990,2000,2482`.

## 직접 증거

| 검사 | 결과 | 원 증거 |
| --- | --- | --- |
| 변경 전 직접 RED | 실제 peer-only source가 user로 잘못 해석됨, exit1 | red.raw.log |
| 지정 unit+contract 명령 | 23 pass / 0 fail, exit0 | direct-frozen.raw.log |
| bun run typecheck | exit0 | type-cleanup-final.raw.log |
| bun run test:mutation agent-collaboration-admission | seed276409329, controls8 exit0, assertion kills8, survivors0 | mutation-cleanup-final.raw.log, mutation-results.json |
| 직접 영향 API unit+native 회귀 | 32 pass / 0 fail, exit0 | api-frozen.raw.log |
| git diff --check | exit0 | source freeze 실행 기록 |

watcher8 / 보수적으로 센 새 사례30 = 26.67%다. 실제 production source를
변이시켰고 compiler/import/timeout 실패를 kill로 세지 않았다. 동등 변이 제외는
없다. 일반 test/CI에 mutation을 추가하지 않았다.

`native-results.json`과 `../frames.jsonl`은 실제 등록 SDK/확장, HTTP, Hub,
Store와 localhost scripted inference를 연결한 증거다.

- owner barrier 동안 요청2개 queued, target peer prompt0.
- owner release 뒤 첫 input만 실행, 첫 settle 뒤 두 번째 FIFO input 실행.
- 첫 prompt ACK를 실제 transport에서 보류한 동안 consumed entry를 확인.
- 실제 이전 owner settle frame을 재전달해도 현재 peer를 정산하지 않음.
- 실제 bind 응답 barrier 중 gateway generation 변경 뒤 세 번째 요청 queued,
  추가 target prompt0.
- 같은 본문의 다른 실제 inputId는 소비 증거가 아님.
- 같은 conversation의 중복 agent_start0.
- 두 입력의 clientInputId/activation/inputSeq/native entry/durable session/
  generation/source/quiescence가 하나의 영수증으로 연결됨.

최종 native 원 inputSeq는38/52, consumed entry는0c0c355f/12fe3880이다.
이 값은 시험 실행에서 관찰한 값이지 다음 counter를 예측한 값이 아니다.
permission/artifact의 직접 Store 사례는 로컬 원자성 증거이며 실제294 owner
producer 또는 실제293 PDF reader 성공의 대체 증거가 아니다.

## 정리와 알려진 검증 제한

`../cleanup.json`, `resources.json`과 각 raw log에 실제 PRE/POST를 남겼다.
모든 monitor는 종료했다. 소유 process/listener/queue/root는 남지 않았다.
마지막 native port60805/60806/60807은 닫혔고 실제 owned process cleanup의
remaining 목록은 비었다. source·raw failures·parent symlink는 보존했다.

최종 mutation은 source root와 supervisor root
`/tmp/zgw-mutant-run-c3nbLL`, command root를 Trash로 옮겼다.
이전 변이 실행은 기존 공용 runner의 removeTemp가 supervisor 디렉터리를
rmSync로 정리했다. 이 사실과 원 결과를 숨기지 않았으며, 최종 실행에서는
시험 소유 finally가 먼저 해당 root도 Trash로 옮긴다. 공용 runner는 수정하지
않았다. 최종 타입/변이의 raw 종료·Trash 영수증을 참조한다.

LSP는 TypeScript7에 tsserver.js가 없고 JSON용 biome도 설치되지 않아 사용할
수 없었다. 설치하지 않았다. 실제 전체 tsc 통과를 타입 증거로 사용한다.
기존 큰 Hub/Store/bridge의 전면 분할은 승인된 좁은 소유 범위 밖이라 하지
않았다. 새 admission 모듈43 pure LOC, 새 guard223 pure LOC다.

## 남은 외부 포트와 부모 책임

정확한 타입·소유자·경로·호환 대조는 `interfaces.md`에 있다.

- 실제294 `CollaborationAuthority.provider` 및 그
  `access(tx,agentId)` / `permissionOutcome(tx,decisionId)`.
  현재 required provider 부재는 authority_adapter_required503이다.
- 실제 등록 document/owner adapter의
  `artifactReadAdmission(hold:ArtifactSecurityHold):CollaborationGate`.
  현재 미제공이므로 document_representations_unavailable503이다.
  기존 view reader도 document_representations503이며 PDF 성공 수락은 OPEN이다.
- 실제293 metadata/export/same-Store eligibility/representation/final-release
  fence와 reader lease.
- B3 owner release, T7 실제 owner purpose ingress/질문 생산, T8 explicit
  result/terminal/outbox 및 전체 recovery 공동 수락.

전체 T3/T5 완료, 실제293/294/J03~J07, 독립 검토, dev 통합은 주장하지 않는다.
부모 검증 노드는 pending-main-users/work-routing과 독립 검토를 수행한다.
API32/0은 같은 source hash에서 재사용할 수 있다. 부모가 CHANGELOG와 patch
notes 및 최종 Git/security gate를 소유한다. 이 작업은 그 파일들을 편집하지
않았으며 gateway work-completion 메시지를 보내지 않았다.

## 자체 검토

1. 책임: Hub는 native 실행, Store는 원자 장부, admission 모듈은 공유 정책이다.
2. 경계: 기존 strict HTTP parser와 trusted native binding을 유지했다.
3. variant: 다섯 MainInputSource를 명시적으로 처리하고 peer를 owner로 내리지 않는다.
4. escape: 새 타입 억제나 any/non-null assertion을 추가하지 않았다.
5. 방어 계층: native/current-binding/revision 검사는 실제 경계 불변식이다.
6. helper: shared policy만 추출했고 별도 scheduler/authority framework는 없다.
7. 시험: RED, 실제 native positive/negative와 source assertion kills가 있다.
8. 매개변수: 공통 prompt는 세 인수이며 옵션은 여러 실제 admission 호출이 공유한다.
9. 중복 확인: 파일 patch 성공을 다시 읽어 확인하지 않았고 cleanup receipt를 사용했다.
10. 이름: source·binding·activation·receipt 개념을 구별했다.
11. 로그: 안정 code/구조화 identity를 기록하며 실제 대화·secret은 보존하지 않았다.

선택한 설계는 기존 Hub와 Store 한 곳의 공통 admission이다. 별도 peer session,
active owner steer, 새 권한 원장, 없는 reader/authority의 성공 fallback은
채택하지 않았다. 로컬 core 완료와 남은 실제 외부 공동 수락은 별개다.
