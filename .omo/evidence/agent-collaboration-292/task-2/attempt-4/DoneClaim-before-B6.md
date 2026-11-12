# T2 DoneClaim - attempt 4, 실행 소유권 일관성

## 판정과 범위

**CONFIRMED: 현재 T2 Store의 실행 소유권 수리, 직접 검증, 지정 문서 갱신과 자체 자원 정리를 완료했습니다. 독립 T2 승인이나 전체 협업 기능 완료를 주장하지 않습니다.**

- command10, 원 checkpoint 2026-11-05T15:21:16.654Z를 유지했습니다. 실제 환경은 chatgpt-subscription / gpt-6-astra입니다. API 대체, reset, 재위임은 없습니다.
- 작업트리: ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc. 브랜치 feat/collaboration292-wave1-5b22e7fc, HEAD 2ee7792c3480abfc0bbfb033ee36734f94f212f1은 그대로입니다. commit/stage/merge/push/운영 작업을 하지 않았습니다.
- 이번 제품 변경은 src/store.ts 하나입니다. 나머지 기존 제품 5개는 attempt3 blob과 일치합니다. 기존 B1/B2 fixture는 수정하지 않았습니다. attempt1-3와 모든 실패 기록을 보존했습니다.
- 현재 Store blob: c16b2c5cd29b8c0cf6ab5fb5a932d2207cbd768a. SHA256: c9f16ecb18e4f99ff2881fd351cee06847ef5212adfc228f462c68b9ed730378. 정확한 파일 해시는 attempt-4/state.json입니다.

## 불변식과 선택

activation.requestId는 전송 상관 요청입니다. request/owner_answer는 그 요청을 실행하고, reply는 그 child의 parent를 실행합니다. parent 없는 reply에는 협업 실행 요청이 없습니다. grant.requestId는 별도의 파일 자원 귀속입니다. 완료 child, result, provenance와 원 activation/input/binding을 부모 ID로 덮어쓰지 않습니다.

src/store.ts:935의 작은 agentExecutionRequest 해석을 기존 연산들이 공유합니다. 읽기는 :1477에서 grant와 별도로 실제 실행의 취소·질문을 검사합니다. 완료 child를 다시 열거나 정상 부모 연산을 일괄 거절하는 대안은 쓰지 않았습니다. 새 테이블, 일반 workflow, dispatcher, 공유 인증 모듈은 없습니다.

## 소비자 전체 대조

