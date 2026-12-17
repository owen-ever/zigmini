# Improvement 477, F3: real manual QA on the final tree

Work 4bbda703, branch `feat/scheduled-runs-477-4bbda703-f3`, code at HEAD fc319e99 (includes card fix b5a535ac). Recorded
2026-12-17 (KST). No product code changed. Paths are written from the repository root; the home folder is `~`, temp folders
are `<tmp>` and the scratch folder of this run is `<scratch>`.

## Setup

- Gateway: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun <scratch>/launcher.ts <stop-file> <restart-file> <run-dir>`
  in the background, watched for `SRQ_*`. The heavy `test` slot was free and taken at 19:32:04; the gateway was ready at
  19:32:11 (`launcher.txt`). Web port 60044.
- Launcher: `test/fixtures/scheduled-runs-web-qa.ts` can only stop, and step 5 needs a restart on the same homes. The scratch
  wrapper (`launcher-wrapper.ts.txt`, kept outside the repository during the run) calls the same `startInboxServer({})` of
  `test/fixtures/inbox-server.ts` and its existing `restart()` when a restart file appears. `restart()` stops only the
  gateway process and starts it again with the same temp home, data folder, ports, contract test engine and fake model.
- Model: the fake model `fake-1` of the contract test engine. No real or paid model was called. Main's proposal was the
  chat line `ZGW_TEST_TOOL {"name":"zgw_schedule_propose","args":{...}}`, and the question to main was
  `ZGW_TEST_MAIN_PING <token>` (`test/fixtures/fake-model.ts`). Both were typed in the web chat box and sent with 전송.
- UI language set to 한국어 in the web settings before step 1. For the settings captures only, the security check section was
  set to `visibility: hidden` (its automatic items show this Mac's account name and home path), and every work folder is `/tmp`.
- The production gateway (port 8700) was not called. Nothing under `~/.zigmini/data` was opened.

## Browser

Engine: Aside CLI `aside repl` 1.26.906.1630, browser order 1. It worked, so BrowserSkill and a headless Chrome were not
used. Every step is one call that opens its own background tab with `openTab`, sets the viewport on that tab only
(1280x800 or 390x844), acts, captures and closes the tab with `closeTab`. The viewport reset was checked once: after
`page.emulate(null)` the tab read 1440x900 DPR 1, the same as a fresh tab. The Aside tab count was 25 before the first step
and 25 after the last one. Two calls failed on a wrong selector before their `closeTab`. The next calls still listed 25 tabs,
so the one-shot REPL session had closed those tabs.

## Steps

| n | local time (KST) | action | observable | result |
|---|---|---|---|---|
| 1 | 19:33:15 | Settings, 예약 실행, 예약 추가: name 메일 확인, 스크립트 `printf '받은 메일을 확인하고 할 일 목록을 보고하세요\n'`, 매일 09:00, folder `/tmp`, 저장 | list row `메일 확인 매일 09:00 · 다음 실행 12. 18. (금) 09:00`; GET has it with `createdBy: "web"` (`http/01a`). `screenshots/01-form-1280.png`, `02-saved-1280.png` | PASS |
| 1 | 19:33:2x | 시험 실행 | status `출력 받은 메일을 확인하고 할 일 목록을 보고하세요 실제 실행에서는 이 글이 새 작업의 지시가 됩니다.` `03-test-output-1280.png` | PASS |
| 1 | 19:33:25.0 | 지금 실행 | `실행을 시작했습니다. 결과는 최근 기록에 나옵니다.`; record `started`, workId 4f1259cf, source `manual`; `GET /api/work-status`: exactly 1 work, title `예약: 메일 확인` (`http/01b`); the work status drawing shows one card `예약: 메일 확인`. `04-run-now-1280.png`, `05-work-card-1280.png` | PASS |
| 2 | 19:33:37.4 | 예약 추가: name 출력 없음 확인, 스크립트 `exit 0`, 10:00, 저장; 시험 실행; 지금 실행; 최근 기록 | test run `출력 없음 ...`; record `12. 17. (목) 19:33 · 건너뜀(출력 없음)`, state `skipped_empty`, `workId: null` (`http/02a`); work-status still has only `예약: 메일 확인` (`http/02b`). `06-exit0-run-now-1280.png` | PASS |
| 3 | 19:33:55 / 19:34:16 | main proposal through the fake model (아침 메일 확인, daily 08:30, script, `/tmp`); the engine's own tool permission card `권한 요청: zgw_schedule_propose` answered 승인 + 답변 보내기 in the chat | `ZGW_TOOL_RESULT {"decision_id":"94bdf587-…","state":"open"}`; GET still 2 schedules, so nothing was applied yet (`http/03a`) | PASS |
| 3 | 19:34:4x | web inbox (확인함): the card `예약 작업으로 만들까요?` | the first line of its body is the warning `허가하면 이 스크립트가 사람 없이 정해 둔 시각마다 이 맥 사용자 권한으로 실행됩니다. 출력은 새 작업의 지시가 됩니다.` It is fully inside the card's box when the card opens (warning 137-209 px, box 129-349 px, at 1280 and at 390). The waiting lines are `상태 답 기다리는 중` and `대기 이유 지금 답을 기다리고 있습니다.`, with no "asked again" wording. `07-proposal-card-1280.png`, `08-proposal-card-390.png` | PASS |
| 3 | 19:34:43.3 | 예, then 답변 보내기 on that card | the card leaves the inbox (확인 필요 5 to 4). GET has exactly 1 schedule with `createdBy: "main"` (`아침 메일 확인`, daily 08:30, `/tmp`, enabled, revision 1) next to the 2 web ones (`http/03b`). `09-after-approve-inbox-1280.png` | PASS |
| 4 | 19:35:00.3 | `mkfifo /tmp/f3-pipe-<id>`; 예약 추가 파이프 대기, script `cat <pipe> \| sed ...`, script limit 600 s, 저장, 지금 실행 | record `스크립트 실행 중`, state `running`, `runningScripts: 1` (`http/04a`); host `pgrep` shows the `cat` process. `10-pipe-running-1280.png` | PASS |
| 4 | 19:35:01.806 to 19:35:02.278 | while the script was blocked, `ZGW_TEST_MAIN_PING main-answer-f3-<id>` sent to main in the chat | main's answer `main-answer-f3-<id>` was on the page 472 ms after sending, and the run was still `running` at 19:35:02. `11-main-answered-while-pipe-1280.png` | PASS |
| 4 | 19:35:07 | `printf 'pipe-released\n' > <pipe>` | record `started` at 19:35:07.672, workId 716f8e66, `runningScripts: 0` (`http/04b`); work-status adds `예약: 파이프 대기` (`http/04c`); no `cat` process left; the pipe was removed | PASS |
| 5 | 19:35:17 to 19:35:19 | GET, then restart the gateway on the same homes (pid 97630 to 3351; `kill -0 97630` fails), then GET | the two `GET /api/settings/scheduled-runs` bodies are byte-identical: 4 schedules with the same revisions and the same recent records (`http/05a`, `http/05b`). Settings after the restart, 최근 기록 opened on every row: `작업 시작` for 메일 확인 and 파이프 대기, `건너뜀(출력 없음)` for 출력 없음 확인, no runs for 아침 메일 확인. `12-after-restart-list-1280.png`, `12b-…`, `13-after-restart-list-390.png`, `13b-…` | PASS |

## Notes (not product faults)

- The started works ask the engine's permission for `zgw_work_report` (the fake model answers a work start that way), so
  their state stays `waiting_input`. That flow is outside F3.
- The isolated fixture seeds four inbox records (`Expired ordinary fixture`, …). They show in the inbox counts.
- The proposal card body still scrolls inside its fixed box. The warning is fully visible at the top, and the last limit line
  (작업 시간 상한) is cut at the bottom until the reader scrolls inside the card.

## Cleanup

`cleanup.txt`: the stop file was created at 19:35:48, and the launcher printed `SRQ_CLEANED` and `LAUNCHER_EXIT 0` at 19:35:52.
`kill -0` fails for both gateway pids (97630, 3351) and for the launcher and heavy wrapper pids. Port 60044 is free. The
heavy-slots folder is empty, so the test slot is released. The temp gateway home is removed and the named pipe is gone. The
`~/.zigmini` listing before and after (depth 3, without data, omo, generations, cache and engine contents) has no
difference. The run's watcher was stopped afterwards. The scratch folder is moved to the Trash after the commit.
