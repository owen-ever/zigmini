# Task 17 H (normal): QA-T17-H

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, branch feat/agent-isolation-8a5b5044-w3-t17, HEAD e475e13d (merge of origin/dev eadff372 on
todo 16 fec0cc83) + uncommitted todo 17 (patch sha256 2d9a2150..., candidate manifest sha256 4a74e520..., contract sha256 36b8efab... before the split of the
stored-grant case; final hashes go in doneclaim.json). Engine: my revision-3 build 5.1.79-zgw.3 in $TMPDIR/t17-root (patches of 5a774c7f, manifest
sha256 4bd5aba1...) + candidate t02..t16, t17 applied per world by buildEngineClone. Model: local scripted model (test/fixtures/agent-child-engine.ts).
Path: test/contract/agent-goal-wake.contract.test.ts over test/fixtures/agent-terminal-engine.ts (real engine host started like the production bridge,
managed agent opened with the Hub's context, bound by AgentToolBindings.bind, policy pushed by pushSessionPolicy; tools called through executeTool,
turns through the RPC prompt command). Command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<rev-3 build>
ZGW_CONTRACT_ENGINE_CACHE=<owned> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 1800 bun test
test/contract/agent-goal-wake.contract.test.ts (logs/contract-2.log exit 0, 10 pass / 0 fail; fail-first: logs/fail-first-contract.log, first test bytes).
Note: executeTool reports a thrown tool error as its text with isError false, so refusals are checked by their text and the unchanged state.

| Case | Crosswalk | Observed after (contract-2) | Before (fail-first, first test bytes) |
|---|---|---|---|
| T17-H goal, todo, one scheduled wake, finish | T062 todo, T063 create_goal, T064 update_goal, T065 get_goal, T067 schedule_prompt; F01, F02, F03 | create_goal active; todo init; schedule_prompt create (1 s) -> the "[Scheduled prompt sch_..." message reached the session exactly once; todo done; update_goal complete; get_goal complete; job left pending/ | same (H holds before the change) |
| T17-H/A restore after a restart | T067; F03, F04, B-A10 | before the Hub's bind: 0 wakes, job still pending/ (deferred); after bind: exactly 1 wake | the wake ran before the bind, under the pending authority (wakes 1, job gone) |
| Status and wake source kept apart | RR-11, F03 | statuses seen: active, blocked (F three turns), complete (H); wake sources seen: user prompt, goal continuation (custom goal-continuation), scheduled prompt ("[Scheduled prompt <id>" user message) | same |

Final runs (after the last code edit; candidate source = e475e13d + the uncommitted todo 17 files, hashes in doneclaim.json):
- post-fix with the final test bytes: inside logs/contracts-final.log, agent-goal-wake 10 pass / 0 fail (T17_CONTRACT_EVIDENCE line there);
- fail-first with the final test bytes on a pre-fix scratch copy (the same tree without the t17 patch and its manifest rows):
  logs/fail-first-final.log 4 pass / 6 fail (the 4 passes are the retained guarantees, the 6 failures are the gaps fixed here).
- plan QA command on a fresh home scratch copy (~/Developer/zigmini-gateway-wt/.t17-qa-<id>, removed afterwards): bun test
  test/contract/agent-tool-engine.contract.test.ts test/unit/work-watch.test.ts -> 37 pass / 0 fail, exit 0 (logs/plan-qa.log). An earlier run with HOME set
  to a temp folder is invalid input (the T06-A production-home case checks the real home on purpose): logs/plan-qa-invalid-temp-home.log, not counted.
Not exercised: the paused status (a /goal pause by the user) is not exercised by the contract (a user Stop of an idle governed session pauses
nothing the agent sees; engine rule unchanged).