| 기존 소비자 / 현재 행 | 필요한 ID와 처리 | 현재 행동 증거 |
| --- | --- | --- |
| recordAgentBinding, assertAgentBinding, agentBinding | 현재 managed input/세대 계약 유지. 원 binding과 의도된 read-only 전환을 혼동하지 않음 | 기존 binding/epoch guards, 새 steer/session 거절 |
| newAgentActivation :969, agentActivations, operation keys, result/provenance | child 상관 ID와 정확한 activation/input을 유지 | B2/B3/B4/B5의 실제 rows, 기존 Q03/Q04 |
| acceptAgentRequest :980 | logical parent/root를 공유 해석. 현재 binding/epoch, ancestry, unfinished child 및 질문 검사 | B5 다음 child 완료, pending transfer 거절, 기존 Q09 |
| begin/assert/claim/seal stage :1079/:1129 | origin은 실행 부모, source activation은 child reply. 자기 stage decision만 제외하며 다른 의존 질문은 유지 | B5 stage→claim→seal→admission→child result, retransfer allow, stale binding, active/unknown stage 취소 |
| claimAgentActivation :1242 | CAS requestRevision·상관 epoch는 child에 유지. 실행 부모의 terminal/cancel/질문은 별도 검사 | 기존 Q04/Q10/Q12, 부모 continuation 및 parentless main |
| recordAgentActivationEvidence :1274 | delivery ACK/consume/unknown은 상관 activation에 기록. current binding·session·epoch일 때만 실행 부모 상태 갱신 | unknown 부모 unresolved→exact consumed running, child 불변 |
| settleAgentActivation :1302 | 정확한 원 activation/binding/revision과 실제 settle 증거. 다른 실행을 닫지 않음 | B3 stale revision 거절, exact settle 뒤 cancelled |
| linkAgentDecision / agentRequestBlocked :1313/:1321 | 실행 부모 + 정확한 reply activation/input. parentless link는 request null. current binding/session/epoch 및 terminal/cancel 확인 | B4 waiting_owner는 부모만, steer/cancel/epoch/session 거절, parentless main child 불변 |
| prepare/commitAgentResult :1336/:1428 | 정확한 logical producer만 허용. binding/revision/epoch/질문/child/quiescence 유지. read-only context는 결과 게시 불가 | 기존 B2 prepare→commit와 5개 부정 경로, read-only result 거절 |
| cancelAgentRequest :1375 | 실행 소유 activations, 원 binding에 귀속된 reader, logical origin stage, dispatch된 read continuation을 정산. 완료 child skip은 결과 보존용이지 부모 activity 누락용이 아님 | B3, child grant reader, staging/unknown, read-only dispatch 및 steer 후 정산 |
| assertArtifactGrant :1461, raw read/release :1490/:1516 | grant는 원 request에 유지. 취소 grant 검사와 현재 실행 취소/질문 검사는 독립 | 기존 B1, 새 owner turn의 cancel_requested/cancelled grant 거절, parent cancel/question 뒤 content0 |
| createArtifactSecurityHold :1585 | resourceRef는 child result, 질문 link와 waiting_owner는 실제 parent. 같은 hold 재조회 보존 | hold 부모 link, child 불변, 중복 hold 동일 receipt |
| reviewArtifactHold :1636 | 검토는 기존 grant/scope에 대한 metadata 기록. 별도 질문이 있어도 검토 자체와 실행 허가를 혼동하지 않음 | 다른 부모 질문은 pending, review allowed이나 resume는 request_blocked |
| settle/resume/dispatch/release hold :1661/:1682/:1716/:1735 | 원 readScope activation에서 logical owner를 찾고 fresh targetBinding에도 같은 부모 fence 적용. 자기 hold decision만 제외 | 정상 단일 fresh release, parent cancel 전·후 차단, read-only child/stage/new-read/result 거절 |
| read-only exact settlement :1661 | 기존 settleArtifactRead가 targetBinding의 실제 종료 증거도 받음. 원 settledReceipt는 보존하고 기존 events에 agent.collaboration.read.settled만 추가. owner steer 뒤에도 그 옛 실행만 정산 | 잘못된 fresh input 거절, cancelled 확정, 새 owner binding 불변 |
| recordArtifactDelivery :1753, revoke grant, agentReaders, Trash :1776 | 원 delivery/resource 참조 유지. uncertain delivery와 실제 reader 종료는 별개. child/result 재작성 없음 | 기존 J04/J05 unknown/revoke/Trash, 현재 직접 suite |
| acceptCollaborationPermissionOutcome :1796 | 실제 provider outcome와 부모 request/exact reply/input/decision link를 대조. 단 한 typed intent만 저장 | 실제 Store 질문 submit→delivered→parent permission intent, 동일 receipt, child selector 거절 |

owner_answer의 실행 ID 해석은 기존 direction variant에 맞춰 exhaustive 처리했습니다. 현재 공개 T2 API에는 owner_answer activation 생산자가 없으므로 SQL로 이를 주입한 실행 증거를 만들지 않았습니다. 실제 생성/dispatch 연결은 후속 담당 범위입니다. parentless main reply는 결과를 읽고 질문을 기록할 수 있지만 완료 원 요청을 다시 열거나 협업 root를 자동 생성하지 않습니다.

## 실제 red/green와 변이

| 검사 | 실제 결과 | 증거 (task-2 기준) |
| --- | --- | --- |
| B3/B4/B5 및 관련 ownership red | 0 pass / 8 fail. 조기 cancelled, child waiting_owner, transfer_scope_changed를 관측 | attempt-4/red-ownership-excerpts.log (명시적 발췌) |
| read ownership red | 실제 제품 실패 6개, fixture 오류 1개. 잘못된 main scope는 수정했으며 제품 red로 세지 않음 | attempt-4/red-reads.log |
| session replacement red | 실제 setThread 뒤 Missing expected exception | attempt-4/red-session.log |
| 최종 직접 Store | 64 pass / 0 fail, exit0. B1/B2 및 독립 writer 3개 포함 | attempt-4/green.log |
| 최종 타입 | 같은 최종 입력의 tsc --noEmit exit0 | attempt-4/green.log |
| 실패 시드 재검증 | seed2415313341, 최종 38 killed / 0 survivors / 0 exclusions | attempt-4/mutation-recheck-2415313341.log |
| 최종 fresh mutation | seed3905212148, 38 killed / 0 survivors / 0 exclusions, control551ms | attempt-4/mutation.log, mutation.json |
| 변경 없는 외부 소비 경계 | 기존 Store/decision/security 242개 성공 증거 재사용, 재실행 없음 | unit-before-guard-strengthening.log, attempt-2/DoneClaim.md |

