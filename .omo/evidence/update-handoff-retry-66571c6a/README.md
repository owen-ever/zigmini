# Bug 512: the update's new-generation check gives up at the first dropped link

Work 66571c6a, branch `fix/update-handoff-retry-rollback`. "before" is origin/dev `dd803307`; "after" is the fix.

## Real bridge and engine (repro-stall.ts)

Each run starts the real bridge of the package tree as the new slot a (slot b active) on a copy of the contract test
engine `5.1.79-zgw.10`, in an isolated `ZIGMINI_HOME` and `HOME`, inside the heavy `test` slot. When the bridge reports
its engine running, the script runs that tree's own `generationHealth`. `stall2500` stops the engine with SIGSTOP for
2.5 s right before the check.

| File | Tree | Mode | Result |
|---|---|---|---|
| before-stall2500.txt | before | stall2500 | FAIL after 2010 ms: "Could not connect to slot a", bridge `omo_requester_unavailable` |
| after-stall2500.txt | after | stall2500 | PASS after 4025 ms: lost, event loop blocked 2338 ms, reconnect |
| after-normal.txt | after | normal | PASS after 1206 ms |

The bridge, the engine and the work folders were stopped and removed after each run; no listener stayed on the ports.

## Guard tests (guards-before-after.txt)

The three bug-512 guards (real `OmoClient`, loopback engine host; first in `test/unit/update-handoff.guards.ts`, now in
`test/unit/update-handoff-health.guards.ts` with their own mutation test) fail on the `src` of `dd803307` and pass on the fix.

## Mutation runs (mutation/)

`run-1.log`: the first run on 4f777410. `update-helper` seed 1775510446 killed 20/20. `cli-doctor` seed 2023304658
killed 19/20: the survivor `&&` to `||` in the stale-slot condition of `tidy` (doctor ran the slot cleanup with no stale
slot) was a guard gap, closed by a `--fix` check with no stale slot and one with a clean install list. `update-handoff`
stopped with `mutation_control_slow` (3616 ms control, 30 s limit) because the bug-512 guards wait for real reconnects;
they moved to their own guard file and mutation test with a 60 s mutant limit.
