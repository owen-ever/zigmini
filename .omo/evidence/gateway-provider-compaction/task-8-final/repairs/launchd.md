# launchd repair (command 23, lane 3)

Source: branch feat/gateway-provider-compaction, HEAD 1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299. Original failing mutant (seed 4081065684, mutation/*-cli-launchd-seed4081065684.json):
`src/cli/launchd.ts#relational-flip#0` changes `now - disconnectedSince >= DIAGNOSTIC_EVERY_MS` to `>` (src/cli/launchd.ts:340).

## Contract
- waitReady (launchd.ts:322-358): `started = deps.now()`, `diagnose = started + DIAGNOSTIC_EVERY_MS` (DIAGNOSTIC_EVERY_MS = 10_000, launchd.ts:31), `disconnectedSince ??= now` when health omo is "disconnected" (line 333).
- At the first diagnostic check (`now >= diagnose`, line 335) with non-null health, the bridge log line and the engineRepair hint print when `now - disconnectedSince >= 10_000`. At exactly 10_000 ms of disconnection the diagnostic must print; with `>` it waits until the next check at 20_000 ms.
- Non-equivalent: the fake clock moves only in sleep(1000) steps, so t=10_000 is reachable, and the gateway turns ready at 11_000 ms, before the mutant could print at 20_000.

## Change (test/unit/cli-launchd.guards.ts only, one new case, no existing line changed)
New case "start-reports-a-bridge-that-has-been-disconnected-for-exactly-10-seconds" (line 410), placed before the bug-104 readiness-constants case. It uses the injected fake clock: health is disconnected until now=11_000, then ready; /z/logs/bridge.log holds "old\nbridge lost omo". Asserts: exit 0, fake.now === 11_000, exactly one bridge log line "bridge 로그 마지막 줄: bridge lost omo", and the engineRepair text. No sleep/poll; no real clock.

## Checks
- `env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/cli-launchd.test.ts` once: 39 pass, 0 fail (new case included).
- Mutant kill not run by me (product is read-only, parent owns the exact-seed run). By reading: with `>`, no output at t=10_000, health is ready at 11_000, so the log-line count is 0 and the assertion fails.
- LSP diagnostics unavailable (workspace TypeScript 7.0.2 has no tsserver); the bun test run parsed the file.

## Cleanup
No processes, temp files or services started beyond the one foreground bun test. Product source, other files and git state unchanged (no commit).
