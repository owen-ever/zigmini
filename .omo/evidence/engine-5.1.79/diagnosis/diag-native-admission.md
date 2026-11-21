# Diagnosis: native admission / API / TPS boundary / work routing failures under the 5.1.79 pin

Worktree under test: `~/Developer/zigmini-gateway-wt/engine-5179-383c012a` (WT). Baseline: `~/Developer/zigmini-gateway-wt/engine-5179-383c012a-base` (BASE, pin 5.1.51).
Scratch proof copy: `$TMPDIR/zgw-engine-383c012a/scratch/diag-native-admission` (SC, APFS clone of WT). A second clone with the
original files only: `.../scratch/diag-native-admission-nofix` (NF). Run logs: `.../scratch/diag-native-admission-runs/`.
Contract engine used by every run: `$TMPDIR/zgw-contract-engine/5.1.79-6e34c7be860efb93/omo/5.1.79-zgw` (WT/SC/NF), the 5.1.51 cache for BASE.
All runs used the single-file command from the brief (heavy slot, `env -i`). "CONFIRMED" = shown by a run or a traced code path. "GUESS" = not proven.

## Summary

| Test file | 5.1.79 (WT) | 5.1.51 (BASE) | Class | Status |
|---|---|---|---|---|
| agent-collaboration-admission | FAIL 0/2 | PASS 2/2 | (b) upstream contract change (agent_settled order) | **Operator / design decision needed** (see section 1) |
| agent-collaboration-api | FAIL 0/1 | PASS 1/1 | (b) same cause | **Operator / design decision needed** (see section 1) |
| work-question-release-native | PASS 1/1 | PASS 1/1 | none - not failing | no change |
| turn-stats-live-boundary | FAIL 1/2 | PASS 2/2 | (d) upstream retired the token login; test fixture must use a Claude CLI slot | fixed in SC, in the diff |
| work-routing | FAIL 12/13 | PASS 13/13 | (b) upstream settle/close timing; gateway must accept `session_closing` | fixed in SC, in the diff |

Proposed diff (`diag-native-admission.diff`): `src/work.ts`, `test/contract/turn-stats-live-boundary.contract.test.ts`. It applies cleanly to the
current WT (`git apply --check` passed). No engine patch change is proposed.

Clue check: the `MANAGED_NATIVE_JSON {"sdk":"5.1.51-zgw.4"...}` line comes from `test/contract/agent-collaboration-managed-call.test.ts`
(fixture `test/fixtures/managed-call-native.ts`). CONFIRMED by grep that no listed test imports that fixture, and that file is not among the
failures in `runs/contract-1.log`. It is a separate (c) binding to an installed 5.1.51 build, but it does not cause any failure in this report.

---

## 1. agent-collaboration-admission and agent-collaboration-api - ESCALATED (needs a decision)

### Outcomes
- WT: admission `(fail) registered native admission preserves owner barrier FIFO and consumed before ACK`, `(fail) R1 owner replacement before peer claim ...`
  with `SyntaxError: JSON Parse error: Unexpected identifier "binding_missing"` (fixture line 158). api: `(fail) registered main tool reaches
  authenticated HTTP and durable queued request`, `expect(received).toBeNull()` at `agent-collaboration-api-native.ts:149`, received the main
  binding identity (`consumed: true`). Same in NF (scratch without fix). CONFIRMED.
- BASE: admission `2 pass 0 fail`, api `1 pass 0 fail`. CONFIRMED.

