# Bug 800: two update requests both get through (unchanged source, base 98d0431b5)

## Commands (from the worktree, through the heavy slot)
1. `env -u ZIGMINI_HOME -u ZGW_HOME bun host/heavy-slot.ts run test --clean-env -- bun test ./test/unit/update-helper.test.ts` (exit 1)
2. Same wrapper with `bun <temp dir>/repro.ts <worktree>/src`. The script calls requestUpdate twice on a temporary home: the first (1.0.1) holds resolve open, the second (1.0.2) resolves at once, then the first is released.

## Failing lines of command 1
```
(fail) update-helper guard: bug-800-a-second-request-while-the-first-resolves-is-refused-without-resolving-backing-up-or-launching
  actual status 202 (ok: true), expected 409 in_progress
(fail) update-helper guard: bug-800-a-request-for-another-version-during-the-first-is-refused-and-the-first-version-is-installed
  202 !== 409
 56 pass
 2 fail
```
The other two new guards (next request after an early end; two homes) pass on the old code: they protect the fix against over-blocking and cannot fail before it.

## Output of command 2
```
REPRO first 202 {"ok":true,"id":"umv8rv9c0","from":"1.0.0","to":"1.0.1"}
REPRO second 202 {"ok":true,"id":"umv8rva3s","from":"1.0.0","to":"1.0.2"}
REPRO request.json id umv8rv9c0 to 1.0.1 source zigmini@1.0.1
REPRO state.json id umv8rv9c0 to 1.0.1 phase queued
REPRO request.to at each launch ["1.0.2","1.0.1"]
STALL json 200 rejected TimeoutError 503 ms
STALL arrayBuffer 200 rejected TimeoutError 501 ms
```

## Claims
- CONFIRMED (reproduced): both requests answer 202.
- CONFIRMED (reproduced): request.json and state.json end with the FIRST request (1.0.1, id of the first), the one that resolves last. The second caller was told 1.0.2 was accepted.
- CONFIRMED (reproduced): launch runs twice; at the first launch request.json names 1.0.2, at the second 1.0.1.
- CONFIRMED (code): requestUpdate checks updateRunning at src/update/request.ts:181, awaits resolve at :187, and writes request.json/state at :204-205 without checking again.
- CONFIRMED (code): the helper reads request.json once, when it starts (src/update/cli.ts:248). So a helper started by this last write installs 1.0.1 (`source zigmini@1.0.1`).
- CONFIRMED (code): a second launch of a loaded updater job runs `launchctl bootout gui/<uid>/<updater label>` (src/cli/launchd.ts:623), rewrites the plist and bootstraps it again (:624-625).
- ASSUMED (launchd behavior, not reproduced): that bootout ends an already running helper, so a helper that had read 1.0.2 is stopped part way and the new one installs 1.0.1. What a half-done step leaves behind was not tested.
- CONFIRMED (measured, Bun in command 2, 500 ms stand-in for the real limits): AbortSignal.timeout also rejects a stalled body read (json and arrayBuffer). target.ts:119 (15 s) and :128 (120 s) pass it to both fetches, so those reads end.
- CONFIRMED (code): the other steps of resolveTarget are synchronous (file reads, hashing, tar through Bun.spawnSync at target.ts:142, no timeout of its own); they cannot leave the promise pending while other requests run.
