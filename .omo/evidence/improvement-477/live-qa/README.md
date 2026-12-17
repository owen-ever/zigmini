# Improvement 477: live isolated gateway run of scheduled runs

Date: 2026-12-17 (KST). Branch `feat/scheduled-runs-477-4bbda703-qa4`, code at HEAD 6034bea1 (no product code changed).

## Setup

- Launcher: `test/fixtures/scheduled-runs-live-qa.ts`, built on `startInboxServer` (test/fixtures/inbox-server.ts). It starts this tree's `src/main.ts` with a temp `ZGW_HOME`/`ZIGMINI_HOME`/`HOME` and data folder, its own web port (49823), the contract test engine 5.1.79-zgw.19 (test/fixtures/contract-engine.ts) and the fake model (test/fixtures/fake-model.ts). No real or paid model was called. The gateway's own tick was left at its default (`ZGW_REMINDER_TICK_MS` unset, 60 s).
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/scheduled-runs-live-qa.ts <stop-file> <run-dir>`. It waited for a heavy `test` slot from 16:07 to 17:15 (two other `test:all` runs held both slots) and then held one slot for the whole live run.
- Owner identity for the changing requests: `POST /api/agent-tool-client` with `Origin` and `x-zigmini-agent-tool-client: 1`, then `Cookie: zigmini_agent_tool=<cookie>` and `x-zigmini-page-nonce: <nonce>` (raw/00-owner-issue.txt). This is the same check the web page uses.
- The question to main went over the web WebSocket (`/ws`) as `{"type":"input.text","conv":"main",...}`, the message `web/app.js` sends.
- Disk and fseventsd: before, 58.7 GiB free and a largest fseventsd RSS of 55 MB. After, 57.7 GiB free and 56 MB.

## Timeline

The gateway started listening at 17:15:37.711, so its 1-minute tick runs at about :37.7 each minute.

| Local time (KST) | Step | Observable | Result |
|---|---|---|---|
| 17:15:52.3 | 1 | `GET /api/settings/scheduled-runs` -> 200, `timeZone` `Asia/Seoul`, `schedules: []` (raw/01) | PASS |
| 17:16:03.77 | 2 | `POST` schedule A, daily 17:18, script `printf '예약 실행 확인용 지시입니다\n'` -> 201, `nextAt` 08:18:00Z (raw/02) | PASS |
| 17:16:03.82 | 2 | `POST` schedule B, daily 17:18, script `exit 0` -> 201 (raw/03) | PASS |
| 17:16:03.86 | 2 | `POST` schedule C, daily 17:19, script reads a named pipe, `scriptTimeoutS` 600 -> 201 (raw/04) | PASS |
| 17:18:37.714 | 3 | The tick after 17:18 claims A and B (`recordedAt` 08:18:37.714Z for both) | PASS |
| 17:18:37.731 | 3a | A: `state` `started`, `workId` fd947fb3 (raw/05) | PASS |
| 17:18:37.735 | 3b | B: `state` `skipped_empty`, `workId` null, `finishedAt` 08:18:37.735Z (raw/05) | PASS |
| 17:18:37.735 / 17:18:38.379 | 3 | Gateway log: `open_session` requested and acknowledged for A's work session (raw/gateway.log lines 7-8) | PASS |
| 17:18:38.526 | 3a | The fake model gets the work session's first request: `ZGW_WORK_COMMAND` start with `automation: scheduled-run`, the scheduled-run preface ("This work is a scheduled run. Schedule 예약 A 출력 있음, due 2026-12-17 17:18, time limit 120 minutes. ...") and A's output `예약 실행 확인용 지시입니다` (raw/fake-model-excerpts.txt) | PASS |
| 17:18:45.8 | 3 | `GET /api/work-status`: one work, titled `Scheduled: 예약 A 출력 있음` (raw/06) | PASS |
| 17:19:37.715 | 4 | The tick after 17:19 claims C: `state` `running` (raw/07); process `/bin/sh $TMPDIR/zgw-sched-Sm2Y3p/script` (pid 12988) is alive | PASS |
| 17:19:38.593 | 4c | Question to main sent over `/ws`: `ZGW_TEST_MAIN_PING main-answer-86d9089e` (raw/ws-main-question.txt) | PASS |
| 17:19:38.675 | 4c | The fake model receives the main request containing the token (raw/fake-model-excerpts.txt) | PASS |
| 17:19:38.690 | 4c | Main's reply `message.delta` `main-answer-86d9089e` arrives, 97 ms after sending; `message.final` at .691, `turn.completed` at .792 | PASS |
| 17:19:38.697 / .748 | 4c | C is still `running` after main answered (raw/08) | PASS |
| 17:19:47.349 | 4 | Pipe released (`printf 'pipe-released\n' > c.pipe`) | - |
| 17:19:47.401 | 4 | C: `state` `started`, `workId` c2534426 (raw/09); fake model gets C's work start with `파이프 해제 뒤 지시입니다: pipe-released` at 17:19:47.601 | PASS |
| 17:19:49.0 | 5 | `GET /api/work-status`: exactly two works, A and C, and none for B (raw/10) | PASS |
| 17:19:49 | 5 | `pgrep -fl zgw-sched-`: no process; no `$TMPDIR/zgw-sched-*` folder left (raw/11) | PASS |
| 17:20:20 | Cleanup | Stop file created; launcher printed `SRQ_CLEANED`; the heavy session exited 0 (raw/launcher.out) | PASS |
| 17:20:31 | Cleanup | `kill -0` fails for gateway 5541, engine 5446, launcher 5434 and the heavy wrapper (47568, 47570, 47572); `lsof` is empty for ports 49823, 49824 and 49829; temp root removed (raw/cleanup.txt) | PASS |

## Notes

- The scheduled-run loop (`src/schedule/runs.ts`) prints only errors, so the gateway log has no line of its own for a claim or a skip. The tick shows in the occurrence records (`recordedAt` at the tick phase) and in the `open_session` receipts of the work sessions, 20 ms after the claim.
- The preface was in English because the isolated home has no language setting. The text matches `SCHEDULED_RUN_PREFACE.en` in `src/server-text.ts`.
- The works stay `waiting_input` because the fake model answers a work start without a work report. This QA covers scheduled runs, not the work report flow.
- `~/.zigmini` listing (data, omo and generations pruned): the only new or removed paths are under `heavy-slots/` (other runs' slots and waits), `git-guard/state/` (written 17:13 to 17:16 by other sessions' git commands) and `cache/node-compile-cache/`. That last folder is the shared Bun compile cache named by `NODE_COMPILE_CACHE` in the agent environment, and other runs on this Mac use it too. 15 of its entries are from 16:54, before this run held its slot. Entries from 17:14:49, 17:19:42 and 17:20:20 cannot be attributed to this run or to the others from the listing alone (estimate). No file appeared outside these three folders.
- Home paths are written as `~` and temp folders as `$TMPDIR/`; the cookie and the page nonce are replaced with `<cookie>` and `<nonce>`.
