# Todo 23 attempt 2 - QA-T23-H (happy paths)
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t23, branch feat/agent-isolation-8a5b5044-w4-t23, HEAD 39973947, uncommitted.
All attempt-1 happy paths still hold on the final bytes (plan QA a2-g-planqa-23 10/0 on a fresh copy; collab batches; T22 cases):
- Q2 stage resume once (T23-H stage); Q1 park then resume once after the owner turn (T23-P); F3 read resume (existing).
- New: T23-B (F9 regression case): after an owner-turn stage continuation's own turn ended, the agent's next owner turn keeps its
  collaboration binding (passes; read-engine contract file).
- F9: T22-H/A/F pass 3/3 on the final rule (~/Developer/zigmini-gateway-wt/.t23-root/logs/a2-fix4-t22-1..3) and again in the gate a2-g-t17-19-22 (76/0); before: 2/2 fail.
