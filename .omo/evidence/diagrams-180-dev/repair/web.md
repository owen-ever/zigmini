# Security-web transition repair

## Scope and retained correction

- Workspace: `~/Developer/zigmini-diagrams-dev-78cbbf36`.
- Branch: `feat/chat-diagrams-180-integration`; base: `4097bb6e`.
- The assigned working tree already contained the narrow correction in `test/unit/security-web.guards.ts`. This continuation inspected and retained that correction without adding further guard edits.
- `transport-loss-stays-locked-until-explicit-pending-get` now merges an equal-revision live snapshot after transport loss. It asserts that status remains unconfirmed, remembered remains unknown, both choices remain locked, and explicit status recovery remains available. The existing explicit GET, retry payload, real controller, controlled fetch promises, and all earlier assertions remain intact.
- `settings-live-revision-outranks-stale-http-and-reconnect-drops-old-read` now records loading through the real controller's synchronous changed callback. It asserts loading before disconnect and idle state immediately after disconnect, both directly and through the notification observer, before reconnect can mask the transition. Existing stale-read and generation assertions remain intact.
- No product source, mutation rules, dependencies, versions, exclusions, budgets, or sample counts changed. No commits, staging, merges, or pushes were performed.

## Commands and receipts

Commands ran from the workspace above on 2026-10-24. Each command used a bounded monitor and the existing shared heavy-slot wrapper.

### Focused ordinary tests

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/security-web.test.ts
```

- Monitor deadline: 180000 ms.
- Exit: 0. Result: 48 passed, 0 failed, across one file; elapsed test time 29 ms.
- The existing receipt at `ordinary/web.md` also records the same focused test result. This continuation independently observed the result above.

### Original seed replay

```sh
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1757465739 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180-dev/repair/web-replay bun run heavy mutation -- bun test test/mutation/security-web.test.ts
```

- Monitor deadline: 240000 ms.
- Exit: 0. Seed: 1757465739; sample: 24; candidates: 186; excluded: 0; killed: 24/24; survivors: 0; mutation elapsed time: 16932 ms.
- Receipt: `web-replay/security-web-seed1757465739.json`.
- Both original survivors were killed by assertions, not timeouts:
  - `web/security-inbox.js#boolean-flip#0#function merge(held, confirmed = false) {` was killed by `transport-loss-stays-locked-until-explicit-pending-get` in 44 ms.
  - `web/security-inbox.js#boolean-flip#2#generation++; state.online = false; state.busy = false; state.loading = false; state.ready = false; changed();` was killed by `settings-live-revision-outranks-stale-http-and-reconnect-drops-old-read` in 44 ms.

### One fresh seed

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_MUTATION_SEED ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180-dev/repair/web-fresh bun run heavy mutation -- bun test test/mutation/security-web.test.ts
```

- Monitor deadline: 240000 ms.
- Exit: 1. Seed: 1774824934; sample: 24; candidates: 186; excluded: 0; killed: 22/24; survivors: 2; mutation elapsed time: 21743 ms.
- Receipt: `web-fresh/security-web-seed1774824934.json`.
- The existing runner remained unchanged: default sample 24, maximum sample 64, per-mutant timeout 5000 ms, mutation budget 120000 ms, test timeout 150000 ms.

## New survivors: stop condition reached

The fresh run faithfully reports these exact IDs:

1. `web/security-inbox.js#logical-flip#0#if (epoch === generation && request === read) {`
   - Source line: 197. Mutation: `&&` becomes `||` in the allowed-values refresh finalizer.
   - Verdict: survived; `killedBy: null`; 39 ms.
2. `web/security-inbox.js#logical-flip#0#if (!held || typeof held.id !== "string" || !Number.isSafeInteger(held.revision) || held.revision < 1 ||`
   - Source line: 39. Mutation: the first `||` becomes `&&` in merge input validation.
   - Verdict: survived; `killedBy: null`; 40 ms.

These are observations, not equivalence classifications. No guards, exclusions, budgets, or product behavior were changed to hide these results. Per the requested stop condition, no additional repair was attempted.

## Preservation, diagnostics, and cleanup

- Original failure receipt remains at `../mutation/security-web-seed1757465739.json`, outside the separate replay/fresh repair directories.
- Its SHA-256 before and after verification was `5f9908cbee486bbcdc0d5cd02c3a13d7ebe424191163a31980704ad59a204ad0`.
- Guard whitespace check passed: `git diff --check -- test/unit/security-web.guards.ts` exited 0.
- LSP diagnostics could not initialize because the workspace TypeScript 7.0.2 installation provides no `tsserver.js`. No tooling or dependency changes were made. The parent owns final typecheck, security, review, and delivery gates.
- All three owned monitored commands exited. No security-web test or mutation worker remained in the final process check. Remaining shared mutation workers belonged to `test/mutation/security-check.test.ts` and were not touched.
- The mutation runner retains its existing supervisor and temporary-directory cleanup. No services, browser sessions, or separate temporary environments were started by this continuation.
- The full 106-suite run was not repeated.
