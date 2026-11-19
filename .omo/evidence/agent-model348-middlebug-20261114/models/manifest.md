# A 단위 manifest (개선 348, todo 1-5, work 2db2011d command28)

- 이 파일은 F1 반려 사유 R2에 대한 A의 현재판입니다(`final/F1-compliance.md`).
- 대체 대상: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-w4-t5/.omo/evidence/agent-model348-middlebug-20261114/models/manifest.md` (기준 `39614d03`). 같은 폴더의 `run1-manifest.md`도 대체됩니다. 옛 파일은 고치지 않았습니다.
- 증거만 썼습니다. 검사는 다시 돌리지 않았고, 아래 값은 모두 파일에서 옮겼습니다. 표시: 확인 = 파일이나 git에서 직접 읽음, 추정 = 읽은 내용에서 판단함.
- 경로 약어: `<E>` = `.omo/evidence/agent-model348-middlebug-20261114`, `<WT>` = `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d`. 앞에 접미사가 없는 경로는 이 트리(`<WT>-a-int`) 안의 경로입니다.

## 최종 값

| 항목 | 값 | 표시 |
| --- | --- | --- |
| 통합 트리 | `<WT>-a-int`, 브랜치 `test/agent-model348-a-int` | 확인 |
| 최종 SHA | `df106cdc634b14e2a9f7d0e49a08eec83996b73a` (부모 `6e30fae2` + origin/dev `88268720`) | 확인(`models/task5-int-verify.json` merge_parents) |
| 최종 트리 해시 | `9dda5b0120a1c49e6599038831d967c3811c2565` | 확인(`git rev-parse df106cdc^{tree}`) |
| 기능 브랜치 끝 | `9d931366c50af351b235849d9f806b6c70b0a10d` (`<WT>-models`, `feat/agent-model-picker-348`) | 확인 |
| 승인 계획 SHA-256 | `fd962c787754f079c74e16957b0598626ec5e8422d3560ab5cc6a956244a4469` | 확인(옛 접점표 Binding) |
| 접점표 | `final/interfaces.md` (현재판) | 확인 |

`df106cdc`의 첫 부모는 `9d931366`이 아니라 `6e30fae2`입니다. `9d931366`과 같은 시험 기대값 수정(`test/unit/settings-i18n-web.test.ts:123`, 1줄)을 merge index에 넣었습니다. 근거는 `models/task5-int-rerun-gate.json` fix와 `models/task5-int-verify.json` i18n_identical_in_a_int입니다(확인).

## 커밋 체인 (`88268720..df106cdc`, 작성자·커미터 owen-ever)

| 커밋 | 날짜 | 제목 | todo | 표시 |
| --- | --- | --- | --- | --- |
| `d82723aa` | 2026-11-14 | fix(models): protect dedicated agent session models. | 1 | 확인(task-1 증거 포함) |
| `d74ddce8` | 2026-11-15 | feat(agents): select dedicated models from available options | 2 | 확인(task-2 증거 포함) |
| `95c6ec35` | 2026-11-15 | fix(agents): integrate model selection and its type contract | 2 (A 통합 타입 수리) | 추정(바뀐 파일 `web/agents.d.ts`, `a-editor-types-*`) |
| `ac344ab7` | 2026-11-16 | fix(web): show and lock designated agent models | 3 | 확인(task-3 증거 포함) |
| `ca566656` | 2026-11-17 | docs(models): preserve designated-model verification evidence | 3 (증거) | 확인 |
| `39614d03` | 2026-11-17 | docs(models): explain designated model selection and locking | 4 | 확인(task-4 증거 포함) |
| `aa4f88e5` | 2026-11-19 | fix(models): scope agent header model changes per conversation (command21) | 1·3 (q1-q4) | 확인 |
| `493b086a` | 2026-11-19 | fix(348): apply reopened conversation choices, follow designations, add follow-global | 1·3 (fix2, N5) | 확인 |
| `6e30fae2` | 2026-11-19 | fix(agents): apply global model once after closed-session revert (348 command27 fix3) | 1 (fix3) | 확인 |
| `9d931366` | 2026-11-19 | test(i18n): expect the guarded header model redraw in rerenderLanguage | 3·5 (기능 브랜치에만 있음) | 확인 |
| `df106cdc` | 2026-11-19 | Merge dev 88268720 into test/agent-model348-a-int with integration evidence | 5 | 확인 |

신원 근거: `models/task5-int-verify.json` commit_identity (10개 커밋과 `9d931366`, Co-authored-by 0줄)(확인).

## todo별 연결

### todo 1 서버 출처·대화별 읽기

- 구현 SHA: `d82723aa`, 뒤이어 command21 `aa4f88e5`, `493b086a`, `6e30fae2`. 최종 반영 `df106cdc`(확인).
- 이 트리의 증거: `models/task-1-done.json`, `models/task-1-verify.json`(verdict confirmed, :3), `models/task-1-increment-docs.json`, `models/task-1-landable-no-commit-history.json`, `models/main-contract-before.json`(확인).
- 시도 폴더 증거: `<WT>-w1-t1/<E>/models/task-1-happy.json`, `task-1-failure.json`, `task-1-landable.json`. 원래 원본 명령·HTTP·변이 기록도 이 폴더에 있습니다(옛 접점표, 확인).
- command21 증거(이 트리에 커밋됨): `models/command21-tdd.json`, `models/command21-fix2-tdd.json`, `models/command21-fix3-tdd.json`, `models/command21-mutation/`(12개), `models/command21-fix2-mutation/`(10개), `models/command21-fix3-mutation/`(2개)(확인).
- command21 검증 기록(`<WT>-models`에만 있고 untracked): `<WT>-models/<E>/models/command21-verify.json`(`aa4f88e5`, verdict needs-fix, :25), `command21-fix2-verify.json`(`493b086a`, needs-fix, :15), `command21-fix3-verify.json`(`6e30fae2`, confirmed, :15, residual_low :71-)(확인). 두 needs-fix 판정은 다음 fix 커밋으로 대체됐고, 마지막 fix3 판정이 confirmed입니다(확인).

### todo 2 편집기 목록·쌍 저장

- 구현 SHA: `d74ddce8`, `95c6ec35`(확인).
- 이 트리의 증거: `models/task-2-done.json`, `models/task-2-verify.json`(confirmed, :9), `models/current-happy-proof.json`, `models/current-failure-proof.json`, `models/current-guard-*.json`, `models/mutation-guard-repair/`(replay seed 1994930762, fresh seed 498470687·2105917820), `models/verify-task-2/`, `models/a-editor-types-*.json`(확인).
- 시도 폴더 증거: `<WT>-w1-t2/<E>/models/task-2-happy.json`, `task-2-failure.json`, `task-2-landable.json`(확인).
- A 통합 타입 수리 검증: `<WT>-models/<E>/models/a-editor-types-repair-verify.json`(verdict confirmed, :4; `d82723aa`·`d74ddce8` 대상, untracked)(확인).
- 옛 판정 기록: `models/history/task-2-landable.blocked-20261114.json`, `models/history/task-2-landable.scan-exit1-pre-derivative-20261115.json`은 대체된 옛 기록입니다(확인).

### todo 3 상단 지정모델·잠금

- 구현 SHA: `ac344ab7`, 증거 `ca566656`, command21 연결 `aa4f88e5`·`493b086a`, 언어 시험 `9d931366`(확인).
- 이 트리의 증거: `models/task-3-done.json`, `models/task-3-verify.json`(confirmed, :11), `models/task-3-happy.json`, `models/task-3-command14-verify.json`, `models/submission/task3-repro/`(manifest 포함), `models/ui/`(확인).
- 시도 폴더 증거: `<WT>-w2-t3/<E>/models/task-3-failure.json`, `task-3-seed-failure.json`, `task-3-landable.json`, `task-3-interfaces.md`(확인).
- 대체된 기록: `models/task-3-done-before-v3-01.json`, `models/task-3-verify-round1-needs-fix.json`(확인).

### todo 4 문서·변경 기록

- 구현 SHA: `39614d03`(확인). command21 문서는 `493b086a`, `6e30fae2`(확인).
- 증거: `models/task-4-done.json`, `models/task-4-verify.json`(confirmed, :8), `models/task-4-doc-review.md`(확인). 시도 폴더: `<WT>-w3-t4/<E>/models/task-4-landable.json`, `task-4-commit-verify.json`(확인).

### todo 5 A 통합 gate

- 통합 SHA: `df106cdc`, 시험한 트리는 merge index였습니다(HEAD `6e30fae2` + MERGE_HEAD `88268720`)(확인, `models/task5-int-rerun-gate.json:12`).
- 이전 시도(대체됨): `<WT>-w4-t5/<E>/models/task-5-gate.json`, `task-5-failures.md`, `run1-manifest.md`, `manifest.md`, `task-5-language-repair.json`, `task-5-language-repair-verify.json`(기준 `39614d03`)(확인). command21 이전 코드 기준이라 이 manifest로 대체됩니다(추정).
- 언어 고정 시험 수정 기록: `models/task-5-language-repair-feature.json`(확인).

## gate 결과 (todo 5)

| 검사 | 명령 | 결과 | 증거 | 표시 |
| --- | --- | --- | --- | --- |
| test:all 첫 실행 (**대체됨**) | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV or exit 127' 5400 env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run test:all` | 종료 1. unit shared 5209 pass / 1 fail(`test/unit/settings-i18n-web.test.ts:122`). contract는 실행되지 않았습니다. | `models/task5-int-gate.json` test_all, `models/task5-int-failures.md`, `models/task5-int-test-all.raw.txt` | 확인. 아래 재실행으로 대체됩니다. |
| test:all 재실행 (현재) | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e "alarm shift; exec @ARGV" 3300 env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run test:all` | 종료 0, 1552초. ran 5618, pass 5617, fail 0, skip 1. contract 단계 실행(shared 293 pass, 1 skip). `omo_requester_unavailable` 0줄 | `models/task5-int-rerun-gate.json`, `models/task5-int-test-all-rerun.raw.txt` | 확인 |
| 변이 | `bun run test:mutation` (9개 묶음, 깨끗한 env) | 종료 0. killed 141 / survived 0. seed: agent-model-web 377566401 (12/12), command21-header 1518593211 (14/14), agent-session-guards 31765077 (16/16, 동등 1건 목록), model-provenance 2043974880 (7/7), command21-server 1105245808 (20/20), agent-web 1293407281 (24/24), agent-web-model-select 522089037 (12/12), main-question-guard 209878101 (24/24), settings-i18n-web 1566815877 (12/12) | `models/task5-int-gate.json` mutation, `models/task5-int-mutation/`(9개), `models/task5-int-mutation.raw.txt` | 확인. 재실행 때는 변이를 다시 돌리지 않았습니다(이유 `task5-int-rerun-gate.json` mutation_reason). |
| scan | `zigmini scan <a-int>` | `SECURITY_SCAN_SUMMARY` status complete, didScan true, revision 6, total 0. 앞선 두 번은 종료 3 baseline_probe_failed였고 다시 돌려 통과했습니다. | `models/task5-int-scan.txt:2` (untracked, 커밋 SHA 없음), `models/task5-int-rerun-gate.json` scan_notes | 확인. 이 manifest의 커밋 전 scan 결과는 커밋 메시지에 적습니다. |
| UI | Aside CLI repl, 격리 홈, 임시 포트 54247, 가짜 모델 | 8조합(en/ko x 1280/390 x light/dark), 32장, 40개 확인 항목 모두 통과 | `models/task5-int-ui/report.json`, `models/task5-int-ui.raw.txt`, `models/task5-int-ui-qa.ts`. PNG는 `.gitignore` 규칙으로 커밋하지 않음 | 확인 |
| 독립 검증 | 읽기 전용, 재실행 없음 | confirmed, 차단 결함 없음. 참고 N1-N5 | `models/task5-int-verify.json` (untracked) | 확인 |
| F1 계획 준수 | 읽기 전용 | REJECT(R1 접점표, R2 manifest). 제품 결함 없음 | `final/F1-compliance.md` | 확인. 이 파일과 `final/interfaces.md`가 R1·R2에 대한 보완입니다. |

## 대체 표시

- `models/task5-int-gate.json`의 `test_all`(exit 1)과 `merge.committed: false`는 첫 실행 기록입니다. 지금 상태는 `models/task5-int-rerun-gate.json`(exit 0)이고, 머지는 `df106cdc`로 커밋됐습니다. 첫 실행 파일의 변이·UI·정리 항목은 여전히 유효합니다(재실행 때 다시 돌리지 않음)(확인).
- `models/task5-int-failures.md`의 "Not fixed here"는 첫 실행 시점 기준입니다. 같은 수정이 `9d931366`과 merge index에 들어갔습니다(확인).
- 시험한 트리와 `df106cdc` 트리(`9dda5b01…`)가 같다는 것은 해시로 입증하지 못했습니다. merge 커밋은 증거 파일만 더한 것으로 봅니다(추정, `task5-int-verify.json` N3).

## 정리

- 시험용 게이트웨이를 멈췄고, 남은 리슨 포트는 없습니다. Aside 탭은 단계마다 닫았습니다(`models/task5-int-gate.json` cleanup)(확인).
- 운영 홈에 새로 생긴 것은 heavy 슬롯 파일뿐입니다(`task5-int-rerun-gate.json` production_home_new_files)(확인).
- 커밋하지 않고 둔 시험 부산물: `.omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl`(수정됨), `.omo/evidence/attachments-293/runtime/model-logs/`, `models/task5-int-scan.txt`, `models/task5-int-verify.json`(확인).

## 남은 항목

- 298 실제 기기 확인은 B의 운영자 수락 조건입니다. A의 완료 조건은 아닙니다(F1).
- 실엔진 계약은 통합 test:all의 계약 단계에서 돌았고 통과했습니다. A에 남은 실엔진 공백은 없습니다(F1, `task5-int-rerun-gate.json`)(확인).
- followGlobal 표식 정리 시점은 낮은 잔여 위험으로 남아 있습니다(후속 후보, `command21-fix3-verify.json` residual_low)(확인).
- dev 머지, push, 배포는 하지 않았습니다. 허가 범위 밖입니다.
