# Task 15 attempt 3: R1 root cause and fix

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted attempts 1-3). Own revision-3 build in
`$TMPDIR/t15c-root` (91/91), own ZGW_CONTRACT_ENGINE_CACHE (bug 449: never the shared cache). t15 patch sha256 ea524596081771f293705f3f8e3e0450653ad2f81b9666681da8be27ae343d35; candidate manifest sha256 a141dc0925a3cb5841c6d2ddcef05f037c214c927c7023518c8f15830822275d;
omo-task.js 88246bc1 -> 6affce40 (re-derived on a fresh clone, 64/64). Shipped manifest revision 3 and compat.json unchanged.

Root cause (confirmed by code path, and by run V2-S5/V2-L): a node's skill bodies are written into its stored effectivePrompt when the run starts or
is amended. Both launch builders, the scheduler's `Nte` (first run, plain retry, dependents after an amend) and the resume/reconcile `Rne`, start the
child from that stored prompt through `taskManager.startOwned`, and no check ran at launch. A skill removed later, or a run saved before the check
existed, was sent again.
Fix (the same one `zgwSkillCheck`, no copy): the session materializer `zre` now also has `check(node)`. It re-resolves the node's `load_skills`
with the session's loader and passes the resolved skills, with every skill that no longer resolves as a bare name, to `zgwSkillCheck` under the
parent's CURRENT applied manifest. The session wiring's Proxy over `startOwned`, the single choke point for every DAG node launch of the
session, calls it (`zgwLaunch`) with the node read from the run checkpoint before the child starts. The patch now has 7 replace hunks.
Out of scope, unchanged: test/contract/agent-tool-provider-process.contract.test.ts (todo 9) is flaky; it failed once in contracts B again
(logs/contracts-B.log) and passed on rerun in attempt 2.
