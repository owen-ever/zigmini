# T2 DoneClaim - attempt 3, B1/B2 repair

## 판정과 범위

**CONFIRMED: B1/B2 Store 수정과 구현자 로컬 검증을 완료했습니다. 전체 T2 독립 승인이나 E1 문서 인수 완료는 주장하지 않습니다.**

- command_seq10, attempt3, 최초 checkpoint 2026-11-05T15:21:16.654Z를 유지했습니다.
- 실제 환경: PI_PROVIDER=chatgpt-subscription, PI_MODEL=gpt-6-astra. API 대체, reset, 재위임은 없었습니다.
- 작업트리: ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc.
- 브랜치 feat/collaboration292-wave1-5b22e7fc, HEAD 2ee7792c3480abfc0bbfb033ee36734f94f212f1 그대로입니다.
- 기존 미커밋 T2를 보완했습니다. commit/stage/merge/push, dev/main, 서비스, 버전, 293/294 제품, CHANGELOG/docs는 수정하지 않았습니다.
- attempt-1/attempt-2와 기존 실패 로그는 그대로 보존했습니다. attempt-2/verification.md의 needs-fix는 과거 판정이며 새 승인이 아닙니다.
- bug295 upstream 81416c5b는 통지만 반영했습니다. 병합이나 무관한 재시험은 없으며 다음 정상 통합에서 web delta를 대조합니다. command10 managed-call 최초 구현은 미래 T4입니다.

## 실제 수정과 red/green

| 결함 | 최소 수정 | 실제 실패와 수정 후 결과 |
| --- | --- | --- |
| B1 | src/store.ts:1433 공통 assertArtifactGrant가 cancel_requested뿐 아니라 cancelled도 read_cancelled로 거절 | attempt-3/red.log:6-20에서 실제 cancel_requested -> settle -> cancelled revision4 뒤 Missing expected exception. attempt-3/green.log:65-67에서 같은 Store 경로가 통과하며 release event/content claim0 |
| B2 | src/store.ts:1398-1401에서 정확한 consumed child reply의 parent 관계를 인정하되 현재 binding, activation binding, target, epoch, revision, state 검사를 유지 | attempt-3/red.log:21-33에서 실제 parent running 뒤 prepare의 result_conflict. attempt-3/green.log:68-71에서 prepare -> settle -> result/manifest commit, 부모 귀속 read grant와 reply1개 |

B2의 무관한 running request, stale revision, old binding, 변경된 current binding, restore epoch도 실제 Store 호출로 거절했습니다. throws는 정확한 code를 요구합니다. 상태를 강제 SQL UPDATE하거나 관계없는 예외를 성공으로 인정하지 않습니다.

제품 차이는 기존 attempt-2 Store 대비 **두 hunk, +4/-2행**입니다. 원 Store blob 64078c58165c2069a37f0f9f0318ca084b45f913에서 d47a660447702daf5e3d61feb02dbbfd79f2cecf로 바뀌었습니다. 나머지 제품5개 blob은 attempt-2와 정확히 같습니다. source 비교는 state.json의 repair_product_diff/source_blobs에 있습니다.

이번 시험 변경은 다음 세 파일입니다.

- test/fixtures/agent-collaboration-store-repairs.ts: 실제 fixture/Store 기반 B1/B2 및 부정 경로7개.
- test/unit/agent-collaboration-store.guards.ts: 기존 guard 배열에 repair guard만 등록.
- test/mutation/agent-collaboration-store.test.ts: 기존 seeded sample/cap 변이에 B1/B2 필수 조건 변이7개와 실제 검출자 비율 단언 추가.

## 검증 결과와 재사용

정확한 전체 명령, clean env, isolated homes/caches, heavy 종류, bound, monitor handle과 exit는 attempt-3/commands.json에 있습니다. 모든 실행은 completion event로 종료를 확인했습니다.

