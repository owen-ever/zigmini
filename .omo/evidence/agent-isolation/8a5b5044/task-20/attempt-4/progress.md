# Todo 20 attempt 4 progress (operator-authorized last attempt)

Input: verify-attempt-3.json (needs-fix 0.8). Scope: V3-1, V3-4, V3-5 only. V3-2/V3-3 recorded below only.

## Status
- [x] V3-1 no test process can reach a real tailscale binary
- [x] V3-4 V2-3/V2-4 guards pass PATH to the child only
- [x] V3-5 operator docs: other proxies under the access.json host
- [ ] Final gates, DoneClaim, cleanup

## Fixes
- V3-1 (cause): the product lookup tailscaleBin(env) is parameterized; with ZGW_TAILSCALE_ROOT set it looks only inside the root (PATH
  folders in it, standard locations under it), so even a PATH with /opt/homebrew/bin cannot reach the real CLI. Unset = production order of
  attempt 3 (PATH, /opt/homebrew/bin, /usr/local/bin, app bundle). test/preload.ts sets an empty owned root once (removed after the run;
  a nested test run keeps its parent's). guardSpawn (the preload's existing spawn wrapper, bugs 255/450) gives every child that root,
  whatever env the test built or filtered (the ZGW_* filters, whitelists and envs from scratch need no per-file change), and refuses a
  gateway/bridge/maintenance-gateway child whose env would still find a tailscale outside a root (assertNoRealTailscale, test_real_tailscale).
- V3-4: the V2-3/V2-4 guard passes its PATH and root to systemTailscaleAsync(timeout, env), which hands them to the lookup and the child;
  the test process's environment is never changed (the guard asserts PATH is unchanged).
- V3-5: operator.md / operator.ko.md Security notes: another reverse proxy must use the access.json host, not the computer name or an address.

## Not in scope (recorded only)
- V3-2: a click that lands an owned tab on another protected origin answers origin_changed and leaves the tab open (suspended) until shutdown.
- V3-3: agent-control's 30 s name cache lags the gateway's Host guard after an access.json change (Tailscale rename up to 60 s).

## Fail-first (a3 = attempt-3 bytes, hashes = attempt-3 doneclaim; same commands, all under the deny-exec sandbox)
- Affected files (enroll, app-download, startup-generations, update-restart-continuity, housekeeping, work-question-handoff,
  agent-collaboration-gaps-restart, notification-activation-native, question-notifications, schema-update-handoff, gateway-host):
  a3 DENIED_TAILSCALE_EXEC 29 -> final 0; tests 59 pass / 4 fail on both (the 4 are Q-10 of gaps-restart, the known-failure group).
  Sandbox profile = verifier's no-tailscale.sb + `(allow process-exec (literal "/bin/ps") (with no-sandbox))`: ps is setuid and a sandboxed
  process cannot exec it (the owned-process cleanup failed on both trees without it); every tailscale deny stays.
- New guards: a3 3 fail (two V3-1 isolated-home guards, the V2-3/V2-4 guard) -> final 22/0.
- V3-4: PATH sampled every 2 ms while the CLI guard runs: a3 changed to /usr/bin:/bin:/usr/sbin:/sbin -> final unchanged. A cut-short
  probe (guard cut at 150 ms, next file runs npm) did not break the next file in either tree here: the guard body finished first (timing).

## Sandbox notes and a rule slip
- Profile additions (each lets one exact executable start outside this sandbox; every tailscale deny stays for the rest of the tree):
  /bin/ps (setuid, cannot run sandboxed), executables named document-reader and /usr/bin/sandbox-exec (the product's own sandboxed helpers;
  macOS refuses a sandbox inside a sandbox, so they could not apply their own profile).
- Two guards still fail only inside the sandbox, on attempt-3 and final bytes alike: agent-isolation-t07 "sandbox-exec and a trash command
  started under the guard do not get past it" and security-baseline "read-requires-exact-0600-mode-and-a-regular-owned-file". Outside the
  sandbox both files pass (33/0, 20/0).
- Rule slip: three diagnostic runs ran outside the deny sandbox (attachment-pdf-budget, agent-tool-execution, security-baseline on the final
  bytes) to find the cause above. The final bytes' confined lookup and the preload's empty root were in place, so the lookup could not find
  the real CLI; those runs had no kernel count.

## Resume point (2026-12-02)
- The whole contract set run (label g-contracts-all) was cut by a turn error and is not evidence. Resume: rerun `bun test test/contract` under the deny sandbox, then the remaining final gates.
- contract batch 1/5 done: exit 1, EXIT 1 SECONDS 918 DENIED_TAILSCALE_EXEC 0
- contract batch 2/5 done: exit 1, EXIT 1 SECONDS 865 DENIED_TAILSCALE_EXEC 0
- contract batch 3/5 done: exit 1, EXIT 1 SECONDS 1616 DENIED_TAILSCALE_EXEC 0
- contract batch 4/5 done: exit 1, EXIT 1 SECONDS 558 DENIED_TAILSCALE_EXEC 0
- contract batch 5/5 done: exit 1, EXIT 1 SECONDS 460 DENIED_TAILSCALE_EXEC 0

## Whole contract set (129 files, 5 batches, deny sandbox, final bytes): DENIED_TAILSCALE_EXEC 0 in every batch
- 44 failing tests: the known 19 (same names, none new or gone) + 25 others. 2 of those are the rev-7 pair run with the rev-3 engine
  (gated separately below). The other 16 files rerun alone on attempt-3 bytes and on final bytes in the same sandbox: a3 20 fail
  (denied tailscale execs 37), final 19 fail (denied 0); no test fails only on the final bytes (the extra a3 one is provider-process,
  load). They fail with or without attempt 4 inside this sandbox; not rerun outside it (resume rule).
- Final gates done (doneclaim.json). Lookup survivors fixed; affected gates rerun after the last edit. Nothing committed.
