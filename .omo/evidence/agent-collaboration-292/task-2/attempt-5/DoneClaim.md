# T2 DoneClaim - attempt5 / command12 / B6

## 현재 판정

CONFIRMED (구현자 로컬): B6 released-before-fresh-settlement 결함의 실제 red/green, 현재 직접 Store·타입·fresh source mutation, 지정 문서와 자체 정리를 마쳤습니다. 독립 T2 승인이나 전체 협업 완료는 주장하지 않습니다. 원 checkpoint는 2026-11-05T15:21:16.654Z입니다.

실제 runtime은 chatgpt-subscription / gpt-6.1-sol입니다. 작업트리는 ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc, 기존 브랜치는 feat/collaboration292-wave1-5b22e7fc, HEAD는 2ee7792c3480abfc0bbfb033ee36734f94f212f1입니다. 위임·commit·merge·push·운영 API·reset·서비스 조작은 없습니다.

## 최소 제품 수리

src/store.ts:1397-1399의 dispatch된 read 조회에서 delivery state <> released 조건 한 줄만 제거했습니다. dispatch receipt가 있는 실행은 content 전달 상태와 무관하게 exact fresh settle event를 기다립니다. 기존 settleArtifactRead는 targetBinding의 정확한 digest/input/continuation과 ownedInFlight=0, reconciled=true를 검증합니다. 원 settledReceipt는 fresh 종료 증거가 아닙니다. 이미 fresh settle event가 있으면 기존 NOT EXISTS가 해제되므로 영구 cancel_requested가 되지 않습니다.

현재 Store blob은 e997b98389f541828d4c5add637e360463ce2b4e, SHA256은 f49e3ae750c956be45383a48ce4d15a251758a5df62e9b860efc450aafdca6e0입니다. 삭제한 조건을 메모리에서 역적용한 SHA256은 attempt4의 c9f16ecb18e4f99ff2881fd351cee06847ef5212adfc228f462c68b9ed730378과 같습니다. 다른 제품5개와 continuation/ownership/guard fixture3개 해시도 attempt4와 일치합니다. 나머지 B1-B5/E1 수리를 다시 구현하지 않았습니다.

## 실제 결과

| 검사 | 관측 | 증거 (task-2 기준) |
| --- | --- | --- |
| 수정 전 B6 | 1 pass / 1 fail, released + fresh settle0에서 actual cancelled / expected cancel_requested | attempt-5/red.log |
| 수정 후 동일 회귀와 직접 Store | 66 pass / 0 fail, exit0 | attempt-5/green.log |
| 프로젝트 타입 | tsc --noEmit exit0 | attempt-5/green.log |
| 새 무작위 실제 source mutation | seed1269161140, 40 killed / 0 survivors / 0 exclusions / 0 timeouts, control627ms | attempt-5/mutation.log, mutation.json |
| 실제 감시 비율 | 전체33/67=49.25%, 기존 추가분21/25=84%, 이번 B6 2/2=100% | attempt-5/mutation.json |
| 자체 정리 | 모든 monitor terminal, writer6개 종료, lsof 열린 핸들0, 소유 root 전체 Finder Trash exit0 | attempt-5/cleanup.json |

B6 두 회귀는 실제 parentHold → queueParentRead → dispatchArtifactRead → claimArtifactRelease → recordArtifactDelivery(released)를 만듭니다. 실제 fresh settle event0을 확인한 뒤 부모를 취소합니다. 원 binding, 새 owner binding, 틀린 fresh input, ownedInFlight1, reconciled=false를 정확한 artifact_read_not_settled로 거절합니다. 잘못된 증거 뒤에도 재취소는 cancel_requested이고, 정확한 fresh settle 뒤에만 cancelled입니다. 다른 회귀는 취소 전에 이미 fresh settle이 있는 경우 즉시 cancelled를 확인합니다. 두 경로 모두 완료 child/result, 원 settledReceipt와 새 owner binding이 그대로입니다. SQL 상태 주입, sleep, unrelated-error 허용 단언은 없습니다.

cancel-misses-released-fresh-read 변이는 실제 잘못된 SQL delivery 필터를 복원하며 B6 false 회귀의 상태 단언으로 killed입니다. cancel-ignores-fresh-settlement는 settle event의 holdId 매칭을 깨며 B6 true 회귀로 killed입니다. 기존 cancel-misses-steered-read도 삭제한 줄 대신 동일 조회의 NOT EXISTS anchor에 dispatch-only 필터를 삽입하도록 갱신했고 기존 steer guard가 검출했습니다. 변이를 제거하거나 제외하지 않았습니다.

일반 샘플의 기존 logical-flip 하나는 기존 Q-09 guard의 parent.id TypeError로 killed입니다. 이를 B6 검출로 세지 않았고 새 B6 두 변이의 근거는 정확한 상태 불일치입니다. 전체 timeout이나 child crash verdict는 없습니다.

## 증거의 정확한 한계

red.log는 전체 red 출력에서 HOME을 ~로 바꾸고 상태 glyph를 PASS/FAIL로 표기했습니다. green.log는 관측 B6 줄과 최종 터미널 화면이며 전체 raw unit log가 아닙니다. mutation.log는 전체 bash_output capture이고 mutation.json에40개의 실제 source before/after/line/killedBy/ms를 보존했습니다. 새 검증에 과거 green을 대신 쓰지 않았습니다. attempt4 원본과 모든 과거 실패는 수정하지 않았습니다.