| 검사 | 결과 | 증거 |
| --- | --- | --- |
| 수정 전 repair guards | 5 pass / 2 fail / exit1, 두 결함 실제 재현 | attempt-3/red.log |
| 현재 전체 직접 Store | 41 pass / 0 fail / exit0 | attempt-3/green.log |
| 현재 타입 | bun run typecheck, tsc --noEmit exit0 | attempt-3/typecheck.log |
| fresh source mutation | seed2215332850, 21 killed / survivors0 / exclusions0 / exit0 | attempt-3/mutation.log, mutation.json |
| 기존 Store/decision/security 소비 경계 | 이전242 pass / 0 fail 증거 재사용, 재실행 없음 | unit-before-guard-strengthening.log, attempt-2/DoneClaim.md |
| diff/범위 | git diff --check exit0, HEAD 불변, 기존 미커밋 작업 보존 | state.json, 현재 작업트리 |

직접 Store41개에는 기존 admission/ancestry/migration/unknown/hold/release/permission과 독립 writer3개가 포함됩니다. Q-03 request1/activation1/card2/grant1 및 실제 writer ID, 두 방향 result/cancel race 관찰은 현재 state.json의 db_observations에 들어 있습니다. Store 경계 성공을 native/HTTP/PDF reader/전체 협업 성공으로 확대하지 않습니다.

LSP는 설치된 TypeScript7.0.2의 tsserver.js 부재로 실패했습니다. JSON LSP용 Biome도 없습니다. 설치·타입 억제 없이 실제 프로젝트 타입 검사를 통과했습니다.

### 변이 감시 근거

기존 후보18개 중 fresh seed로12개를 고르고 count/depth cap2개를 유지했습니다. 새 필수 조건 변이7개도 같은 seed로 순서를 정했습니다. 총21개이며 control446ms, 개별 mutant20000ms, 명령600초 상한입니다. 다른 seed 재시도나 동등 변이 제외는 없습니다.

- cancel-requested-release / cancelled-release: B1 guard가 정확한 read_cancelled 누락으로 검출.
- parent-reply-excluded: B2 정상 prepare/manifest guard가 result_conflict로 검출.
- unrelated-parent-accepted: 무관한 부모 차단 guard가 검출.
- activation-binding-unchecked: changed_binding guard가 검출.
- parent-revision-unchecked: revision guard가 검출.
- current-binding-unchecked: old_binding guard가 검출.

모두 실제 src/store.ts 복사본의 조건을 바꿨으며 각 필수 변이는 해당 guard만으로도 killed였습니다. 실제 서로 다른 검출자는 **11개/전체42개=26.19%**입니다. 분모는 guard38 + writer race3 + mutation driver1이며 wrapper 반복은 제외했습니다. 새 repair7개 중 실제 검출 guard6개입니다. 등록된 guard 수를 검출 비율로 부풀리지 않았습니다. 정확한 mutation before/after/line/killedBy/ms는 mutation.json에 있습니다.

## 접점표와 참조 버전

P0=d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8, P1=9d216b918c7c8661c2bf180ebbb9b746207c7f951a65731a036fc97faab799e7입니다. 구현 기준은 T1 2ee7792c3480abfc0bbfb033ee36734f94f212f1, 현재 Store blob은 위 d47a6604 전체 값입니다. 이 해시들은 과거 승인 영수증의 참조 버전이며 새 peer 구현 완료를 뜻하지 않습니다.

| 계획/구현 기준 | 제공자 -> 소비자 | 경로/이벤트/데이터 | 호환·충돌·수정 소유자 | 현재 검증 |
| --- | --- | --- | --- | --- |
| P0/P1, T1 -> d47a660447702daf5e3d61feb02dbbfd79f2cecf | 292 Store request/grant -> read/release | assertArtifactGrant, agent.collaboration.release, cancelled/read_cancelled | C-9/N4/N5 누락 상태 복구. T2 소유. grant revoke와 completed result 의미는 유지 | B1 실제 red/green, 두 취소 조건 변이 |
| P0/P1, T1 -> d47a660447702daf5e3d61feb02dbbfd79f2cecf | 292 child reply activation -> parent result producer | prepareAgentResult/commitAgentResult, parentId/binding/manifest/grant | C-6 정상 continuation 정렬. T2 소유. unrelated/stale 접근 확대 없음 | B2 실제 최종 commit과 부정5개, 조건 변이5개 |

