# Bug 511: why the second required question stayed on the draining host

## Verdict

**CONFIRMED (installed code and isolated selector reproduction):** 5.1.79-zgw.8 has no required-question-only exception in the native drain path. A live, non-resumed `ask_user_question` with `waitForAnswer: true` awaits its result inside the agent run; that run sets `isStreaming`, which alone is sufficient to keep an otherwise idle session resident. The same selector behavior is present in 5.1.79-zgw.9. The fact that a session is reported as waiting on a person rather than running does not change this predicate.

**SUSPECTED (incident attribution):** That active run is the best-supported reason f52b5d97 stayed resident from the drain until shutdown. The session metadata shows one required question inside an active run and no recorded concurrent child or background obligation. It does not capture all private runtime flags or every in-flight RPC, so it cannot establish that the question was the *only* gate on every sweep. A separate busy cause is not needed to explain the observed result.

## Native drain path and gates

Engine references below are relative to `~/.zigmini/omo/5.1.79-zgw.8/node_modules/@code-yeongyu/senpi/dist/`; gateway references are relative to the bug worktree.

1. After promotion, `src/update/handoff.ts:152–166` sends the old slot `drain`; `host/omo-bridge/bridge.ts:475–487` marks its bridge draining and signals the old OMO process with SIGUSR1 (`terminate` sends SIGTERM). Engine `modes/rpc/multi-session-host.js:519–550` sets its drain flag, announces handoff, then calls `router.beginDrain()` even if announcement fails. `modes/rpc/session-command-router.js:23–24` delegates to occupancy.
2. `modes/rpc/session-router-occupancy.js:7–57` sets `host.draining`, stops the ordinary sweep and park ledger, and runs a drain pass immediately and every 50 ms. An active host-scoped request (key `undefined`, e.g. an accepted open still constructing a runtime) defers the entire pass. `modes/rpc/session-drain.js:9–36` requires an open registry entry, no active RPC for that session, and no handoff-busy worker or runtime. A missing session directory is released separately after those gates. An unreadable activity snapshot logs the error and does not veto park.
3. The exact runtime test is `isStreaming || isBashRunning || isCompacting || hasSessionWork`: `modes/rpc/handoff-activity.js:1–5` clears `hasActiveWakeSource` before calling `core/session-activity.js:75–82`. `core/agent-session.js:3812–3819,3962–3965` maps streaming to `_isAgentRunActive` and session work to the work barrier, prompt start pending, or external admission input work. `core/extensions/builtin/ask-user/tool.js:168–195,341–357` records the question and awaits completion for a required wait; an optional question returns immediately. `modes/rpc/session-status.js:1–11` instead gives pending questions display priority, so waiting-input status does not clear the active-run flag. No check here counts required questions or subtracts their tool wait from the run.
4. `modes/rpc/session-router-occupancy.js:42–69,113–164` claims teardown including attachments, records retained sessions for reopen when configured, cancels pending UI requests, finalizes and emits the park/release, and clears ownership. `modes/rpc/host-handover-parked.js:2–13,68–71` implements the per-session record. The host requests empty exit only when registry entries, ledger parks, in-progress handoff parks and finalizations are all gone. Normal drain teardown is not the shutdown interruption path.
5. On forced stop, `modes/rpc/session-router-close.js:8–18,239–263` interrupts live required questions before abort, records retained stop parks if already draining, and emits a `host_shutdown` park. `core/extensions/builtin/ask-user/resume.js:24–79,118–170` preserves the interrupted call and reissues a dangling request on reopen; resumed delivery is out of the old tool call, not continuation of its original promise (`tool.js:184–189`).

| Other condition | Effect in 5.1.79-zgw.8 |
| --- | --- |
| Running child/subagent | Not a veto when it is represented only as a child wake source. It vetoes if the parent is actively awaiting it in a run, if it holds session work, or if the affected entry has `worker.handoffBusy === true`. A separate busy resident child can also keep the host nonempty without preventing the parent from parking. |
| Running tool | Veto if it keeps the agent run active, holds session work, runs as tracked bash, or keeps an admitted RPC in flight. No independent generic tool-name test. |
| Queued prompt | Veto when it contributes to `hasInputWork`, `_promptStartPending`, session work, or an in-flight RPC. Do not infer a veto from a durable wake notification alone. The drain also holds unattended automatic turns (`modes/rpc/session-drain-hold.js:9–22`). |
| Other pending extension UI request | Not a separate veto in the selector. It vetoes indirectly if it holds an active run, session work or admitted RPC; such requests are otherwise cancelled at teardown. |
| Compaction | Direct veto through `isCompacting`. |
| Another connection holding the session | Attachment alone is not a veto. Drain claims teardown with attachments and releases owners; a request in flight is different. A different host's ownership of the path can prevent the successor's open but is not a predicate for the predecessor's drain. |

