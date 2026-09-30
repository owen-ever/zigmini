# Gateway-only continuity hot-reload verification

Date: 2026-09-30
Worktree: `redacted/Developer/zigmini-gateway-wt/session-continuity-idle`
HEAD: `e71abd39a82d814ac1c1ce41bca11d762cf12afe`

## Verdict

**PASS with a bounded entrypoint limitation.**

Installed OMO 5.0.1 can reload the already-loaded gateway
`model-control.ts` module path through its public per-session `reload` RPC.
When that path becomes the final wrapper, continuity readiness is added without
restarting the native host or replacing the durable parent.

The proof used the real private Unix RPC transport. It preserved the original
requester connection across reload. It did not drive the gateway's HTTP/WS
primary surface, so a rollout must treat that hop as an unproved entrypoint
integration rather than claim end-to-end production cutover proof.

No production process, root repository source, installed package, vendor file,
global config, model/auth default, runtime pin, live parent, or compaction
setting was changed.

## Real-RPC proof

Command:

```text
bun .omo/evidence/session-continuity/idle-backport/hot-reload/native-hot-reload-proof.ts
```

Exit: `0`

Observed:

```json
{
  "verdict": "PASS",
  "nativePid": 34029,
  "requesterTransportPreserved": true,
  "durableSessionId": "01a0f43c-cb24-7172-8771-fa68b5225151",
  "canonicalSessionPath": "/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-hot-reload-continuity-Qu9RnV/gateway/omo-agent/sessions/hot-reload-parent.jsonl",
  "goalId": "bc43c246-cacd-44b3-a6a9-38d50fc8a54f",
  "thinkingLevel": "high",
  "autoCompactionEnabled": true,
  "historyPrefixEntries": 31,
  "readiness": {
    "version": 1,
    "status": "unknown",
    "reason": "unfinished_goal",
    "sessionId": "01a0f43c-cb24-7172-8771-fa68b5225151"
  },
  "idleReadiness": {
    "version": 1,
    "status": "ready",
    "reason": null
  },
  "rejectedContexts": [
    "work",
    "unknown-role",
    "malformed-role",
    "non-gateway"
  ],
  "toolCounts": {
    "todo": 2,
    "create_goal": 1,
    "update_goal": 1
  },
  "inputCounts": {
    "setup": 1,
    "continuation": 1
  }
}
```

The proof starts installed 5.0.1 with an isolated copy of the root repository's
legacy `model-control.ts` at one temporary module path. The legacy parent has
`zgw_conv` but no `zgw_role`, no readiness RPC, a real paused Goal, and one
in-progress todo. It then copies the final gateway wrapper plus
`continuity-control.ts` into that same temporary extension directory and calls
public `reload` without force.

Before reload, event latches wait for the setup response and native idle. A
second latch waits for `/goal pause` to return to native idle. `get_state`
confirms no streaming, compaction, bash, queued input, retry, or pending
question, and `check_reload_veto` returns `cancelled: false`.

After reload, the native process PID, durable UUID, canonical path, exact Goal
JSON, exact latest todo payload, model, high thinking level, automatic
compaction setting, and the complete 31-entry history prefix match. The same
RPC client remains connected. Readiness is now available and correctly holds
for `unfinished_goal`. After latched `/goal resume`, one fresh input completes
the same Goal and todo. Persisted setup and continuation inputs each occur once;
tool history contains exactly two todo calls, one Goal creation, and one Goal
completion.

## Public reload and veto behavior

Installed source inspection:

- `connection-handler.js:983` maps public `reload` to `session.reload()`.
- `connection-handler.js:987` exposes `check_reload_veto`.
- `agent-session.js:6554` calls `checkReloadVeto()` before teardown.
- A veto returns immediately: no `session_shutdown`, resource reload, or
  `session_start`.
- An accepted reload emits `session_shutdown(reason: "reload")`, reloads
  settings/models/resources, rebuilds the extension runtime, emits
  `session_start(reason: "reload")`, and retains the same `AgentSession`.

Focused installed-native contract:

```text
bun test \
  test/contract/continuity-ownership.contract.test.ts \
  test/contract/session-continuity.contract.test.ts \
  test/contract/senpi-rpc.contract.test.ts
```

Exit: `0`; `16 pass`, `0 fail`, `67 expect()` calls.

