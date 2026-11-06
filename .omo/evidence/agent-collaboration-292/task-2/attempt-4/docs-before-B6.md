# T2 문서 인수 근거 - attempt 4

## 범위와 판정

CONFIRMED: command10의 실행 소유권 수리 뒤 CHANGELOG.md Unreleased, docs/patch-notes-next.md 개선292, 이 docs.md를 현재 증거로 갱신했습니다. 다른 개선 항목과 문서는 수정하지 않았습니다. 구현자 로컬 수락이며 독립 문서/T2 검증자의 승인을 대신하지 않습니다.

정확한 수리 지침은 읽기 전용 통합 트리의 .omo/ulw-execute/wave1-t2-execution-owner-repair.md입니다. 전체 본문과 task-2/attempt-3/verification.md를 읽었습니다. 과거 경로 혼동이나 이전 green을 이번 완료 근거로 사용하지 않았습니다. 원 checkpoint는2026-11-05T15:21:16.654Z입니다.

## 확인한 사용자 차이

- B3: consumed child reply가 부모를 실행할 때 취소는 그 reply의 exact settle 전 cancel_requested입니다. child/result는 불변입니다.
- B4: 현재 reply의 질문은 부모 request와 정확한 activation/input에 연결됩니다. 부모만 waiting_owner가 되고 완료 child를 다시 열지 않습니다.
- B5: 같은 부모 continuation에서 stage→claim→seal→다음 child 접수와 그 child의 결과 commit이 성공합니다. origin/parent/root는 부모, sourceActivationId는 원 child reply입니다.
- 추가 현재 소비부: unknown은 실제 부모의 unresolved_delivery이며 정확한 consume으로만 복구합니다. grant 귀속과 실행 귀속을 분리하여 부모 cancel/질문과 late raw/held release, queued/dispatch된 read-only continuation, owner steer를 검사합니다. read-only의 exact 종료는 원 settle receipt를 덮지 않습니다. parentless main 결과 알림은 결과를 읽되 원 request 재개방/새 root 생성은 없습니다.
- B1/B2: 기존 시험은 그대로 유지했습니다. grant와 실행 취소 fence가 서로를 가리지 않도록 새 owner turn의 cancel_requested/cancelled grant 읽기도 별도로 검증했습니다. B2의 parent prepare→result/manifest/read grant/reply 및 무관한 parent·stale revision/binding/epoch 거절이 현재 suite에 포함됩니다.

## 현재 증거

| 항목 | 관측 결과 | task-2 기준 파일 |
| --- | --- | --- |
| B3/B4/B5 red | 실제 8개 실패, 원 상태와 오류 발췌 | attempt-4/red-ownership-excerpts.log |
| 읽기 red | 제품 실패6개, fixture scope 오류1개는 구별·수정 | attempt-4/red-reads.log |
| 현재 session fence red | setThread 후 잘못된 질문 link 수락 | attempt-4/red-session.log |
| 직접 Store + 타입 | 64 pass / 0 fail, 이어 tsc --noEmit exit0 | attempt-4/green.log |
| 최종 fresh source mutation | seed3905212148, 38 killed, survivor/exclusion0 | attempt-4/mutation.log, mutation.json |
| 실제 감시 비율 | 전체31/65, 신규19/23. 등록 수가 아니라 실제 killedBy 기준 | attempt-4/mutation.json |
| 실패 보존·해소 | seed2415313341의 두 실패 보존, 원 변이 제외 없이 같은 seed38 killed | attempt-4/mutation-failed-2415313341.log, mutation-recheck-failed-2415313341.log, mutation-recheck-2415313341.log |
| 정리 | DB close, 기록 PID28개 부재, open handles0, 자체 root 전체 Trash | attempt-4/cleanup.json |

현재 Store blob은 c16b2c5cd29b8c0cf6ab5fb5a932d2207cbd768a입니다. 나머지 제품5개는 attempt3와 같습니다. 정확한 현재 source SHA, 소비자 행, 실제 SQLite rows/events, command/monitor/exit는 attempt-4/state.json과 commands.json에 있습니다. 단일 실행 해석, correlation 보존 및 grant/read-only/permission 접점표는 DoneClaim.md에 있습니다. 현재 root 영수증은 attempt4를 가리키며 이전 원본은 attempt1-3에 남아 있습니다.

## 명시적으로 미연결·미검증

전체 test:all, 브라우저, Android, native/HTTP/provider/E2E, 실제 파일 봉인·PDF/OCR,293 exporter/reader,294 실제 provider, T4 managed-call 및 후속 Hub/API/UI는 이번 검증 범위가 아닙니다. DTO/포트 소비와 실제 adapter 제공을 구별합니다. owner_answer activation 생산/dispatch도 후속 실행 계층 범위이며 SQL 상태 주입으로 증거를 만들지 않았습니다. bug295는 다음 정상 통합 대상입니다. 버전·commit·merge·push·배포는 없습니다.

LSP는 TypeScript7.0.2의 tsserver.js 부재 및 JSON용 Biome 미설치로 사용하지 못했습니다. 실제 프로젝트 타입 검사는 통과했습니다. 운영 DB/data/API를 열지 않았으며 운영 홈 전체 전후 동등성 스캔은 하지 않았습니다. shared heavy-slot 기록은 기존 runner를 사용했습니다.
