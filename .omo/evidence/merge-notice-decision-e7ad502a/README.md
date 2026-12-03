# 버그 508 증거: 머지 예고·감시자 상태 요청이 열린 작업 카드를 "다시 확인 필요"로 바꿈 (작업 e7ad502a)

- 기준: origin/dev `04ecc615`. 실행 환경: 깨끗한 환경(`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`), 무거운 명령 슬롯(`bun run heavy test|mutation`), 임시 DB. 게이트웨이·브리지·엔진·운영 홈은 쓰지 않았습니다.
- 감시 시험: `test/unit/merge-notice-decision.guards.ts`(6건, 실제 `Store`와 `DecisionService`). 6건 모두 뮤테이션 감시 시험입니다(새 시험의 100%).

| 파일 | 내용 | 결과 |
| --- | --- | --- |
| `before-fix-unit.txt` | 첫 감시 시험 4건을 고치기 전 트리(origin/dev 04ecc615)에서 실행 | 0 통과 / 4 실패 |
| `before-after-guards.txt` | 같은 감시 시험 5건을 origin/dev `src`(before)와 고친 `src`(after)에 같은 순서로 실행 | before 4/5 실패(완료 보고 `required_decisions_pending` 포함), after 0/5 실패 |
| `after-fix-unit.txt` | 타입 검사 + 새 시험 + 관련 기존 시험 10개 파일 | 336 통과 / 0 실패 |
| `mutation-run-1.txt`, `...seed105426335.json` | 뮤테이션 1회차, 영역이 `decisionContextReason` 전체 | 1/12 죽임. 살아남은 11건은 이번 수정 밖의 분기(main 대화, 보안 카드, 소유자 확인, 막힌 질문)와 `decision_operation` 조건 |
| `mutation-run-2.txt`, `...seed1299612147.json` | 영역을 이번 수정의 줄(`workNotice`, 작업 명령 판정 4줄, 버그 75 `current` 줄)로 좁히고 감시 시험 추가(답 전달 명령, 카드 앞의 지시) | 11/12 죽임. 살아남음: `current` 줄의 `&&`→`\|\|` |
| `mutation-run-3.txt`, `...seed720006784.json` | 감시 시험에 "지시 뒤 이전 명령의 완료 보고는 작업을 닫지 않음" 단계 추가, 후보 16개 전부 실행(`ZGW_MUTATION_COUNT=16`) | 16/16 죽임, 동등 변이 제외 0 |

- 재현: `ZGW_MUTATION_SEED=<시드> ZGW_MUTATION_COUNT=<수> bun run test:mutation merge-notice-decision`.
- 1·2회차는 실패한 시도의 기록으로 남깁니다. 1회차에서 좁힌 영역 밖의 분기는 기존 감시 시험(`blocked-main-question`, `question-deadlock`, `work-question-release`)이 맡습니다.
- 로그의 macOS 임시 폴더 경로는 `<tmp>`로 바꿨습니다.
