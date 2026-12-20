# Web screen check, forced new session (work 6f7ef2d9)

- Browser: Aside CLI `aside repl` (rank 1). Each step ran as one one-shot REPL session that opened its own tab and closed it
  at the end (`CLOSED` in every run). No user tab was read or touched. BrowserSkill and headless Chrome were not needed.
- Gateway: an isolated test gateway from `test/fixtures/inbox-server.ts` (temp gateway home and engine agent folder,
  contract engine 5.1.79-zgw.19, scripted model `test/fixtures/forced-takeover-model.ts`), started in the heavy `test` slot
  by a scratch script outside the repository. State shown: a held category child, a detached eval cell, a background
  terminal and a held main turn.
- Theme: the web page has one dark theme only (`web/style.css` has no `prefers-color-scheme` rule), so there is no light capture.
- Screenshots (JPEG, not committed: `.omo/**/*.png` is ignored and the files are evidence for the report only):
  `~/Documents/zigmini-output/force-rotate-6f7ef2d9/screens/`

| File | What it shows |
|---|---|
| `web-force-card-en.jpg` | Desktop 1440x900, English. Confirm card while a turn runs: when (after this turn), moves (recent conversation, 3 decisions, 1 subtask reconnected), stops (1 eval cell, 1 background terminal), the 5 min wait note, Force change / Cancel (focus on Cancel). |
| `web-force-card-ko.jpg` | Same card in Korean. |
| `web-force-scheduled-ko.jpg` | After 강제 교체: header status "강제 교체 예약됨" and the chat notice; the turn keeps running. |
| `web-force-waiting-ko.jpg` | After the turn was stopped: header "강제 교체: 백그라운드 작업을 기다리는 중(09:16까지)" and the wait notice naming "eval 셀, 백그라운드 터미널" (cap 1 min in this run via `ZGW_SESSION_TAKEOVER_WAIT_MS=60000`). |
| `web-force-done-ko.jpg` | After the cap: rotation notice (forced by the user), the new main's own turn on the handoff, "새 세션이 인계 메모를 받고 일을 이어서 합니다", header status cleared. |
| `web-force-card-phone-ko.jpg` | Phone width 390x844 on the own tab only: the card fills the screen and the buttons stay visible. |

- Viewport: the 390x844 override was set only on the step's own tab. That tab was closed, and a fresh tab then measured
  1440x900, the same as the reference measured before the override.

## Defect found and fixed during this check

- Symptom: the first wait notice printed the bridge's internal kind names, "백그라운드 작업(eval_cells, terminals)".
- Cause: `src/hub.ts` `takeoverWaiting` joined the raw `waiting` kinds into the notice.
- Fix: `TAKEOVER_WAIT_KIND` and `takeoverWaitLabel` name each kind in the UI language.
- Test: guard `background-items-are-waited-for-up-to-the-cap-then-closed-and-listed-in-the-memo` failed before the fix
  (`before-fix-waiting-notice.log`) and passes after it (`after-fix-waiting-notice.log`); a mutation region covers `takeoverWaitLabel`.
- The recapture `web-force-waiting-ko.jpg` shows the fixed text.

## Found, not fixed here (bug 629)

The reopened card after the rotation did not list the reconnected subtask, though it still ran. The new session's own task
list does not hold it (contract run record: `omo.task.updated` empty after the reconnect). A later rotation would neither
wait for it nor reconnect it. Recorded as bug 629 in `docs/patch-notes-next.md`; it needs an operator decision.

## Not from this change

- "Could not confirm that the message was processed" under the held message: `src/hub.ts` input acknowledgement after
  30 s (`workNotificationAckMs`), unchanged code; the scripted model held the turn longer than that.
- "박수 감지를 켜지 못했습니다: Permission denied": the test gateway's clap detection without microphone access.

## Command 2: the New session button (2026-12-18 11:10-11:16 KST)

Same isolated test gateway setup (temp gateway home and engine agent folder, contract engine 5.1.79-zgw.19, scripted
model), takeover wait cap 60 s (`ZGW_SESSION_TAKEOVER_WAIT_MS=60000`), Korean UI. Each step: Aside CLI one-shot
`aside repl` with its own tab, closed at the end (`CLOSED`). The scratch control server sent chat inputs and held or
released the scripted model; the web page itself was driven only through its New session button (#rotate-session).

| Case | What the page showed | Gateway events |
|---|---|---|
| Nothing holds it | no card (`#force-dialog` not opened) | `session.rotated` reason `manual` (the plain rotate) |
| (1) A held main turn | card "새 세션이 막혀 있습니다", why: "차례가 진행 중입니다"; after "강제로 바꾸기" status "강제 교체 예약됨" | no rotation while held; answer seq 24, `turn.completed` seq 26, `session.rotated` `manual_force` seq 28 |
| (2) A running category subtask | why: "하위 작업이 돌고 있습니다"; moves: "계속 도는 하위 작업 1개(새 세션에 다시 연결)" | rotated seq 45; memo turn with `task_send(all_scope: true)`, reattach outcome `revived`; the subtask's completion notice reached the new main (seq 50, "FT_COMPLETION_SEEN st_...") |
| (3) Detached eval cell and background terminal | why: "eval 셀이 돌고 있습니다", "백그라운드 터미널이 돌고 있습니다"; stops: the cell and the terminal; status "강제 교체: 백그라운드 작업을 기다리는 중(11:15까지)" | `session.rotated` `manual_force` at 11:15:44 KST, after the cap; the memo names the eval cell, the background terminal and "이전 세션을 닫으면서 멈춘 일"; the terminal process is gone |
| (4) An open question | why: "질문이 열려 있습니다"; when: "열린 확인 창이나 질문 1개가 먼저 닫혀야 합니다."; status "강제 교체 예약됨" | a settled turn in between did not rotate; `/api/health` showed the schedule and the `question` blocker; closing the question rotated (`manual_force`) |

Screenshots: `~/Documents/zigmini-output/force-rotate-6f7ef2d9/screens/qa1-held-card-turn.jpg`, `qa1-scheduled.jpg`,
`qa2-held-card-child.jpg`, `qa3-held-card-background.jpg`, `qa3-waiting.jpg`, `qa4-held-card-question.jpg`.
The test gateway was stopped and its two temp folders were removed.