### Root cause (class b) - CONFIRMED
The gateway retires a per-input collaboration capability in the bridge extension's `agent_settled` handler, and the gateway (hub) binds the next
input as soon as it receives the RPC `agent_settled` event. Both rely on the 5.1.51 order "extension handlers first, then the RPC event".
senpi 2026.10.31-1 (#4420, omo#11419) reversed that order on purpose.

Engine code:
- 5.1.51 `node_modules/@code-yeongyu/senpi/dist/core/agent-session.js:2259-2260`:
  `await this._extensionRunner.emit({ type: "agent_settled" }); this._emit({ type: "agent_settled" });` - handlers finish before clients hear it.
- 5.1.79 same file `:2425` sets `_isAgentRunActive = false`, `:2443` `this._emit({ type: "agent_settled" })` (clients first), `:2444-2447`
  `this._extensionRunner.emit(...)` afterwards, raced against a yield. `:4057-4067` (`_yieldSettledHandlers`) and `:4703-4706`: a person's
  prompt arriving while settled handlers run releases them and the rest of the walk runs detached. `agent_idle` is emitted later (`:2546`).
- senpi `CHANGELOG.md:1006` (2026.10.31-1): "the settle reaches clients at once, a person's next prompt no longer waits for that handler" (#4420).
  The changelog review lists it as A13 (Check 23).

Gateway code:
- `src/hub.ts:3217-3245`: on RPC `agent_settled` -> `settleMainTurn(...).finally(() => dispatchCollaboration(conv))` which binds the next input
  (`zgw.agent_collaboration_bind`) and prompts.
- `host/omo-bridge/agent-control.ts:470` `pi.on("agent_settled", () => collaboration?.settle())`; `host/omo-bridge/task-control.ts:174`
  revokes on `agent_settled`; `host/omo-bridge/agent-collaboration.ts:239-243` `revoke()/settle()` clear `bound` unconditionally;
  `:266-267` `capture()` then fails with `binding_missing`.

Trace proof (temporary logging in a scratch clone, removed afterwards; log `diag-trace.log`): in the admission test the peer binding
`d89a...` is made at t=2792 ms and the late `agent_settled` handler of the previous run revokes it at t=2795 ms (`consumed: false`); the peer's tool
call then gets `binding_missing`, which the fixture parses as JSON. In the api test the main binding `1361...` is retired by the
`task-control` settle handler at t=76567, after the test had already read the identity on the RPC `agent_settled` edge (the received identity has
inputId `1361...`). So the 5.1.79 failures are the real production race, not only a test artifact. Not a port defect (a): the 12 patches do not
touch this ordering (grep in `omo-5.1.79-*.patch` finds no `agent_settled` emit change).

### Fix attempted and disproven
Attempt (kept as `scratch/diag-native-admission-runs/attempt.diff`, NOT in the proposed diff): the extension tracks `agent_start`, and a
binding made while the session is idle with an un-settled run skips one late `agent_settled` handler; the API fixture waits for `agent_idle`.
Result: admission `2 pass 0 fail` (`fixed-agent-collaboration-admission.log`), but api still fails at the abort step (`fixed2-agent-collaboration-api.log`,
line 187 `toBeNull`). A second trace (`diag-trace2.log`) shows why no extension-local fix can be correct: the engine delivered `agent_settled`
of run A, `agent_start` of run B and `agent_settled` of run B to the extension all after the gateway's next bind (A's handler ran ~700 ms late, B's
`agent_start` arrived after B had already ended). Extension events are delivered in order but arbitrarily late, so the extension cannot tell how
many settles are still pending at bind time, and `agent_idle` does not guarantee the handler ran either (handlers are released on person input or
after the abort grace).

### Decision needed (operator or deep-high design)
Which side owns "retire the capability when its run settles" under the 5.1.79 contract. Options I see:
1. **Gateway-ordered retirement**: the gateway sends the count of RPC `agent_settled` events it has seen for that session with each bind
   (`settledSeq`); the extension's settle handler retires a binding only if its own settle ordinal is greater than the bind's `settledSeq`. Relies on
   1:1 pairing of RPC and extension `agent_settled` (CONFIRMED: both come from the one `_emitAgentSettled`, the only place that clears
   `_isAgentRunActive`, `agent-session.js:2425`) and on in-order handler delivery (GUESS, observed in the trace but not proven). Crosses the
   gateway/extension process boundary and must survive reconnect and session reopen.
2. **Engine patch** (would join `omo-5.1.79-rpc-port.patch`): emit the RPC `agent_settled` after the extension handlers again (5.1.51 order).
   Simple and restores every 5.1.51 assumption, but deliberately reverts upstream #4420 (a slow handler again holds the client's settle edge).
3. **Explicit retire from the gateway**: on RPC `agent_settled` the gateway calls an extension request that retires exactly that input's binding,
   and the extension's own `agent_settled` handler stops revoking newer bindings. Risk: an engine-started continuation without new input could
   use a stale binding if the gateway's call is lost.
The tests should keep their current assertions (identity null after the run settles, peer tools succeed); they must not be weakened.

---

## 2. work-question-release-native - not failing

- WT single file: `(pass) a steer queued behind a required question runs once the gateway releases the question's native wait [932.19ms]`, `1 pass 0 fail`.
- BASE: `1 pass 0 fail`. CONFIRMED.
- In `runs/contract-1.log` this file also passed (lines 1791-1793). The "20 tests failed" summary that bun prints right after it (from line 1799) belongs to the
  whole batch of `scripts/test-split.ts`, not to this file. No cause class, no change.

---

## 3. turn-stats-live-boundary - fixed (class d)

### Outcomes
- WT and NF: `(fail) the final native loader keeps the probe stream and reaches its in-memory auth and offline SDK boundary`,
  `inbox_rpc_event_timeout:offline probe query`. BASE `2 pass 0 fail`. CONFIRMED.

### Root cause - CONFIRMED
A diagnostic dump of the RPC events (temporary, scratch only) shows the turn ended with
`stopReason: "error", errorMessage: "authentication_failed: Claude sign-in changed. Sign in again with Claude to keep using: public-fixture. Run /login anthropic-subscription."`
before any SDK query. The test writes the account as a token slot (`source: "login", access, refresh`). In 5.1.79:
- senpi `CHANGELOG.md:1002` (2026.10.31-1, #4503, issue #4436): accounts from the old senpi sign-in are signed out at startup and must sign in
  again with Claude.
- `dist/core/extensions/builtin/anthropic-subscription/accounts.js` `isListedStoredSlot`: only `store: "claude-cli"` slots are listed;
  `sign-in-again.js:55-60` `ClaudeSignInRequiredError`; `auth-lane.js:227-230` throws it when no servable slot is left. The load-time sign-out turns
  the fixture's token slot into a sign-in-required slot, so the turn stops before `getSdkBoundary().query` (`stream.js:199`).
This is intended upstream behavior. The gateway requirement of the test (the TPS probe stream owns the turn, in-memory auth is read once, the
SDK query is capped and reached offline, no provider call) does not depend on the token shape, so the fixture follows the new shape.

### Fix (test only)
`test/contract/turn-stats-live-boundary.contract.test.ts`, native test: the stored account becomes a Claude CLI slot
`{ name: "public-fixture", source: "login", store: "claude-cli", dirId: "<32 hex>", signedInAt }`, and `CLAUDE_CONFIG_DIR` points into the
test's own temp folder, because `prepareClaudeCliSlot` -> `ensureAccountDir` links shared entries into `claudeCliSharedRoot(env)`
(`claude-cli-account-dir.js:81-83`, default `~/.claude`). All four expectations (stream owner, auth store read once and memory-only, query budget
event, terminal `TPS_OFFLINE_QUERY_REACHED`) are unchanged. The in-process first test is unchanged and still passes.

### Scratch runs
- Without fix (NF): `(fail) the final native loader ...` `1 pass 1 fail`.
- With only the proposed diff (SC, `final-turn-stats-live-boundary.log`):
  ```
  (pass) the TPS subscription probe caps the actual SDK boundary before any provider call [207.63ms]
  (pass) the final native loader keeps the probe stream and reaches its in-memory auth and offline SDK boundary [5630.84ms]
   2 pass
   0 fail
  ```

---

## 4. work-routing - fixed (class b)

### Outcomes
- WT and NF: `(fail) production task tools route ten durable starts through real authenticated HTTP and recover a lost report HTTP response`,
  `expect(errors).toEqual([])` received `[OmoCommandError: get_state: session_closing]` (test line 301). BASE `13 pass 0 fail`. CONFIRMED.

### Root cause
- CONFIRMED (code): `src/work.ts:995-999` - on a worker's RPC `agent_settled` the router runs `reconcile()` (`readEvidence`, `get_state` at
  `:885`) and sends any error to `fail()` -> `onError`. Later in the same test it calls `close_session` on that worker right after the cooperative cancel settles. 5.1.79 delivers the
  RPC `agent_settled` before the settled handlers run (section 1, `agent-session.js:2443`), so the router's `get_state` now lands while the session
  is closing and the engine answers the typed refusal `session_closing` (`dist/modes/rpc/rpc-error-types.js:8`, `session-registry.js:141`).
- GUESS (from changelog A13 "shutdown/idle exit/release wait for agent_idle", not traced in code): `close_session` now also waits for
  `agent_idle`, which widens the closing window.
- `session_closing` is already a known transient in the gateway: `src/housekeeping/reconcile/work.ts:49`
  `RETRYABLE_CODES = new Set(["host_memory_pressure", "session_closing"])`. The router's settled path did not apply it.

### Fix
`src/work.ts`: in the `agent_settled` reconcile `catch`, ignore an `OmoCommandError` with code `session_closing`; every other error still goes to
`fail()`. This removes the cause of the reported error (a read of a session the engine is tearing down is not a routing failure) rather than hiding
it: the session's entries stay in its file and the next reconciliation reads them from the stored cursor; the test shows that the cold
`route.reconcile(completed.id)` after the router restart still yields the correct `cancelled` state and command count. Other `get_state` callers
(`:674`, `:707`) are unchanged.

### Scratch runs
- Without fix (NF): `[OmoCommandError: get_state: session_closing]`, `12 pass 1 fail`.
- With only the proposed diff (SC, `final-work-routing.log`):
  ```
  (pass) reconnect readiness avoids fifty finished native sessions [5144.38ms]
  (pass) production task tools route ten durable starts through real authenticated HTTP and recover a lost report HTTP response [13142.80ms]
  (pass) native cold-main consumption retains publication provenance (mixed=false) [5406.78ms]
  (pass) native cold-main consumption retains publication provenance (mixed=true) [6191.54ms]
  (pass) a native main precomment reaches chat from the tool argument alone, before the unchanged final answer [5778.39ms]
  (pass) work routing pinned permission contract > correlates real outgoing intent and native receipts across simultaneous, stale, cancel, missing, and late responses [3417.71ms]
  (pass) work routing extension and session capabilities > separates role tools and preserves worker context plus custom entries across attach and cold reopen [228.88ms]
  (pass) work routing extension and session capabilities > worker question stays pending while main continues and only a complete owning response resolves it [316.83ms]
  (pass) work routing extension and session capabilities > executes select and question timeouts through the real runtime context with exact resolution events [187.28ms]
  (pass) work routing extension and session capabilities > correlates ordinary dialogs to real owning tool execution results and toolCallIds [2152.70ms]
  (pass) work routing extension and session capabilities > starts idle steer and idle triggerTurn, then runs busy custom follow-up after its current turn [1441.40ms]
  (pass) work routing extension and session capabilities > observes and clears busy input queues, then aborts without writing [470.47ms]
  (pass) work routing extension and session capabilities > retains and completes a prompt acknowledged at the disconnect boundary [498.23ms]
   13 pass
   0 fail
  ```

---

## Other checks
- Unit tests in SC (while the attempted collaboration change was also present): `agent-collaboration-extension`, `-f4`, `-admission`, `-api`,
  `agent-control`, `work`, `work-reconnect`: `259 pass 0 fail`. `src/work.ts` was the same as in the proposed diff.
- `bun run typecheck` in SC: only one error, in `test/unit/engine-compaction-original-gaps.guards.ts:264` (a file this diff does not touch;
  the error was already in the cloned tree).
- No `.patch` or engine tree was changed. No home paths or user names in the diff (checked).
