# Task 10a evidence: operator notes for scheduled run scripts (improvement 477)

Worktree: ~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703-t10a, base 10e3ced1.
Sections were cut with awk from "### Scheduled run scripts" to "## Documentation languages" (docs/operator.md) and from "### 예약 실행 스크립트" to "## 문서 언어" (docs/operator.ko.md). Counts are `rg -c -e '<pattern>'` on each cut.

| Pattern | English matches | Korean matches | Result |
| --- | --- | --- | --- |
| `ZGW_SCHEDULE_ID` | 1 | 1 | same |
| `ZGW_SCHEDULE_NAME` | 1 | 1 | same |
| `ZGW_SCHEDULE_DUE_AT` | 1 | 1 | same |
| `ZGW_SCHEDULE_LAST_STARTED_AT` | 1 | 1 | same |
| `/ 50 /` | 1 | 1 | same |
| `16 KiB` | 1 | 1 | same |
| `4 KiB` | 1 | 1 | same |
| `5-600 s` | 1 | 1 | same |
| `기본 60/default 60` | 1 | 1 | same |
| `10-1440 min` | 1 | 1 | same |
| `기본 120/default 120` | 1 | 1 | same |
| `/ 4 /` | 1 | 1 | same |
| `30 min` | 1 | 1 | same |

Numbers checked against code: SCHEDULE_LIMIT = 50 (src/schedule/run-types.ts:9), outputBytes 16 * 1024, stderrHeadBytes 4 * 1024, killGraceMs 5_000 (src/schedule/script-runner.ts:51), inherited env list (src/schedule/script-runner.ts:77) and ZGW_SCHEDULE_* (:238-241). Script time 5-600 s default 60, work time 10-1440 min default 120, 4 at once and the 30 min window come from the plan (decisions table and todo 7) as stated.

`rg -n '[가-힣]'` over the English cut: exit=1 (exit 1 = no match).
`rg -n '[em/en dash]'` over both cuts and docs/task-routing-design.md: exit=1 (exit 1 = no match).

docs/task-routing-design.md: one row added to the table in section 1 with the plan's wording from "직접 정한 결정 (근거)".
