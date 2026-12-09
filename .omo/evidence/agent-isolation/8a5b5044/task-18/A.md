# Task 18 A (adversarial): QA-T18-A

| Attack | Observed after | Before |
|---|---|---|
| Stop of one work cleans another work's process | H: work "h" stopped; work "a-other" (same engine host, same fake model) kept its shell and watch alive and its lifecycle waiting_background; its receipt list stayed empty until its own Stop | n/a (nothing was stopped at all) |
| Stop of one agent stops another agent's turn | Hub contract: B stopped before the Hub saw its start; A's parked turn finished normally (aborted false); no stop command named A's session | no stop command at all |
| Another agent's or session's sources | engine guard: a session Stop asks only that session's sources (another session's source is never called); one source leaving keeps the others; a repeated unregister of an old source never drops a newer one | n/a |
| Browser: borrowed tabs and other agents | unit guard: a user Stop closes only the agent's owned tabs (receipt per tab), keeps the borrowed tab and its state, drops queued scripts that had not started, lets a script already written to the CLI run to its end | the cleanup helper existed but no Stop, revoke or shutdown called it; session_shutdown did not wait for the browser shutdown |
| Confirm termination from elapsed time alone | the watcher has no time-based cancel close any more (settleMs removed); a cancel closes only on a receipt with no failure plus a quiet lifecycle read after it; unit guard: 10 days later without that read it is still unknown | pre-fix verdict cancel_stopped after 60 s with live processes (F.md) |
| Interrupt ACK as stop evidence | the ACK is only delivery (disposition stop_receipt); the receipt items and a later lifecycle read decide; an unreadable answer is a failed item | ACK recorded as `turn_aborted_cleanup_unconfirmed`, then elapsed time closed the work |

Peer request after an owner Stop (carried question (b) of todo 17): the final code keeps the todo-17 rule. The engine holds automatic turns
after a session Stop only for sessions that are not registered agents (works, main); a registered agent's stop marker keeps refusing goal and
scheduled wakes, and a peer agent's request still runs a turn without lifting it. Observed in logs/t18-contracts-final.log
(T18_HUB_EVIDENCE peerRequest: state completed, B ran a turn) and in the todo-17 Hub contract `T17-A owner stop through the Hub`
(logs/contracts-final-a2.log, pass). A superseded build that held every session made that todo-17 contract fail (the peer request stayed
running; logs/contracts-pre-a-superseded.log), which is why the hold was limited. Residual risk: an exit notice of a stopped terminal or eval
execution of a registered agent is not held by the engine, so it may wake one turn after the owner's Stop; the stopped execution itself does
not run any more. Whether a peer request may run after an owner Stop at all stays a plan-owner decision (doneclaim.json decision).
