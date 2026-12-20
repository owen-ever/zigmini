# 할 일 1: 시작 조건 확인과 단위 브랜치 준비 (개선 477, 작업 4bbda703)

기록 시각: 2026-12-17 KST(05:2x UTC). 기준: origin/dev `f284a90f`.

## 시작 조건
| 조건 | 명령 | 결과 |
| --- | --- | --- |
| 격리 작업 8a5b5044가 origin/dev에 있음 | `git -C ~/Developer/zigmini-gateway merge-base --is-ancestor feat/agent-isolation-8a5b5044 origin/dev` | 종료 0(충족) |
| 2.4.0-beta 릴리스 머지 `57bffac2`가 origin/dev에 있음 | `git -C ~/Developer/zigmini-gateway merge-base --is-ancestor 57bffac2 origin/dev` | 종료 0 |
| 새 브랜치가 8a5b5044를 포함 | `git -C ~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703 merge-base --is-ancestor feat/agent-isolation-8a5b5044 HEAD` | 종료 0 |
| 결정 E | main 명령 1 | "격리 없음 (추천)", 2026-12-07 22시대 KST. 운영자 원문은 계획의 "운영자 결정 기록" E 행. 계획은 이미 격리 없음 기준이라 할 일 변경 없음. "예약으로 만든 에이전트에게 특정 작업 시키기"는 범위 밖(운영자가 "추후"라고 함). |
| 시간대 버그 번호 | 패치 예정 노트 검색 | 버그 621. 근거 아래. |

## 시간대 버그 번호(621)
- origin/dev `docs/patch-notes-next.md`에 시간대 기본값 버그 항목 없음(시간대 관련 줄 검색 결과 무관한 2줄뿐).
- 최대 번호: origin/dev 619, `fix/login-617-618-d561970e` 619, worktree `fix-claude-browser-guide-4039acbb`의 커밋 안 한 노트 620("맥 웹 Claude 브라우저 로그인 ..."), 다른 worktree는 모두 611 이하.
- 그래서 다음 번호 621. 기록·커밋 전과 dev 머지 직전에 다시 확인한다.

## 같은 저장소의 진행 중 작업과 겹침
| 작업 | 브랜치·worktree | 이 계획과 겹치는 파일 | 판단 |
| --- | --- | --- | --- |
| d561970e (버그 617·618 로그인) | `fix/login-617-618-d561970e`, origin/dev보다 8커밋 앞섬 | `CHANGELOG.md`, `docs/patch-notes-next.md`만 | 코드 겹침 없음. 엔진 패치(`host/omo-check/patches/*`)를 바꾸므로 dev에 들어오면 최종 시험 전에 합친다. |
| 4039acbb (Claude 브라우저 로그인 안내) | worktree `fix-claude-browser-guide-4039acbb`, 커밋 없음(HEAD = origin/dev) | 커밋 안 한 `docs/patch-notes-next.md`(버그 620), `test/unit/accounts-*.guards.ts` | 코드 겹침 없음. 노트만 최종 머지 때 합친다. |
| release/2.4.0-beta-797ef7be | 1커밋 앞섬(12-10) | 노트·CHANGELOG | 이미 57bffac2로 배포됨, 영향 없음. |

## 브랜치와 worktree
- `git -C ~/Developer/zigmini-gateway worktree add -b feat/scheduled-runs-477-4bbda703 ~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703 origin/dev` 종료 0, HEAD `f284a90f`.
- `git -C <worktree> branch --unset-upstream`(origin/dev 추적을 풀어 기본 push가 dev로 가지 않게 함).
- `bun install --frozen-lockfile` 종료 0(14 packages).
- 훅 경로는 저장소 공용 설정이라 이 worktree에 따로 넣지 않음(git 보호 장치가 그 설정 명령을 막는다는 이전 기록).
- `zgw_merge announce` phase `preparing` 등록됨(2026-12-17T05:24:05Z).

## 계획 변경(3회차 검토 참고 3건 반영)
- 의존성 표 9번 행: 7과 8에 의존(8의 카드 목적을 웹 확인함이 씀). 8번 행 Blocks에 9 추가.
- 의존성 표 2번 행 쓰는 파일에 `host/schedule/cli.ts` 추가.
- 할 일 8의 앱 카드 화면 파일: `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`.
- 버그 번호 자리 10곳을 621로 바꿈.

## 이름 → 지금 줄 표(f284a90f, `git grep -n`)
계획의 파일:줄은 2026-12-07 `66dcf0fa` 기준이다. 이후 할 일은 아래 이름으로 찾는다. `NOT FOUND`는 검색식 문제이며 아래 고정 문자열 표에 다시 찾은 결과가 있다.

