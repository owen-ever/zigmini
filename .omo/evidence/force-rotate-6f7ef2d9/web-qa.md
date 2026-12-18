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
