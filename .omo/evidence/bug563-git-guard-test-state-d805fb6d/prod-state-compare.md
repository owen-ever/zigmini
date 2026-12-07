# 버그 563: 운영 `git-guard/state` 변화와 네온 실행의 비교 (읽기 전용)

- 작업: d805fb6d, 2026-12-07 KST. 운영 홈 `~/.zigmini/git-guard/state` 아래 파일은 읽기만 했고, 바꾸거나 지우지 않았습니다.
- 비교 대상: 작업 cd63d038의 네온 2회차 실행 기록 `.omo/evidence/fix-421-defects-cd63d038/neon/side-effect-run2.md`(19:10~19:22 KST에 202개 항목 변경).
- 방법: 2026-12-06 19:09:00~19:23:00 KST 사이에 수정 시각이 있는 파일을 세었습니다. `denials/`, `passed/`는 JSON의 키, `mode`, 저장소 경로 모양(임시 폴더 이름의 무작위 부분은 `*`), 세션 파일을 비교했습니다. 걸린 값과 세션 내용은 출력하지 않았습니다.

## 시각 범위 안의 항목

| 폴더 | 범위 안 개수 | 처음 | 마지막 |
| --- | --- | --- | --- |
| `pass/` | 95 | 19:11:50 | 19:20:41 |
| `passed/` | 99 | 19:11:50 | 19:20:41 |
| `denials/` | 5 | 19:10:49 | 19:16:24 |
| `approved/` | 0 | - | - |
| `cards/` | 0 | - | - |

- 합계 199개입니다. 기록의 202개와 3개 차이가 납니다. `pass/` 파일은 내용 키 하나에 한 파일이라, 뒤에 같은 키로 다시 쓰이면 수정 시각이 범위 밖으로 옮겨 갑니다. 3개 차이가 이 때문인지는 확인하지 않았습니다(모름).
- 네온은 19:10:01 KST에 `bun test test/unit`을 시작했고 633초 걸렸습니다(약 19:20:34에 끝남, cd63d038 기록). 항목 시각은 이 범위와 겹칩니다.

## 항목 모양

- `denials/` 5개와 `passed/` 99개의 세션 파일은 모두 같은 한 개입니다. 그 세션 파일은 작업 cd63d038의 작업 세션입니다(파일 안의 `work_id`가 `cd63d038-…`). 확인됨.
- 저장소 경로는 모두 시험의 임시 저장소입니다. 이름 앞부분이 시험 파일의 임시 폴더 이름과 같습니다.

| 폴더 | 저장소 경로 모양(이름 앞부분) | mode | 개수 |
| --- | --- | --- | --- |
| `denials/` | `zgw-private-strings-*` | commit (found) | 1 |
| `denials/` | `zgw-secret-scan-test-*` | commit (found) | 2 |
| `denials/` | `zgw-repo-allow-*/repo` | commit (found) | 2 |
| `passed/` | `zgw-*-test-*/repo`, `wt-local`, `wt-*` | commit·push | 32 |
| `passed/` | `zgw-work-*-*/repo`, `wt/feat-a` | commit·push | 40 |
| `passed/` | `zgw-merge-turn-*/main`, `wt-a`, `wt-b` | commit | 9 |
| `passed/` | `zgw-repo-allow-*/repo` | commit | 9 |
| `passed/` | `zgw-init-deep-guard-*/repo` | commit | 3 |
| `passed/` | `zgw-scan-cli-*/…` | commit | 3 |
| `passed/` | 그 밖의 `zgw-*` 임시 폴더 | commit | 3 |

- `denials/` 5개는 cd63d038 기록의 "5개가 'Git 보안검사: 커밋 거부'로 실패"와 개수가 같습니다.
- `pass/` 파일은 내용 키 이름과 시각만 담아 저장소나 세션을 알 수 없습니다. 이 95개는 시각으로만 연결됩니다(추정).

## 판단

- `denials/`·`passed/` 104개: 작업 cd63d038 세션 환경을 받은 시험 프로세스의 임시 저장소 커밋·push에서 운영 보안검사 훅이 쓴 기록입니다. 세션 파일과 저장소 경로로 확인됨.
- `pass/` 95개: 같은 실행이 쓴 것으로 추정합니다(시각만 일치).
