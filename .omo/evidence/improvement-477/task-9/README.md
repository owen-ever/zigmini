# Improvement 477, todo 9: web settings section "Scheduled runs" and the tour's ninth step

Work 4bbda703, branch `feat/scheduled-runs-477-4bbda703-t9` (base 44f423ae). Recorded 2026-12-17 (KST).
Paths are written from the repository root; the home folder is `~`. No server code (`src/*`) was changed.

## What was built

- `web/index.html`: section `#scheduled-runs-settings` right after `#main-goal-settings` and right before `#gc`.
- `web/schedules.js` (+ `web/schedules.d.ts`): the section. Pure rules (form check, request body, cadence line, next run in
  the gateway's time zone, state words, refusal sentences, test-run view, blocking work) and `mountScheduledRuns`, which
  draws the list and the form. The list is redrawn on every change; the open form sits beside it in its own host, so a
  redraw never takes a field out of the page while the user types (an input method would lose its syllable).
- `web/i18n/schedules.js` (+ `.d.ts`): the `schedules.*` dictionary, the same keys and placeholders in English and Korean.
- `web/app.js`: mounts the section with the owner request (`accountsRequest`), reads it when the settings open and again on
  `scheduled-runs.updated` while they are open.
- `web/style.css`: the schedule card and its rows join the existing account rules; new are only the stacked form field
  (`.schedule-field`), its hidden rule, the blocked line colour and the 44px rule of the section at phone width.
- `web/decisions.js`: `scheduled_run_proposal` joins `OWNER_ANSWER_PURPOSES` (the card of todo 8 then sends the owner proof).
- `web/tour.js`, `web/i18n/tour.js`: step `scheduledRuns` after `settings`. It opens the settings only while they are
  closed, keeps the section in view while it grows, and its last 다음 leaves the dialog open with the focus on its title.

Layout brief: one schedule is one card in the look of an account provider (`.account-provider` rules), its head and its
recent runs are laid out like an account's head and rows; texts, buttons, the switch, fields, the test result and the
delete confirmation are existing pieces (`device-main/name/sub`, `text-btn`, `update-run`, `update-buttons`, `switch`,
`access-input`, `pe-textarea`, `gc-all`, `update-ask`, `inbox-dismiss`). `web/DESIGN.md` was read and not changed.

## Tests (written first)

- `fail-first.txt`: the run before the implementation, 92 pass / 27 fail / 2 errors on 5 files (the new module did not exist).
- Final code, clean environment (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`):
  - `bun test test/unit/scheduled-runs-web.test.ts test/unit/tour-web.test.ts test/unit/settings-i18n-web.test.ts
    test/unit/web-i18n-c.test.ts`: exit 0, 106 pass, 0 fail (`unit-final-named.txt`).
  - every unit test file that reads a file this unit changed (71 files): exit 0, 1330 pass, 0 fail (`unit-final-related.txt`).
  - `bunx tsc --noEmit`: exit 0.
- New test cases: 35 in `test/unit/scheduled-runs-web.test.ts`; 3 guards in `test/unit/tour-web.guards.ts` (29 to 32), which
  the mutation run `tour-web` watches. Updated for the ninth step and the new keys: `test/unit/tour-web.test.ts`,
  `test/unit/tour-web.guards.ts`, `test/fixtures/tour-dom.ts`, `test/unit/agent-lock-web.test.ts` (step count),
  `test/unit/settings-i18n-web.test.ts` (dictionary list), `test/unit/agent-tool-web.guards.ts` (the new owner purpose).
- `draft-guard.txt`: the frontend draft lint on `web/style.css`, `web/index.html`, `web/schedules.js`: 3 findings, all on
  lines that existed before this unit (`.approval`, `.security-card`, `.tour-ring`); none on a line of this unit.

## Mutation

Required runs, each `bun run heavy mutation --clean-env -- bun run test:mutation <name>` with a fresh seed (outputs
`mutation-<name>.txt`, resources before and after in `mutation-resources.txt`, the runner's own records under
`.omo/evidence/mutation/`):

| run | seed | sample / candidates | killed | survivors | exit |
|---|---|---|---|---|---|
| tour-web | 1933180151 | 16 / 187 | 16 | 0 | 0 |
| settings-i18n-web | 724708638 | 12 / 57 | 12 | 0 | 0 |
| web-i18n-c | 1936208162 | 16 / 55 | 16 | 0 | 0 |

- `mutation-select-list.txt`: `bun scripts/mutation-run.ts --list` on this tree: anchors checked 3145, missing 0. Of the
  mutation files it selects, 20 watch a file this unit changed; only `tour-web` has mutants on lines this unit changed
  (web/tour.js line 263). The random sample above did not draw them, so the regions this unit changed were checked in
  full with a scratch runner (below).
- Scratch checks (a copy of the tree outside the worktree, one mutant at a time, the unit test file as the judge; not a
  repository test):
  - `scratch-sweep-tour-seed1077178602.json`: `TOUR_STEPS`, `reveal` and `prepareHits` of web/tour.js against
    `test/unit/tour-web.test.ts`: 18 of 18 killed.
  - `scratch-sweep-schedules-first-seed152050298.txt`: the first sweep of web/schedules.js: 202 of 237 killed. Its 35
    survivors showed real gaps (focus after a request, a second submit, a refused delete, an older read that answers
    late, the hidden form host) and some equivalent code; the code was simplified and the tests extended.
  - `scratch-sweep-schedules-seed203503986.json`: after that: 213 of 214 killed. The survivor is `content.rows = 6` to
    `7`, the height of the content field, which is presentation and was looked at in the browser.
- A full-count rerun of `tour-web` (187 mutants) was started as a fourth heavy run and cancelled before it started: it
  waited behind another work's `test:all` and held the exclusive wait mark against other works. No mutant ran in it.
- The mutation guard pair for the scheduled runs code is todo 12 of the plan (`test/unit/scheduled-runs.guards.ts`, with a
  `-web` pair if needed); this unit adds no guard file for web/schedules.js.

## Browser QA on the real page

- Engine: Aside CLI `aside repl` 1.26.906.1630, the first in the browser order. It worked, so the BrowserSkill extension
  and a headless Chrome were not used. Each step is one `aside repl` call that opens its own background tab, sets the
  viewport on that tab only, acts, prints checks and screenshots, clears the viewport override (`page.emulate(null)`,
  compared with a fresh tab: width, height and DPR equal) and closes its tabs. No other tab was attached or changed.
- Gateway: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/scheduled-runs-web-qa.ts
  <stop-file>`: the isolated inbox server (temp home, own ports, the contract test engine, fake model `fake-1`), page
  `http://127.0.0.1:<port>/`, UI language Korean.
- `browser-qa.json`: every step with its checks: 7 steps, 68 checks, 0 failed.

| scenario | result |
|---|---|
| 설정, 예약 추가, name 메일 확인, script `printf '받은 메일을 확인하고 할 일 목록을 보고하세요\n'`, 매일, 09:00, 저장 | the list shows 1 schedule, `매일 09:00 · 다음 실행 12. 18. (금) 09:00`; GET has it |
| 시험 실행 | the result box shows `받은 메일을 확인하고 할 일 목록을 보고하세요` |
| 지금 실행 | record `작업 시작` with a copy button for the work id; one work card `예약: 메일 확인` in the work status drawing |
| switch off | GET shows `enabled: false`; the row says `꺼짐` |
| empty time, 저장 | `시각을 입력하세요.`, the field is marked and focused, no request leaves the page (revision unchanged) |
| script `exit 0`, 시험 실행 | `출력 없음` |
| 지금 실행 while the earlier work is not finished | `앞 작업이 안 끝남: 예약: 메일 확인`; record `건너뜀(앞 실행 진행 중)` |
| 안내 투어 다시 보기 from the settings | step `9/9` frames the whole section inside the screen at 1280 and at 390; 다음 ends the tour, the settings stay open, the focus is on their title |
| delete on the phone width | the confirmation names the schedule, 그대로 두기 has the focus; 삭제 확인 deletes; the empty line returns |

- Layout checks at every capture (in `browser-qa.json`): nothing of the section outside its card or the screen, no two
  controls overlapping, no clipped text, no sideways page overflow; at 390 every control of the section is at least 44px tall.
- Screenshots (`screenshots/`, 21 files, 23 to 147 KB each, all looked at; `15-delete-confirm-390.png` was encoded again
  without loss, because the private data scan read seven bytes of its compressed data as the shape of an email address): 1280 px: `01-empty`, `02-form`, `02b-form-end`,
  `02c-form-weekly`, `03-saved`, `04-test-output`, `05-run-started`, `05b-blocked`, `06-work-card`, `07-off`,
  `08-empty-time`, `09-test-empty`, `10-tour-step9`. 390 px: `11-list`, `12-result-recent`, `13-form`, `13b-form-end`,
  `14-tour-step9`, `15-delete-confirm`, `16-empty`, `17-add-form-text-once`.
- `13-form-390.png` and `13b-form-end-390.png` were retaken on 2026-12-17 (`../inbox-approval-qa/README.md`, step 4):
  the first captures still showed the old cadence label 요일, and the form now says 요일 지정.
- Two things were changed on the page for the captures only, to keep this Mac's data out of them: the security check
  section above (its automatic items show the account name and the home path of the Mac the gateway runs on) is blanked
  with `visibility: hidden`, and the work folder field holds a typed `/tmp`, because its placeholder is the gateway's
  default folder, a per-user temp path. The placeholder itself is checked in the DOM (step F).
- Not pressed in the browser: 작업 ID 복사, because it writes the clipboard of the Mac. The unit test covers both outcomes.

## Cleanup

See `cleanup.txt`: the gateway stopped on the stop file (`SRQ_CLEANED`, exit 0), all 9 processes of its tree are gone,
nothing listens on its port, and its temp folder is removed. The scratch folder (outside the worktree) is moved to the
Trash after the commit.

## Open points for the next steps

1. `web/schedules.js` has 547 non-comment lines in one module (rules, form, list), marked `SIZE_OK` like
   `web/accounts.js`. Splitting the form builder out is possible and was left out of this unit.
2. `test/fixtures/tour-web-qa.ts` was updated for nine steps (counts and the last step) but not run. Its walk expects step
   7 (+ 에이전트). On a gateway whose agents are locked, which is what `startInboxServer({})` starts, the tour skips that
   step (seen here: `6/9` goes to `8/9`), so that fixture already could not pass before this unit.
3. The tour step was checked with one schedule. A section taller than the screen (many schedules) was not checked in the
   browser; the tour may then skip the step as covered.
4. A `scheduled_run_proposal` card now answers with the owner proof. Its refusals go through the tool card wording in
   `settleSubmit` (`toolErrorText`); the QA of todo 8 should look at those sentences.
5. During the runs 49 new file names appeared under `~/.zigmini` outside `heavy-slots`: 35 in
   `cache/node-compile-cache` and 14 in `git-guard/state`. The work session's environment sets `NODE_COMPILE_CACHE` to
   that cache folder, so bun processes of work sessions (this one included) write there, and the git guard records the
   git commands of work sessions. The isolated gateway and the tests themselves (unit tests, tsc, the mutation test
   files) ran with temp homes and a clean environment, without that variable. The `bun run heavy` runner and the other
   bun commands of this session run in the session's environment and can add entries to that compile cache.
6. The browser keeps the cookie `zigmini_agent_tool` per host, not per port. The gateway reuses a value it is sent and
   sets one only when there is none, so the isolated gateway did not replace a cookie of another gateway on this host name.
