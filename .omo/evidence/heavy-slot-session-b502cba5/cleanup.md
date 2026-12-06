# Cleanup receipt (bug 558 QA), 2026-12-06T11:43:49.175Z

- Before run (tree origin/dev 693ebcbe, detached worktree ~/Developer/zigmini-gateway-wt/.b502-before): RQA_CLEANED, EXIT=0. The fixture stopped its slot commands, the isolated gateway, the engine and removed its temp home.
- After run (tree 2425a20f): RQA_CLEANED, EXIT=0.
- Process check after both runs: no heavy-slot-root-web-qa process left. The two remaining `sleep 1800` processes belong to main's stall watchers (parents are `while sleep 60` loops on other works' session files), not to this QA.
- Browser: Aside CLI `aside repl` (browser order 1). Each call opened its own tab and closed it in the same call; a follow-up `listBrowserTabs()` found 0 tabs on the isolated gateway URL.
- Removed with rm: the detached worktree ~/Developer/zigmini-gateway-wt/.b502-before (its node_modules was a symlink to this work's tree and was removed as a link), then `git worktree prune` (worktree list has no .b502-before entry).
- Production home: no test wrote there. New files under ~/.zigmini since the QA start are outside the tests: node-compile-cache (NODE_COMPILE_CACHE of the agent shell, which the clean-env test process does not have), cache/security-scan (zigmini scan), git-guard/state (git commits) and the production gateway and bridge logs. heavy-slots is the allowed shared slot folder.
