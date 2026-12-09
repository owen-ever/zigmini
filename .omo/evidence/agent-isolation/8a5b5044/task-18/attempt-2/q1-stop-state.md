# Task 18 attempt 2: operator decision q1 "(A) one Stop state"

Design: task-18/arch-review-stop-turns.md option (e), with the orchestrator's release rule: the gateway sends `resume_session {mode: "release"}`
right before the session owner's own next input. Real Hub, bridge and candidate engine (test/fixtures/agent-collaboration-gaps-rig.ts), real
bridge harness for works (test/contract/work-stop-evidence.contract.test.ts). Scripted inference only.

| Attack | Before (fail-first) | After |
|---|---|---|
| Owner Stop of a registered agent, then the stopped executions' exit notices | pre-tree (attempt-2 t18 patch and manifest before this change), logs/q1-pre-wake3.txt: receipt stopped [bash env_1, terminal env_2], lifecycle `done`, B started a turn by itself (turnsBeforeOwner 1; the model call's new input was the notice) | logs/q1-post-1.txt: lifecycle `paused`, 0 turns before the owner, the owner's next message ran 1 turn (resume_session answered resumed true, turnStarted false) |
| Owner Stop of B, then a peer agent C asks B | current tree before the Hub change, logs/q1-failfirst-hub.txt: C's request `completed`, B ran a turn, C was not told anything | logs/q1-post-1.txt: request stays `queued` (activation request:queued), C gets one `agent.collaboration.status` with reason `target_owner_stopped`, 0 prompts to B; after B's owner speaks: prompts to B ["owner", "collaboration"], request completed once |
| Stop of a work, then main's next instruct | pre-tree with the work router before the release, logs/q1-pre-work4.txt: the instruct was `accepted` but never reached the model (held as a notice) | logs/q1-post-work4.txt: the instruct reached the model and the work ran (`ran: true`) |

Implementation (uncommitted):
- Engine (t18 patch): `stopOwnedExecution` stamps the session hold for every session, a registered agent's included. New
  `stoppedAgentInputRefusal` (automatic-input-gate.js) and its use in connection-handler.js prompt/steer/follow_up: input from a client
  that is not the interactive user to a held registered agent is refused (`agent_session_stopped`), never kept as a notice.
- Hub: every Stop of an agent conversation, an idle one included, writes `agent.owner_stop` with `owner_input_revision` = the owner's last
  message seq; an idle agent with a session also gets the session Stop. While the latest marker equals the owner's last message, the
  collaboration dispatch keeps every peer and artifact-read input queued and tells each queued requester once. `prompt()` sends
  `resume_session {mode: "release"}` right before the owner's own input (human original-input receipt, written after the Stop; the owner's
  native commands included, as todo 17 F6/F7 require) and writes `agent.owner_stop.lifted`.
- Work router: after an interrupt cancel, `resume_session {mode: "release"}` right before main's next own instruct (not for a merge notice,
  a watcher status request or a cancel).

Open-risk checks (code flow unless noted):
- Reconnect/restart re-dispatch of an owner message written after the Stop carries its human receipt: it is the owner's own input and lifts.
  An owner message written before the Stop never lifts (reference <= revision).
- Auto-continue and other recovery prompts carry no receipt: they never lift; if one meets a held registered agent it is refused.
- Thread-tool and peer inputs never pass the Hub gate while the marker stands; the engine refusal is the fail-closed backstop.
- Queued requests survive a restart: the marker and the FIFO are in the Store (unit guard: a new Hub on the same Store still sees the Stop).
- Observed (logs/q1-workprobe3): after the release, a command watch's pending "watcher killed" delivery runs its own short turn just
  before the owner's input; the input runs next. No notice starts a turn while the Stop stands.

Contracts kept: F2-2 and gaps-race on revision 7 6/0 and on the candidate 6/0; todo-17 Hub contract 2/2 (T17-A updated to the decision:
the peer request waits while the Stop stands and runs once after the owner's message; F7 owner /goal resume unchanged and passing).