| 파일 | 이름(검색어) | 지금 줄(f284a90f) |
| --- | --- | --- |
| `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt` | `"main-goal.updated"\|else ->` | 555,572,742,747,777,1041,1157,1847,…(10) |
| `docs/task-routing-design.md` | `스케줄러\|scheduler` | 35,194,201 |
| `host/omo-bridge/task-control.ts` | `postWork` | 141,225,268,320 |
| `host/omo-bridge/task-control.ts` | `zgw_work_status\|registerTool` | 33,215,236,255,281 |
| `host/schedule/cli.ts` | `TIME_ZONE` | 43,90,101,148 |
| `host/schedule/cli.ts` | `Asia/Seoul` | 19,43 |
| `src/agent/api.ts` | `trusted` | 401,402 |
| `src/agent/tool-permissions.ts` | `principal(` | NOT FOUND |
| `src/agent/tool-permissions.ts` | `decision_purposes` | 393,521,532,609,735,1205 |
| `src/agent/tool-permissions.ts` | `OwnerPrincipal` | 8,35,623,633,1075,1105,1126,1173,…(10) |
| `src/config.ts` | `ZGW_TIMEZONE` | 81 |
| `src/config.ts` | `timeZone` | 34,81 |
| `src/config.ts` | `omoCwd` | 12,60 |
| `src/config.ts` | `omoSessionDir` | 13,61 |
| `src/config.ts` | `export function` | 49 |
| `src/decisions.ts` | `info(` | NOT FOUND |
| `src/decisions.ts` | `answer(` | NOT FOUND |
| `src/decisions.ts` | `handleHttp(` | NOT FOUND |
| `src/decisions.ts` | `tool_grant_principal_required` | 204,854 |
| `src/decisions.ts` | `parseDecisionAnswer` | 105,201,302 |
| `src/housekeeping/collectors/docker-image.ts` | `detached: true` | 25 |
| `src/housekeeping/collectors/docker-image.ts` | `process.kill(-` | NOT FOUND |
| `src/hub.ts` | `admitWorkRequest` | 2059 |
| `src/hub.ts` | `notifyWorkUpdates` | 1863,2087,2108,2123,2298,2541,2593 |
| `src/hub.ts` | `deliverAs: "followUp"` | 2140 |
| `src/hub.ts` | `streamingBehavior: "steer"` | 3103 |
| `src/hub.ts` | `maintenance_held` | 1381,1883,1958,2060,2414,3262,3275,3510,…(9) |
| `src/hub.ts` | `session_rotating` | 288,1537,1570,1591,2062,4637 |
| `src/main.ts` | `new OmoCheckScheduler` | 531 |
| `src/main.ts` | `function tickReminders` | 1390 |
| `src/main.ts` | `tickReminders()` | 1390,1396,1397 |
| `src/main.ts` | `function shutdown` | 1403 |
| `src/main.ts` | `/api/settings/notifications` | 1016 |
| `src/main.ts` | `agentToolClients.principal` | 353,556 |
| `src/main.ts` | `useToolPrincipal` | 556 |
| `src/main.ts` | `"/internal/work"` | 900 |
| `src/main.ts` | `"/internal/omo-check"` | 941 |
| `src/main.ts` | `/api/notify` | 971 |
| `src/main.ts` | `work.dispatch(` | NOT FOUND |
| `src/main.ts` | `new ReminderLoop` | 630 |
| `src/main.ts` | `runtimeSlot(` | NOT FOUND |
| `src/main.ts` | `main-goal` | 19,1052 |
| `src/main.ts` | `trusted` | 353,556,557,559,564,620,621,675,…(59) |
| `src/omo-check.ts` | `ownerConv` | 47 |
| `src/omo-check.ts` | `createOmoCheck` | 46 |
| `src/runtime/paths.ts` | `export function runtimeSlot` | 81 |
| `src/schedule/reminders.ts` | `function utcOffset` | 47 |
| `src/schedule/reminders.ts` | `ROUTINE_TIME` | 89,112 |
| `src/schedule/reminders.ts` | `function localDay` | 91 |
| `src/schedule/reminders.ts` | `function planRoutines` | 107 |
| `src/schedule/reminders.ts` | `notify(` | NOT FOUND |
| `src/schedule/reminders.ts` | `sendNow(` | NOT FOUND |
| `src/schedule/reminders.ts` | `30 \* 60` | 43 |
| `src/schedule/reminders.ts` | `interface Routine` | 79 |
| `src/schedule/reminders.ts` | `type Routine` | 124 |
| `src/security-check.ts` | `export function defaultChecker` | 100 |
| `src/security-check.ts` | `scan(` | NOT FOUND |
| `src/security-check.ts` | `countFindings` | 120,162,265 |
| `src/security-check.ts` | `findingSummary` | 170,175 |
| `src/server-text.ts` | `export function say` | 31 |
| `src/store.ts` | `export type WorkStatus` | 206 |
| `src/store.ts` | `WorkStartRequest` | 277,3841,3867 |
| `src/store.ts` | `function terminalWork` | 311 |
| `src/store.ts` | `CREATE TABLE IF NOT EXISTS` | 603,609,620,629,637,641,645,653,…(29) |
| `src/store.ts` | `workCommandByKey(` | NOT FOUND |
| `src/store.ts` | `createWork(` | NOT FOUND |
| `src/store.ts` | `request_key_conflict` | 289,3875,3895 |
| `src/store.ts` | `createOmoCheck(` | NOT FOUND |
| `src/store.ts` | `addWorkCommand(` | NOT FOUND |
| `src/store.ts` | `answerAgentToolDecision(` | NOT FOUND |
| `src/store.ts` | `BEGIN IMMEDIATE` | NOT FOUND |
| `src/work.ts` | `mainThinkingLevel` | 588,911 |
| `src/work.ts` | `requestStatus` | 719 |
| `src/work.ts` | `owner(` | NOT FOUND |
| `src/work.ts` | `"/internal/schedule"\|/internal/omo-check` | NOT FOUND |
| `src/work.ts` | `createHash("sha256")` | NOT FOUND |
| `src/work.ts` | `role_forbidden` | 518,530,538,583 |
| `src/work.ts` | `operation` | 97,420,443,529,533,585,595,603,…(15) |
| `web/app.js` | `main-goal.updated` | 1838 |
| `web/app.js` | `function setupSwitch` | 3389 |
| `web/app.js` | `submitDecision` | 865,4343,4346,4347,4427,4507,4513,4773,…(10) |
| `web/app.js` | `x-zigmini-page-nonce` | 1282 |
| `web/decisions.js` | `OWNER_ANSWER_PURPOSES` | 651,720 |
| `web/decisions.js` | `ownerAnswerRequired` | 719 |
| `web/index.html` | `main-goal-settings` | 285 |
| `web/index.html` | `id="gc"` | 293 |
| `web/tour.js` | `id: "settings"` | 44,49 |
| `web/tour.js` | `opens` | 32,33,43,253,256,263 |

