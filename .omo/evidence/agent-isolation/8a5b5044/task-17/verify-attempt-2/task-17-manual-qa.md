# manualQa: todo 17 verify attempt 2 (independent adversarial verifier)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, HEAD e475e13d + uncommitted todo 17 attempt 2 (patch 39e160ba...,
candidate manifest d1258399..., equal to attempt-2/doneclaim.json). Nothing in the worktree was written except this folder and verify-attempt-2.json.

Trees (home scratch copies, kept for an attempt-3 verification):
- POST ~/Developer/zigmini-gateway-wt/.v17b-post-ff393e: byte copy of the worktree (0 differences) + node_modules APFS clone; my probes added.
- PRE ~/Developer/zigmini-gateway-wt/.v17b-pre-ff393e: attempt 1 rebuilt from the attempt-2 patch; patch 2d9a2150... and manifest 4a74e520... byte-equal
  to the attempt-1 digests (mk-a1.py.txt, v17b-fixmanifest.ts.txt).

Engines: $TMPDIR/v17b-root/zgw-contract-engine, own APFS clone of the read-only shared stock 5.1.79 built to revision 3 (isolation baseline) and
revision 7, one cache; candidate t02..t17 applied per world. Shared folder hash before 002aa45f... (63344 files).

Surfaces:
- Real engine: test/fixtures/agent-terminal-engine.ts (`omo.js --mode rpc --listen unix://...` like the production bridge, managed agent bound by the
  Hub's bind and policy push). Owner turns are sent as the Hub sends them (clientInputId + originalInput origin "human"), peer turns as the Hub sends
  an authored request (clientInputId only). Local scripted model.
- Real Hub: test/fixtures/agent-collaboration-gaps-rig.ts with agentTools (real Hub, bridge, DecisionService, collaboration ingress); owner Stop =
  Hub.interrupt after Hub.activity(conv).main; A -> B requests through zgw_agent_request; every engine command and its receipt origin recorded.

Invocation (foreground, heavy.sh.txt): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own rev-3 build>
ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`
with test/contract/v17b-engine.contract.test.ts (v17b-engine.contract.test.ts.txt), test/contract/v17b-hub.contract.test.ts (v17b-hub.contract.test.ts.txt),
test/contract/agent-goal-wake.contract.test.ts, test/contract/agent-goal-wake-hub.contract.test.ts.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 | F1 order: owner Stop -> peer request -> scheduled prompt refused | real Hub | my probe H1 on PRE and POST | PASS (PRE: peer receipt null wrote a release, prompt delivered; POST: release 0, prompt refused agent_wake_stopped_by_user) | A2, A3 |
| S2 | the owner's own message still releases | real Hub | H1 after the peer, owner 'Q4' | PASS (POST: receipt human, release 1, next prompt delivered) | A3 |
| S3 | same, executor contract | real Hub | agent-goal-wake-hub on PRE and POST | PASS (PRE 0/1, POST 1/0) | A1, A3 |
| S4 | blocked count owner -> peer -> owner | real engine | executor agent-goal-wake 'T17-F owner and peer input' | PASS (PRE fail; POST 1, 2, 1 of 3, 1 release). Real-Hub H2: PRE 1, 1, 1; POST not measured (own probe bug, see A6) | A1, A2, A3 |
| S5 | receipt decision after a user stop, queued inputs | real engine | E1 | PASS (PRE: peer released, job delivered; POST: peer 0, delegated 0, replayed/id-less receipt rejected, '/goal resume' 0, '.' 0, job refused, queued peer steer 0, queued owner follow_up 1, job delivered) | A1, A3 |
| S6 | attempt-1 cases V1 V2 V2b V3 V5 V6 V7 | real engine | my engine probe | PASS on PRE and POST | A1, A3 |
| S7 | executor contract (H, F, A) | real engine | agent-goal-wake | PASS (POST 11/0; PRE 9/2, the executor reports 9/3) | A1, A3 |
| S8 | '/goal resume' and the blocked audit (plan: 실제 user input 때 audit를 초기화한다) | real engine | E4 | FAIL on PRE and POST: after blocked was accepted at 3 of 3 and the owner's '/goal resume' (receipt human), the next goal turn's blocked is accepted at once (4 audits, 0 releases). Finding F6 | A1, A3 |
| S9 | owner Stop then '/goal resume' | real Hub | H3 on PRE | FAIL-CLOSED (Hub sends receipt human; release 0; continuation refused agent_wake_stopped_by_user; the owner's next message releases and the continuation runs). Finding F7, same root as F6 | A2 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | point 2 | peer collaboration input (authored, no receipt) | no release, no audit restart | PASS (S1, S4, S5) | A2, A3 |
| X2 | point 2 | receipt origin 'delegated' | not the owner | PASS (E1: 0) | A3 |
| X3 | point 2 | replayed receipt (inputId != clientInputId), receipt without clientInputId | rejected | PASS (engine: 'originalInput.inputId must equal clientInputId') | A3 |
| X4 | point 2 | extension input (scheduled prompt, sendUserMessage) | not the owner | PASS by code: source 'extension' returns before the owner check (direct-input-lifecycle onInput); scheduled prompts under a stop stay refused (S5) | A3 |
| X5 | point 2 | steer / follow_up / queued input | owner's queued input releases, peer's does not | PASS (E1 queued: peer steer 0, owner follow_up 1) | A3 |
| X6 | point 2 | native command / '.' with a human receipt | (fail closed) | no release: '.' and '/goal resume' return before the input event; see F6/F7 | A2, A3 |
| X7 | point 2 | non-Hub prompt from the agent's own shell | no release | PASS (E3 POST: socket listed, forged frames no reply, 0 releases; agent dir and secrets 'Operation not permitted') | A3 |
| X8 | point 2 | non-Hub prompt from an unauthenticated same-user process | out of todo 17 | OBSERVED: accepted, released 1 on POST (pre-existing unauthenticated host socket; finding C2) | A1, A3 |
| X9 | todo 17 'ordinary sessions unchanged' | ungoverned session | unchanged | PASS (V7 PRE and POST) | A1, A3 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | log | PRE (fail-first): executor contracts + my engine probe (+ my Hub probe's setup error) | task-17/verify-attempt-2/logs/pre-run1.log |
| A2 | log + json | PRE my Hub probe H1-H3 | task-17/verify-attempt-2/logs/pre-hub.log, pre.HUB.json |
| A3 | log + json | POST: executor contracts + my engine probe + my Hub probe (H1) | task-17/verify-attempt-2/logs/post.log, post.HUB.json |
| A4 | json | manifest re-derive on POST; candidate patches applied onto revision 7 | task-17/verify-attempt-2/rederive-post.json, rev7-apply.json |
| A5 | log | tsc on POST; fseventsd samples | task-17/verify-attempt-2/logs/tsc-post.log, logs/fsev-manual.txt |
| A6 | sources | probes (Hub probe with the H2 request-order fix, not yet rerun), wrapper, attempt-1 rebuild scripts | task-17/verify-attempt-2/*.txt |
| A7 | json | verdict, findings, gates not run because of the hold | task-17/verify-attempt-2.json |
