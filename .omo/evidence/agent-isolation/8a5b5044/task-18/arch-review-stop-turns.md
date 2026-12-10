# Todo 18 architecture review: new turns after an owner Stop of a registered agent

Advisory only. I edited no product file, made no commit, ran no heavy command and started no gateway or engine. Model: claude-opus-5-5.

Path roots used below:
- `WT/` = `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18/` (branch feat/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f plus the uncommitted todo-18 files).
- `ENG/` = `~/.zigmini/omo/5.1.79-zgw.6/node_modules/@code-yeongyu/senpi/dist/`. This is the installed engine, read only. It carries the shipped patches but not t02..t18. The lines for stock files (run-holds, engine-turn-hold, engine-turn-input, input-origin, terminal) are the code the candidate clone also runs, because t17/t18 do not change those files. The `agent-session.js` line numbers can move by a few lines in the candidate clone.
- `T17:` / `T18:` = line numbers inside `WT/host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch` / `-t18.patch`.

Labels: **confirmed (code)** means I followed the code flow. **Confirmed (probe)** means the verifier's run showed it (verify-attempt-1.json F-WAKE, manual-qa "Question 3"). **Suspected** means not traced or not run.

## 1. Why the two problems happen

### 1.1 Two stop mechanisms exist, and registered agents use the narrow one

1. The ordinary-session Stop stamps the engine's `session_hold`. `stopOwnedExecution` calls `this._runHolds.stamp()` only when `!hasExternalPermissionAuthority(this.sessionManager)` (T18:95-98). `RunHolds.stamp()` adds a `session_hold` record (ENG/core/run-holds.js:44-51). **Confirmed (code).**
2. While any non-fence hold is live, the engine holds every automatic wake. `_wakeGateApplies` is true for an engine-origin custom message with `triggerTurn` (ENG/core/agent-session.js:5917-5923). `holdsSource()` is true whenever `isHeld()` (ENG/core/engine-turn-hold.js:63-68, 183-185). The message then becomes a held notice and no turn starts (agent-session.js:6256-6263; itemized batches 5946-5967). This covers every source: terminal, monitor, codemode/eval, task, goal, schedule. **Confirmed (code)**, and the ordinary session in probe P1 matches it: `paused`, 0 model calls in 60 s (**confirmed (probe)**).
3. Registered agents get the todo-17 marker instead. `stopAgentWake` appends `agent-wake-stop` on `agent_end` aborted by the user and on `session_abort` (T17:195-196, 202-204, 213-216). t18's idle path emits `session_abort` (T18:99-101), so both Stop paths write the marker. **Confirmed (code).**
4. The marker only gates two wake sources. `AGENT_WAKE_TOOLS = { goal, schedule }` (T17:28). `agentWakeAdmission` is called only from the goal continuation (T17:275-280) and the schedule live delivery (T17:337-345). Terminal and monitor exit notices never consult it. **Confirmed (code).**
5. The exit notices are wake messages. The terminal completion notice is sent with `triggerTurn: true` unless the runtime carries `stoppedByInterrupt` (ENG/core/extensions/builtin/terminal/notify.js:20-31, 119-122). The monitor wake always triggers (terminal/monitor-notify.js:171). The watch's "watcher killed" event comes from `stopRpc` → `settle(id, "watcher killed")` (terminal/monitor-registry.js:115-116). **Confirmed (code)**, and the probe's texts match these branches (**confirmed (probe)**).

**Cause of problem 2:** for a governed session, the t18 Stop skips the only mechanism that holds all wake sources (T18:95). The mechanism it relies on instead (T17:28, 72-95) does not cover exit notices. Extending the existing hold to governed sessions removes the exit-notice wake at its cause, with no notice-specific filter. That is the ordinary-session behavior the probe already shows.

### 1.2 Why t18 excluded registered agents, and why that does not work alone

The comment at T18:92-94 says registered agents keep the todo-17 rules so that "a peer agent's request still runs". The engine code shows the real conflict:

- `inputOriginOf(source)` returns `"person"` for every source except `"extension"` (ENG/core/input-origin.js:2-4). A Hub RPC prompt is a "person" input, whether it carries the owner's text or a peer's `ZGW_COLLABORATION_INPUT` (WT/src/hub.ts:908-910 → `prompt()`). **Confirmed (code).**
- A "person" prompt calls `_beginPersonInput` (agent-session.js:4706-4711, 4758-4763). `EngineTurnInput.begin` then runs `releaseAll("input")` and takes the held notices into the new turn (ENG/core/engine-turn-input.js:13-20, 24-40). **Confirmed (code).**
- So if t18 stamped the hold for agents, C's peer prompt would (i) still run, (ii) release the owner's Stop, and (iii) feed the held "killed" notices into C's turn. That breaks the todo-17 rule that only the owner's own input releases a stop (`agentOwnerInput`: `originalOrigin === "human"`, T17:33-41, used at T17:298-317). The Hub attaches `originalInput{origin:"human"}` only to the owner's own body (WT/src/hub.ts:2888-2892). **Confirmed (code)**, but I did not run this combination (the consequence is **suspected (not run)**).

So the exclusion avoided an engine-side contradiction. It did not stop the peer turn: without the hold, C's request runs anyway.

### 1.3 Cause of problem 1: the Hub's peer dispatch has no owner-Stop fact

- `Hub.interrupt` cancels only the request that B's stopped run was executing (`cancelStoppedAgentExecution`, WT/src/hub.ts:3056-3068; WT/src/store.ts:1794-1802), then sends the session Stop (hub.ts:3078-3086). **Confirmed (code).**
- After B's run settles, `dispatchCollaboration` delivers the next FIFO input once `available()` holds. Those checks are engine readiness, `!rt.running`, no main turn, no pending owner messages, `!isStreaming`, `pendingMessageCount 0`, `ownedInFlight 0` (hub.ts:854-910). None of them asks "did the owner Stop since they last spoke?" `nextAgentInput` filters only cancelled or blocked requests (store.ts:1086-1101). **Confirmed (code)**, and the Hub contract shows `peerRequest completed, bRanATurn true` (**confirmed (probe)**).
- Held engine notices do not count in `pendingMessageCount`, which counts only steering and follow-up messages (agent-session.js:7444-7446). An engine hold alone would therefore not block the Hub dispatch either. **Confirmed (code).**

### 1.4 Existing structure worth reusing

- **Durable FIFO with "stay queued" semantics.** A dispatch that returns early leaves the input queued for the next ready or settle wake (hub.ts:911-930). "A queued peer never steers an active owner" is already the rule (hub.ts:853). **Confirmed (code).**
- **Owner-input revision.** Bindings carry `ownerInputRevision = lastSeq(conv, "message.user")`, and admission rechecks it (store.ts:1125-1126). "Owner spoke since X" is already a Hub concept. **Confirmed (code).**
- **Requester status channel.** `agent.collaboration.status` events go to the requester's conversation (hub.ts:778-790). The request state set already has `waiting_owner`, used for questions inside an execution (collaboration-types.ts:4-5; hub.ts:3546-3552; store.ts:1657). `nextAgentInput` dispatches only `state === 'queued'` requests (store.ts:1096), so reusing `waiting_owner` for not-yet-started requests would need new state transitions. **Confirmed (code).**
- **Passive exit notice for interrupt-stopped shells.** `SessionBundle.stopForInterrupt(id, turnId)` records `#interruptStops` (terminal/session-bundle.js:83-94). The exit then gets the `stoppedByInterrupt` view (session-bundle.js:110-112, 170-179), and the notice goes out as `{triggerTurn:false, deliverAs:"nextTurn"}` (notify.js:26-27, 120). t18's `stopOwnedTerminals` calls `bundle.manager.stop(id)` directly (T18:200) and bypasses this, which is why the probe saw "finished: killed (exit code 1)" plus a wake. Watches have no passive variant (monitor-registry.js:115-116; monitor-notify.js:171). **Confirmed (code).** Eval cells, child tasks and browser sources: their exit-notice wake was not measured (**suspected**).

