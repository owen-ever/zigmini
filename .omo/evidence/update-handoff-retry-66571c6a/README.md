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

The three bug-512 guards of `test/unit/update-handoff.guards.ts` (real `OmoClient`, loopback engine host) fail on the
`src` of `dd803307` and pass on the fix.
