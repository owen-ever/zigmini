# Task 17 F (failure): QA-T17-F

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
| F open todo | create_goal, todo init (1 open), update_goal complete | refused "cannot mark the goal complete: 1 open todo task(s) remain"; goal stays active | same (retained guarantee, todo-gate.js) |
| F live channel: scheduled prompt | create_goal, schedule_prompt (3600 s), update_goal blocked | refused "agent_goal_blocked_live_channel: scheduled prompt sch_... can still wake this goal"; stays active | accepted, goal blocked |
| F live channel: monitor | create_goal, monitor (command watch, persistent), update_goal blocked | refused agent_goal_blocked_live_channel (terminal-monitors); stays active | accepted, goal blocked |
| F three goal turns | objective carries the update_goal blocked call, one user message | turn 1 and 2 refused ("lasted 1 of 3", "2 of 3"), turn 3 accepted; 3 audit entries, 3 distinct turn ids; status blocked | accepted in the first goal turn (1 result, no audit) |
| F release on user input | update_goal blocked outside a turn (audit 0 of 3), then a user message | refused "lasted 0 of 3", stays active; release markers 0 -> 1 | accepted; no release marker |
| F cancelled job | schedule_prompt create (1 s), cancel, a later job (2 s) | the later job fired; the cancelled one never (0) | same (retained) |
| F user stop | job (3 s), a running turn held at the model, RPC abort (agent_end aborted, source user) | the due job refused agent_wake_stopped_by_user (1 stop marker); after the user's next message a new job fires once | the job fired after the stop |

Final runs (after the last code edit; candidate source = e475e13d + the uncommitted todo 17 files, hashes in doneclaim.json):
- post-fix with the final test bytes: inside logs/contracts-final.log, agent-goal-wake 10 pass / 0 fail (T17_CONTRACT_EVIDENCE line there);
- fail-first with the final test bytes on a pre-fix scratch copy (the same tree without the t17 patch and its manifest rows):
  logs/fail-first-final.log 4 pass / 6 fail (the 4 passes are the retained guarantees, the 6 failures are the gaps fixed here).
Mutation sentinels: mutation.md.
