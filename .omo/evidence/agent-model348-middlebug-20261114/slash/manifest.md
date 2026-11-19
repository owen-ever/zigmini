# B 단위 manifest (버그 298, todo 6-8, work 2db2011d command28)

- 이 파일은 F1 반려 사유 R2에 대한 B의 현재판입니다. F1 판정 파일은 A 트리의 `final/F1-compliance.md`에 있습니다.
- 대체 대상: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-w3-t8/.omo/evidence/agent-model348-middlebug-20261114/slash/manifest.md` (기준 `1a61b118`). 같은 폴더의 `task-8-current-manifest.md`도 대체됩니다. 옛 파일은 고치지 않았습니다.
- 증거만 썼습니다. 검사는 다시 돌리지 않았고, 아래 값은 모두 파일에서 옮겼습니다. 표시: 확인 = 파일이나 git에서 직접 읽음, 추정 = 읽은 내용에서 판단함.
- 경로 약어: `<E>` = `.omo/evidence/agent-model348-middlebug-20261114`, `<WT>` = `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d`. 앞에 접미사가 없는 경로는 이 트리(`<WT>-b-int`) 안의 경로입니다.
- 현재 접점표: `<WT>-a-int/<E>/final/interfaces.md` ("슬래시 조합 경계", "A/B web/app.js 영역" 행).

## 최종 값

| 항목 | 값 | 표시 |
| --- | --- | --- |
| 통합 트리 | `<WT>-b-int`, 브랜치 `test/slash-ime298-b-int` | 확인 |
| 최종 SHA | `8092dd4778155f11dd2488263de6cabbdee459a5` | 확인 |
| 최종 트리 해시 | `f6d970dc198a80a9bc69be037982dd184945083d` | 확인(`git rev-parse 8092dd47^{tree}`) |
| 통합 merge | `1667c828720e6a042f321ad045a79797d8b1852a` = `0c34eae6` + origin/dev `88268720` | 확인(`slash/task8-int-verify.json` C1) |
| 기능 브랜치 | `fix/slash-ime-298` 끝 `0c34eae6` (`<WT>-slash`) | 확인 |
| 승인 계획 SHA-256 | `fd962c787754f079c74e16957b0598626ec5e8422d3560ab5cc6a956244a4469` | 확인(옛 접점표 Binding) |

시험한 트리는 `1667c828`입니다(`slash/task8-int-test-all-summary.txt:2`). 그 뒤 `e0eecd3e`와 `8092dd47`은 `slash/` 증거 파일만 바꿨습니다(`git show --name-only`)(확인). 제품 코드 드리프트는 없습니다(확인, F1 todo 8 행).

## 커밋 체인 (`88268720..8092dd47`, 작성자·커미터 owen-ever)

| 커밋 | 날짜 | 제목 | todo | 표시 |
| --- | --- | --- | --- | --- |
| `b1c00f01` | 2026-11-15 | fix(web): keep IME commit Enter out of slash selection | 6 | 확인 |
| `1a61b118` | 2026-11-15 | docs(web): explain IME commit and slash selection keys | 7 | 확인 |
| `0c34eae6` | 2026-11-19 | docs(bug 298): record operator real-device check decision | 7 (command24 결정 기록) | 확인 |
| `1667c828` | 2026-11-19 | Merge origin/dev 88268720 into test/slash-ime298-b-int | 8 | 확인 |
| `e0eecd3e` | 2026-11-19 | test(bug 298): B integration evidence on origin/dev 88268720 | 8 (증거) | 확인 |
| `8092dd47` | 2026-11-19 | bug 298: fix task8-int evidence (passing scan record, raw size, mutation wording) and add verify verdict | 8 (증거 보완) | 확인 |

신원 근거: `slash/task8-int-verify.json` C9 (작성자·커미터 owen-ever, trailer 없음)(확인).

## todo별 연결

### todo 6 슬래시 IME 보호

- 구현 SHA: `b1c00f01`(확인).
- 코드 위치(`8092dd47`): `web/slash.js:71` `slashComposition`, `web/app.js:23` import, `web/app.js:2771` `const slashIme`, `web/app.js:2773-2775` keydown 보호, `web/app.js:2812-2813` composition 리스너(확인).
- 이 트리의 증거: `slash/task-6-done.json`(producer-complete, 감시 비율 0.75 :89), `slash/task-6-verify.json`(verdict confirmed, :10), `slash/task-6-happy.json`, `slash/task-6-failure.json`, `slash/actual-dom-events.json`, `slash/actual-surface-matrix.json`, `slash/verify-task-6/`, `slash/mutation/`(seed 407480509, 1132185063), `slash/interfaces.md`(task 6 시점의 B 접점표)(확인).
- 시도 폴더 증거: `<WT>-w1-t6/<E>/slash/task-6-landable.json`과 `slash/history/`의 대체된 기록(`task-6-done-before-capture-recovery.json` 등)(확인).

### todo 7 슬래시 문서

- 구현 SHA: `1a61b118`, `0c34eae6`(확인).
- 증거: `slash/task-7-done.json`(producer-complete, :10), `slash/task-7-doc-review.md`(확인). 시도 폴더: `<WT>-w2-t7/<E>/slash/task-7-landable.json`, `task-7-verify.json`(확인).

### todo 8 B 통합 gate

- 통합 SHA: `1667c828`(시험), 증거 커밋 `e0eecd3e`, 최종 `8092dd47`(확인).
- 이전 시도(대체됨): `<WT>-w3-t8/<E>/slash/task-8-gate.json`, `task-8-failures.md`, `task-8-current-failures.md`, `task-8-current-manifest.md`, `manifest.md`, `task-8-current-verify.json`, `task-8-fresh-*`, `task-8-final-S-*`, `task-8-representation-v2-*`. 기준은 `1a61b118`입니다(확인). 이 manifest로 대체됩니다(추정). 같은 B 입력의 집중 시험·변이·계약(25/0, 13/0)은 이 폴더 기록을 재사용했습니다(`slash/task8-int-gate.json` reusedEvidence)(확인).

## gate 결과 (todo 8)

| 검사 | 명령 | 결과 | 증거 | 표시 |
| --- | --- | --- | --- | --- |
| test:all | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV or exit 127' 3600 env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run test:all` | 종료 0. unit 5240 pass / 0 fail (shared 309, alone 4). contract 304 pass / 1 skip / 0 fail (shared 91, alone 3). 건너뛴 1건은 원래 있던 skip입니다(packaged beta7 live-old/schema10). | `slash/task8-int-gate.json` testAll, `slash/task8-int-test-all-summary.txt`. 원본 출력은 `slash/task8-int-private/task8-int-test-all.raw.txt`(untracked, fixture 줄이 scan 규칙에 걸림) | 확인 |
| 변이 | `bun run test:mutation slash-ime` (깨끗한 env, heavy mutation 슬롯) | 종료 0. seed 737239907, sample 12, candidates 25, excluded 0, killed 12/12, survivors 0 | `slash/task8-int-mutation/2026-11-19T115304.355Z-slash-ime-seed737239907.json`, `slash/task8-int-mutation.raw.txt` | 확인 |
| scan 1회차 (**대체됨**) | `zigmini scan <b-int>` | didScan true, total 1 (credential-assignment 1). 원본 출력 파일이 원인이라 untracked 폴더로 옮겼습니다. | `slash/task8-int-gate.json:260-264` | 확인 |
| scan 2회차 (현재) | `zigmini scan <b-int>` | status complete, didScan true, revision 6, total 0 | `slash/task8-int-gate.json:265-268`. 독립 검증의 재실행(`<b-int>/bin/zigmini scan`)도 total 0입니다(`slash/task8-int-verify.json` C7). | 확인 |
| app.js 두 연결 | 코드 대조 | B slash IME 연결 10/10, dev 정식 검증 숨김 14/14 | `slash/task8-int-verify.json` C3 | 확인 |
| 독립 검증 | 읽기 전용 | confirmed-with-minor-evidence-fixes. N1-N3은 `8092dd47`에서 고쳤습니다. | `slash/task8-int-verify.json` | 확인 |
| UI | 이번 통합에서 따로 돌리지 않음 | task 6 실제 입력 검사와 16장 이미지를 재사용했습니다. | `slash/task-6-verify.json`, `slash/verify-task-6/`, `slash/screenshots/` (PNG는 커밋하지 않음) | 확인 |
| F1 계획 준수 | 읽기 전용 | REJECT(R1 접점표, R2 manifest). B 코드와 gate는 충족 | `<WT>-a-int/<E>/final/F1-compliance.md` | 확인. 이 파일이 B의 R2 보완입니다. |

