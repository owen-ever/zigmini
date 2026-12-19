# Bug 641: cause of the lost model and thinking level after an account block and a sign-in (work e7b395a3)

Date: 2026-12-19 KST. Engine: production `5.1.79-zgw.18` (omo-ai 5.1.79, senpi 2026.11.18-3). Session files and engine
logs were only read. Times are UTC as in the logs (KST = UTC + 9).

## What happened (from the logs)

| Time (UTC) | Record | Source |
|---|---|---|
| 06:46:48 | Claude account `default` blocked with `auth_error` until 07:01:48 | `~/.omo/agent/logs/session.log` `account_blocked` |
| 06:49:00 | the other Claude account hit its weekly limit; every Claude account blocked | `session.log` `provider_error` |
| 06:49:03 | main fails on Opus 5.5 with "All Claude accounts ... are currently blocked"; circuit for Opus 5.5 opened for 1,800,000 ms | `~/.omo/agent/logs/fallback.log` `circuit_opened`, `cooldown_noted` |
| 06:49:03 | `fallback_applied` Opus 5.5 -> Fable 5.2, `reason: "transient"`; chain entry tried is `claude-fable-5-2:medium` | `fallback.log` `fallback_applied`, `candidate_skipped` |
| 06:49:03 | main session file: `model_change` to Fable 5.2 with `reason: "fallback"`, no `thinking_level_change` line | main session file line 7894 |
| 06:50:10-06:55:58 | the operator signs in again from the Mac web (`accounts_change ... "action":"login","outcome":"done"`) | `~/.zigmini/logs/gateway.log` line 128302 |
| 06:51:08 | the operator writes "로그인 다시 해놨어 일해." to main; main answers, still on Fable 5.2 | main session file |
| 06:52:02 | the operator sets `high` by hand (`thinking_level_change`, Fable 5.2) | main session file line 7945 |
| 06:54:39 | the operator sets Opus 5.5 by hand (`fallback_cleared_manual`) | `fallback.log`, main session file line 7985 |

No `fallback_reverted` line exists between 06:49 and 06:54.

## (a) Why the thinking level dropped to medium

Confirmed (code flow and the reproduction below):

1. The shipped chain of Opus 5.5 names Fable 5.2 at an explicit level:
   `senpi/dist/core/retry-fallback/settings.js:25` `"claude-opus-5-5": ["claude-fable-5-2:medium", "kimi-k3.1-pro:max"]`.
2. The fallback walk takes the entry's level before the session's:
   `retry-fallback/controller.js:453-458` `selectThinking`: `selector.thinkingLevel ?? inherited`.
3. The switch passes that level as the ephemeral level (`agent-session.js:1016-1028`, `ephemeralThinkingLevel: thinking`).
4. `_getThinkingForModelSwitch` uses only that level for an ephemeral switch, also in the gateway's session-scoped engine:
   `[[explicitLevel, "fallback"]]` (the bug 369 thinking-scope patch covered only normal switches). `_applyEphemeralThinkingLevel`
   sets the live level and writes no `thinking_level_change` line, so the session file still says `high` while the live
   level is `medium`.

The gateway is not the cause: its work list shows the live level from the engine's `get_state` (`src/hub.ts:1651-1664`).

## (b) Why the session did not return to Opus 5.5 after the sign-in

Confirmed (code flow and the reproduction below):

1. The fallback had `reason: "transient"`, so `pinAfterSwitch` set no pin (`retry-fallback/pin.js:7-15`).
2. A sign-in stamps a fresh `loginId` on the provider credential, also for a re-login of an existing account
   (`pi-ai/dist/models.js:385` `stampLogin(appendLoginSlot(...))`). The controller records that id when the fallback
   starts (`controller.js:375-377`) and reads it again at each turn boundary.
3. But the check that reacts to a new sign-in id returns at once unless a billing pin holds:
   `retry-fallback/credential-recovery.js:14` `if (!state.pinnedByBilling || ...) return;`.
4. So the original's open circuit (opened up to the 30-minute ceiling, `circuit.js` `DEFAULT_CIRCUIT_MAX_COOLDOWN_MS`)
   and its cooldown stayed. `maybeRestorePrimary` refuses the revert while `originalRecovered` is false
   (`controller.js:117-170`). The session stays on the fallback model until the circuit's open time ends and a later
   turn boundary comes.

Estimated (not reproduced): the in-process `accounts_changed` event with the `login` remedy is emitted in the session
that ran the login (`modes/rpc/connection-handler.js:999`, `model-runtime.js:1049`). Sessions run in worker threads, so
main's controller most likely never gets it. The fix does not depend on this event: it reads the stored sign-in id.

Estimated (not reproduced): after the breaker drops the circuit (open time plus 30 minutes) the per-session cooldown,
noted with the stated 48-hour retry hint, can keep the revert blocked longer. The fix clears that cooldown on a sign-in.

## Fix (engine patch `omo-5.1.79-fallback-restore.patch`)

- `agent-session.js` `_getThinkingForModelSwitch`: in a session-scoped engine (the gateway's), a fallback switch and its
  revert use the session's own level first, clamped to what the target model supports. The chain entry's level applies
  only when the session has no level of its own. Terminal OMO (no scope) keeps the stock rule.
- `credential-recovery.js` `releaseOnCredentialChange`: a new sign-in id releases the original's cooldown, unusable mark,
  circuit and billing pin for any fallback episode, not only a billing-pinned one. A refusal pin still holds.

Unsupported level: the engine's own clamp (`_clampThinkingLevel`) picks the nearest supported level, higher first. The
selection keeps the requested level, so the revert restores it on the original model.

## Reproduction (fake models and a fake sign-in id; no real account)

Guards: `test/unit/engine-5179-fallback-restore.guards.ts`. They run the engine's own `RetryFallbackController`,
`SelectorCooldowns` and circuit breaker with the incident's error text.

- Before the fix (the patch hunks reverted on the same engine): 3 of 6 behavior guards fail: no revert after the sign-in,
  and `fake/fable:medium` instead of `fake/fable:high` (also for the clamp case). Output: `unit-before.txt`.
- After the fix: 7 of 7 pass (6 behavior guards and the manifest binding). Output: `unit-after.txt` (local build before the
  bug 627 merge). On revision 21 (after merging the bug 627 branch): 20 of 20 pass together with the version pin guards and the
  bug 627 guards. Output: `unit-after-rev21.txt`.
- Real engine, end to end: the bug 432 contract `test/contract/thinking-scope.contract.test.ts` runs a gateway on the built
  revision 21 engine with a fake model that is out of its usage limit, so the engine moves main to the fallback rung
  `fake/fake-2:medium`. The first `test:all` on 2350f2d6 failed only there, because the test still expected the old rung level
  (`medium`, source `fallback`) and the engine now returned `high`, source `session` (`test-all-2350f2d6.summary.txt`). The test
  now expects the session level on the rung; alone it passes 3/3 (`contract-thinking-scope-alone.txt`,
  `THINKING_FALLBACK {"rung":"high","rotated":"high","work":"high"}`).
- Isolated engine check (`check-omo`, revision 21): `engine-check-rev21.summary.json`.