B1-B5/E1 독립 확인은 attempt-4/verification.md의 승인된 부분을 재사용합니다. 그 문서의 B6 REJECT도 과거 판정으로 그대로 남아 있습니다. 기존 소비자 전체 대조와 접점은 attempt-4/DoneClaim-before-B6.md, 변경 없는 외부 소비 회귀242개는 unit-before-guard-strengthening.log를 재사용합니다. 이를 재실행했다고 주장하지 않습니다.

## 접점표

P0=d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8, P1=9d216b918c7c8661c2bf180ebbb9b746207c7f951a65731a036fc97faab799e7, 불변 승인문=1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de는 기존 검토 기준입니다. B6 brief SHA256=a23f5f46755d05c7d02f7f0ef485642c648c878d804b384bd997e62155ea5c36입니다.

| 참조 계획·구현 | 제공자 → 소비자 | 경로/API/이벤트/데이터 | 호환·충돌·수정 소유자 | 검증 |
| --- | --- | --- | --- | --- |
| P0/P1, T1 HEAD2ee7792c; Store c16b2c5c→e997b983 | 292 hold dispatch + exact settle → 292 cancel | src/store.ts:1397-1399, settleArtifactRead, agent.collaboration.read.settled, holdId/targetBinding | delivery와 quiescence 혼용만 해소. DTO/API/schema 그대로. T2 소유 | B6 false/true와 source 필터 복원·settle 무시 변이 |
| 같은 계획·구현;293 참조 계획0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f | 293 snapshot/export/eligibility/reader → 후속292 T4 managed-call | 기존 Store reader/hold/resourceRef와 향후 adapter | 293 제공 SHA는 아직 없음. 소유권 변경 없음. B6의 의존 대기 아님 | 기존 B1-B5/E1 재사용;293 adapter 실제 연결은 후속 범위 |

294 참조 계획은9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa입니다. 상대 구현을 새로 검증하거나 수정하지 않았습니다. T3/T4를 시작하지 않았고 전체293 완료를 기다리지 않았습니다. bug295 상류 통합도 수행하지 않았습니다.

## 실행과 정리

attempt-5/commands.json에 실제 명령, clean env, 격리 home/cache/TMPDIR, heavy 슬롯, 상한, monitor/exit를 기록했습니다. unit/type 및 mutation은 순차 실행했습니다. LSP는 TypeScript7.0.2의 tsserver.js 부재, JSON은 Biome 미설치로 실패했습니다. 설치·타입 억제 없이 실제 프로젝트 타입 검사는 통과했습니다. LOC 측정의 첫 두 awk 정규식 오류는 숨기지 않았고 문자열 정규식으로 고쳐 유효한 수치를 얻었습니다.

소유 root /tmp/zgw-t2-a5.HbUahq의 inode333812275를 확인했습니다. lsof 출력 없음/exit1과 writer PID33400-33405 조회 출력 없음/exit1 뒤 정확한 /private/tmp/zgw-t2-a5.HbUahq alias를 Finder로 ~/.Trash/zgw-t2-a5.HbUahq에 옮겼습니다(exit0). 이동 뒤 재조회로 성공을 합성하지 않았습니다. 다른 root·worktree·운영 DB/data/API/settings는 건드리지 않았습니다. 운영 홈 전체 전후 동등성 스캔은 미실행입니다.

## 자체 코드 검토

1. 단일 책임: 기존 Store의 SQLite 취소 정산 조회만 수정했습니다. read-ownership fixture는 읽기 실행 소유권, mutation driver는 실제 source 변이 검출을 담당합니다.
2. 경계: 기존 typed Store DTO만 사용하며 새 untrusted 입력이나 parser는 없습니다.
3. variant: 새 tagged variant 분기를 추가하지 않았습니다. 두 fixture 경우는 boolean 정산 선후 조건입니다.
4. escape hatch: any/as assertion/!/타입 억제를 추가하지 않았습니다.
5. 방어 계층: 새 null guard·fallback·retry를 제품에 추가하지 않았습니다.
6. 추상화: 제품 helper나 일반 framework를 추가하지 않았습니다.
7. 시험: 실제 pre-fix 실패와 post-fix 성공, 같은 결함 복원 변이 killed가 있습니다.
8. 인수: 공개 서명은 그대로이며 새 helper는 인수0개인 fixture 조회입니다.
9. 중복 확인: Trash 성공 뒤 재조회하지 않았습니다. DB 조회는 취소 전이의 불변 결과를 검사합니다.
10. 이름: 기존 hold/settlement/owner 의미를 유지했습니다.
11. 로그: 제품 로그 변경은 없으며 시험 관측만 추가했습니다.

pure LOC는 Store3591(기존 SIZE_OK), read-ownership fixture244, mutation115입니다. fixture는200-250 경고 구간입니다. 다음 증분이 줄을 추가하면 raw/held 읽기 책임 분리를 권합니다. 이번 수리는250을 넘기지 않았고 범위를 넓히지 않았습니다.

## 남은 범위

현재 B6의 미해결 제품 모순은 발견하지 못했습니다. 독립 T2 승인, API/native/HTTP/브라우저/Android/PDF/OCR/provider/E2E,293/294 실제 adapter, T4 managed-call, 전체 test:all, dev 반영과 배포는 이번 완료 주장이 아닙니다. 지정 문서는 CHANGELOG.md Unreleased, docs/patch-notes-next.md 개선292, task-2/docs.md입니다.
