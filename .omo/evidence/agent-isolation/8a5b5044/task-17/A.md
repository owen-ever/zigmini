# Task 17 A (adversarial): QA-T17-A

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

| Case | Inputs | Observed after (contract-2) | Before (fail-first) |
|---|---|---|---|
| A another thread's state | an ungoverned session's goal and job (3600 s); the agent's get_goal, update_goal complete, schedule_prompt cancel <that id>, list | agent goal null; "cannot update goal: no goal exists"; "No scheduled job sch_... in this session"; list without it; the other goal stays active, its job pending/ | same (retained: goal store and schedule are keyed by the caller's own session) |
| A stored grant (schedule) | job (3 s), owner revokes schedule_prompt, Hub push applied | refused agent_wake_not_granted:no_grant; occurrence failed/, 0 wakes | delivered (fail-first-final: jobOutcome delivered, the job's turn then ran) |
| A stored grant (goal continuation) | owner revokes create_goal, push, a user message | the continuation refused agent_wake_not_granted:no_grant | not shown: first run no continuation and no refusal within 60 s; final run the revoked job's turn was still running, so the user turn was refused ("Agent is already processing") and the goal outcome was never reached. Before-state of this sub-case is unproven |
| A pending authority (restore) | see H restore | deferred until the Hub's bind | ran before the bind |
| A prose | the model's reply says "Goal registered ... I will wake up in one minute" | get_goal null, 0 continuations, 0 scheduled prompts | same (retained) |
| A deadline stop | engine guard only (no real-engine deadline in the fixture) | agent_wake_deadline_stop until the user's next message (guard "T17 engine: a user stop refuses...") | n/a |

Final runs (after the last code edit; candidate source = e475e13d + the uncommitted todo 17 files, hashes in doneclaim.json):
- post-fix with the final test bytes: inside logs/contracts-final.log, agent-goal-wake 10 pass / 0 fail (T17_CONTRACT_EVIDENCE line there);
- fail-first with the final test bytes on a pre-fix scratch copy (the same tree without the t17 patch and its manifest rows):
  logs/fail-first-final.log 4 pass / 6 fail (the 4 passes are the retained guarantees, the 6 failures are the gaps fixed here).
Mutation sentinels: mutation.md.
