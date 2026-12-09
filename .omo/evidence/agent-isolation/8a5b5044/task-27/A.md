# Todo 27 QA-T27-A (adversarial)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t27, branch feat/agent-isolation-8a5b5044-w5-t27, base d9c36fbc, uncommitted. Model Claude Opus 5.5 (claude-opus-5-5).
Final source sha256: gates/gate-bytes.json (same values in doneclaim.json). Commands ran through
~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts via the lane wrapper heavy.sh.txt (clean env, own engines under
~/Developer/zigmini-gateway-wt/.t27-root, removed at the end; disk and fseventsd readings are the pre:/post: lines of every log).

## Unit
- Other request: cancelOutcome(200, receipt of req-2, "req-1") is a refusal ("취소하지 못했습니다: request_mismatch"); neither card moves
  (t27 A + guards). Second defect found while planning the real-surface case: before the fix the line said "요청을 취소했습니다." while the
  state stayed (state and line mixed).
- Same revision, other content: listing row / live status / receipt with the card's revision change nothing (conflict); identical = replay.
- Terminal: no answer moves a terminal state (numbered higher with another state, unnumbered, listing row); the same terminal state at a higher
  revision records only the revision.
- Replay: after a reset the pre-reset listing is dropped by the network-order stamp; a stale new listing by the revision fence.
- Per request: a refusal on one card and a recheck on another stay on their own line and state; one request's answers leave others untouched.

## Real surface (qa-run-3.log, qa/qa.json)
- Another request: the second card's cancel answered with {requestId: qa-other-request, cancelled, rev 99}: card stays queued, cancel enabled,
  line "취소하지 못했습니다: request_mismatch"; the first card stays cancelled.
- Same revision: a listing row for the queued card rewritten to completed at the same revision: stays queued with cancel.
- Terminal: rows rewritten to running at the same revision and to queued at an older revision: the cancelled card stays cancelled.
- Reconnect replay: reload: both cards cancelled, one card each, no cancel (qa/a-replay-desktop-dark.png, qa/a-replay-mobile-light.png,
  qa/a-queued-after-conflicts-desktop-dark.png).
- The rewritten rows and answered receipts are page-level changes to real answers (instrumentation in qa-run.ts.txt); everything else is the
  real gateway.
