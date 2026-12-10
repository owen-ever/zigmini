# Cleanup (steps 1-2)

- Scratch merge folder $TMPDIR/zgw-e2port-* (stage inputs, merged files, clone-check engine clone) moved to ~/.Trash (absolute path checked, no '..'); 0 zgw-e2port temp roots left.
- Processes started by this work still running: 0. Heavy slots/labels used: none (no heavy command in steps 1-2).
- Kept on purpose: E2 engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (reused for todos 7-12).
- Not touched: ~/.zigmini (read only: ~/.zigmini/omo/5.1.51-zgw.8 as the E1 merge base), the other work's $TMPDIR/zgw-contract-engine cache (read only).

# Cleanup (steps 3-6)

Moved to ~/.Trash (absolute path checked, no '..'), all created by this session:
- $TMPDIR/zgw-e2verify-cmp-1562eb52 and $TMPDIR/zgw-e2verify-cmp-6f449242 (git archive comparison trees).
- $TMPDIR/zgw-e2verify-cache (directory holding the zgw-contract-engine symlink to the E2 engine folder; the symlink was moved, the engine folder is intact).
- 21 raw run logs $TMPDIR/zgw-e2verify-*.log (sanitized copies are in logs/).
- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port/node_modules (installed by this session for tsc).
- Test side effects in the worktree: the rewritten copy of .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl (file restored to HEAD) and .omo/evidence/attachments-293/runtime/model-logs/ (9 files).
- $TMPDIR/zgw-e2verify-scan-index (temporary scan index), after the final scan.

Left: $TMPDIR/zgw-e2verify* entries 0; processes started by this session still running 0; queued heavy commands 0. Mutation temp dirs (/tmp/zgw-mutant-run-*) were removed by scripts/mutation-run.ts; test fixtures moved their own temp roots to the Trash (AGENT_TOOL_FIXTURE_CLEANUP receipts in logs).
Kept on purpose: E2 engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine.
Not written: ~/.zigmini (only heavy-slots via heavy; ~/.zigmini/omo/5.1.51-zgw.8 read as the E1 comparison engine), ~/.zigmini/data never opened, the other work's $TMPDIR/zgw-contract-engine cache not used. Production gateway: only the scan's read-only baseline revision GET.
