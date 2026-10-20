# Bugs 152 and 153 verification

Branch: `fix/bug152-153-9095b627`.
Initial baseline: `deb2d937bcb9d1921787268150e73cb9feef4dfe`.
Final integrated baseline: `8849974c45960f6e24ac60924714fb0788a0a98f` (`origin/dev` fast-forward,
including the parent's bug 154 fix). The parent owns the changelog and patch-note updates in that baseline;
this task has no authored changes to either file.
Runtime: Bun 1.4.2; dev pins OMO **5.1.35-zgw.3**, senpi 2026.10.16, thread schema 7.
No engine revision, package version, database schema, production service, main branch, dev branch, remote push,
CHANGELOG, or patch-notes changes.

## Reproduction before source changes

`/tmp/zgw-152-153-repro-unit.result.json`: exit 1, not timed out.
`/tmp/zgw-152-153-repro-unit.log`: **0 pass, 7 fail**:

- `absent-old-session-finishes-rotation-and-replays-queued-user`: `session_close_unknown`.
- `present-old-session-resolves-uncertainty-without-rotation`: no scheduled retry.
- `startup-reconciles-persisted-legacy-unknown-close`: old thread retained at startup.
- `unavailable-list-exhausts-bounded-retries-and-reports-visible-error`: no scheduled retry.
- `unrelated-malformed-list-entries-do-not-prevent-retirement`: `session_retirement_unconfirmed`.
- `target-path-alone-prevents-retirement-and-keeps-old-session`: no scheduled retry.
- `monitors-do-not-block-but-other-wake-owners-still-block`: `native_wake_ownership`, expected ready.

Real engine, fake model, isolated temporary home and ephemeral ports:

- `/tmp/zgw-152-153-repro-contract.log`, exit 1:
  `bug 152/153 real rotation: verification-recovery` timed out waiting for `session.rotated` after 10 seconds.
- The initial direct monitor-tool fixture was invalid (the engine exposes it through eval). Corrected the fixture
  to use `eval` -> `tool.monitor`, then recorded `/tmp/zgw-152-153-repro-monitor.log`, exit 1:
  `bug 152/153 real rotation: persistent-monitor` failed with
  `session_ownership_unknown:native_wake_ownership`. Native `terminal_monitor_state` showed a persistent monitor.
  The first runner shared two independent log offsets, so that log has interleaved/overwritten output.
  The runner now serially appends both streams; subsequent evidence is intact.
  Archived console snapshots normalize trailing whitespace only; the original `/tmp` logs remain available.

These initial repros/focused checks used the installed legacy `5.1.35-zgw` engine. The dev manifest
`host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json` specifies revision 3, which is not installed
under `~/.zigmini/omo/`. The authoritative final run uses an isolated `5.1.35-zgw.3` build:
`engine.json` records its path and revision. `build-test-engine.ts` copies the pristine 5.1.35 tree read-only
into a private `/tmp` root and calls the existing `buildPatched`, then verifies every patched manifest hash.
No installed engine or current symlink is modified. The temporary engine is removed after verification.

## Design and native lifecycle proof

Bug 152 stores the retirement identity, reason, source thread and frozen handoff in `session.close.unknown`.
Three delayed reconciliation attempts run five seconds apart, with a ten-second deadline per inventory request.
Startup also reconciles persisted uncertainty, including legacy events without the added fields.
For a legacy event, the recovery reason defaults to `manual` and the handoff is rebuilt only through
the event's preceding sequence, so later queued input is not duplicated into the handoff.
Only a matching session ID or path means the target remains present. Other entries may represent unrelated
workers and cannot prove target ownership. An invalid inventory envelope still fails closed.
Absence uses the same `finishRetirement` path as an immediately confirmed close.
Presence appends `session.close.resolved` and keeps the old thread. Messages stay in `pendingMainUsers`
until recovery replays them. Exhaustion emits a visible error and health retry state, retaining queued inputs.
Disconnect cancels the timer and invalidates in-flight reconciliation through the existing generation guard.
The native registry publishes every row with its transport `sessionId` and canonical `sessionPath`
(`modes/rpc/session-registry.js:255-269`, `worker-session-registry.js:230-245`), which is the identity
contract used for absence detection. Unrelated malformed rows cannot prove that this target is alive.

Bug 153 excludes only `terminal-monitors` from positive wake ownership checks. Unknown source names, background
terminals, detached eval cells, tasks and questions remain blocking. No monitor list, handoff or re-arm note
was added, per the later scope decision. The existing monitor-blocking expectation now permits monitors
and still checks that background terminals block.

Read-only engine inspection under `~/.zigmini/omo/5.1.35-zgw/node_modules/@code-yeongyu/senpi/dist/`:

- `core/extensions/builtin/terminal/extension-state.js:58-66`: emits `wake_source_state` source `terminal-monitors`.
- `bundle/chunks/multi-session-host-WA6ILRNN.js:19-20`: `close_session` awaits `finalizeClose`, which disposes the binding
  before session finalization and response completion.
- `core/extensions/builtin/terminal/extension.js:179-219`: non-reload `session_shutdown` stops persistence,
  then awaits `bundle.teardown()` (reload alone parks the bundle).
- `core/extensions/builtin/terminal/session-bundle.js:78-91`: disposes the command/file monitor registries,
  then awaits terminal-manager teardown.
- `core/extensions/builtin/terminal/monitor-registry.js:139-143`: disposes both command and file sources.
- `core/extensions/builtin/terminal/manager.js:122-132`: awaits registry teardown (tree-kill), then disposes runtimes.

The persistent-monitor contract checks a live native monitor before rotation, successful retirement,
absence of the old native session, and a successful next turn on the successor. Teardown is established by
the native code chain above. A trial assertion waiting for the RPC `terminal_monitor_ended` frame failed:
the close boundary no longer forwards that old-session shutdown event. The assertion was removed rather
than making a genuine rotation depend on a frame the native host does not deliver.

## Focused checks

`/tmp/zgw-152-153-focused-after.result.json`: exit 0, not timed out.
`/tmp/zgw-152-153-focused-after.log`: typecheck passed; **30 unit pass, 0 fail; 3 contract pass, 0 fail**.
Two additional guards then checked a hung request deadline and invalid inventory envelope:
`bun test test/unit/rotation-recovery.test.ts && bun run typecheck`: **9 pass, 0 fail**, exit 0.
The final full suite includes those two guards and the real persistent-monitor rotation contract.

Pre-attachment-correction gate, `test-all-pinned.result.json`: `bun run heavy test -- bun run test:all`, exit **0**, not timed out,
using the hash-verified **5.1.35-zgw.3** engine.
Typecheck passed; **1809 unit pass, 0 fail, across 135 files** (138.12 seconds);
**115 contract pass, 0 fail, across 40 files** (346.04 seconds).
The contract run includes the existing bug 151 successor-host structured-question test and both new rotation cases.
An additional already-started run also exited 0 (`/tmp/zgw-152-153-test-all-verified.result.json`).
These checks are superseded by the final corrected gate below.

## Retained native attachment correction

Reading the native close path revealed a required case missing from the first fake: when another connection
retains a session, `close_session` succeeds but releases the gateway connection's attachment. A cached RPC ID
is then insufficient for resumed event delivery. Reopening blindly on a rejected close would instead add a
duplicate attachment.

The uncertainty payload now records whether `close_session` was acknowledged. If the target remains present
after an acknowledged close, recovery clears its cached binding so `ensureSession` reattaches the same source
before sending. A rejected close preserves a still-owned attachment. Startup already has no cached binding.
Native evidence: `multi-session-host-WA6ILRNN.js:18-20` increments ownership on open and releases ownership on
an acknowledged close; `worker-session-registry.js:175-205` retains the runtime while attachments remain.

`repro-retained.result.json`, exit **1**, **0 pass, 2 fail**: the existing present-session unit guard and the
new two-connection `retained-attachment` contract both demonstrated the missing reattachment before correction.
`retained-after.result.json`, exit **0**: typecheck and **14 unit/contract tests pass**, including a real next turn
on the retained source and a guard against duplicate attachment after a rejected close.

The first full mutation run (seed `999971241`) was stopped with SIGTERM before changing this code.
`mutation-aborted.result.json` records exit 143; the runner printed `MUTATION_INTERRUPTED signal=SIGTERM`
and cleaned its current mutant tree and lock. This is not a mutation pass.
All 10 new unit guards are reused by the code mutation suite; the real-engine contracts are separate.

## Rejected-close scoped UI correction

Rotation retires scoped UI authority before calling native close. When native close is rejected and the
cached attachment remains trusted, recovery must restore that authority without opening another attachment.
Otherwise later native dialogs are ignored by the existing stale-UI guard.

`repro-ui-rollback.result.json`: exit **1**, **0 pass, 1 fail** before correction. The public
`action.request` event was absent after an injected native input dialog.
`ui-rollback-after.result.json`: typecheck and **135 related unit tests pass**, exit **0**.
The recovery now restores scoped authority only when the retained target matches both the cached RPC ID
and current source path. Acknowledged-close recovery still reopens the attachment through `ensureSession`.
The new guard also answers the restored dialog and the mutation suite watches the authority-binding call.

The seed `235754602` mutation run was cleanly stopped with SIGTERM before this correction.
`mutation-seed235754602-aborted.result.json` records exit 143, not a mutation pass.
The final full and mutation gates run on stable source inputs after both rollback corrections.
The invalid-inventory guard also covers null and primitive
envelopes: mutations that replace `session_list_invalid` with an incidental TypeError are killed,
not excluded as equivalent. The new rotation suite excludes no mutants. All sampled mutants
must be killed.
The unit rig omits a redundant `maxAttempts: 3` override so the bounded-retry guard also watches the actual
production default against numeric mutations. `production-default-guards.result.json`: **10 pass, 0 fail**,
exit **0**; effective retry inputs remain three attempts. This is a fixture coverage correction, not a
production-code change.

## Pre-existing generation mutation guard gap

The intermediate full seed **2253790** run completed **81/82 files passing**, exit **1**.
The new rotation suite killed **16/16** sampled mutants. The sole failure was the existing
`runtime-generations.test.ts`: **23/24** killed. Its survivor changes the stale-liveness predicate in
`src/omo/generations.ts:356` from `A || B || C` to `A || B && C`.

This is not a production regression from these fixes. The router blob hash was
`c7862cce12ee63226774d0d0685a56c5eb7516e3` in both the task tree and `origin/dev`.
A disposable detached worktree at the exact original `deb2d93` baseline reproduced the same
**23/24** result with seed 2253790 (`baseline-runtime.result.json`, exit **1**).
That worktree was removed after the replay.

Added one event-driven guard: hold an old generation's liveness reply, remove and replace its slot,
open a fresh session, then resolve the old reply and require that the replacement retains ownership.
Existing assertions and the production router are unchanged; no survivor is excluded.
`guard-replay.result.json`: typecheck and **34 unit tests pass**; the same-seed mutation replay kills
**16/16** rotation mutants and **24/24** generation mutants, **2/2 files passing**, exit **0**.
The new rotation suite in this replay uses zero exclusions and the stronger invalid-envelope guard.

The final full and mutation gates run after integrating origin/dev at 8849974.
Final mutation seed: **54346597**.
Authoritative records: `test-all-final-gate.result.json`, `mutation-final-gate.result.json`,
and `mutation-final-gate/*.json`. Earlier full-matrix records are preserved for audit and are not
reported as the final verification result.

The language server could not initialize because this repository pins TypeScript 7.0.2, whose installed
package has no `tsserver.js`. `tsc --noEmit` is the repository's authoritative typecheck and passed.

## Existing bug 152 assertions made stale by the requested fix

The first full run, `/tmp/zgw-152-153-test-all.result.json`, exited 1 with **1805 pass, 4 fail**.
All four failures were in `test/unit/hub.test.ts`'s pre-existing uncertainty cases, which encoded the
permanent freeze being removed: sends had to reject, restart had to preserve the freeze, and `[{}]`
had to invalidate an otherwise valid inventory.

Updated only these stale cases to retain their safety assertion (no delivery before ownership is known)
and add the required recovery outcome. The malformed-registry fixture now uses a malformed envelope
(`sessions: null`); unrelated malformed list entries are covered by the new recovery guard and must
not prevent absence verification. The valid-present cases now require startup to clear uncertainty
and deliver the queued input once on the retained source. These four cases cannot remain unchanged
while implementing bug 152's requested semantics. No unrelated regression expectation was changed.
`bun test test/unit/hub.test.ts --test-name-pattern uncertain && bun run typecheck`: **5 pass, 0 fail**, exit 0.

## Execution and isolation

Heavy commands use the shared heavy slot, a bounded nohup runner, and a completion monitor.
All inherited `ZGW_` and `ZIGMINI_` environment variables are removed before setting the pinned test engine.
Only isolated harness homes and databases are opened. Harness cleanup runs in `finally` and closes sessions,
processes and temporary roots. Unit cleanup cancels recovery timers and closes its isolated database.

Host baseline: 65 GiB disk available; fseventsd PID 528, about 9 MiB RSS and 1% CPU.
Full-suite and mutation results are recorded after their completion.

## Final gate results (recorded by the parent work)

- `test-all-final-gate.result.json`: `bun run heavy test -- bun run test:all` on the tree merged with origin/dev `8849974`, exit **0**. Typecheck passed; **1816 unit pass, 0 fail (136 files)**; **116 contract pass, 0 fail (40 files)**.
- `mutation-final-gate.result.json`: seed **54346597**, `MUTATION_RUN files=83 passed=81 failed=2`, exit 1. The new rotation-recovery suite killed **16/16**.
  - `rpc-host-gc.test.ts`: `mutation_control_slow` (control 1260 ms over the 1000 ms limit while the Mac was loaded); no mutant result. Re-run alone with the same seed in the mutation slot: **pass**, exit 0 (`mutation-final-gate/rpc-host-gc-rerun-seed54346597.log`).
  - `runtime-generations.test.ts`: **23/24**; survivor `src/omo/generations.ts` `left <= 0` -> `left <= 1` (number-shift). This is the known open bug 128. `src/omo/generations.ts` and its guards are unchanged by the bug 152/153 production code (`git diff 8849974 -- src/omo/generations.ts` is empty). Not fixed here.