### 고정 문자열로 다시 찾은 것
| 파일 | 이름 | 지금 줄 |
| --- | --- | --- |
| `src/agent/tool-permissions.ts` | `principal(req` | 1507,1526,1579 |
| `src/agent/tool-permissions.ts` | `  principal(` | NOT FOUND |
| `src/decisions.ts` | `  info(` | NOT FOUND |
| `src/decisions.ts` | `info(` | 221,238,290,295,325,348,381,768,…(9) |
| `src/decisions.ts` | `  answer(` | NOT FOUND |
| `src/decisions.ts` | `async answer(` | NOT FOUND |
| `src/decisions.ts` | `handleHttp(` | 796 |
| `src/housekeeping/collectors/docker-image.ts` | `process.kill(` | 32 |
| `src/main.ts` | `.dispatch(` | 535,540 |
| `src/main.ts` | `runtimeSlot` | NOT FOUND |
| `src/schedule/reminders.ts` | `notify(` | 214 |
| `src/schedule/reminders.ts` | `sendNow(` | 210,215,218 |
| `src/security-check.ts` | `scan(` | 104,119 |
| `src/store.ts` | `workCommandByKey(` | 3831,3850,3869,3892 |
| `src/store.ts` | `createWork(` | 3855,3867 |
| `src/store.ts` | `createOmoCheck(` | 3841 |
| `src/store.ts` | `addWorkCommand(` | 3890,4454,5117 |
| `src/store.ts` | `answerAgentToolDecision(` | 4222 |
| `src/store.ts` | `BEGIN IMMEDIATE` | NOT FOUND |
| `src/store.ts` | `immediate` | 594,713,765,795,950,1029,1078,1155,…(102) |
| `src/work.ts` | `owner(` | 498,525 |
| `src/work.ts` | `/internal/` | NOT FOUND |
| `src/work.ts` | `sha256` | 590 |

바뀐 점(요약): `createWork` 3514→3855, `createOmoCheck` 3841, `addWorkCommand` 3537→3890, `answerAgentToolDecision` 3848→4222, `terminalWork` 304→311, `WorkStatus` 199→206, `tickReminders` 1267→1390, `shutdown` 1282→1403, `OmoCheckScheduler` 474→531, `work.dispatch` 478→535·540, `/internal/work` 806→900, `/internal/omo-check` 847→941, `/api/notify` 873→971, `/api/settings/notifications` 917→1016, `agentToolClients.principal` 341→353·556, `hub.admitWorkRequest` 1806→2059, `followUp` 1887→2140, `steer` 2804→3103, `OWNER_ANSWER_PURPOSES` 650→651, `main-goal.updated` 1819→1838, `#main-goal-settings` 270→285, `decision_purposes` 359→393 근처, 도구 주체 `principal(req` 1301→1507. Store 트랜잭션은 `BEGIN IMMEDIATE` 문자열이 아니라 `.immediate(` 호출(예: 594행)이다.