신규 23개 중 실제 변이를 검출한 guard는 **19/23 = 82.61%**입니다. 전체는 guard61 + 독립 writer3 + mutation driver1 =65 중 **31/65 =47.69%**입니다. 등록 수를 검출 수로 세지 않았고 timeout/crash를 성공 검출로 사용하지 않았습니다. 18개 일반 후보 중 fresh-seed12개, count/depth cap2개, 필수 조건24개를 실제 source copy에서 바꿨습니다. 개별20초, 명령600초, test driver120초 상한을 유지했습니다. before/after/line/killedBy/ms는 mutation.json에 있습니다.

두 변이 실패를 지우지 않았습니다. 첫 실패는 중복 anchor가 취소 대신 allowed/queued hold 의존성을 바꾼 것입니다. 그 실제 변이를 제외하지 않고 정확한 stage 우회 회귀를 추가했고, 취소 위치의 변이도 따로 유지했습니다. 두 번째는 새 실행 fence가 기존 B1 guard에서 grant fence 제거를 가린 것입니다. 기존 B1 시험을 바꾸지 않고 activation 없는 새 owner turn의 두 취소 grant 읽기 회귀로 각 fence를 독립 검증했습니다. 실패 로그는 mutation-failed-2415313341.log와 mutation-recheck-failed-2415313341.log입니다. 이후 같은 seed 통과와 별도 fresh seed 통과를 구분했습니다.

commands.json에 12개 실행의 실제 명령, 종료 코드, monitor와 증거 파일을 기록했습니다. clean env, 공유 heavy 슬롯, 격리 home/cache와 실행 상한을 사용했습니다. LSP는 TypeScript7.0.2의 tsserver.js 부재와 JSON용 Biome 미설치로 사용할 수 없었습니다. 설치나 억제 없이 실제 tsc를 통과했습니다.

## 접점표와 참조 버전

P0=d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8, P1=9d216b918c7c8661c2bf180ebbb9b746207c7f951a65731a036fc97faab799e7. T1 구현 기준은 위 HEAD, 현재 구현은 Store blob c16b2c5cd29b8c0cf6ab5fb5a932d2207cbd768a입니다. 불변 승인 계약 SHA256은 1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de입니다. 현재 읽은 command10 계획·보충서·수리 지시문의 실제 해시는 state.json에 별도로 기록했습니다.

| 참조 계획/구현 | 제공자 → 소비자 | 경로·이벤트·데이터 | 호환·해결 충돌·수정 소유자 | 검증 |
| --- | --- | --- | --- | --- |
| P0/P1, T1→c16b2c5c | 292 activation → Store 실행 연산 | agentExecutionRequest, parent/root, question/stage/result | child correlation과 실행 부모 혼용 해소. 기존 DTO/schema 보존. T2 소유 | B2-B5, unknown, stale, parentless |
| P0/P1, T1→c16b2c5c | 292 grant/hold → read/release/cancel | 원 grant request, 원 readScope, fresh targetBinding, agent.collaboration.read.settled | resource와 실행 소유권 분리. 기존 events/settle API의 좁은 확장. T2 소유 | B1 두 독립 fence, raw/held read, quiescence와 steer |
| P0/P1, T1→c16b2c5c; 294 계획 아래 | 294 stored outcome → 292 Store | collaborationRequestId, blockedActivationId, originInputSeq | 기존 narrow provider 소비 그대로, 실제 부모 link 재검사. T2 소유 | parent permission receipt/intent 1개 |

