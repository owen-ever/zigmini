# Todo 27 QA-T27-F (held listing / cancel answered after a newer live state)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t27, branch feat/agent-isolation-8a5b5044-w5-t27, base d9c36fbc, uncommitted. Model Claude Opus 5.5 (claude-opus-5-5).
Final source sha256: gates/gate-bytes.json (same values in doneclaim.json). Commands ran through
~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts via the lane wrapper heavy.sh.txt (clean env, own engines under
~/Developer/zigmini-gateway-wt/.t27-root, removed at the end; disk and fseventsd readings are the pre:/post: lines of every log).

## Fail-first (same inputs as later)
- Snapshot: fail-first/bytes/ (5 files) + sha256.json; the three source files equal d9c36fbc.
- fail-first/fail-first-unit.log: first version of the tests on d9c36fbc: 12/15 fail (exit 1).
- fail-first/fail-first-final.log: FINAL tests on a clone of the worktree with the three pristine source files restored (hashes checked):
  14/36 fail. Failing: t27 F listing (card back to running rev 4, cancel enabled), t27 F cancel (cancel_requested rev 4), t27 A other receipt
  (applied to the card, line "요청을 취소했습니다."), t27 A same revision, t27 A replay (stale new listing), 7 of 8 todo-27 guards
  (applyRequestReceipt missing; stale/same-revision/unnumbered/resultId cases), the region check, and the C-10 app.js contract (new call).
  Passing on pristine (regression guards, not fixed defects): t27 H, the per-request line case, the network-order stamp case, the
  "no request / no state / no recipient" guard, and every pre-existing collaboration-web test.
- On the final bytes: gates/g3-planqa-t27.log 36/0.

## Real surface (qa-run-3.log, qa/qa.json)
- F listing: the page held its first real listing (queued rev 1) from the moment the card appeared; the owner's real cancel moved the request
  to cancelled rev 2 and the live event drew it; the held listing was then released. Card stayed cancelled, no cancel button (before and after).
- F cancel: second request (question, queued rev 1, cancel enabled). The owner clicked cancel; the page held that click; the owner's real cancel
  (API, 200 cancelled rev 2) arrived live; the held click was then answered with an older receipt {cancel_requested, revision 1}. Card stayed
  cancelled with no cancel; the line shows the receipt text "취소를 요청했습니다. 에이전트가 멈추면 상태가 확정됩니다.".
  The late receipt body was answered by the page (a real gateway cannot produce a receipt older than its own later state while the agent side
  does not run, B-t27-1); the terminal state and its revision are real.
- Screens: qa/f-cancelled-desktop-dark.png, qa/f-cancelled-mobile-dark.png.
- Observed regression count: 0 (state histories end at the terminal state and never return).
