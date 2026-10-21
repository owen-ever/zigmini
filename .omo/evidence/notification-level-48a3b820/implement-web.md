# Notification levels: web implementation

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Baseline inspected: branch `feat/notification-level-48a3b820`, tracking `origin/dev`.

## Result

The existing settings dialog now has the exact choices `확인함 알림만`
(`inbox-only`, default) and `모든 답장 알림` (`all-replies`). The description
states that all replies includes inbox alerts and completed main/work replies.
The control uses the existing settings section, native select, input styling,
and live status/error styling. No CSS, tokens, dependencies, or local preference
storage were added.

`web/notifications.js` owns confirmed gateway state. The app calls its GET on
each socket connection/reconnection, applies `notifications.updated`, and marks
it offline on disconnect. Local PUTs run serially. The selected value remains
the last confirmed value while a save is pending or fails. The control is
disabled offline, before a successful read/event, and during writes.

Read generations reject older GET results and errors. A write or live event
invalidates older reads. If an event/read intervenes during a PUT, the PUT
response does not overwrite that state; a fresh GET reconciles the result.
Connection epochs discard responses from an old connection. Failed/malformed
responses keep confirmed state and display an error rather than confirming a
local default.

The integration only adds an import, event case, connection/disconnection
hooks, controller initialization, and one settings section. Existing security
settings (improvement 165), gateway selection (improvement 173), question
dispatch/presence, permissions, explicit notifications, schedules, and vibration
were not changed.

## Changed files

- `web/app.js`: connect/reconnect, disconnect, and live-event integration.
- `web/index.html`: notification settings section and accessible native select.
- `web/notifications.js`: synchronization controller and DOM binding.
- `web/notifications.d.ts`: typed controller, view, fetch, and DOM contracts.
- `test/unit/notification-web.test.ts`: focused behavioral test entry point.
- `test/unit/notification-web.guards.ts`: deferred wire fixture and 23 guards.
- `test/mutation/notification-web.test.ts`: existing-framework code mutation suite.
- `.omo/evidence/notification-level-48a3b820/implement-web.md`: this report.

Concurrent server, Android, documentation, and other test changes were preserved.
No commits, production access, phone operations, or version changes were made.

## Focused verification

Commands ran from the worktree above through background monitors with a
300-second deadline.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/notification-web.test.ts
```

Result: exit 0; **23 pass, 0 fail**, one file, reported duration **19.00 ms**.
All 23 regression cases are also code-mutation guards: **23/23, 100%**,
exceeding the 20% requirement. Assertions observe controller state, request
methods/bodies/order, confirmed selection, disabled state, and visible error
state. They do not assert prose or source substrings. Requests and deferred JSON
parsing are subscribed before the corresponding action. There are no sleeps or
polling delays.

Coverage includes default/unconfirmed state, both valid modes, malformed data,
uncached GET, exact PUT body, no optimistic confirmation, live updates,
stale GET success/error, PUT-vs-event reconciliation, event-vs-reconciliation
ordering, parse-time races, reconnect epochs, offline/unconfirmed write gates,
serial queued writes, queue recovery after failure, and native select behavior.

The first focused TypeScript invocation exited 1 with `TS5112` because TS7
requires `--ignoreConfig` when explicit source files accompany a local
`tsconfig.json`. The corrected command passed:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- ./node_modules/.bin/tsc --ignoreConfig --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --types bun --strict --noUncheckedIndexedAccess --allowImportingTsExtensions --skipLibCheck test/unit/notification-web.test.ts test/mutation/notification-web.test.ts
```

Result: exit 0, no diagnostics. `git diff --check` also exited 0.
Before/after resource checks reported 63 GiB available and no matching
large Bun/Node or fseventsd process rows.

LSP initialization remained unavailable: workspace TypeScript 7.0.2 provides
no `tsserver.js`; HTML's Biome language server is also absent. No tools were
installed. An optional in-kernel import scan returned `Unexpected …` and is not
counted as syntax evidence; the focused tests imported the controller
successfully. Full application execution remains in the parent's real UI check.

## Mutation handoff

The parent owns the final fresh-seed mutation run. This worker did not execute
mutation or claim a mutation result.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation notification-web
```

The suite uses the existing `enumerateMutants`, `sampleMutants`, `runControl`,
and `runMutant` framework. It mutates actual copies of `web/notifications.js`
and executes the same 23 guards in bounded child processes. Default sample:
24 mutants; maximum sample: 64; suite work budget: 120 seconds; Bun test
deadline: 150 seconds; per-mutant deadline: 5 seconds. An unset
`ZGW_MUTATION_SEED` generates a fresh seed. The log records the seed, each
mutation and kill result, and the final count. No equivalent exclusions are
declared; any survivor fails.

Evidence is written to
`.omo/evidence/mutation/notification-web-seed<seed>.json`, or the parent's
`ZGW_MUTATION_EVIDENCE_DIR` override. Temporary mutant trees and child processes
use the existing framework cleanup.

## Parent-owned remaining checks

The focused web work is complete. Integrated server behavior, real UI captures,
full tests, security checks, final mutation execution, independent review,
documentation, and Git integration remain with the parent as assigned.