## 정리

- 커밋하지 않고 둔 시험 부산물: `.omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl`(수정됨), `.omo/evidence/attachments-293/runtime/model-logs/`, `slash/task8-int-private/`(확인, `slash/task8-int-gate.json` untrackedTestSideEffects).
- 커밋된 요약과 변이 원본 출력에 macOS 사용자별 임시 경로가 줄마다 2개씩 있습니다. 홈 경로와 사용자 이름은 없고, scan도 통과합니다(`slash/task8-int-verify.json` O1)(확인).

## 남은 항목

- **298 실제 기기 확인은 운영자 수락 조건이고, 아직 미완료입니다.** 대상은 맥 Safari·Chrome 한글 IME와 폰 가상 키보드입니다. 결과는 어떤 증거 폴더에도 없습니다. 절차서는 `~/Developer/zigmini-gateway/<E>/execution-2db2011d/bug298-device-check.md`(main 체크아웃의 증거 폴더)에 있습니다(F1, `slash/task8-int-gate.json` bug298Status)(확인). 이 결과를 받기 전에는 298을 완료로 세지 않습니다(command24 결정, 계획 :329).
- 실엔진 계약 사례는 통합 test:all 계약 단계(304 pass)에서 돌았습니다(확인).
- A·B를 합친 트리는 아직 없습니다. 합친 트리의 검증은 dev 반영 단계에서 합니다(확인).
- dev 머지, push, 배포는 하지 않았습니다. 허가 범위 밖입니다.
