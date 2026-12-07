# Bug 562: the successor slot gives up reopening main after 8 session_held refusals

| Run | Tree | Result | File |
|---|---|---|---|
| `test:all` (heavy test, other heavy work running) | fix branch c06687ed | reopened-rotation failed: 7 `session_held` refusals, then "gave up reopening parked session ... after 8 attempts" | runs/test-all-c06687ed-failure.txt |
| same file alone (diagnostic only) | c06687ed | pass, 13391 ms | runs/solo-rerun-c06687ed.txt |
| repro copy, slot b drain delayed 0 ms after the first refusal | c06687ed | pass, 12756 ms | runs/delay-0.txt |
| repro copy, delayed 1000 ms | c06687ed | pass, 15088 ms | runs/delay-1000.txt |
| repro copy, delayed 3000 ms | c06687ed | fail, same signature (7 refusals, give up after 8) | runs/delay-3000.txt |

The repro copy (repro-test.ts.txt) is test/contract/reopened-rotation.contract.test.ts with one `Bun.sleep(ZGW_REPRO_DRAIN_DELAY_MS)`
between the first refusal and slot b's drain, and the second test skipped. It is evidence only, not a committed test.
Engine code: @code-yeongyu/senpi dist/modes/rpc/host-handover-reopen.js:131-180 (engine 5.1.79-zgw.10): only
`session_path_in_use` is not counted; `session_held` counts toward HANDOVER_PARKED_REOPEN_MAX_ATTEMPTS = 8 at a 250 ms poll.
All runs: `bun run heavy test --clean-env -- ... bun test ./test/contract/<file>` with the built contract engine; home written as `~`.
