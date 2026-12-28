# Bug 802 and resent stored answers: reproduction before the change

State of the source: 98d0431b5 plus the change for bug 794. The GET route and the dating of a resent answer were still the old code.
Command (from the worktree, heavy slot), full output in `red.txt`:

    env -u ZIGMINI_HOME -u ZGW_HOME bun host/heavy-slot.ts run test --clean-env -- bun test ./test/unit/decision-turn-end.test.ts

Result: `23 pass, 13 fail, Ran 36 tests across 1 file`. Real Store, Hub, WorkRouter and DecisionService; only the engine is fake. The test holds the
session read open. It captures the time limit the route sets and runs it out itself, so nothing waits for a clock.

## GET /api/decisions/:id (bug 802)

| Claim | State | Failing or passing test |
|---|---|---|
| An answer sent during the wait is judged when the read is refused | confirmed, main and work, all six kinds | fail: "802 ...: an answer sent while a GET reads the session is not judged when that read is refused" |
| The same when the route's time limit runs out first (was assumed in 794) | confirmed, main and work, all six kinds | fail: "... when that read is expired" |
| An answer sent before the GET goes into review, a card without an answer stays open | confirmed, stays | pass: "802 ...: an answer sent before a GET goes into review ..." (4 tests) |

The six kinds: question, select, confirm, input, editor, native permission.
Cause: the catch block of the route looks at the status after the wait, not at when the answer was sent (src/decisions.ts, handleHttp).

## A stored answer sent to a question asked again (reissue_resend)

| Claim | State | Failing or passing test |
|---|---|---|
| Sent after the turn-end signal, it is judged by that turn end | confirmed, main and work | fail: "a stored answer sent to the question asked again after the turn-end signal ..." |
| Its receipt time counts from the old answer; older than the limit, it goes into review the moment it is sent | confirmed, main and work | fail: "the receipt time of a stored answer starts when it goes out ..." |
| A failed GET judges it too | confirmed, main and work | fail: "802 ...: a stored answer sent to the question asked again while a GET ..." |
| With a recheck command still waiting, the review says recheck_incomplete, though an answer was sent | confirmed, work | fail: "a stored answer whose recheck command was still waiting ..." |
| A recheck that sends the stored answer (recheck_resend) has these gaps | no: the recheck writes its own operation | pass: "a recheck that sends the stored answer after the turn-end signal is dated by that recheck" (main and work) |

Cause: Store.rebindQuestion writes `decision.rebound` and no `decision.operation`, and refresh() dated the answer by the latest operation only.
In the work the session really parks and opens again through the WorkRouter. In main the rig releases and binds the session owner on the Hub.
