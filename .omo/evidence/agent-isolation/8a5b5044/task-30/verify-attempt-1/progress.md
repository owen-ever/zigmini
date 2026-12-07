# Todo 30 verify, attempt 1: progress (final)

Scratch root `~/Developer/zigmini-gateway-wt/t30-verify1-root` held APFS clones of the worktree and of the executor's contract-engine
cache. It was removed at the end. The evidence below was copied here with home paths masked.

- Bytes: 78/78 doneclaim hashes equal; HEAD c98e183b, tree 4eabcaf7; no source write after gate 8 started.
- Bug 522: rev 10 and rev 11 re-derive from stock with an independent applier; installer smoke rerun: rev 10 refused for
  `agent_tool_authority_binding`, rev 11 SMOKE_OK. Rev 13 simulation applies cleanly.
- 8 hand mutants killed (baseline green each time, file restored and compared after each).
- Phase 3 catalog probe, test-side fix review, merge line survival, crosswalk spot-check and status check, hook-cost probes.
- Probe contract run (init-deep-work + work-stop-evidence) queued 17:16-17:29 behind another work's mutation slot; stopped by
  exact pid 12822 while queued, no test started; its wait record removed (mine).
- Verdict and findings: `../verify-attempt-1.json`. Matrix: `task-30-manual-qa.md`.
- Production: only read `~/.zigmini/omo/5.1.79` (stock files, hashing) and wrote/removed my own heavy-slot wait record. No
  gateway API call, `~/.zigmini/data` never opened.
