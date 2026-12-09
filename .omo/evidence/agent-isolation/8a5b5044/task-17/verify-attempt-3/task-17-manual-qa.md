# manualQa: todo 17 verify attempt 3 (independent adversarial verifier, last attempt)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, HEAD a9439d35 (merge of origin/dev 5d75a46d into e475e13d) + uncommitted
todo 17 attempt 3 (patch 362d25b5..., candidate manifest 6efb3528..., equal to attempt-3/doneclaim.json). Nothing in the worktree was written except this
folder and verify-attempt-3.json.

Trees (home scratch, outside $TMPDIR):
- POST ~/Developer/zigmini-gateway-wt/.v17c-<id>/post: byte copy of every tracked and untracked worktree file (14207/14207 equal) + node_modules clone.
- PRE (fail-first) = my attempt-2 tree (~/Developer/zigmini-gateway-wt/.v17b-post-ff393e, patch 39e160ba..., removed after the run) with the current
  executor contracts and my probes placed in it.
Engines: rebuilt at 18:58Z in ~/Developer/zigmini-gateway-wt/.v17c-<id>/zgw-contract-engine from the read-only shared stock: revision 3 (5a774c7f patches,
manifest 4bd5aba1...) and revision 7 (a08207ad..., unchanged by the merge), 31672 files each, hashed before and after (logs/engine-*.txt). My attempt-2
builds in $TMPDIR had lost 89 files each at 18:37:12-18:37:16Z, like the executor's (logs/engine-loss.txt); they were not used.

Surfaces:
- Real engine: test/fixtures/agent-terminal-engine.ts (`omo.js --mode rpc --listen` like the production bridge; managed agent bound by the Hub's bind and
  policy push). Owner turns sent as the Hub sends them (clientInputId + originalInput origin "human"), peer turns as an authored request (clientInputId only).
- Real Hub + real bridge (with the merged authority guard, host/omo-bridge/bridge.ts:107): test/fixtures/agent-collaboration-gaps-rig.ts with agentTools.
  Owner Stop = Hub.interrupt after Hub.activity(conv).main; owner /goal resume = Hub.sendText (the Hub sends it as a native command with receipt human).

Invocation (foreground, heavy.sh.txt): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own rev-3 build>
ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 | F6 on the Hub: owner /goal resume of a goal the agent blocked restarts the audit | real Hub | my probe H4 (blocked accepted at 3 of 3, owner /goal resume, next attempt) | PASS (PRE: next blocked accepted, 0 releases; POST: release 1, next "lasted 1 of 3") | A1, A2, A3 |
| S2 | F7 on the Hub: owner Stop then /goal resume | real Hub | my probe H3; executor agent-goal-wake-hub F7 case | PASS (PRE: continuation refused agent_wake_stopped_by_user, 0 continuations; POST: release, 1 continuation, 0 refusals); executor case PRE fail, POST pass | A1, A2, A3 |
| S3 | F6 on the engine | real engine | E4; executor 'T17-F owner /goal resume (attempt 3, F6)' | PASS (PRE fail: re-block accepted at once; POST: "lasted 1 of 3") | A1, A2 |
| S4 | F7 on the engine | real engine | E5; executor 'T17-F /goal resume after a user stop (attempt 3, F7)' | PASS (PRE: releases 0, continuation refused, job refused; POST: releases 1, continued, job delivered) | A1, A2 |
| S5 | F1 still holds | real Hub | H1; executor 'T17-A owner stop through the Hub' | PASS on PRE and POST (peer receipt null, release 0, after-peer prompt refused; owner receipt human releases, prompt delivered) | A1, A2, A3 |
| S6 | blocked count owner -> peer -> owner | real Hub + engine | H2; executor owner/peer case | PASS on PRE and POST (1, 2, 1 of 3) | A1, A2 |
| S7 | attempt-1/2 cases V1 V2 V2b V3 V5 V6 V7, E3, executor H/F/A cases | real engine | my engine probe; agent-goal-wake | PASS on POST (V*, E3 and the executor's 14 engine cases) | A2 |
| S8 | point 4: refusals with the merged authority guard on the real bridge | real bridge | call-path contracts (20 files incl. agent-authority-guard, -bridge, collaboration baseline/tool-permission, Hub contracts) | PASS 91/1; the 1 = provider-process :250 (pre-t17 pattern) | A4 |
| S9 | gates | various | see verify-attempt-3.json gates | see json | A4-A9 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | B1 | peer prompt (clientInputId, no receipt) after a user stop | release 0 | PASS (E1 POST 0) | A2 |
| X2 | B1 | delegated receipt; replayed receipt (inputId != clientInputId); receipt without clientInputId | release 0 / rejected | PASS (0; both replayed forms rejected by the engine: originalInput.inputId must equal clientInputId) | A2 |
| X3 | new path | peer-shaped /goal resume (clientInputId, no receipt); /goal resume with a delegated receipt | release 0 (command_input refused) | PASS (E1 POST 0, 0) | A2 |
| X4 | new path | an RPC client claiming source "extension" | cannot | PASS: the engine forces source "rpc" on RPC prompts (modes/rpc/client-input-handler.js:75,141); my step with source "extension" + human receipt was therefore the owner's command and released 1 (expected; my probe mislabeled it) | A2 |
| X5 | new path | an in-process extension's command or message | not the owner | PASS by guards only (agentOwnerInput refuses source "extension" for messages and commands; T17 wiring F6/F7 guard; mutation-watched) | A5 |
| X6 | B1 | queued peer steer; '.' manual continue | release 0 | PASS (E1 POST: '.' 0 and its turn ran; peer steer 0). Point 3a: decided not a todo-17 defect | A2 |
| X7 | B1 | the agent's own shell, a raw unauthenticated socket client | agent: 0; raw client: pre-existing (C2) | PASS / OBSERVED (E3 POST: shell 0; raw client with a forged human receipt 1) | A2 |
| X8 | point 3b | owner steer sent while a run is ending (on the run's assistant message_end, before agent_end) | becomes a message | NOT REPRODUCED: 8/8 became messages on POST, 8/8 (first variant) on PRE; out of todo-17 scope | A1, A2 |
| X9 | held commands | an owner command held during a session hold runs later through _takeHeldCommands without command_input | release when it runs | NOT EXERCISED (code read, agent-session.js:6894); info finding | A6 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | log + json | PRE fail-first (attempt-2 tree): 22/6, the 6 = F6/F7 cases | task-17/verify-attempt-3/logs/pre.log, pre.HUB.json |
| A2 | log + json | POST: 27/1 (the 1 = my E1 mislabeled step) | task-17/verify-attempt-3/logs/post.log, post.HUB.json |
| A3 | json | Hub probe H1-H4 records | task-17/verify-attempt-3/pre.HUB.json, post.HUB.json |
| A4 | log | call-path units, contracts, rev-7, plan QA, ownership x3, task-16 probes | task-17/verify-attempt-3/logs/ |
| A5 | log + json | mutation, fresh seed | task-17/verify-attempt-3/logs/mutation.log, mutation-runs/ |
| A6 | json | findings, code references, gates | task-17/verify-attempt-3.json |
| A7 | text | engine cache loss record; engine hashes before/after | task-17/verify-attempt-3/logs/engine-loss.txt, engine-*.txt |
| A8 | sources | probes and wrapper (never in the worktree) | task-17/verify-attempt-3/*.txt |
| A9 | log | merge check and temp-index scan | task-17/verify-attempt-3/logs/merge-check.txt, scan-tracked.log |
