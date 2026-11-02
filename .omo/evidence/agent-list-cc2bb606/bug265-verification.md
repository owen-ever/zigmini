# Bug 265 verification

Renumbered on 2026-11-02: this bug was recorded as 260; dev took 260 first (work 599504c1), so it is 265. Test names in this file use the new number; raw run logs keep the old one.

CONFIRMED, 2026-11-02. Worktree:
`~/Developer/zigmini-gateway-wt/agent-list-cc2bb606-a`.
Branch: `fix/agent-list-profile-cc2bb606-ta`.

## Behavior

- All three session kinds read `/api/profile` every turn, with a 1 s timeout.
- Main still uses the profile's `agentName`. Work receives no assistant identity.
- Agent uses `definition.fields.name`, initially from session startup and then
  refreshed with an authenticated 5 s `/internal/agent/<id>` request each turn.
  Only the name refreshes; definition behavior, tools, rules and memory retain
  their existing session snapshots.
- Refresh failures retain the session's last known values. Warnings contain
  neither values nor error response content.
- Profile nickname `Me` or `나` produces this exact line:
  `The user has not set a gateway profile nickname. Do not use the built-in default as their name.`
  It does not invent a name or require a lookup tool call. If no successful
  profile read has occurred, it reports the nickname as unavailable instead.
- Nickname and agent definition name lose control, format and line-separator
  characters. JSON quoting preserves quote/backslash characters as data.
- Per-turn prompt injection makes the required identity available before the
  first model response, including agents without shell/network tools. A lookup
  tool would require the model to choose to call it and would not ensure that
  the first response follows the nickname rule. Injection also reaches existing
  sessions and reflects edits without changing their stored configuration.

## Failing-before evidence

See `bug265-repro.md` in this directory: three missing-nickname failures
(fresh main, agent, work), plus two missing-own-name failures
(first agent turn and a renamed agent's next turn).

## Affected unit and contract checks

```sh
cd ~/Developer/zigmini-gateway-wt/agent-list-cc2bb606-a
sandbox=$(mktemp -d)
trap 'mv "$sandbox" "$HOME/.Trash/"' EXIT
env -i HOME="$sandbox" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  ZIGMINI_HOME="$sandbox/gateway" ZGW_WORK_URL=http://127.0.0.1:9 \
  bun test test/unit/profile-prompt.test.ts test/unit/agent-name.test.ts \
  test/unit/agent-control.test.ts test/unit/agent-rules.test.ts \
  test/unit/agent-compaction.test.ts test/unit/agent-history.test.ts \
  test/unit/agent-request-rules.test.ts test/unit/work.test.ts \
  test/contract/agent-control.contract.test.ts \
  test/contract/agent-session.contract.test.ts
```

CONFIRMED: **190 passed, 0 failed**, 10 files, exit 0, 2.61 s.
The real isolated gateway contract harness reported gateway exit, RPC shutdown,
socket closure and temporary-home cleanup.

Three additional mutation guards subsequently exercised the actual main,
work and agent extension hooks, not only their shared helpers. They protect
session-specific names and next-turn renames. The final profile test file ran
again with the same clean isolated environment:

```sh
bun test test/unit/profile-prompt.test.ts
```

CONFIRMED: **36 passed, 0 failed**, exit 0, 83 ms.
These include 13 mutation-watch guards (over 20% of new tests).

## Mutation checks

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun test test/mutation/profile-prompt.test.ts
```

- Initial seed **642005007**: 10/16 killed; six survivors. The original JSON
  remains in `.omo/evidence/mutation/2026-11-02T053620.501Z-profile-prompt-seed642005007.json`.
  All six were equivalent shape-validation changes: later string checks or a
  caught property/replace error still produce the same fallback and warning.
- The final exclusion list identifies 10 equivalent shape-validation candidates
  with concrete JSON-boundary reasoning. The suite fails on stale exclusions.
  No behavior-changing candidate is excluded.
- Seed **2033858063**: 16/16 killed, 37 candidates, 10 equivalent exclusions,
  control 69 ms, run 1818 ms, exit 0.
- Final seed **1336887346**, after adding real extension-hook mutation guards:
  **16/16 killed**, 37 candidates, 10 equivalent exclusions, control 81 ms,
  run 2834 ms, **1 test passed, 0 failed**, exit 0.
  Final evidence:
  `.omo/evidence/mutation/2026-11-02T054126.244Z-profile-prompt-seed1336887346.json`.

All runs use fresh random seeds. The final mutation tree includes the bridge
extensions, so the session-kind guards execute with the mutated profile helper.

## Type checking and review

`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit`
passed with exit 0. It was repeated only after the final three integration
guards changed the test source.

Architectural self-review:

1. Responsibility: the new helper owns prompt identity context.
2. Boundaries: HTTP JSON is narrowed once into typed profile/name values.
3. Variants: new role selection uses an exhaustive switch with a never check.
4. Escape hatches: no new type assertions, explicit any or non-null assertions.
5. Defensive layers: runtime checks are at HTTP/definition boundaries.
6. Helpers: formatting is shared between session kinds; sanitization has two callers.
7. Tests: failing-before evidence, refresh/failure/default/control scenarios and
   real extension-hook mutation guards cover the change.
8. Parameters: new functions have at most two parameters.
9. Redundant verification: no setter/getter or delete/query confirmation.
10. Naming: new names describe the profile, nickname and agent identity directly.
11. Logging: existing console-warning style, static content-free fallback messages.

The new production helper has 66 pure lines. `task-control.ts` has 236 pure
lines (warning band). Existing `agent-control.ts` has 265 pure lines; its
documented SIZE_OK exception keeps the shared lifecycle state transitions
together rather than adding an unrelated refactor.

The language-server diagnostics tool could not initialize because the installed
TypeScript package has no `tsserver.js`; the compiler check passed instead.
An independent reviewer could not start because this child session is already
at the subagent nesting limit. Parent review remains separate.

No full suite, Android build, production gateway, production data file or real
model ran. New test fixture homes moved to macOS Trash in finally blocks; fake
servers stopped. Existing contract/mutation harnesses performed their own cleanup.
Evidence home-prefix scans found no absolute home paths. Generated console
paths were not copied into evidence. No push, merge or deployment occurred.