**Historical distinction:** The October 18 migration checkpoint `2026-10-18-zero-downtime-engine-required-question-migration.md` describes `handoff_park_required_questions` as intended 5.1.30 behavior, with verification then incomplete. That is not evidence it shipped in either installed 5.1.79 build. The current `host/omo-check/patches/README.md:887–914` documents restart recovery; `host/omo-check/patches/omo-5.1.79-restart-contract.patch:51–56` concerns recording stop parks, not changing the activity predicate. This investigation does not date the loss of the earlier behavior or infer that it ever shipped.

## f52b5d97 at drain time

**SUSPECTED (incident log and transcript correlation).** All times below are UTC on December 3, 2026. Transcript: `~/.zigmini-gateway/omo-agent/sessions/zgw-work-b7dab5145f60e161f13e7099bfe6bd9613e0d25426d43eea4b237758af944b99.jsonl`. The work ID matches structured `zgw.work_report` metadata (e.g. line 1769); the SHA-256 of the absolute session path matches the native lifecycle path hash at `~/.zigmini/logs/gateway.log:96931`.

| Time | Sanitized on-disk evidence |
| --- | --- |
| 03:28:36.277–03:28:36.404 | Transcript 1670 shows `waiting_background`, no active run, and two terminal-notification delivery custody items. Lines 1674–1680 show the run start and the delivery items clearing; line 1680 has zero children and no background items. |
| 03:28:45.856–03:28:56.198 | Transcript 1684–1693 records two `eval` calls and both matching results before the question. The nearby compaction-token-budget entry (1681) is not evidence of an active compaction. |
| 03:29:14.230–03:29:14.235 | Transcript 1695–1698 records the second `ask_user_question` (`waitForAnswer: true`), its question marker and a `waiting_human` lifecycle entry with `runActive: true`, `runPaused: false`, zero children, no background items, no holds and exactly one human item (this question). |
| 03:29:21.889 / 03:29:30.768 | `~/.zigmini/logs/updater.log:312–315` records the initial 04:29:21.873 deadline and slot promotion. The transcript has no further entry after 1698 until 1699. No additional model tool, question, child obligation, queue transition or compaction is recorded in that interval. This is not a full live snapshot: a transient RPC or unpublished work cannot be ruled out. |
| 03:40:44.792 / 03:40:44.819 | Transcript 1699–1701 records interruption of the same call, then its tool result. This is consistent with the forced-stop path, not the normal safe-point drain. The earlier required question ended at 03:24:48 (1645–1647), before promotion, and is outside this investigation. |
| 03:40:46.563–03:40:50.724 | Gateway 96931 emits `session_parked` for this exact path hash, **after** interruption, not during the wait. Transcript 1709–1712 records reopen and reissue at 03:40:47.204; line 1726 records settlement at 03:40:48.400. `~/.zigmini/logs/bridge.log:39528` records exit 143 after drain. `updater.log:329` marks handoff completion at 03:41:31.354, after the session had already reopened. |

## What “deadlock” does and does not mean here

- **CONFIRMED (code):** One unanswered in-turn question can keep the registry nonempty indefinitely as far as the drain predicate is concerned. An answer, question expiry/abort or external shutdown can break the wait. The updater independently enforces its effective deadline (`src/update/handoff.ts:166–182`; `src/runtime/overlap-policy.ts:9–10,36–47,60–77`). The incident ended before the logged initial deadline; no updater deadline-triggered terminate was established. The externally sent terminate is incident evidence supplied by the parent, consistent with the interruption and exit code.
- **CONFIRMED (code):** `host_draining` rejects `open_session`, not all traffic (`modes/rpc/session-router-routing.js:66–91`). The engine intentionally does not serialize awaited commands ahead of UI replies (`modes/rpc/multi-session-host.js:403–411`). A live reply can still go to the existing session owner if the link is ready and the matching request is known (`src/omo/generations.ts:223–251,263–266`; `host/omo-bridge/bridge.ts:643–657`). A new `open_session` for a known path goes to the remembered owner rather than the active slot (`src/omo/generations.ts:279–316`); `host_draining` is not the path-held retry in that loop. A release wakes another reconciliation attempt for pending work decisions (`src/main.ts:381–399`). Repeated `open_session` failures (gateway log 96779–96829) are not proof that an `extension_ui_response` was sent and rejected.
- **SUSPECTED (incident):** The restart and predecessor ownership likely left gateway recovery unable to regain the old live binding while the question held the old run. That can form a practical circular wait if the gateway must reopen to route the answer and no existing client can deliver it. The available evidence does not establish the decision submission, the readiness of a particular old link, or a native answer rejection before terminate. The claim of an unconditional answer-delivery deadlock lasting to the deadline is not supported. The missing engine safe point explains retention independently of any separate answer-routing problem.