참조293 계획은0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f, 294 계획은9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa입니다. 공유 타입5개와 좁은 eligibility/access/outcome 소비 계약은 변경하지 않았습니다. 이전 전체 접점표는 attempt-2/DoneClaim.md에 보존했습니다. 실제293/294 adapter, managed-call, dispatcher 연결은 후속 소유자 의존성입니다.

## 정리와 실패 보존

CONFIRMED: 이번 소유 루트 /tmp/zgw-t2-a3.7W2i8u, inode333595432의 열린 파일은 없었습니다(lsof exit1, 출력 없음). 정확한 writer60182/60183/60184/60185/60186/60187 및 mutation60246 PID 조회도 출력 없이 exit1입니다. DB finally와 writer CLOSED가 실제 로그에 있고 모든 monitor가 종료됐습니다.

첫 Finder POSIX-file 전달은 -1728/exit1로 실패했습니다. 같은 inode의 /private/tmp/zgw-t2-a3.7W2i8u를 Finder 바깥에서 alias로 변환한 뒤 Trash 이동은 exit0이며 ~/.Trash/zgw-t2-a3.7W2i8u 영수증을 받았습니다. 실패와 해결을 cleanup.json에 함께 남겼고 성공 뒤 이동을 반복하지 않았습니다. 기존 mutation supervisor의 내부 복사본 정리 동작은 수정 없이 재사용했으며 남은 소유 root를 통째로 Trash로 옮겼습니다.

이전 root/실패 로그, node_modules 링크와 T1 finalization은 건드리지 않았습니다. 서비스/listener/browser/provider 자원은 시작하지 않았습니다. 운영 DB/data/API/settings를 열지 않았습니다. 운영 홈 전체의 전후 동일성 검사는 하지 않았으며 shared heavy-slot bookkeeping은 기존 실행기를 따랐습니다.

## 자체 검토

1. 단일 책임: 제품은 기존 단일 SQLite writer의 취소/결과 계약, 새 fixture는 그 두 회귀입니다.
2. 경계: 기존 typed 내부 DTO를 그대로 소비하며 새 공개 parser나 unknown 전달을 추가하지 않았습니다.
3. variant: 새로운 tagged union 분기나 누락 default를 추가하지 않았습니다.
4. escape hatch: any/as assertion/non-null assertion/타입 억제를 추가하지 않았습니다.
5. 방어 범위: 실제 저장된 request/binding/revision/epoch만 commit 경계에서 대조합니다.
6. 추상화: resumeParent는 정상/무관한 부모/오래된 continuation 시험에서 재사용합니다. 제품 helper/framework는 추가하지 않았습니다.
7. 시험: 수정 전 실제 실패, 수정 후 실제 Store/SQLite 최종 결과, 역변이 검출을 확인했습니다.
8. 인수: 새 함수는 세 인수 이내이며 기존 Store 서명을 바꾸지 않았습니다.
9. 중복 검증: 실패한 Finder 해석만 다른 방법으로 고쳤고 성공 이동을 다시 조회/실행하지 않았습니다.
10. 이름: 기존 계약의 request/activation/parent/binding/revision/cancelled 용어를 유지했습니다.
11. 로그: 제품 로그를 추가하지 않았습니다. 시험 출력은 실제 상태 영수증이며 홈 경로는 ~로 정규화했습니다.

단순 비공백/비행주석 기준 pure LOC는 새 fixture117, guards56, mutation68입니다. Store3530은 기존 SIZE_OK(단일 SQLite writer와 고정 hunk 소유권)를 유지합니다. 이번 보완에서 기존 큰 파일을 무관하게 분할하지 않았습니다.

## 미완료 인수와 범위 밖

이 구현자에게 배정된 B1/B2 수정·직접 검증·현재 영수증은 완료했습니다. 부모의 새 독립 검증과 별도 문서 담당자의 E1/CHANGELOG/패치 노트 인수는 아직 이 보고서가 확인하지 않았습니다. 현재 state.json에도 별도 남은 항목으로 표시했습니다.

전체 test:all, Android, 브라우저, 실제 파일 봉인/PDF/OCR/native/provider/HTTP, dev 통합·배포는 미실행이며 이 Store 보완의 완료 주장에 없습니다. 기존 raw 실패와 독립 needs-fix를 지우거나 [~]를 요구 충족으로 해석하지 않았습니다.
