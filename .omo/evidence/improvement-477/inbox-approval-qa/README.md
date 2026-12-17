# Improvement 477: a main schedule proposal approved and rejected in the web inbox (browser QA)

Work 4bbda703, branch `feat/scheduled-runs-477-4bbda703-qa9` (HEAD 952b59b7 when the run started). Recorded 2026-12-17 (KST).
No product code changed. Paths are written from the repository root; the home folder is `~`.

## Setup

- Gateway: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/scheduled-runs-web-qa.ts <stop-file>`
  in the background, watched for `SRQ_READY`. The isolated inbox server: temp home, own ports (web 59073), the contract test
  engine and fake model `fake-1`. The heavy test slot was taken at 18:53 after other works' runs freed it (`launcher.txt`, repeated wait lines counted).
- How main proposed: a WebSocket `input.text` on conversation `main` with the line
  `ZGW_TEST_TOOL {"name":"zgw_schedule_propose","args":{...}}`. The fake model then calls the tool once and answers
  `ZGW_TOOL_RESULT <result>` (`test/fixtures/fake-model.ts`, as `test/contract/work-retitle.contract.test.ts` does). No real or
  paid model was called.
- Browser engine: Aside CLI `aside repl` 1.26.906.1630 (browser order 1). It worked, so BrowserSkill and a headless Chrome
  were not used. Every step is one call that opens its own background tab, sets the viewport on that tab only (1280x800 or
  390x844), acts, captures, clears the override with `page.emulate(null)` and closes the tab. The browser had 25 tabs before
  and after each step. Screenshots came back as base64 on stdout.
- For the settings captures only, the security check section was set to `visibility: hidden`, as in `../task-9/README.md`.
  The work folder in every proposal and form is `/tmp`, so the gateway's per-user default folder is not shown.

## Steps

The 01/02 captures (`01-proposal-card-1280.png`, `01b-…`, `02-proposal-card-390.png`) show the card before card fix b5a535ac. The card on the final tree is in `../F3/screenshots/07-proposal-card-1280.png` and `../F3/screenshots/08-proposal-card-390.png` (`../F3/README.md`, step 3).

| n | local time | action | observable | result |
|---|---|---|---|---|
| 1 | 19:00 | main proposes `아침 메일 확인`: every day 09:00, a script (`printf '받은 메일을 확인하고 할 일 목록을 보고하세요\n'`), folder `/tmp`; tool result `{"decision_id":"ba32bc8c-…","state":"open"}` | `GET /api/settings/scheduled-runs`: 0 schedules. Web inbox: one card titled "예약 작업으로 만들까요?" with name, cadence "매일 09:00 (시간대 Asia/Seoul)", kind, folder, limits, the script in a `<pre>` block and the sentence "허가하면 이 스크립트가 사람 없이 정해 둔 시각마다 이 맥 사용자 권한으로 실행됩니다. 출력은 새 작업의 지시가 됩니다."; buttons 예 / 아니오 / 답변 보내기. No home path, temp path or `@` in the inbox text. `01-proposal-card-1280.png`, `01b-proposal-card-warning-1280.png` (card body scrolled to the warning), `02-proposal-card-390.png` | PASS |
| 2 | 19:01:27 | in the inbox, click 예, then 답변 보내기 on that card | the card leaves the list (count 0); the decision is `closed`, reason `schedule_proposal_applied`; GET: exactly 1 schedule, `아침 메일 확인`, `createdBy: "main"`, daily 09:00, script, `/tmp`, enabled, revision 1. Settings, 예약 실행: "아침 메일 확인 · 매일 09:00 · 다음 실행 12. 18. (금) 09:00". `03-after-approve-inbox-1280.png`, `04-settings-list-1280.png` | PASS |
| 3 | 19:01:58 | main proposes `저녁 정리` (every Mon, Wed, Fri 18:30, fixed text); in the inbox click 아니오, then 답변 보내기 | the card leaves the list; the decision is `closed`, reason `schedule_proposal_rejected`, answer `{"confirmed":false}`; GET still 1 schedule (`아침 메일 확인`). `05-second-proposal-1280.png`, `06-after-reject-inbox-1280.png` | PASS |
| 4 | 19:02 | at 390 px: settings, 예약 실행, 편집 on `아침 메일 확인`, cadence set to 요일 지정, capture the head and the end of the form, then 취소 | the cadence field shows "요일 지정" and the weekday boxes; folder `/tmp`; after 취소 GET shows revision 1 and rule daily (nothing saved). The two stale task-9 captures `13-form-390.png` and `13b-form-end-390.png` were replaced with these | PASS |

Machine-readable record: `steps.json` (the four steps, the trail below, the card text and the final schedule list).

## What happened on the way (not product faults)

- The engine asked its own tool permission ("Permission request: zgw_schedule_propose", 10-minute deadline) before each
  proposal, because this isolated server does not start with the full-access preset. It was answered in the browser
  (Allow once / 승인, then the send button) each time, and then the tool ran.
- The first proposal (18:57, decision 8d06bde8) was made while the gateway language was English, so its card says
  "Make this a scheduled run?". The language was then set to 한국어 in the web settings. That English card stayed open and
  unanswered; it is visible under the Korean cards in some captures and created nothing.
- A second proposal in the same main session answered `work_http_409 {"error":"source_conflict"}`. The fake model always
  uses the tool call id `call_test_tool`, and a proposal's request key is the main session file plus the tool call id, so
  the same key came with different content. Refusing that is the intended guard; a real model gives each call its own id.
  The web's 새 세션 button was pressed before each further proposal (19:00 and 19:01), which gives a new session file.

## Observations for follow-up (no fix made here)

1. The card body is a fixed-height box that scrolls (`approval-detail`, 278 px of content in 220 px). On the card as it
   opens, the warning sentence is cut after its first line at 1280 and 390, and the script line is cut on the right. A
   reader who does not scroll inside the card can approve without seeing the whole warning. See `01-…` vs `01b-…`.
2. The card's "대기 이유" line reads "현재 담당이 다시 낸 질문입니다. 답하면 그대로 전달합니다." on a fresh proposal, which
   does not describe a new schedule proposal.

## Cleanup

`cleanup.txt`: the gateway stopped on the stop file (`SRQ_CLEANED`, launcher exit 0); `kill -0` on its pid fails, port 59073
is free, the test slot is released and its temp home is gone. Under `~/.zigmini` only `heavy-slots` entries changed.
All browser tabs of this run are closed. The run's temp folder was moved to the Trash.