With a real resident child, active `senpi-task` wake ownership, a real Goal and
todo, `zgw.continuity_readiness` reports `native_wake_ownership`.
`check_reload_veto` returns cancellation with a running-owner reason, and a
direct public `reload` returns the identical cancellation. Parent Goal/todo and
stable child ownership fields remain unchanged. The proof never forces reload.

The veto is extension-defined, not a complete native quiescence oracle.
Therefore a rollout must use both positive state/event checks and
`check_reload_veto`; `cancelled: false` alone is insufficient. The read-only
native state exposes pending questions and queues but not a complete catalog of
every possible wake source. Unknown ownership must remain a hold.

## Source hashes

```text
7ca49e417284a4531f5cfa7092d1453118d39158be76d8d96e63fe3501def298  legacy root-repository model-control.ts
0df64910b0be14499c8e618fd81473e6a1a19fe1bdc592f9f0ecbc5fba9c557e  final worktree model-control.ts
e3337ac45197e1573650b1d3b11790e52ff87e7cbc451a13f6a5a4d49147c255  final worktree continuity-control.ts
484283eeae8be9b130ad95ff116cf4a6b9221fb7231bc3bad4dc7a3798e21080  final worktree bridge.ts
```

## Rollout requirements

1. Place the reviewed final `model-control.ts` and
   `continuity-control.ts` together at the gateway-owned canonical extension
   directory. The already-running host must still have that exact
   `model-control.ts` path loaded.
2. Do not launch `continuity-control.ts` as a second `-e` extension. New hosts
   launch only the wrapper path; otherwise RPC registration may be duplicated.
3. Limit legacy normalization to `sessionKind === "interactive"`, a non-empty
   `zgw_conv`, and an absent role. Explicit `main` remains accepted; work,
   unknown, malformed, and non-gateway contexts remain without readiness and
   therefore held.
4. Subscribe to the exact owning turn/slash-command idle events before
   triggering them. Pause an unfinished Goal only through supported
   `/goal pause`; do not edit its store.
5. Require empty pending questions/queues, no stream, compaction, bash, retry,
   worker/child/tool/wake owner, and a false `check_reload_veto` immediately
   before reload. Any unknown field or ownership evidence holds.
6. Call public `reload` without force and require `{ cancelled: false }`.
   A veto is final for that attempt; wait for or explicitly retire the owner.
7. Re-read native state and require the same PID, durable UUID, canonical path,
   Goal/todo, model/thinking, automatic compaction setting, and history prefix.
8. Require the newly available readiness RPC to hold the unfinished Goal/todo,
   then use supported `/goal resume`. Accept exactly one fresh input only after
   the reload checks pass.

## Limitations

- This does not prove the current production parent is quiescent.
- This does not authorize a live reload, deployment, parent replacement,
  compaction, or root-repository change.
- The original private Unix RPC requester is proven across reload; the
  gateway's browser/HTTP/WS primary requester path was not driven.
- The native veto protects the exercised resident child/task/wake owner.
  Safety for ownership classes without a registered `session_before_reload`
  handler still depends on the rollout's positive quiescence checks.
- `get_state` is not a complete wake-source catalog. Missing or malformed
  readiness/ownership evidence remains fail-closed.

## Final verification rerun

The standalone proof was run again after the pending-question quiescence check
was added.

```text
bun .omo/evidence/session-continuity/idle-backport/hot-reload/native-hot-reload-proof.ts
```

Exit: `0`.

The final run observed native PID `38073`, durable parent
`01a0f43f-b73c-7eab-8480-fda574268090`, Goal
`0beead78-9215-4ff7-9b50-7fa6fd128524`, the same 31-entry history prefix,
high thinking, automatic compaction enabled, one setup input, one continuation
input, and exact tool counts `todo=2`, `create_goal=1`, `update_goal=1`.
Readiness held the unfinished Goal; the idle control was ready; work, unknown,
malformed, and non-gateway contexts remained unavailable.

Static and unit checks:

```text
bun run typecheck
# exit 0

bun test test/unit
# 116 pass, 0 fail, 405 expect() calls

bunx tsc --ignoreConfig --noEmit --strict --skipLibCheck \
  --target ESNext --module ESNext --moduleResolution Bundler \
  --allowImportingTsExtensions --types bun \
  .omo/evidence/session-continuity/idle-backport/hot-reload/native-hot-reload-proof.ts
# exit 0
```

The LSP diagnostics tool could not find `typescript-language-server` in its
execution environment. No dependency or global installation was made; the
project compiler and standalone strict compiler are the static evidence.
