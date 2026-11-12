# 계획 이름 증거 ↔ 실제 증거 대응표 (T14-A4) - agent-collaboration-292

- 대상: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`, HEAD `16d24b34`
- 근거 문서: `F1-v4.md`의 T14-A4 절, `.omo/plans/agent-collaboration-292.md`(Todo 1-14, 성공 기준 표, F1-F4 절)
- 방식: 읽기 전용 조사입니다. 계획 본문에 적힌 증거 경로와 시험 파일을 모두 뽑아 존재 여부를 확인했고, 없는 항목마다 `.omo/evidence/agent-collaboration-292/**`와 `test/**`에서 같은 내용을 덮는 실제 파일을 찾았습니다. 테스트와 게이트웨이는 실행하지 않았습니다.
- 표기: `E/` = `.omo/evidence/agent-collaboration-292/`, `T/` = `E/takeover-56c69b17/`. 상태는 SUBSTITUTE(같은 내용을 덮는 파일이 있음), PARTIAL(일부만 덮음), GAP(대체 파일 없음)입니다.
- 계획의 `final/` 폴더는 실제로 `T/final/`에 있습니다. 계획이 `E/final/`로 적은 `F1.md`, `F2.md`, `F4.md`는 `T/final/F1.md`(최신 `F1-v4.md`), `F2.md`·`F2-round2.md`, `F4.md`로 존재합니다. 이 폴더 이동은 아래 "계획 이탈" 절에서 설명합니다. 계획 이름의 `final/F3.md`는 이 작업이 `T/final/F3.md`로 새로 씁니다.

## 1. 계획이 지정한 증거 파일

| 계획이 지정한 경로 | 상태 | 실제 존재하는 대체 증거 | 이유(한 줄) |
| --- | --- | --- | --- |
| `E/task-4/operations.log` | SUBSTITUTE | `E/task-4/extension/operations-final.log`, `E/task-4/extension/recovery-operations.log` | 이름만 하위 폴더 `extension/`으로 옮겨졌고 확장의 실제 파일 작업 기록입니다. |
| `E/task-5/http.jsonl` | SUBSTITUTE | `E/task-5/combined/command22-endpoint.raw.log`, `E/task-5/api/native-final.json`, `test/contract/agent-collaboration-api.contract.test.ts` | 인증된 협업 HTTP 접수(202/200/409/401·403)의 실제 요청·응답을 원시 로그와 계약 시험이 덮습니다. |
| `E/task-5/ws.jsonl` | SUBSTITUTE | `E/task-5/api/native-final.json`, `T/gaps/http/summary.json`, `test/unit/agent-collaboration-gaps-http.test.ts` | WS 이벤트는 native 결과와 HTTP/WS 갭 시험 요약이 덮습니다. 별도 `.jsonl` 원시 프레임 파일은 없습니다. |
| `E/task-5/cleanup.json` | SUBSTITUTE | `E/task-5/combined/cleanup.json`, `E/task-5/combined/command22-cleanup.json` | 같은 정리 영수증이 `combined/` 하위에 있습니다. |
| `E/task-6/unit.log` | SUBSTITUTE | `E/task-6/producer/unit-expanded.raw.log`, `E/task-6/producer/direct-final.raw.log`, `E/task-6/producer/direct-frozen.raw.log` | admission 단위·직접 시험 원시 로그입니다. |
| `E/task-6/frames.jsonl` | OK(존재) | `E/task-6/frames.jsonl` | 계획 이름 그대로 있습니다. |
| `E/task-7/decision-transitions.json` | SUBSTITUTE | `T/gaps/read/summary.md`, `T/gaps/read/f3-receipts.jsonl`, `T/gaps/ledger/summary.md`, `test/unit/agent-collaboration-questions.test.ts`, `test/contract/agent-collaboration-gaps-engine.contract.test.ts`(Q-06/Q-07) | 질문·허가 결정의 상태 전이(보류→settle→owner 허용→재개)를 갭 요약과 실제 엔진 계약이 덮습니다. |
| `E/task-7/native-frames.jsonl` | SUBSTITUTE | `T/gaps/read/regression-contract-agent-collaboration-*.log`, `T/gaps/engine/summary.json`, `T/task-7/regress.log`, `T/task-7/regress2.log`, `T/task-7/regress3.log` | 실제 엔진 원시 출력과 task 7 회귀 로그입니다. |
| `E/task-7/cleanup.json` | GAP | 전용 정리 영수증 없음. 약한 간접 근거: `.omo/ulw-execute/ledger.jsonl` 줄 90(`T7-store-hub-component-committed`), `T/task-12/cleanup-order.raw.log`(계약 시험 정리 순서) | task 7 단독의 프로세스·임시 루트 정리 기록은 어디에도 없습니다. 게이트 종료 뒤 `~/.zigmini` 전후 대조(`T/final/zigmini-before*.txt`/`zigmini-after*.txt`)가 잔여 파일 없음을 보여 주지만 task 7 소유 PID 정리의 증거는 아닙니다. |
| `E/task-8/result-manifest.json` | SUBSTITUTE | `T/task-8/native1.raw.log`, `T/task-8/native2.raw.log`, `test/contract/agent-collaboration-results.contract.test.ts`, `test/unit/agent-collaboration-results.test.ts`, `E/task-3/file-manifests.json` | 결과 봉인·manifest·다이제스트를 실제 엔진 원시 로그와 결과 계약이 덮습니다. 봉인 파일 manifest는 task 3 증거에도 있습니다. |
| `E/task-8/reply-frames.jsonl` | SUBSTITUTE | `T/task-8/native1.raw.log`, `T/task-8/native2.raw.log`, `T/gaps/read/f3-receipts.jsonl`, `test/contract/agent-collaboration-final-reply.contract.test.ts` | 요청자 회신 프레임과 결과 없는 최종 회신 1회를 덮습니다. |
| `E/task-9/restart-matrix.json` | SUBSTITUTE | `T/gaps/restart/restart-matrix.json`, `T/gaps/restart/README.md` | 계획의 재시작 경계 행렬 그대로입니다. 경로만 갭 레인으로 옮겨졌고 Q-10 4행(`admission.before-commit` 등)을 담습니다. |
| `E/task-9/raw-frames.jsonl` | SUBSTITUTE | `T/gaps/restart/restart-matrix.json`, `T/task-9/regress.log`, `T/task-9/regress2.log`, `test/contract/agent-collaboration-gaps-restart.contract.test.ts` | 재시작 경계별 원시 상태는 행렬과 계약 시험 로그가 덮습니다. |
| `E/task-10/cancel-tree.json` | SUBSTITUTE | `T/gaps/race/summary.json`, `T/gaps/terminal/README.md`, `T/gaps/terminal/regression.txt`, `T/task-10/regress.log`, `T/task-10/regress2.log`, `test/unit/agent-collaboration-cancel.test.ts`, `test/contract/agent-collaboration-stop.contract.test.ts` | Q-11 취소 경합(CAS 승자 1개)과 요청 트리 취소를 갭 요약과 취소·정지 시험이 덮습니다. |
| `E/task-10/trash-receipt.json` | SUBSTITUTE | `test/unit/agent-collaboration-cleanup.test.ts`, `T/task-10/regress.log`, `T/task-10/regress2.log` | grant 있는 봉인본 정리 409, 명시 Trash 뒤 410·tombstone(Q-20)을 단위 시험이 덮습니다. 별도 Trash 영수증 파일은 없습니다. |
| `E/task-12/native.jsonl` | SUBSTITUTE | `T/task-12/flow1.raw.log`, `T/task-12/flow2.raw.log`, `T/task-12/flow3.raw.log`, `T/task-12/regress.log`, `T/task-12/regress.xml`, 갭 계약 7개(아래 2절) | 실제 OMO+가짜 provider 흐름의 원시 출력입니다. 이름이 바뀐 이유는 계획 이탈 절을 보십시오. |
| `E/task-12/counterexample.json` | OK(존재) | `E/task-12/counterexample.json`, `test/contract/agent-collaboration-gaps-counterexample.contract.test.ts` | 계획 이름 그대로 있습니다. |
| `E/task-12/cleanup.json` | SUBSTITUTE | `T/task-12/cleanup-order.raw.log`, `.omo/ulw-execute/ledger.jsonl` 줄 94(`contract-test-cleanup-order-committed`, 커밋 `d38b64a0`) | 계약 시험의 정리 순서(게이트웨이→엔진→임시 루트)를 기록한 원시 로그입니다. 단일 JSON 영수증은 아닙니다. |
| `E/task-13/regression.log` | SUBSTITUTE | `T/final/agent-list-tool-contract.log`, `T/final/android-test.log`, `T/merged-collab.log`, `T/task-13/scan.txt`, `T/final/gate3.log`, `T/final/gate4.log` | 기존 main/work·Android 필터 회귀는 목록 도구 계약 로그, Android 시험 로그, 전체 게이트 로그가 덮습니다. |
| `E/task-13/docs-review.md` | GAP | 없음 | 문서 읽기 점검(read-through) 기록이 별도 파일로 남지 않았습니다. 문서 변경 자체는 커밋 `T13-docs-committed`(ledger 줄 93, 130, 137)에 있고 보안검사 `T/task-13/scan.txt`가 있으나, 계획이 요구한 영어·한국어 라벨 대조 기록은 없습니다. |
| `E/web/checks.json` | SUBSTITUTE | `T/task-11/qa/checks.json`, `T/gaps/owner/checks.json`, `T/gaps/hold-ui/checks.json`, `T/gaps/ledger/checks.json`, `E/f3fix-56c69b17/live/checks.json` | 실제 화면 QA의 단계별 pass/fail 기록입니다. 경로가 task·갭 레인별로 나뉘었습니다. |
| `E/web/desktop-light.png`, `desktop-dark.png`, `mobile-light.png`, `mobile-dark.png` | SUBSTITUTE | `T/task-11/qa/desktop-light.png`, `desktop-dark.png`, `mobile-light.png`, `mobile-dark.png` 외 에이전트 A/B·편집기 화면 | 계획이 요구한 네 크기·모드 스크린샷 그대로입니다. 폴더만 `T/task-11/qa/`입니다. |
| `E/web/agents.js`, `E/web/app.js`, `E/web/i18n/agents.js`, `E/web/style.css` | 해당 없음 | 저장소 제품 파일 `web/agents.js`, `web/app.js`, `web/i18n/agents.js`, `web/style.css` | 증거 경로가 아니라 계획 Todo 11의 "Files" 목록이 제품 소스 경로를 적은 것입니다. 모두 저장소에 있습니다. |
| `E/final/F1.md` | SUBSTITUTE | `T/final/F1.md`, `T/final/F1-v4.md` | 위치가 `T/final/`이며 최신판은 v4입니다. |
| `E/final/F2.md` | SUBSTITUTE | `T/final/F2.md`, `T/final/F2-round2.md` | 위치만 다르고 승인(round2)까지 있습니다. |
| `E/final/F3.md` | SUBSTITUTE | `T/final/F3.md`(이 작업이 신규 작성) | 원본 F3 보고서는 `f3-qa-56c69b17` 작업 폴더에 있고, 그 요약을 `T/final/F3.md`에 담았습니다. |
| `E/final/F4.md` | SUBSTITUTE | `T/final/F4.md` | 위치만 다릅니다. F4-1 수정(`bb492407`) 전 판정이라 재판정이 필요합니다. |
| `E/final/gate.log` | SUBSTITUTE | `T/final/gate.log`, `gate2.log`, `gate3.log`, `gate4.log` | 게이트 실행마다 번호가 붙었습니다. 최종 HEAD `16d24b34` 기준은 `gate4.log`이고 조사 시점에는 실행 중이었습니다. |
| `E/final/mutation-seed.json` | GAP | 최종 HEAD `16d24b34`의 기록은 없음. 이전 트리 간접 근거: `T/final/mutation.log`, `mutation2.log`, `mutation3.log`(`MUTATION_RUN` 줄), `T/task-14/test-mutation-pre-dev.log`, 트랙별 시드는 각 `summary.md`와 `E/f3fix-56c69b17/mutation/*.txt`, `.omo/evidence/f3-d2-baseline-56c69b17/mutation.md` | 계획이 요구한 것은 같은 최종 트리의 새 시드·생존 변이 0 기록입니다. `mutation3.log`는 241개 중 1개 실패(버그 327)였고 최종 HEAD 재실행 결과가 없어서 대체할 수 없습니다. 게이트 완료 뒤에 만들어야 합니다. |
| `E/final/resources.json` | SUBSTITUTE | `T/final/resources.json`(이 작업이 신규 작성) | 정리 대상과 정리 증거를 모은 목록입니다. |
| `E/final/coverage-ledger.json` | OK(존재) | `E/final/coverage-ledger.json`, `T/final/coverage-ledger-v2.json`, `coverage-ledger-v3.json`(`.md` 포함) | 계획 이름 그대로 있고 v2·v3이 더 있습니다. |
| `E/task-1/baseline.json`, `cleanup.json`, `fixture.log`, `upstream-receipt.json` | OK(존재) | 같은 경로 | 모두 있습니다. |
| `E/task-2/state.json`, `unit.log` | OK(존재) | 같은 경로 | 모두 있습니다. |
| `E/task-3/file-manifests.json`, `unit.log`, `cleanup.json` | OK(존재) | 같은 경로 | 모두 있습니다. |
| `E/task-4/extension-frames.json` | OK(존재) | 같은 경로 | 있습니다. |

## 2. 계획이 지정한 시험 파일

| 계획이 지정한 경로 | 상태 | 실제 존재하는 대체 시험 | 이유(한 줄) |
| --- | --- | --- | --- |
| `test/contract/agent-collaboration-native.contract.test.ts` (Todo 12, 명령 `N`) | SUBSTITUTE | `test/contract/agent-collaboration-gaps-engine.contract.test.ts`, `-gaps-restart`, `-gaps-race`, `-gaps-counterexample`, `-flow`, `-chain`, `-results`, `-tool-permission`, `-notice`, `-final-reply`, `-stop`, `-read-engine`, `-f3`, `-baseline`, `-admission`, `-api`, `-extension` (모두 `.contract.test.ts`) | 한 파일 대신 시나리오별 계약 파일이 같은 실제 OMO+가짜 provider 경로를 덮습니다. Q-01/02/06/08/10/11/15/16은 `gaps-engine`·`gaps-restart`·`gaps-race`·`chain`·`flow`가 직접 덮습니다. |
| `test/fixtures/agent-collaboration-model.ts` (Todo 12) | SUBSTITUTE | `test/fixtures/agent-collaboration-gaps-model.ts`, `-flow-model.ts`, `-chain-model.ts`, `-results-model.ts`, `-restart-model.ts`, `-gaps-race-model.ts`, `-admission-model.ts`, `-api-model.ts` | 결정적 가짜 provider 스크립트가 계약별 모델 파일로 나뉘었습니다. |
| `test/contract/agent-collaboration-fixture.contract.test.ts` | OK(존재) | 같은 경로 | 있습니다. |
| `test/fixtures/agent-collaboration-rig.ts` | OK(존재) | 같은 경로 | 있습니다. |
| `test/fixtures/agent-collaboration-web-qa.ts` (명령 `W`) | OK(존재) | 같은 경로, 추가로 `agent-collaboration-hold-web-qa.ts`, `agent-collaboration-revoke-qa.ts` | 있습니다. |
| `test/unit/agent-collaboration-{store,artifacts,extension}.test.ts`, `test/mutation/agent-collaboration-store.test.ts` | OK(존재) | 같은 경로 | 있습니다. |
| 계획의 `U(api/admission/questions/results/recovery/cancel)`, `C(...)` 약칭 | OK(존재) | `test/unit/agent-collaboration-{api,admission,questions,results,recovery,cancel}.test.ts`, `test/contract/agent-collaboration-{api,admission}.contract.test.ts` 외 | 이름 규칙대로 있습니다. 질문·복구·취소의 `C(...)` 계약은 `gaps-*`와 `stop` 계약이 대신합니다. |

## 3. 집계

- 계획이 이름으로 지정한 증거 경로 중 없는 것: 위 1절 표의 SUBSTITUTE 행 + GAP 행(F1-v4가 센 13개 이름 + 확인 중 추가로 찾은 `task-5/ws.jsonl`, `task-6/unit.log`, `task-7/native-frames.jsonl`, `task-7/cleanup.json`, `task-9/raw-frames.jsonl`, `task-12/cleanup.json`, `task-13/regression.log`, `final/gate.log`, `final/F3.md` 등).
- **GAP 3건**: `E/task-7/cleanup.json`(전용 정리 영수증 없음), `E/task-13/docs-review.md`(문서 읽기 점검 기록 없음), `E/final/mutation-seed.json`(최종 HEAD의 새 시드 기록 없음, 게이트 완료 뒤 작성 필요).
- 시험 파일 2개(`agent-collaboration-native.contract.test.ts`, `agent-collaboration-model.ts`)는 GAP이 아니라 SUBSTITUTE입니다.
- PARTIAL 표시가 필요한 항목은 없습니다. `final/gate.log` 계열의 최종 HEAD 결과(`gate4.log`)는 조사 시점에 실행 중이었으므로 T14-A1의 pending-gate 상태이며 이 대응표의 GAP이 아닙니다.

## 4. 계획 이탈 (plan deviation)

1. **무슨 일이 있었나.** 계획(`agent-collaboration-292.md`)은 증거를 `task-N/` 폴더 하나에 하나씩 이름을 정해 두었습니다(예: `task-12/native.jsonl`, `task-8/result-manifest.json`). 실제 작업은 `5b22e7fc` 실행에서 `56c69b17` 인수 작업(takeover)으로 이어지면서 두 가지로 나뉘었습니다. (a) Todo 1-6의 증거는 `E/task-N/`에 계획 이름 그대로 또는 하위 폴더(`extension/`, `combined/`, `producer/`)로 남았습니다. (b) Todo 7-14와 최종 게이트의 증거는 `E/takeover-56c69b17/` 아래 `task-7`…`task-14`, `gaps/<레인>/`, `final/`에 시험 로그(`regress*.log`, `*.raw.log`, `mutation*.log`)와 레인별 `summary.md`·`checks.json`으로 남았습니다.
2. **이름이 바뀐 이유.** 인수 작업은 남은 기능 갭(Q-07, Q-18, 재시작, 취소, 웹 owner 등)을 레인별 worktree와 `gaps/<레인>/`으로 나눠 구현·검증했습니다. 이 레인들은 한 장의 `native.contract.test.ts`와 하나의 `agent-collaboration-model.ts` 대신 시나리오별 계약 파일과 모델 파일(`agent-collaboration-gaps-*.contract.test.ts` 등)을 만들었습니다. 증거도 계획이 가정한 `.jsonl` 원시 프레임 파일 대신 `bun test` 원시 로그와 요약 JSON/마크다운이 되었습니다.
3. **무엇이 바뀌지 않았나.** 계획의 수락 조건(Q-01~Q-20, IS-1~IS-8, C-1~C-10)은 바꾸지 않았습니다. 증거의 **이름과 위치**만 바뀌었고 내용은 같은 실제 채널(실제 OMO, 가짜 provider, 인증된 HTTP, 실제 웹 화면)입니다. 이 대응표가 바뀐 이름과 실제 파일을 연결합니다.
4. **기록 상태.** F1-v4 시점에는 이 이탈이 계획과 원장 어디에도 적혀 있지 않았습니다(`grep -n '이탈|deviation'` 0건). 이 문서가 그 기록입니다. 계획 본문과 `coverage-ledger`에 이 문서를 가리키는 한 줄을 넣는 일은 이번 지시(final/ 폴더만 쓰기)의 범위 밖이라 하지 않았습니다.
5. **남은 GAP 3건이 계획 이탈로 설명되지 않는 이유.** 이름 변경이 아니라 증거 자체가 없는 경우입니다(task 7 정리 영수증, 문서 점검 기록, 최종 HEAD 뮤테이션 시드). 앞의 두 건은 새 시험이 아니라 기록 작성으로 닫을 수 있고, 마지막 건은 최종 게이트(T14-A2) 완료 뒤에 닫힙니다.
