# T8 independent Android verification

Date: 2026-11-06.
Verifier: `chatgpt-subscription / gpt-6-astra`, observed from `PI_PROVIDER` and `PI_MODEL`.
Owned evidence: `.omo/evidence/attachments-293/wave2/verification/android/`.
Final receipt: `.omo/evidence/attachments-293/wave2/verification/android.json`.
Source tree: `~/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3`.

## Authority and scope

Read the full 521-line selected execution plan in
`~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md`,
`wave1-worker-rules.md`, `wave2-clients.md`, `wave2-client-contract.md`,
`command11-recovery.md`, the client worktree's `AGENTS.md`, current
`wave2/baseline.json`, and `preparation/client-baseline-command12.json`.
The requested `worker-rules.md` path does not exist; command12 routing is
specified in the existing `wave1-worker-rules.md`.

Only verification evidence and explicitly owned disposable QA roots may be
written. Producer source, tests, shared contracts, other worktrees, production
services, default adb, physical devices, provider settings and Git refs remain
untouched. No delegation.

## Verification ledger

1. Freeze the completed producer receipt and actual Android source/test SHA-256
   values. Check all ten copied contract files against command12, not historical
   Wave0 hashes. A missing receipt cannot be replaced with an inferred success.
2. Reproduce the decisive focused Gradle checks named in that receipt. Run under
   clean environment and the shared Android slot with a bounded completion
   monitor. Use the installed image and existing runner. Do not duplicate a
   currently active producer run. Reuse successful full-build evidence only
   when its inputs match; otherwise document why a required gate is missing.
3. Check deterministic red/green provenance and execute or inspect actual
   compiled-code mutation evidence with a fresh recorded seed, candidate IDs,
   survivor result and at least 20 percent surveillance cases. UI snapshots and
   prose equality are not behavioral or mutation oracles.
4. Run the actual APK only on an owned isolated emulator with its own AVD and
   adb channel. Cover IME, malformed names, cancel/reopen, late callbacks, retry,
   conversation/draft switching, old-server downgrade, image/slash/reference
   preservation, download and accessibility. If the emulator prerequisites are
   absent, leave these criteria unpassed; Robolectric is not an emulator.
5. List actual host file I/O, per-call enrollment authorization, parser,
   admission, grant/revoke, engine and model-understanding cases separately as
   integration prerequisites. Ordinary old-gateway startup must not advertise
   invented support.
6. Record memory/disk pressure, reap owned processes, release owned slots and
   move exact owned temporary roots to Trash. Preserve raw failures and
   generated evidence. Write the frozen `AdversarialVerify` receipt last.

## Initial observations, not acceptance

- CONFIRMED: `task-8/done-claim.json` was absent at initial inspection.
- CONFIRMED: `task-8/` contained only `verification-plan.json`, `red.json` and
  `emulator-prerequisites.json`.
- CONFIRMED: an existing container was running
  `gradle --no-daemon --console=plain :app:testDebugUnitTest --tests dev.zigmini.app.HostDocument* --rerun`
  with this producer's Android tree mounted read-write. It is not owned by this
  verifier and was not stopped or duplicated.
- CONFIRMED: a file-create subscription was registered for the producer receipt
  (`mon_5K7VCDTZFMD7GH1X`). Receipt-dependent work waits on that event.
- CONFIRMED: Kotlin LSP is unavailable (`kotlin-lsp` not installed). No toolchain
  was installed; source review uses the actual files and build diagnostics.

The full client verdict remains open. No fixture result is promoted to actual
host I/O, authorization, parser, engine, emulator or semantic model proof.

## Final execution notes

The initial file watch expired and was replaced, not duplicated, by
`mon_J8TM814TQJ1MQBTW`. That watch delivered the producer receipt and completed.
The final producer hashes matched the independently generated snapshot.

The exact focused producer Gradle tasks were reproduced. Gradle stopped the
core task after the independent app counterexample failed, so only that missing
core task was run separately. All 29 producer consumer cases passed; the added
closed-picker control passed and the reopen counterexample failed.

The two independent probe cases use one designated real-source mutation guard.
Fresh seed 2376912199 selected the request-comparison inversion. The previously
passing control killed the actual compiled mutant. The snapshot was restored
and moved as one root to Trash after raw evidence preservation.

`run-core.sh` and `run-mutation-probe.sh` used the producer runner copied into
the owned snapshot. Its `core` mode was added for the missing core task; its
`app` filter was narrowed to the designated guard for mutation. Those runner
changes were confined to the disposable root and are preserved with that root
in Trash. No producer runner or test was edited.

Actual emulator flow remains unrun. Final run and cleanup facts are recorded in
`run-results.json` and `cleanup.json`; the final frozen receipt is written only
after those records and checks are complete.
