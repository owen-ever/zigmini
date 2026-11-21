# Diagnosis: compaction-deadlock and provider-accounts contract failures under engine pin 5.1.79

Trees: WT = ~/Developer/zigmini-gateway-wt/engine-5179-383c012a (pin 5.1.79), BASE = ~/Developer/zigmini-gateway-wt/engine-5179-383c012a-base (origin/dev, pin 5.1.51).
Scratch = $TMPDIR/zgw-engine-383c012a/scratch/diag-compaction-accounts (APFS clone of WT).
Run logs: $TMPDIR/zgw-engine-383c012a/scratch/diag-compaction-accounts-logs/*.log.
Every run used the single-file command from the brief (clean env, heavy slot, `bun test/fixtures/contract-engine.ts && bun test test/contract/<file>`).
Engine paths below are relative to `<engine>/node_modules/@code-yeongyu/senpi/dist/`, where `<engine>` is `$TMPDIR/zgw-engine-383c012a/omo/5.1.79-zgw` or `.../omo/5.1.51-zgw.8`.

Summary

| Test | 5.1.79 (WT) | 5.1.51 (BASE) | Class | Fix |
|---|---|---|---|---|
| compaction-deadlock: "bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message" | FAIL (1 fail, 2 pass) | PASS (3 pass) | (b) upstream contract change the gateway must adapt to | src/hub.ts matches both exact engine wordings; test expectations updated |
| provider-accounts: "slash pin updates shared selection without changing credentials or session configuration" | FAIL (1 fail, 4 pass) | PASS (5 pass) | (d) intended upstream behavior; test expectation must follow | test excludes the per-delivery `observedAt` stamp, like `since` |

Neither failure is a port defect in a 5.1.79 patch: both behaviors are in the stock 5.1.79 engine too (CONFIRMED, see below). No engine change is proposed.

---

## 1. compaction-deadlock.contract.test.ts

### Run outcomes (CONFIRMED)
- WT, 5.1.79: exit 1. `(fail) bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message`; the other two tests pass. The assertion at test line 110 failed:
  - Expected: `"Context remains above the compaction threshold because compaction did not complete"`
  - Received: `"Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session."`
- BASE, 5.1.51: exit 0, `3 pass 0 fail`.

### Code flow and divergence (CONFIRMED by code read and runs)
1. The engine refuses a prompt while required compaction is unfinished by throwing `RequiredCompactionError`.
   - 5.1.51: `core/agent-session.js:293` `REQUIRED_COMPACTION_ERROR_MESSAGE = "Context remains above the compaction threshold because compaction did not complete"`.
   - 5.1.79: the error moved to its own module, `core/required-compaction-error.js:5`: `REQUIRED_COMPACTION_ERROR_MESSAGE = "Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session."`. It also gained `this.code = "compaction_failed"` at line 10.
   - The stock 5.1.79 engine (`omo/5.1.79`, unpatched `dist/bundle/chunks/session-worker.js`) contains the same new text, so the 5.1.79 patches did not introduce it. Upstream changelog row A27 (senpi 2026.11.2-3, 2026.11.15-4, 2026.11.17) describes it: "typed RequiredCompactionError". The added sentence is a retry hint that matches A27's "a new human message retries compaction".
2. The RPC prompt handler sends only the message string. In 5.1.79 `modes/rpc/client-input-handler.js:161-198`, the error reply is `error: error.message`. `errorCode` is set only for ClientMessageIdConflict, AgentBusyError, ModelNotReadyError, SessionMovedAwayError, TurnConflictError, ChainRefusedError and unknown commands. RequiredCompactionError's new `code` is never sent over RPC, so the message text is still the only signal the gateway gets.
3. The gateway turns `response.error` into `OmoCommandError.code` (`src/omo/client.ts:254`).
4. The gateway's bug-224 handling compares that code to one exact string. In WT, `src/hub.ts:212` defines `REQUIRED_COMPACTION_REFUSAL` with the 5.1.51 text, and `src/hub.ts:2843-2845` reads `refused = ... error.command === "prompt" && error.code === REQUIRED_COMPACTION_REFUSAL && ...`. When `refused` is true, the hub emits `main.input.handled {reason: "prompt_rejected"}` and a `compaction-required` error. When it is false, the input stays open and the user sees a generic continuity error.

Proof that gateway behavior was lost, not just test text (CONFIRMED): in the scratch copy I changed only the contract test's expected text to the 5.1.79 wording and left hub.ts as it was. The test then failed at line 114: `main.input.handled` events were `[]` instead of `[{ input_seq: 3, reason: "prompt_rejected" }]` (log `scratch-testonly-compaction-deadlock.log`). So under 5.1.79 the production hub no longer closes a refused input. That is the bug-224 regression: the refused input holds the turn.

Class: (b). Upstream intentionally changed the refusal wording (A27), and the gateway's exact match has to follow it. It is not a port defect because the stock engine has the same text, and it is not a harness binding.

### Fix (proposed diff, gateway code plus tests)
- `src/hub.ts`: replace the single constant with `REQUIRED_COMPACTION_REFUSALS: ReadonlySet<string>`, which holds both exact engine wordings (the 5.1.79 text and the 5.1.51 rollback text). The check becomes `REQUIRED_COMPACTION_REFUSALS.has(error.code)`. The match stays exact rather than a prefix or substring, so the guard's look-alike case (`${REFUSAL}.` must keep the input open) still holds for both wordings. The 5.1.51 wording is kept because the 5.1.51 patches and manifest stay for rollback; without it, a pin rollback would silently lose bug-224 handling again. The mutation anchor `// Bug 224: the engine refused this prompt before accepting it` (5 lines) still covers the same statements, and the line count is unchanged.
- `test/contract/compaction-deadlock.contract.test.ts:15`: `REFUSAL` is now the 5.1.79 exact text, the engine this contract runs against.
- `test/unit/compaction-deadlock.guards.ts`: `REFUSAL` is now the 5.1.79 text. Added `ROLLBACK_REFUSAL` for the 5.1.51 text, one guard "the rollback engine's refusal wording also closes only its input", and one look-alike `${ROLLBACK_REFUSAL}.` that must stay open.

Why this fixes the cause and not the symptom: the cause is the hub's exact-match recognition of the engine refusal, which no longer matches the pinned engine's wording, and the fix changes that recognition. Changing only the test text would have hidden a real regression, as the test-only run above shows.

Alternative considered, not chosen: match on a structured `errorCode: "compaction_failed"`. The 5.1.79 RPC layer does not send one (point 2), so that would need a new engine patch to `client-input-handler.js`. Exact text matching is the existing gateway contract.

### Scratch before/after (CONFIRMED)
- Unfixed scratch: `(fail) bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message [5409.93ms]`, `2 pass 1 fail`, exit 1.
- Test text only, hub unchanged: fails at line 114 (`main.input.handled` is `[]`), exit 1.
- Fixed scratch:
  ```
  (pass) bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message [6855.11ms]
  (pass) bug 224: two real blocking failures rotate without close confirmation and detach late old-session output [6558.61ms]
  (pass) 357 contract change: a terminal provider summary failure applies the protected fallback and does not rotate [6591.76ms]
   3 pass
   0 fail
  ```
- Fixed scratch unit tests (`bun test test/unit/compaction-deadlock.test.ts test/unit/compaction-failure-log test/unit/manual-compact`): `50 pass 0 fail`, including `(pass) bug 224: the rollback engine's refusal wording also closes only its input` and `(pass) bug 224: unknown delivery and look-alike errors keep the input open`.
- `bunx tsc --noEmit -p .` in the scratch copy: exit 0. No remaining references to `REQUIRED_COMPACTION_REFUSAL` in the repository (rg).

---

## 2. provider-accounts.contract.test.ts

### Run outcomes (CONFIRMED)
- WT, 5.1.79: exit 1. `(fail) slash pin updates shared selection without changing credentials or session configuration`; the other 4 tests pass. The assertion at test line 99 (`afterLifecycleState` toEqual `beforeLifecycleState`) failed. The only difference was `"observedAt": "2026-11-20T20:02:11.433Z"` versus `"...:11.442Z"`; every other lifecycle field was equal.
- BASE, 5.1.51: exit 0, `5 pass 0 fail`.

### Code flow and divergence (CONFIRMED by code read and runs)
1. The test reads `get_state` before and after `/gpt-account pin login-2`. It removes `since` and `humanInputRevision` (expected to move) and requires the rest of `lifecycle` to be unchanged, to show the slash pin changes no session state (test lines 93-99).
2. 5.1.79 adds a delivery-time stamp to every lifecycle snapshot it sends:
   - `modes/rpc/lifecycle-delivery.js:2-3`: `observeLifecycle(lifecycle) { return { ...lifecycle, observedAt: new Date(Date.now()).toISOString() }; }`.
   - `lifecycle-delivery.js:6` `observeLifecycleDelivery` applies it to `session_lifecycle` events, `get_state` responses, and `open_session`/`claim_session` states (the bundled code checks `record.command === "get_state"`). It is called from `modes/rpc/session-event-writer.js:40` and `legacy-replay-store.js:101`.
   - The stock 5.1.79 bundle contains the same `function observeLifecycle(`, so this is not from a gateway patch.
   - 5.1.51 has no `modes/rpc/lifecycle-delivery.js` and no lifecycle `observedAt` (the only `observedAt` hits in its bundle are an unrelated compact-boundary diagnostic and linkedom's `observedAttributes`).
3. Upstream meant this: changelog row C01 (senpi 2026.10.27-2, +2026.10.30-2) reads "Lifecycle exposes tool/model activity, observedAt, runId", classified as additive. 5.1.51 ships senpi 2026.10.27-1, one release earlier. `observedAt` is the time the engine sent that snapshot, so two `get_state` calls always differ, whatever the pin does.

Class: (d). The new behavior is intended and documented. The gateway's own requirement is still met: credentials (auth.json), settings.json, the legacy auth file, `get_entries`, the session configuration, and every lifecycle state field are still asserted unchanged, and only the observation timestamp is excluded. The gateway src does not read lifecycle `observedAt` (rg over src/ finds none).

### Fix (proposed diff, test only)
`test/contract/provider-accounts.contract.test.ts`: the State type gains `observedAt: string`. The before and after destructuring also removes `observedAt` (with a comment naming senpi 2026.10.27-2 and lifecycle-delivery.js). The test asserts both values are strings, the same way it treats `since`. I added no ordering check on the two timestamps, because wall-clock order is not a guarantee the test should depend on.

Why this is the cause and not the symptom: the comparison treated a per-delivery metadata field as session state. Removing it from the state comparison restores the test's intent ("the pin changes no session state") without loosening any state field.

### Scratch before/after (CONFIRMED)
- Unfixed scratch: `(fail) slash pin updates shared selection without changing credentials or session configuration [2445.95ms]`, `4 pass 1 fail`, exit 1.
- Fixed scratch:
  ```
  (pass) native RPC and slash listing see shared accounts on a cache hit [2503.94ms]
  (pass) slash pin updates shared selection without changing credentials or session configuration [2508.32ms]
  (pass) nonexistent account rejection preserves the shared credential file [2724.95ms]
  (pass) account commands refresh external shared-auth changes in retained sessions [2857.59ms]
  (pass) gateway Hub dispatches account switching to native without invoking the model [2779.27ms]
   5 pass
   0 fail
  ```
- The upstream account-selection rows named in the brief (A21, A31, A43, D23) are not involved: the credential file, pinned account and account listing assertions (test lines 84-92) passed on 5.1.79 before the fix (CONFIRMED, the failure is at line 99 and earlier assertions in the same test ran).

---

## Proposed diff
`$TMPDIR/zgw-engine-383c012a/lab/p2/diag-compaction-accounts.diff`. It changes 4 files: src/hub.ts, test/contract/compaction-deadlock.contract.test.ts, test/unit/compaction-deadlock.guards.ts, and test/contract/provider-accounts.contract.test.ts. It was made with `diff -u` against untouched copies of the WT files, and `git apply --check` succeeds against WT (read-only check).

## Not done / notes for whoever applies it
- `bun run test:mutation` was not run. The guard file is a mutation-watch module (test/mutation/compaction-deadlock.test.ts), so run it with a fresh seed before the dev merge, as the project rule requires. The hub change keeps the mutation anchor region the same size.
- CHANGELOG.md `## Unreleased` needs one line in the commit that applies this, for example: "Bug 224 refusal handling recognizes the OMO 5.1.79 required-compaction wording (and still the 5.1.51 wording); a refused prompt closes its input again." I left it out of the diff to avoid conflicts with the other nodes' changes to the same file.
- No operator decision was needed.
