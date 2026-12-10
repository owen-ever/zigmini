# Todo 23 attempt 3 - QA-T23-H (happy paths)
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t23, branch feat/agent-isolation-8a5b5044-w4-t23, HEAD 39973947, uncommitted.
- Earlier happy paths hold on the final bytes: T23-P (park then resume once), T23-H (stage resume once), T23-B (owner turn after a stage
  continuation keeps its binding), T22-H/A/F (gate ~/Developer/zigmini-gateway-wt/.t23-root/logs/a3-g-t17-19-22, 76/0). Plan QA on a fresh copy 13/0 (~/Developer/zigmini-gateway-wt/.t23-root/logs/a3-g-planqa-23).
- New: T23-S - the owner's Stop on the agent ends the parked request, its card closes, and the requester's model gets exactly one reply turn
  (row: request interrupted, card closed, replies [[consumed, true]], mainReplyStarts 1, permissionStarts 0).
- Verifier probes re-run on the candidate bytes: unit probes 19/0; D-stop reply consumed (was queued); D-deny consumed; E3 pass (~/Developer/zigmini-gateway-wt/.t23-root/logs/a3-chk-*).
