# gfix progress (gateway work 8a5b5044, wave 5 guard fix: N4 and N9)

Executor: senpi-task child, Claude Opus 5.5. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, base 474dcca5. No commit.

## Resume point

- Scratch root: ~/Developer/zigmini-gateway-wt/.gfix-root (probes/heavy.sh wrapper adapted from the todo-25 verifier, own engines: engines/e2r3/omo/5.1.79-zgw.3 as AGENT_TOOL_ENGINE_SOURCE, engines/zgw-contract-engine as ZGW_CONTRACT_ENGINE_CACHE, built offline from the shared read-only stock 5.1.79; stock digest 0c69e1e4... unchanged by the builds).
- node_modules in the worktree: APFS clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules; remove at the end.

## N4 (t05 mutation survivors)

Cause (confirmed by code flow): todo 19 (commit 3d7344f8) added code inside three whole-function regions of the t05 spec: `skillReferences` (line 161), `bindSkill` (198, 201, 231) and `bindFrom` (975-988). The t05 spec runs only the t05 GUARDS module; the rules these lines enforce are guarded only in agent-isolation-t19.guards.ts, which the t05 spec never runs. So no t05 guard can observe those mutants. The product lines are not dead or wrong.

Change (tests only):
- test/unit/agent-isolation-t05.guards.ts: 4 gateway guards (`QA-T05/T19 ...`) for the package script graph and the late first-turn binding/workspace issue, 1 engine guard (`QA-T05-A a managed session's turn with no bound skill ...`) for patch line 156.
- test/mutation/agent-isolation-t05.test.ts: EQUIVALENT entry for line 198 (type annotation only, erased by Bun).

Status: done. Exhaustive gateway 121/1 survivor (198, EQUIVALENT), engine 39/0; seeds 3 and 4 all killed (mutation.md).

## N9 (provider-process contract)

Status: done. Cause confirmed (OMO memory facts session, other sessionId); test classifies sends by session; x10 pass (H.md).

## Gates

All run on the final bytes (F.md). Remaining: zigmini scan with a temporary GIT_INDEX_FILE, then removal of ~/Developer/zigmini-gateway-wt/.gfix-root and the worktree node_modules, then the report.
