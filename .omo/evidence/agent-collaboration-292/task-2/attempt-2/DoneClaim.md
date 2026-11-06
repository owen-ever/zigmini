# T2 DoneClaim - attempt 2

## 판정과 범위

**DoneClaim: 구현 및 로컬 직접 검증 완료.** 독립 검증 승인이나 전체 협업 기능 완료를 뜻하지 않습니다.

- 최초 checkpoint는 `2026-11-05T15:21:16.654Z`, attempt는 2입니다. 첫 시도 자료와 실패 로그를 보존했습니다.
- 구현 지시는 command_seq6이며 host_restart 뒤 command_seq8로 같은 실행을 이어갔습니다. worker 중복 실행, 서비스 재시작, 모델 reset/API 호출은 없었습니다.
- 최종 상태 기록은 `2026-11-05T16:28:41.561Z` (2026-11-06 01:28:41 KST)입니다. command8 재개 때 실제 환경은 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`였습니다.
- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc`. 브랜치: `feat/collaboration292-wave1-5b22e7fc`.
- HEAD는 T1 `2ee7792c3480abfc0bbfb033ee36734f94f212f1` 그대로입니다. commit/push/merge, dev/main, 버전과 릴리스를 변경하지 않았습니다.

## 선행 조건과 계약 버전

CONFIRMED: T1 finalization의 실제 commit object, HEAD, 25개 committed path 집합, verification의 일곱 source blob을 대조했습니다. source의 HEAD diff도 없었습니다. T1 독립 판정은 confirmed이며 기본 보안검사 영수증은 exit0, baseline revision4, freshness verified, findings0입니다. 재실행하지 않았고 T2 보안검사 성공으로 확대하지 않았습니다. 정확한 값은 `state.json`의 t1에 있습니다.

CONFIRMED: 진행 계획의 T1 체크박스를 미완료로 되돌린 메모리 사본이 검토 해시와 일치했습니다. `wave1-t2.md`와 integration `task-2/scope-resolution.json`이 추가한 공유 hunk를 적용했습니다. 첫 시도의 B1/B2 범위 차단은 해소됐습니다.