상대 참조 계획은293 0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f,294 9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa입니다. 상대 구현을 수정하거나 새로 검증했다고 주장하지 않습니다. 실제293 exporter/reader,294 provider, T4 managed-call, 후속 Hub/API/UI 연결은 남은 의존성입니다. bug295 상류 수정은 다음 정상 통합에서 대조하며 이번에 병합하지 않았습니다.

## 문서와 정리

CHANGELOG.md Unreleased, docs/patch-notes-next.md 개선292, task-2/docs.md를 현재 증거로 갱신했습니다. 다른 문서나 다른 개선 항목은 수정하지 않았습니다. 새 DB migration이나 배포는 없습니다.

CONFIRMED: 소유 root /tmp/zgw-t2-a4.EoNlGT, inode333617287은 lsof 출력 없음/exit1, 기록 PID28개는 조회 출력 없음/exit1이었습니다. 최종 suite의 DB close63개, 별도 migration close1개, writer CLOSED6개를 확인했습니다. 모든 실행 monitor는 terminal입니다. Finder가 정확한 /private/tmp/zgw-t2-a4.EoNlGT alias를 ~/.Trash/zgw-t2-a4.EoNlGT로 이동했고 tool 상태 completed입니다. 성공 이동을 반복하지 않았습니다. cleanup.json에 영수증을 기록했습니다.

기존 mutation supervisor의 내부 생성 사본 정리는 변경 없이 재사용했습니다. 이전 attempt root, 다른 worktree, node_modules 링크와 T1 증거는 건드리지 않았습니다. 서버·브라우저·provider listener를 시작하지 않았고 운영 DB/data/API/settings를 열지 않았습니다. 운영 홈 전체 전후 동등성 검사는 미실행이며 공유 heavy 슬롯 기록은 기존 runner를 따랐습니다.

## 자체 검토

1. 단일 책임: 기존 Store는 SQLite writer, fixture별 책임은 continuation 구성/실행 소유권/읽기 소유권입니다.
2. 경계: 기존 typed 내부 DTO를 사용하며 새 공개 parser나 untyped 전달을 추가하지 않았습니다.
3. variant: 실행 direction 해석은 exhaustive switch와 collaborationNever입니다.
4. escape hatch: any/as assertion/non-null assertion/타입 억제를 추가하지 않았습니다.
5. 방어 계층: 실제 persisted binding/session/epoch, request/hold/grant 관계만 검사합니다.
6. 추상화: 실행 해석과 읽기 fence는 여러 기존 소비자가 공유합니다. 새 framework가 없습니다.
7. 시험: actual red, 정상 끝단 상태, 정확한 부정 오류, 실제 source mutation 검출이 있습니다.
8. 인수: 새 helper는 최대2개 인수이며 기존 Store 공개 서명은 보존했습니다.
9. 중복 확인: setter/delete 직후 재조회로 성공을 합성하지 않았습니다. 검증은 여러 Store 전이 뒤 관찰 결과와 완료 영수증입니다.
10. 이름: request/activation/parent/grant/hold/settlement라는 기존 의미를 유지했습니다.
11. 로그: 제품 로그를 추가하지 않았습니다. 새 event는 취소가 소비하는 durable settle 증거입니다.

pure LOC: Store3592는 기존 SIZE_OK(공유 SQLite writer와 제한된 hunk 소유권)를 유지합니다. fixture51/182/201, guard60, mutation111입니다. 읽기 fixture201은 경고 구간이며 향후 더 늘릴 때 raw/held read로 나누는 것을 제안합니다. 이번에는250을 넘지 않아 추가 분할하지 않았습니다.

## 남은 범위와 정확한 한계

현재 요청된 Store 실행 소유권에 남은 제품 모순은 확인하지 못했습니다. 독립 검증자의 승인, 후속 adapter/dispatcher의 실제 연결과 전체 test:all/브라우저/Android/native/HTTP/PDF/OCR/provider/E2E, dev 통합·배포는 미실행입니다. 파일 metadata/digest fixture를 실제 봉인 bytes나 PDF 읽기 성공으로 확대하지 않습니다. 새 일반 owner_answer 생산자는 후속 실행 계층 소유이며 이 수리가 구현하지 않습니다. source 변경 없이 기존 외부 회귀를 반복하지 않았습니다.