## 2. Alternatives

| | (a) Reject peer requests "stopped by owner" + block exit-notice wake (current) | (b) Hold peer inputs in the Hub FIFO until the owner speaks | (c) Extend the engine `session_hold` to governed sessions | (d) Exit notices as passive context (nextTurn) | (e) **(c)+(b): one owner-Stop state, enforced at both boundaries** |
|---|---|---|---|---|---|
| Fixes problem 1 (peer turn after Stop) | Yes | Yes | No. The peer prompt runs and releases the hold (§1.2) | No | Yes |
| Fixes problem 2 (exit-notice wake) | Only with a separate wake blocker, which is a third stop mechanism | No | Yes, for every wake source (§1.1 item 2) | Only for the sources converted. Shells: reuse `stopForInterrupt`. Watches, eval, task, browser: new code | Yes, for every source |
| Plan "사용자 Stop은 미시작 효과를 취소하고 소유 실행을 종료" (WT plan :441) | Overreaches. C's queued request is C's effect, not B's owned effect, and the plan does not say to cancel other agents' requests | Fits. B's unstarted effects stay unstarted, and nothing of C's is cancelled | Fits for B's own wakes. Does not stop the peer-started turn | Partial | Fits |
| QA-T18-A (no cleanup of other agents' work) | Risky. It writes a terminal `interrupted` state on C's request (`rejectQueuedAgentInput`, store.ts:1104-1115) | Fits. C's request is untouched | Fits | Fits | Fits |
| todo-17 owner-input rule (only `agentOwnerInput` releases a stop) | Fits | Fits | **Breaks.** A peer prompt releases the hold (input-origin.js:2-4; engine-turn-input.js:18) | Fits | Fits. Only the owner's prompt reaches the held engine |
| Collaboration UX for C | C loses its request and gets a result-less final reply. C's model may re-send in a loop (**suspected**) | C keeps its request. It runs once after B's owner speaks. C gets a clear reason through a status event. C's owner can still cancel it through the existing cancel route | Bad. C's turn also receives B's "killed" notices | Unchanged (problem 1 stays) | Same as (b). After release, B's owner turn gets the held "killed" notices first |
| Reuse vs new mechanism | New rejection reason plus a new wake blocker | Reuses the FIFO early return (hub.ts:885-887), the owner-input revision (store.ts:1125) and the status event | Removes one condition (T18:95). Pure reuse | Partial reuse (shells). New code for watches and other sources | Reuse on both sides. One new Hub predicate |
| Size | Medium (Hub + engine) | Small (Hub: one predicate in `available()` or after the runtime query, one status event) | Very small (engine patch) | Medium | Small (sum of b and c) |
| Test impact | F2-2 (agent-collaboration-stop.contract.test.ts:131-139) still passes because the owner speaks first. New contract for the rejection. The gaps-race/restart contracts need a check that a FIFO item queued before a Stop is not now rejected | F2-2 passes (owner turn first, then the later request). New contract: Stop → C's request stays `queued` with a reason, 0 B turns → owner message → owner turn, then C's request runs once. The T18 Hub evidence row (agent-stop-evidence.contract.test.ts:104-105) flips to `queued` / `bRanATurn false` | P1's "managed agent wakes" observable flips to `paused`. F-D1's "lifecycle paused" now also applies to agents. Check Hub settle/status code that reads agent lifecycle (**suspected**, not traced) | Per-source contracts | Union of (b) and (c) |

## 3. Recommendation: (e) one owner-Stop state, enforced at both boundaries

1. **Engine (t18 patch).** Stamp the existing `session_hold` for every session, governed or not, by removing the `!hasExternalPermissionAuthority` condition (T18:95-98). Every automatic wake of B (exit notices of shells, watches, eval and tasks, plus goal and schedule) is then held as a notice by the code ordinary sessions already use (agent-session.js:5946-5967, 6256-6263). The notices arrive in the owner's next turn (engine-turn-input.js:24-40). Keep the todo-17 marker. For goal and schedule it is now a second, durable guard with the same release rule.
2. **Hub (src/hub.ts, dispatch).** Do not deliver peer or authored inputs (`nextAgentInput`, `nextArtifactReadInput`) to an agent conversation whose owner pressed Stop since their last message. Return early as the existing not-available paths do (hub.ts:862, 885-887), so the input stays `queued`. Emit one `agent.collaboration.status` event to the requester with a plain reason (for example `waiting_for_target_owner`) and keep the request state `queued`. Do not reuse `waiting_owner` (§1.4).
   - The fact: on `Hub.interrupt` of an agent conversation, record a durable event that carries `ownerInputRevision = lastSeq(conv, "message.user")`. The gate holds while the latest such event equals the current `lastSeq`. The owner's next message lifts it with no extra release write, and the existing settle wake then dispatches the FIFO (hub.ts:924-930).
   - Alternative source: an `ownerStopped` field in `zgw.agent_collaboration_runtime` (WT/host/omo-bridge/agent-collaboration.ts:121, 158-161), computed with `agentWakeStopped(branch)` (T17:43-54). This makes the engine marker the single authority, and the Hub already queries it at dispatch (hub.ts:883-887). I lean to the Hub event. It still holds when the engine is down or restarting, and the Hub's own Stop is what the owner pressed. Either source is defensible.
3. **Optional fail-closed guard (engine).** In `prompt()`, for a governed session with a live `session_hold`, refuse a "person" prompt without `originalInput.origin === "human"` instead of releasing the hold. A Hub gating bug then shows up as a refusal (`conversation_busy`-style, queued input kept) rather than a silent release. This is one condition beside agent-session.js:4706. It changes how an engine RPC behaves, so it needs its own contract.

Why this and not (a):
- It removes the cause on both sides instead of adding a third stop path. Ordinary sessions already work this way, and the verifier observed it.
- It matches the todo-17 rule exactly: only the owner's own input reaches the held engine, so only the owner releases.
- It keeps C's request intact. That fits QA-T18-A and the plan's "미시작 효과를 취소" (B's own effects), and C gets a reason instead of a lost request.
- It is small, mostly a removal on the engine side.

Remaining risks and open checks:
- **Release order.** The owner's next message releases the hold, and its turn receives the held "killed" notices. The model can still act on them in that turn, for example by restarting a job, but now under the owner's eyes. This is the ordinary-session contract.
- **Other prompt paths into a governed session.** Reconnect or recovery prompts, the native command paths (hub.ts:2879-2881) and the todo-16 thread tools may reach the engine as "person" input and release the hold (**suspected**, not traced). Each needs the owner-origin check or the step-3 guard.
- **Hub idle Stop.** `Hub.interrupt` returns early for an idle agent with no turn and no admission in flight (hub.ts:3052). The Hub-side fact must not depend on the engine Stop being sent: record it before that return, or decide that an idle Stop does not hold peers.
- **Replies to B's own root requests** (B asked D before the Stop) are FIFO items too. Under (b) they also wait for the owner. That is consistent, but say it in the UI text.
- **F-D1** (housekeeping D1 reads `paused` as not waiting, src/work.ts:53) now also applies to agent lifecycles if any Hub path uses the same predicate for agents (**suspected**).
- **No deadline on queued requests.** I found none for collaboration requests (**suspected**). A held request waits as long as the owner stays silent. The requester's cancel route is the way out, and the status reason should say so.
- **Not covered by this review:** the F-RESTORE re-claim loop (todo-17 owner) and F-ABORT (contract wording). Neither changes the recommendation.
