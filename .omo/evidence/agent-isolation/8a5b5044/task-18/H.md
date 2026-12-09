# Task 18 H (normal): QA-T18-H

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, branch feat/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f (merge of origin/dev
54101fd7 on todo 17 4375088c) + uncommitted todo 18 (hashes in doneclaim.json). Engine: my revision-3 build 5.1.79-zgw.3 in the owned root
~/Developer/zigmini-gateway-wt/.t18-root (patches of 5a774c7f, manifest sha256 4bd5aba1...) + candidate t02..t18 applied per world by buildEngineClone.
Model: local scripted models only (test/fixtures/work-stop-model.ts, test/fixtures/agent-collaboration-gaps-model.ts).
Paths:
- test/contract/work-stop-evidence.contract.test.ts: the real bridge harness (test/contract/harness.ts, engine started like the production bridge with
  its extensions), a real Store, the real WorkRouter and WorkWatcher. A work's turn starts a background shell (tool.bash run_in_background), a command
  watch (tool.monitor) and a detached eval cell; the Stop is main's cancel in interrupt mode, dispatched by the router.
- test/contract/agent-stop-evidence.contract.test.ts: the real Hub, bridge, DecisionService and collaboration ingress (agent-collaboration-gaps-rig.ts)
  over the candidate engine; the owner's Stop is Hub.interrupt.
Command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<rev-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned>
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 2400 bun test test/contract/work-stop-evidence.contract.test.ts
test/contract/agent-stop-evidence.contract.test.ts (logs/contract-3.log; final run on the final bytes: logs/t18-contracts-final.log, 6/6).

| Case | Crosswalk | Observed after | Before (fail-first, logs/fail-first-contract-2.log, -3.log) |
|---|---|---|---|
| T18-H Stop of a running work (turn held at the model) | RR-10, G15, B-F06, E11 | engine receipt stopped [bash bash_1, terminal bash_2], failed []; exactly one transition to cancelled, at which bg, watch and cell processes were all dead; one `cancel-stopped:` observation; a second Stop added no transition and no close; a late `completed` report on the cancel command left it cancelled. The other work's shell and watch stayed alive and its lifecycle stayed waiting_background (A). The cell of the aborted turn was already ended by the turn abort; the quiet lifecycle read that closed the work shows none left | no receipt (abort only); the run went on; never closed; nothing stopped |
| T18-H Stop of a work with a running child task | RR-10, G15, RR-08 | receipt stopped [bash, terminal, task st_...], failed []; one cancelled transition after all jobs were dead | the child task kept running after the Stop (children 1, verdict children_running); no receipt |
| T18-H owner Stop of a registered agent before the Hub handled agent_start (verifier F2 of todo 17) | RR-07, RR-11 | Hub sent `interrupt {background:"session"}` (answer interrupted true, receipt stopped [], failed []); B's turn ended aborted; A's parked turn was not touched (aborted false) | Hub.interrupt returned at `!rt.running`: no stop command at all, B's turn finished normally |

Engine receipts come from the engine itself: `interrupt { background: "session" }` stops the running turn, then every job of every turn
(run-background-jobs.js stopAll) and every owned-execution source of the session (terminal sessions and watches, detached eval cells, child
tasks through the task manager's cancelTask, the gateway's browser tabs), one item each, `stopped` only once the execution ended. An idle session
gets the session_abort a turn Stop emits. Automatic turns hold as after stop() for a session that is not a registered agent (a work or main);
a registered agent keeps the todo-17 wake rules (A.md).