- P0 원 계획: `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- P1 검토 계약: `9d216b918c7c8661c2bf180ebbb9b746207c7f951a65731a036fc97faab799e7`.
- 진행 계획: `92b4e20e61774ab096f130f5e238c16b554734e9525a972850345afc9c6d6865`.
- 보충서: `8fb5028b68d0fc4a03b38d4171caf89daae3c307bf3bfcf1c2afa02a53277a5c`.
- 불변 승인문: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- 상대293 계획: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- 상대294 계획: `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`.

## 변경 파일

제품 파일은 여섯 개입니다. 최종 SHA256/Git blob과 시험11개 목록은 `state.json`에 있습니다.

- `src/agent/collaboration-types.ts`: 요청/활성화/결과/stage/grant/typed intent와 동기 소비 포트. AgentAccessView는 승인된 다섯 필드만 요구하며 294 counter나 가짜 epoch를 만들지 않습니다.
- `src/store.ts`: 원자 migration과 기존 decisions CHECK 확장, 실제 SQLite 관계/고유성, admission, binding/생애, stage, result/reply/cancel CAS, grant revoke, reader/hold/review/settle/resume/release, permission outcome 소비.
- `src/security-allow.ts`: artifact hold와 별도 review/content-release 영수증. detector와 canonicalSecurityValue는 변경하지 않았습니다.
- `src/protocol.ts`: DecisionInfo.answerRoute에 collaboration_stage만 추가.
- `src/security-check.ts`: 기존 message/answer record 타입으로 소비 범위를 좁힘. Store legacy selector는 artifact를 제외하며 별도 typed accessor로 읽습니다.
- `src/decisions.ts`: gateway-owned stage decision을 기존 native 정산/일반 답 projection에서 구분. owner 인증/HTTP ingress/dispatcher는 구현하지 않았습니다.

직접 시험은 `test/unit/agent-collaboration-store.test.ts`, `.guards.ts`, `test/mutation/agent-collaboration-store.test.ts`와 허용된 `test/fixtures/agent-collaboration-store*`만 사용합니다. 그림자 Store가 아니라 제품 Store와 실제 SQLite를 실행합니다.

## 직접 수락 증거

| 계약 | 제품 근거 | 직접 관찰 |
| --- | --- | --- |
| Q-03 원자 admission/중복 | `src/store.ts:969` | 독립 프로세스 두 개. 첫 BEGIN IMMEDIATE/LOCKED 뒤 두 번째 ATTEMPT를 관찰하고 첫 writer를 해제. request1, activation/input1, 양쪽 카드2, read grant1, 동일 receipt. 변경 payload 충돌. `unit.log:70`, `state.json`의 db_observations |
| Q-09 ancestry/child | `src/store.ts:969`의 ancestry CTE/partial UNIQUE | A-B-C-D-E-F 6 request/5 peer calls, 조상 호출 거절, 미완료 child1. 완료한 child의 정확한 reply binding에서 다른 child 접수. count4/depth2 삽입 변이 검출 |
| Q-04/10 전달/재시작 | `src/store.ts:1224,1257` | consumed 이후 늦은 ACK/unknown이 결과를 되돌리지 않음. activation/export/release unknown은 reopen 뒤 새 claim/replay 없음 |
| Q-06/07 결정 의존성 | linkAgentDecision/agentRequestBlocked | 실제 pending decision을 연결한 요청의 terminal 결과 거절. artifact review와 실제 release를 별도 상태로 보존 |
| Q-11 result/reply/cancel | `src/store.ts:1312,1351` | result와 cancel 각각 선행하는 독립 writer 경합. terminal winner1, 취소 선행 시 result/reply0. active cancel은 exact settle 전 cancel_requested 유지 |
| Q-12 lifecycle | recordAgentBinding/advanceAgentLifecycle/claimAgentActivation | 파일 없는 queued 요청도 restore epoch를 넘지 못함. 수정 전 실패 보존. 옛 grant 거절, clone grant0 |
| migration rollback | Store 생성자 협업 transaction | 마지막 index DDL conflict 뒤 협업 tables0, 과거 event/decisions CHECK 보존. fault 제거 후 migrate/reopen 성공 |
| J03 stage/authority | `src/store.ts:1112,1143` | bytes 전 artifact0, owner allow 뒤 ready만 생성. stage revision 충돌/unknown 재claim 거절. 같은 SQLite transaction의 source eligibility 검사, revoke 선행 시 request/grant0 |
| J03/J05 사본/철회 | `src/store.ts:1487` | commit한 downstream 사본은 source revoke로 지워지지 않음. revoke 선행이면 downstream grant0. 한 stage의 다른 request 재사용 거절. completed 결과는 grant revoke 뒤 유지 |
| J04 hold/continuation | `src/store.ts:1532,1583,1619,1652` | review는 content0/queue0, exact settle 없으면409. resume 중복은 조회, fresh binding은 하나. deny/cancel/steer/scan 변경/revoke가 옛 allowance를 우회하지 못함 |
| J05 release/정리 | claimAgentArtifactReadRelease/claimArtifactRelease/trashAgentArtifact | raw/held release와 revoke 양쪽 순서. helper/lease 정산 전 Trash 거절, digest/key tombstone 보존. release unknown 뒤 exact receipt만 단조 반영 |
| N6 permission | `src/store.ts:1729` | 테스트 SQLite 제공 원장의 실제 outcome, decision/link/input/policy 재조회. 같은 outcome intent1, 변경 상관관계 충돌. owner input 위장 없음 |
| 기존 보안 재시작 | Store legacy selector/MessageGuard | 실제 artifact hold가 있는 DB를 재열고 MessageGuard를 구성해도 artifact가 failed/unconfirmed로 바뀌지 않음 |

eligibility/access/outcome 제공 행은 Store 경계 시험용 SQLite fixture입니다. 실제293 exporter/reader 또는294 authorizer의 결합 성공이 아닙니다. 파일 봉인, owner HTTP 자격, native 입력/문서 서비스 실제 실행은 후속 담당 범위입니다.

## 명령과 검증 결과

전체 실제 명령과 clean env, heavy 종류, 300초 단위/타입 상한, 600초 변이 상한, 핸들/종료 코드는 `commands-attempt2.json`에 있습니다. 각 명령은 별도 heavy 슬롯과 completion monitor를 사용했습니다.

- 최종 직접 Store: `bun test test/unit/agent-collaboration-store.test.ts`, **34 pass / 0 fail / exit0** (`unit.log:80`).
- 기존 관련 Store/decision/security: **242 pass / 0 fail / exit0**. 직접 시험과 합친 276 pass 기록은 `unit-before-guard-strengthening.log`입니다. 이후 단언만 강화했으므로 기존 회귀는 반복하지 않았습니다.
- 최종 `bun run typecheck`: **exit0**, `typecheck-exact-dto.log`. 이전 입력의 타입 로그만으로 완료를 주장하지 않습니다.
- 새 seed **3100350994**: 후보18 중 무작위12개와 필수 count/depth cap2개, **14 killed / survivors0 / exclusions0 / exit0**. control294ms, mutant bound20000ms. `mutation.log:8-10`, `mutation.json`.
- 감시 비율: **31/35 = 88.57%**. guard31, 독립 race3, mutation driver1. wrapper 반복 실행은 새 case로 세지 않았습니다.
- 실패 seed **1006838813**의 survivor1은 ready stage의 stale revision 단언 누락이었습니다. 원 실패를 보존하고 동일 seed에서14 killed/0 survivors로 재확인한 뒤 새 seed를 실행했습니다.

host_restart 후 동일 worker/기존 핸들과 영수증을 재사용했습니다. 최종 runtime gate 뒤의 제품 변경은 TypeScript 선언뿐입니다: 동기 provider 반환을 undefined로 제한하고 AgentAccessView의 불필요한 convId 요구를 제거했습니다. 실행문/변이 영역은 같으며 최종 타입 검사가 두 변경을 확인했습니다. 단위/변이를 다시 실행하지 않았습니다.

LSP는 TypeScript7.0.2에 tsserver.js가 없어 실패했고 JSON LSP용 Biome도 없었습니다. 설치나 억제 없이 프로젝트 tsc로 검사했습니다. 초기 red, syntax/nullable 진단, 생애 회귀 실패, 변이 생존은 원시 로그 또는 명시된 `failure-excerpts-attempt2.log` 발췌로 보존했습니다.

## 접점표

각 행의 P0/P1은 위 전체 해시에 고정됩니다. 모든 행의 구현 기준은 T1 `2ee7792c3480abfc0bbfb033ee36734f94f212f1`이며 변경 blob 전체는 state.json에 있습니다.

| 계획/기준 -> 변경 blob | 제공자 -> 소비자 | 경로/데이터 | 호환·수정 소유자 | 직접 사례 |
| --- | --- | --- | --- | --- |
| P0/P1, T1 -> `64078c58165c2069a37f0f9f0318ca084b45f913` | 292 Store -> 후속 router/Hub | request/activation/result/grant/stage와 typed durable events | additive. T2 단일 writer. MainInputSource/dispatcher는 후속 담당 | Q-03/04/06/09/10/11/12 |
| P0/P1, T1 -> `72a24c350da2d2182b9cb1858db82c736f110ad7` | 293 eligibility/294 access/outcome -> 292 | 같은 DB의 동기 소비 포트와 정확한 DTO | 소비 타입만 구현. 실제 상대 SHA/adapter 결합은 미완료 | J03/J06 |
| P0/P1, T1 -> `5389dd02f132c48f4414b9cb97b61dd681d2aa67` / `1173c400c4d84508229d03d1f6942c524c8f1c40` | artifact hold -> legacy MessageGuard | shared union/legacy selector/typed accessor | B2 해소. detector/allowlist 불변. T2 배정 hunk만 | J04/J05, legacy restart |
| P0/P1, T1 -> `c8efd4fc8b4c651b3fe599c68013818e95ddfd84` / `649e2707623cb76d6f5c2e9161beca8973baa768` | Store decision -> protocol/DecisionService | collaboration_stage와 purpose projection | B1 해소. owner ingress/auth는 후속 소유 | stage 일반 답 차단, decision 회귀 |

## 정리와 적대적 확인

CONFIRMED: `cleanup.json`에 정확한 경로/inode, 열린 파일 조회, Finder 성공 영수증과 command8 복구 확인이 있습니다. 자체 루트 `/tmp/zgw-collab-t2-attempt2.nFnrul`(inode332772253), 최종 DTO 타입 루트 `/tmp/zgw-collab-t2-type-final.cmbqRx`(inode333396370)는 열린 파일이 없는 상태에서 폴더 전체를 macOS Trash로 옮겼습니다. 첫 이동은 복구 뒤 원 경로 부재와 정확한 Trash 항목 존재도 확인했고 반복하지 않았습니다.

writer PID22443/22444/22448/22449/22450/22452는 실제 로그 값이며 command8의 정확한 PID 조회에서 남아 있지 않았습니다. 기존 bash19/20/24/25/27 핸들과 최종 DTO bash34는 exit0입니다. 일반 process scan 하나나 [~]만으로 cleanup을 판정하지 않았습니다. 운영 DB/API/settings, native/provider/browser는 사용하지 않았습니다. 운영 홈 전체 전후 동일성을 검사했다고 주장하지 않습니다.

| 적대적 항목 | 근거 |
| --- | --- |
| stale_state | T1 source/HEAD와 계획 hash, stale binding/revision/epoch/representation, command8 실제 핸들 |
| dirty_worktree | 제품6개와 허용 시험11개만 변경. T1 receipt/node_modules 보존. commit/dev 반영 없음 |
| misleading_success_output | SQL rows/ID 관계와 독립 writer 단언. callback 반환이나 PASS 문자열만으로 성공 주장 없음 |
| schema/input malformed | late DDL rollback, payload/key/parent/revision 거절. 실제 SQLite 사용 |
| cancellation/late delivery | 양방향 result/cancel race, exact settle, consumed/unknown/ACK/release 단조성 |
| fixture timeout/cleanup | trigger 전에 barrier/exit 구독, bounded deadline, DB close/child exit/Finder receipt. 성공 대기 sleep/polling 없음 |
| 웹 prompt injection/시각 QA/실제 provider 장애 | Store lane 밖이며 미실행. 해당 성공 주장 없음 |

## 자체 검토

1. 책임: 기존 Store의 단일 SQLite writer와 협업 durable 계약이며 새 권한 DB/dispatcher/session manager는 없습니다.
2. 경계: Store는 내부 typed DTO를 받습니다. 공개 HTTP/model parsing은 후속 작업이며 provider는 동기 반환 타입입니다.
3. variant: source/authority/outcome은 명시 variant로 구분하고 비정상 variant는 오류로 끝납니다.
4. escape hatch: 신규 any/as assertion/non-null assertion/타입 억제를 추가하지 않았습니다.
5. 방어 범위: 저장 상태와 외부 제공 revision/생애를 commit/release 경계에서 검사합니다.
6. 추상화: 공용 helper는 여러 저장 연산/시험에서 재사용하며 별도 framework는 없습니다.
7. 시험: 실제 Store/SQLite, 독립 writer, source mutation을 사용했습니다. prose 고정 시험은 없습니다.
8. 인수: 새 Store 명령은 요청 DTO/current binding/provider의 세 인수 이내입니다.
9. 중복 확인: 일반 setter/delete 확인 코드는 추가하지 않았습니다. 복구 후 경로/PID 확인은 command8의 명시 요구입니다.
10. 이름: 새 상태/grant/binding은 승인 계약 용어를 따릅니다.
11. 로그: 제품 로그는 추가하지 않았습니다. 관찰 출력은 시험 전용이며 증거의 홈 경로는 ~로 정규화했습니다.

collaboration-types는240 pure lines로 경고 구간이며 다음 확장 전 분리 검토가 필요합니다. 기존 Store/decisions/security-check는 이미 큰 파일입니다. 이번 명시 transaction/공유 hunk 소유권을 지켰고 Store SIZE_OK는 단일 writer와 고정 편집 경계를 근거로 남겼습니다. 무관한 파일 분할은 하지 않았습니다.

## 남은 담당 단계

**T2 구현자 범위의 미완료 항목과 외부 계약 차단은 없습니다.** 독립 검증과 CHANGELOG/패치 예정 노트 갱신은 부모가 별도 배정한 담당 단계입니다. 첫 시도 verification은 이전 판정이며 새 독립 승인으로 읽지 않습니다.

293/294 실제 서비스 결합, owner 인증/HTTP ingress, router/Hub/native dispatcher, 실제 파일 봉인/문서 reader, 전체 suite/native/browser 수락, dev 통합/배포는 이번 완료 주장에 없습니다. 상대 구현 완료를 주장하지 않습니다. 참조 버전과 해결한 공유 충돌은 위 접점표 및 state.json에 있습니다.
