# Shared GPT account lookup verification

Work `dd4c42fa-e3e6-468a-90de-a75f108fb331`, command sequence 1.
Feature branch `fix/gpt-account-shared-auth-dd4c42fa`.
Base: current remote dev `79f6e86b6e4aa55ff96a35d78441e3402ee5253a`.
Local dev/main `c320065` was an ancestor, not the latest remote dev.
Remote main was `cfc05747a59ce2943fbbf339121984ad7ff4718b`.

## Production observations

Only account IDs/source/pin metadata were projected from shared auth; no
credential values, personal account data, or full auth files were output.

- Shared auth path: `~/.omo/agent/auth.json`, mode 0600.
- Existing ChatGPT IDs: `default`, `login-2`, `login-3`; pin: `default`.
- Therefore `login-3` was not genuinely absent.
- Live nonattaching `get_provider_accounts` returned `accounts: []`.
- Live main model remained `chatgpt-subscription/gpt-6-astra`, thinking `high`.
- Native worker environment selected `~/.omo/agent` for both
  `OMO_CODING_AGENT_DIR` and `SENPI_CODING_AGENT_DIR`.
- Bridge/native PIDs: 96426/96429. The native executable loaded task7's
  unbundled OMO 5.0.1 / Senpi 2026.9.27, not the stock current symlink.
- Health reported `ok: true`, `omo: ready`, `busy: true`,
  `maintenanceHeld: false`. No maintenance action was attempted.
- HTTPS `https://dm.zigmini.com/api/health` rejected a plain non-app request
  with `app_only`; the existing loopback health API provided the diagnostic.
  No phone install or browser/session mutation was needed.

Container `zigmini-gateway-gateway-1` started at
`2026-10-01T17:45:16.585842675Z`, image
`sha256:5845277f41f8591c6c9302c6c1eadb0db8fb9c02431faf67b2aec54f1aada81a`.
Its revision label `744846f...` identifies the inherited Bun build, not
gateway Git. These actual container file hashes match the feature base and
integration checkout:

| File | SHA-256 |
| --- | --- |
| `package.json` | `77ee659a9227af4b51f275449d1956b3b4fe2c6357a4f3dcc402f886d10b4809` |
| `src/hub.ts` | `92146ee72dfdeacf70f2bd6ac127a02fc4c6df149767134254c7c8b59f69dfa1` |
| `src/main.ts` | `2d03049f4ca12ed37466b36e3e161ab00081d99b883b2a7530e4df31b92124fb` |

The deployed-source receipt was
`886e99e8ecc60e5755532e98c93bddc502e400b147dcd81856833b4e23b67b00`.
No production SQLite connection was opened.

## Root-cause and regression evidence

Gateway `Hub.prompt` recognizes the registered `gpt-account` command and sends
native `prompt`, without LLM wrapping. Native `gpt-account` and
`get_provider_accounts` both enumerate `ModelRegistry.authStorage`.

The first isolated session after writing synthetic auth returned all three
IDs. Opening a second session without changing auth reproduced the bug:

```text
Expected: ["default", "login-2", "login-3"]
Received: []
0 pass
1 fail
exit code 1
```

The constructor's cached-revision fast path left `data` empty while async
model authentication used populated `readState.data`. The dependency patch
unifies those snapshots and refreshes account metadata before enumeration.
The same failing test passed against a package-only candidate clone.

Expanded deterministic native tests passed, 5/5:

1. RPC and `/gpt-account` enumerate real synthetic shared slots on a cache hit.
2. `/gpt-account pin login-2` changes only the provider pin, preserving
   credential values/order, other providers, settings, session state/history
   and the decoy legacy gateway auth file.
3. `/gpt-account pin login-4` and native `account_pin` reject an absent ID,
   without changing auth bytes.
4. Retained sessions observe an external synthetic pin change to `login-3`;
   pinning `default` is visible from the other session.
5. Real gateway `Hub.sendText` dispatches `/gpt-account pin login-3` through
   the bridge/native handler, emits `main.input.handled`, and invokes no model.

These tests subscribe to exact events before commands, use no sleeps or
polling, and clean native sessions/processes and fixture directories through
the existing harness.

## Build and diagnostic evidence

- `bun install --frozen-lockfile`: exit 0.
- Targeted five-test native suite: 5 pass / 0 fail.
- `ZGW_OMO_BIN=<patched-candidate>/node_modules/.bin/omo bun run test:all`:
  exit 0 in one run. `tsc --noEmit` succeeded, unit tests ran 413 tests across
  30 files with zero failures, and native contracts passed 66/66 across
  18 files (546 assertions, 253.87 seconds).
- `bun build src/main.ts --target=bun`: exit 0, 20 modules, 0.31 MB.
- `node --check` on both patched runtime modules: exit 0.
- Patch forward/reverse applicability checks and `git diff --check`: exit 0.
- LSP could not initialize because repository TypeScript 7.0.2 does not
  include `tsserver.js`. No dependency downgrade or global LSP change was
  made. The repository's native `tsc --noEmit` passed independently.

## Preservation and handoff

Production auth SHA-256 and modification time remained identical to the
pre-test snapshot, and mode remained 0600. Hash values of the auth file are
not recorded here. No active account was switched.
The final read-only native check still reported Astra/high and the unfixed
live empty account list, as expected before activation. Bridge/native
PIDs and start times were unchanged. All monitors exited; no process held
the disposable candidate package open. Harness teardown completed for all
tests, including its failure-cleanup contracts.

The fix has not been activated. Integration, exact package hashes, selection
scope, and the safe offline staging/guarded activation procedure are in
`host/omo-check/patches/README.md`. A production pin is a global preference,
not a session-local switch; its impact must be explained before execution.
