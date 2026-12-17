# Task 10a evidence: operator notes for scheduled run scripts (improvement 477)

Worktree: ~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703-t10a. First commit 6eabcc4b; this table is regenerated for the follow-up commit that answers the verifier (M1, M2, N1-N4).
Sections were cut with awk from "### Scheduled run scripts" to "## Documentation languages" (docs/operator.md) and from "### 예약 실행 스크립트" to "## 문서 언어" (docs/operator.ko.md). Counts are `rg -c -e '<pattern>'` (matching lines) on each cut.

| Pattern | English lines | Korean lines | Result |
| --- | --- | --- | --- |
| `ZGW_SCHEDULE_ID` | 1 | 1 | same |
| `ZGW_SCHEDULE_NAME` | 1 | 1 | same |
| `ZGW_SCHEDULE_DUE_AT` | 1 | 1 | same |
| `ZGW_SCHEDULE_LAST_STARTED_AT` | 1 | 1 | same |
| `/ 50 /` | 1 | 1 | same |
| `16 KiB` | 2 | 2 | same |
| `4 KiB` | 1 | 1 | same |
| `8000` | 1 | 1 | same |
| `5-600 s` | 1 | 1 | same |
| `기본 60/default 60` | 1 | 1 | same |
| `10-1440 min` | 1 | 1 | same |
| `기본 120/default 120` | 1 | 1 | same |
| `/ 4[ .,]` | 1 | 1 | same |
| `30 min` | 1 | 1 | same |

`16 KiB` appears on two lines in each language: the script size row and the script output row.

Numbers checked against the feature worktree code (~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703):
- SCHEDULE_LIMIT = 50 (src/schedule/run-types.ts:9)
- SCHEDULE_INPUT_LIMITS textChars 8000, scriptBytes 16 * 1024, scriptTimeoutS 5-600 default 60, workLimitMin 10-1440 default 120 (src/schedule/api.ts:22-25)
- MAX_RUNNING_SCRIPTS = 4, text needs no slot (src/schedule/runs.ts:23, :116)
- outputBytes 16 * 1024, stderrHeadBytes 4 * 1024, killGraceMs 5_000 (src/schedule/script-runner.ts:51); stderr head only on a non-zero exit (:168)
- inherited env list (src/schedule/script-runner.ts:77), ZGW_SCHEDULE_* (:238-241)
- 30 min late window: plan value.

`rg -n '[가-힣]'` over the English cut: exit=1 (exit 1 = no match).
`rg -n '[em/en dash]'` over both cuts and docs/task-routing-design.md: exit=1 (exit 1 = no match).

docs/task-routing-design.md exception row (second column no longer repeats the label):
    36:| 게이트웨이 예외: 사용자 예약(개선 477) | 정해 둔 시각에 사용자 스크립트를 한 번 돌리고, 출력이 있으면 작업 하나를 만드는 데까지만 한다. | 작업 순서 정하기·재시도·자동 재실행·DAG는 맡지 않는다. |
