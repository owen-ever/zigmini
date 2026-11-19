# Bug 339 test harness engine (work 4fdc4648, 2026-11-19 KST)

Base: origin/dev 7b1660c5 (bug 367 included). All runs used a clean `env -i` environment without `ZGW_OMO_BIN`.

- Reproduction before the fix: `bun test test/unit/attachment-api.test.ts -t "real WS hello reports the host-file"` failed with `omo connect failed: omo_requester_unavailable`.
- Failure point: `host/omo-bridge/bridge.ts:83` keeps a bare `omo`; `src/engine/rpc-socket.ts:14` calls `realpathSync("omo")` (ENOENT); `host/omo-bridge/bridge.ts:482-484` maps it to `omo_requester_unavailable`.
- New guards first: `bun test test/unit/contract-engine` 6 pass, 4 fail before the fix; 10 pass, 0 fail after it. The same attachment-api test passed after the fix.
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`: tsc ok, unit `shared=307 alone=4 failed=none`, contract `shared=91 alone=3 failed=none`, exit 0. Both stages used the built contract engine (5.1.51-zgw.6). No new entries under `~/.zigmini`.
- `bun run heavy mutation -- bun run test:mutation contract-engine agent-collaboration-gaps harness-mcp-isolation`: files=7 passed=7 failed=0, survivors 0 in every file. Contract engine guards seed 1744080982 killed 22/22 (`../mutation/contract-engine-seed1744080982.json`); harness-mcp-isolation seed 977276228 killed 4/4; collaboration gaps seeds 2853382307, 1813299465, 875684850, 997390833, 4009665165 had 0 survivors.
- New test cases: 4 guards, all run as mutation watchers (100%).