## Isolated verification

Inspected `test/contract/generation-handoff.contract.test.ts:69–109` (settled session migrates; a running turn stays), `work-question-handoff.contract.test.ts:44,107–130` (optional questions), `reopened-question.contract.test.ts:74–115` (asks only after reopen), `reopened-rotation.contract.test.ts:92–128,158–176` (rotation and retained reopen), and `required-question-restart.contract.test.ts:103,151` (forced restart, not native drain). None exercises a live required question across SIGUSR1, park, reopen and answer. No bridge/OMO integration test was launched: those contracts would verify adjacent behavior, not this case, and a new process-level variant would require two isolated engines and a new handoff scenario. The selector probe below isolates the blocking decision without launching a host or touching runtime state.

`df -k ~` immediately before the probe: 87,557,620 KiB available (about 83.5 GiB, above 28 GiB). Ran synchronously from the worktree, once per installed revision, with exactly the clean environment variables shown below (supplied via the subprocess environment), an isolated temporary `HOME` and `TMPDIR`, and no gateway-home overrides. This was a lightweight, read-only Node invocation; no heavy command or persistent test file was used.

```sh
env -i HOME="$isolated_home" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$isolated_tmp" LANG=en_US.UTF-8 \
  perl -e 'alarm shift; exec @ARGV' 1500 node --input-type=module \
  -e "$probe" "$engine_dist/modes/rpc/session-drain.js"
```

The probe imported `selectDrainVerdicts` from the named build. For each row it supplied one open registry entry with the specified flag (otherwise all activity flags false), then asserted whether the actual `park` result included it. The question fixture used the `isStreaming: true` snapshot produced by an active required-tool wait; it did not mock an actual question UI or execute a provider turn.

```text
5.1.79-zgw.8 exit 0; 5.1.79-zgw.9 exit 0
settled: park
attached-settled: park
live-question-turn: retain
live-question-turn-plus-wake: retain
wake-only: park
compaction: retain
admitted-input: retain
bash: retain
sidecar-worker: retain
rpc-in-flight: retain
```

Both commands exited; no gateway, bridge or OMO process was started. The owned temp root was resolved and checked against its temp parent before removal, and absence was verified. No production DB or API was accessed, and no installed engine files or tracked sources/tests were changed.

## Fix direction

**Recommend an engine patch first.** Restore a positively identified question-only native drain safe point. Use the engine's live tool/UI registry and activity ownership to verify that the required question is the sole blocker inside the run; do not infer safety from `waiting_human` or simply mask `isStreaming`. Recheck the predicate while claiming teardown so an incoming answer or newly admitted input cannot race an interruption. Persist the original required-call interruption before cancellation/abort and before releasing the path; reuse the existing resume/settlement rules. Preserve the other busy gates. Ship with a real two-generation regression: live required question alone parks and reopens with the same call identity, then settles exactly once; a concurrent controlled tool or pending admitted input prevents early park. Also test an answer racing the park. The integration cost is higher than a gateway retry but this fixes the session's missing migration safe point.

**Gateway complement:** Preserve or safely restore the ability to deliver a reply to a verified old live binding while it drains, then reconcile on that session's release if the binding is gone. This can help with predecessors lacking the engine fix, but needs link identity, stale-card fencing and idempotent submission across park/reissue; it will not let an unanswered turn migrate. Routing every reopen to the successor only trades `host_draining` for a path-held wait. Shortening the overlap or terminating the whole old slot risks aborting unrelated active work and should not be the fix. Add non-content drain blocker counters and outcome reasons to distinguish a question-held run, pending RPC, path ownership and other activity in future incidents.
