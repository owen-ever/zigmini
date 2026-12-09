# Todo 27 cleanup

- Gateways: every isolated gateway of qa-run-1/2/3 and of the control run was stopped by the inbox server's stop (logs: "QA cleanup
  gatewayStopped true", "F3FIX_LIVE_STOPPED gatewayStopped true"); its temp root was removed by that helper. No process of this lane is left
  (ps check for t27-root, w5-t27, zgw-mutant-t27, qa-run.ts, f3fix-live: none).
- Browser: Aside CLI only; each run opened one tab and closed it; colour scheme emulation cleared and the viewport set back to the measured
  original 1440x900 before closing; open tabs on the run's host after close: 0 (qa-run-1/2/3 "browser cleanup"). The control run's driver
  closes its own tabs per step and measured a fresh tab before and after (1440x900 both).
- Removed (rm after an absolute-path check): ~/Developer/zigmini-gateway-wt/.t27-root (own engines 5.1.79-zgw.10 contract cache incl. the
  leftover .gen-* folder of the first failed build, E2 rev-3 base 5.1.79-zgw.3, patches-r3, the pristine-source clone ff-tree, scratch
  driver, scratch gateway log, control output) and this worktree's node_modules APFS clone. The scan copy is created in .t27-root after this
  file is written and removed right after the scan (reported in the final report).
- Kept: all evidence under task-27/ (fail-first/bytes, dev/, gates/, qa/, mutation-runs/, driver copy qa-run.ts.txt, wrapper heavy.sh.txt).
- Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: read only (copied with cp -c).
- $TMPDIR: no zgw-mutant-t27*/agent-collaboration-web mutant folders left. Seven zgw-test-no-tailscale-* folders exist, dated 2026-12-02..04,
  before this lane started: not this lane's, left untouched.
- ~/.zigmini (data/ pruned and never opened; heavy-slots excluded): files newer than this lane's start: logs/gateway.log, logs/bridge.log (the
  operator's running gateway) and two cache/node-compile-cache entries at 15:35/15:37. That folder is the production engine's compile cache
  (src/runtime/compile-cache.ts:25); test runs used env -i and isolated homes. Estimate: written by commands run in this session's own
  environment (not by a test run). Cache only; not touched.
- Production gateway: only the scan's revision check (GET on 127.0.0.1:8700) is used; no other call.
- Rule breach recorded: g4b and g6 started while fseventsd CPU was ~90% after a real-engine run (no settle wait). RSS stayed ~16 MB (< 500 MB).
  From g7 on every heavy command waited (bounded 300 s) until CPU < 50%.
- Disk: free 74.2 GiB-class before (74,230,596 KiB at the first QA run) and 72,944,432 KiB after removal; never under 28 GiB.
