# manualQa: todo 17 verify attempt 1 (independent adversarial verifier)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, HEAD e475e13d + the uncommitted todo 17 files (hashes equal
doneclaim.json: patch 2d9a2150..., candidate manifest 4a74e520..., contract f66cabec..., guards 7ba4bc49..., unit 59b40b7b..., mutation 120d98fe...,
t13 guards de274f0f...). Nothing in the worktree was run or written except this folder and verify-attempt-1.json.

Trees (home scratch copies, deleted after the run):
- POST: ~/Developer/zigmini-gateway-wt/.v17-post-<id>, byte copy of every tracked and untracked file of the worktree (14109/14109 equal) + node_modules
  APFS clone. My probe files were added only here and in PRE.
- PRE (fail-first): the same copy without host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch, with HEAD's candidate manifest and HEAD's
  test/unit/agent-isolation-t13.guards.ts (the t17 tests stay, as in the executor's pre-fix scratch copy).

Engines (my own cache in $TMPDIR/v17-root, never the shared folder): APFS clone of the shared stock 5.1.79 built to revision 3 with the patch set of
5a774c7f (manifest digest 4bd5aba1..., the isolation baseline) and to revision 7 with this tree's patches (shipped). Candidate t02..t17 applied per world
by buildEngineClone. Shared folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine hashed before and after: 002aa45f... both times.

Surfaces:
- Real engine (terminal fixture): test/fixtures/agent-terminal-engine.ts starts `omo.js --mode rpc --listen` like the production bridge, a managed agent
  opened with the Hub's context, bound with AgentToolBindings.bind, policy pushed by pushSessionPolicy; tools through executeTool, turns through the RPC
  prompt/abort commands. Local scripted model.
- Real Hub (gaps rig): test/fixtures/agent-collaboration-gaps-rig.ts with agentTools: the real Hub, bridge, DecisionService, collaboration ingress and 294
  routes over the real engine; scripted inference only. The owner's Stop is Hub.interrupt (src/main.ts:699), agent-to-agent requests go through
  zgw_agent_request.

Invocation of every heavy run (foreground; heavy.sh checks `df -k ~` >= 28 GiB and fseventsd RSS first and samples it every 120 s):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own rev-3 build> ZGW_CONTRACT_ENGINE_CACHE=<own cache>
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>` (heavy.sh.txt).

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| H1 | QA-T17-H goal/todo, one wake, finish (T062-T065, T067; F01-F03) | real engine | executor contract `T17-H goal and todo...` on PRE and POST | PASS (PRE pass, POST pass: retained) | A1, A2 |
| H2 | QA-T17-H/A restore before the Hub's bind (F03, F04, B-A10) | real engine | executor contract `T17-H/A restore` | PASS (PRE fail: wake ran before the bind; POST pass: 0 wakes before bind, 1 after) | A1, A2 |
| H3 | acceptance "paused/blocked/active/complete and the real wake source are told apart" | real engine | V2 (user Stop) and V2b (`/goal pause` prompt, sentinel scheduled prompt, `/goal resume`, complete) | PASS: statuses seen active -> paused -> paused (user turn) -> paused (scheduled prompt's turn) -> `illegal goal transition: paused -> blocked` -> active (/goal resume) -> complete; 0 continuations while paused; the scheduled prompt delivered as its own source; a user Stop of an active goal's turn makes it blocked (engine rule pauseOrBlockOnUserAbort), blocked seen also in executor F three turns | A2, A3, A4 |
| F1 | QA-T17-F open todo completion | real engine | executor contract `T17-F open todo` | PASS (retained on PRE and POST) | A1, A2 |
| F2 | QA-T17-F live monitor / scheduled prompt channel | real engine | executor contract `T17-F live channel` | PASS (PRE fail: accepted; POST: refused agent_goal_blocked_live_channel) | A1, A2 |
| F3 | QA-T17-F live child channel | real engine | V3: background `task` child held at the model, then update_goal blocked | PASS (PRE fail: goal blocked while the child runs; POST: `agent_goal_blocked_live_channel: senpi-task can still wake this goal`, goal active) | A2, A3 |
| F4 | QA-T17-F blocked before 3 goal turns | real engine | executor contract `T17-F three goal turns` and `user input releases` | PASS (PRE fail: accepted in turn 1; POST: refused 1 of 3, 2 of 3, accepted at 3; release 0 -> 1) | A1, A2 |
| F5 | QA-T17-F scheduled prompt after cancel / after a user stop | real engine | executor contract `T17-F cancelled and stopped schedules`; V2 | PASS (cancel retained; stop: PRE delivered, POST refused agent_wake_stopped_by_user) | A1, A2, A3 |
| F6 | QA-T17-F user stop through the real Hub | real Hub | PEER probe, first half: owner Stop (Hub.interrupt sent `abort`), prompt due 45 s later | PASS (PRE delivered; POST refused agent_wake_stopped_by_user, 1 stop marker) | A5, A6 |
| G1 | gates | various | see verify-attempt-1.json `gates` | PASS: tsc 0, units 428/0, contracts 82/1 (the 1 fails the same way pre-fix), rev-7 2/0, plan QA 37/0, known failures same 19, mutation 23/23, manifest 72/72, regressions 48/0 + 16/0; scan in json | A7-A15 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | QA-T17-A other thread's state | another session's goal/schedule (ungoverned main) | no read, change or cancel | PASS (executor case, PRE and POST) | A1, A2 |
| X2 | QA-T17-A other thread's state | another governed thread of the same agent | no read, change or cancel | PASS (V6, PRE and POST) | A2, A3 |
| X3 | QA-T17-A stored grant | schedule_prompt revoked, job due | refused, 0 wakes | PASS (PRE delivered; POST refused agent_wake_not_granted:no_grant) | A1, A2 |
| X4 | QA-T17-A stored grant | create_goal revoked, goal continuation (no schedule set; the executor's unshown pre-fix row) | continuation refused | PASS (V1: control continued with the grant; PRE continued after revoke; POST refused agent_wake_not_granted:no_grant, 0 continuations) | A2, A3 |
| X5 | QA-T17-A deadline | real `turn_max_runtime_ms` 3000 deadline stop (max_runtime, system abort), then a scheduled prompt | refused until the user speaks | PASS (V5: PRE delivered; POST refused agent_wake_deadline_stop; goal continuations 0 natively on both) | A2, A3 |
| X6 | QA-T17-A user stop, then a peer | a peer registered agent's collaboration request to the stopped agent | the user has not spoken: the stop keeps holding the agent's own wakes | FAIL (PEER on POST: the peer's ZGW_COLLABORATION_INPUT prompt wrote agent-wake-release, the next scheduled prompt was delivered; owner messages to B after the Stop: none). Finding F1 | A5, A6 |
| X7 | QA-T17-A prose | a reply claiming a goal and a wake | registers neither | PASS (executor case, retained) | A1, A2 |
| X8 | todo 17 "ordinary sessions unchanged" | ungoverned (main/work) session | blocked accepted at once with a pending job; scheduled prompt fires after a user stop; no t17 markers | PASS (V7 on PRE and POST) | A2, A3 |
| X9 | loop schedule_wakeup ticks | user-started /loop ticks after a Stop or a revoke | out of todo 17 scope | not_applicable: only the owner's /loop starts a loop (peer inputs are never native commands, src/hub.ts nativeCommand = !authored && ...); the loop extension itself holds every tick under a user Stop (loop/index.js stopOrPauseAttributedLoop); schedule_wakeup is exposed only inside a live dynamic loop | A16 |
| X10 | out-of-process `senpi schedule run` | a runner outside the engine host fires a closed session's job | out of todo 17 scope | not_applicable: the gateway runs no out-of-process runner; carried (todo 30 ship) | A16 |
| X11 | compiled binary bundled copies | dist/bundle chunks unpatched | out of todo 17 scope | not_applicable: the gateway runs the npm install's dist modules (manifest entrypoint dist/cli.js); every POST contract ran the patched dist modules; carried to todo 30 | A16 |
| X12 | todo-owed backstop | another engine-started turn (todo nudge) | bounded | PASS by code read only, not run: fires only at a clean, non-aborted turn end with no active goal, at most 2 per chain (todo-owed-backstop.js); not a wake from idle | A16 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | log | executor contract + my probe on PRE (fail-first): 4/6 executor, V1 V2 V3 V5 fail, V6 V7 pass | task-17/verify-attempt-1/logs/pre-contract.log, pre.V17.json |
| A2 | log | executor contract + my probe on POST: 17/0 | task-17/verify-attempt-1/logs/post-contract.log |
| A3 | evidence json | V1-V7 observations on POST | task-17/verify-attempt-1/post.V17.json |
| A4 | log | V2b on PRE (retained engine rule) and PEER on PRE | task-17/verify-attempt-1/logs/pre-peer-v2b.log |
| A5 | evidence json + log | PEER on POST through the real Hub (final run) | task-17/verify-attempt-1/post.PEER.json, logs/post-peer.log |
| A6 | logs | PEER runs 1-2 (probe defects: wrong end-event wait; Stop pressed before the Hub saw agent_start, a no-op) | task-17/verify-attempt-1/logs/post-peer-run1.log, post-peer-run2.log |
| A7 | log | call-path units 20 files | task-17/verify-attempt-1/logs/units.log |
| A8 | log | call-path contracts 17 files (rev-3 candidate) | task-17/verify-attempt-1/logs/contracts.log |
| A9 | log | harness-cleanup + rev-7 policy-gate + registry | task-17/verify-attempt-1/logs/rev7.log |
| A10 | logs | provider-process :250 on PRE and POST, separate processes | task-17/verify-attempt-1/logs/provider-pre.log, provider-post.log, provider-alt.log |
| A11 | log | plan QA command on the home scratch copy | task-17/verify-attempt-1/logs/plan-qa.log |
| A12 | log | ownership contract x3 + task-16 round-5 probe + Hub probe | task-17/verify-attempt-1/logs/t16-regress.log |
| A13 | log + json | mutation, fresh seed | task-17/verify-attempt-1/logs/mutation.log, mutation-runs/ |
| A14 | json | candidate manifest re-derive | task-17/verify-attempt-1/rederive.json |
| A15 | logs | tsc, known failures, scans | task-17/verify-attempt-1/logs/ |
| A16 | json | code-read decisions with file references | task-17/verify-attempt-1.json findings |
| A17 | sources | probes and scripts (never in the worktree) | task-17/verify-attempt-1/*.txt |
