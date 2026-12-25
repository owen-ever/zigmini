# 버그 778의 증거

버그 778은 바뀐 줄과 관계없는 뮤테이션 시험이 늘 뽑히는 문제입니다. 고치기 전의 기록은 `scripts/mutation-select.ts`를 고치지 않은 상태에서, 고친 뒤의 기록은 고친 상태에서 만들었습니다. 날짜는 2026-12-25 KST입니다. 홈 폴더는 `~`, 임시 폴더는 `<scratch>`로 바꿔 적었습니다.

| 확인한 것 | 고치기 전(`before/`) | 고친 뒤(`after/`) |
| --- | --- | --- |
| 새 감시 시험 | `guards.log`: 새 시험 3개만 실패, 30개 통과 | `guards.log`: 223개 통과(헤비슬롯 시험 포함) |
| 작업 bbd9b2eb의 변경으로 고르는 시험 | `select-bbd9b2eb.log`: 460개 중 68개, 모르는 것 65개 | `select-bbd9b2eb.log`: 3개, 모르는 것 0개 |
| 이 작업트리의 변경으로 고르는 시험 | `select-worktree.log`: 463개 중 120개, 모르는 것 65개 | `select-worktree.log`: 57개, 모르는 것 0개 |
| 읽은 파일과 시험 모듈의 실제 영역 비교 | `runtime-compare.log`: 72개 모두 다름. 그중 7개는 자기 패치를 모르면서 안다고 함 | `runtime-compare.log`: 빠진 파일 없음. 5개는 함께 불러오는 다른 시험 모듈의 패치도 감시함 |
| 물어보기에서 읽기로 옮긴 시험 | | `moved-to-read.log`: 59개, 기준 문구 444개를 모두 읽음 |
| 앵커 확인(`--list`) | | `list.log`: checked=4201 missing=0 asked=67 unread=0 |
| 뮤테이션 | | `mutation.log`: 시드 646612429, 16개 모두 잡음. 바꾸지 않은 코드의 실행은 3.7초 |
| 타입 검사 | | `typecheck.log`: 종료 코드 0 |

`select-*.log`, `runtime-compare.log`, `moved-to-read.log`는 선택기의 함수를 그대로 부르는 임시 스크립트로 만들었습니다. 임시 스크립트는 지웠습니다. bbd9b2eb의 변경은 커밋 `e93a6da92`를 dev `a12e735cc`와 비교한 것이고, 임시 사본에서 쟀습니다.

`moved-to-read.log`의 `NARROWER` 7줄은 자기 패치를 모르던 시험입니다. 전에는 이름이 적힌 다른 파일(`series.json`, `apply-patch.ts` 등)을 감시 파일로 잘못 읽었고, 이제 자기 패치를 감시합니다.
