# Contract engine sharing: classification (bbd9b2eb, origin/dev d31dee9e5)

Read only. No test, build or engine was run. Data: `classify-1.jsonl` (39 rows, 25 files).

harness.ts lines are HEAD lines. Another process edited test/contract/harness.ts and owned-processes.py in this worktree during this work (uncommitted "EXPERIMENT 517"); rows do not reflect those edits.

## Meaning of shareable
- yes: default engine settings, no gateway address at start, no assertion that needs a new engine (or only a harmless one).
- unsure: possible only with a harness change (relay, fake-model swap, extension union) or an assertion rewrite.
- no: keeps its own engine, or starts no engine.

## Counts
| shareable | rows | tests | engine starts |
|---|---|---|---|
| yes | 7 | 14 | 11 |
| unsure | 18 | 31 | 20 |
| no (10 rows with an engine, 4 without) | 14 | 45 | 14 |

45 starts include 3 from the opt-in packaged update test and 2 of a fake native (maintenance-guard), not omo.
"yes": main-rotation (3 cases), omo-plugin `h`, gateway-host (5), work-model, mcp-isolation.

## Settings that occur more than once
- Empty settings (14 rows, 22 tests): work-routing (cold-main, precomment), main-rotation (3), omo-plugin, gateway-host, work-retitle, security-check, security-import, work-broken-card, work-model, message-references, mcp-isolation. 7 of these rows still pass a gateway address.
- rpc-probe extension: work-routing only (lines 37 and 149).
- thinkingLevelMap low/medium/high/xhigh: session-reload:41, model-thinking:13.
- SENPI_RPC_REQUIRE_TOKEN=1: engine-rpc-auth:9 and :33.
- Engine clone started without a bridge: dag-send-steer, agent-process-children (omo.json differs, so not one setting).

## Hardest obstacles (paths under test/ unless noted)
1. Gateway address is engine env, set once (contract/harness.ts startHarness, `ZGW_WORK_URL`). Inbox tests pass a new URL each time (fixtures/inbox-server.ts:342).
2. Without it, bridge extensions fall back to 127.0.0.1:${ZGW_PORT ?? 8700} (host/omo-bridge/task-control.ts:137, agent-control.ts:714). scripts/test-split.ts:169 does not set ZGW_PORT. A shared engine must set the address explicitly.
3. One session folder would be shared, but names are fixed: inbox-server.ts:345 (`zgw-main.jsonl`, every inbox test), session-reload:46, model-thinking:17, engine-rpc-auth:14, work-routing:166 and :399.
4. Each harness has its own fake model and writes its port into models.json (contract/harness.ts:214-264). Custom fixtures and whole-log reads (security-import:113, work-retitle:122) depend on that.
5. Engine-home state carries over: auth.json (accounts-api), settings.json/state.json byte checks (model-thinking:71, session-reload:116, omo-plugin:56), access.json (gateway-host:88), import marker (security-import:81).
6. `harness.stop()` closes all sessions and removes the home (contract/harness.ts:340, :401). Sharing needs a per-test lease that closes only its own sessions; git-guard:178 also requires the home to be gone.
7. startInboxServer and gapsRig call startHarness themselves, so both need a way to receive a running engine.
8. session-reload:118 compares the whole session registry, so leftover or idle-evicted sessions can fail it.

## Could not decide (not run)
- Whether "Allow always" (work-routing:663) stays in the engine for other sessions.
- Whether the agent-lock-wake clone is byte-identical to the engine under test. The shipped 5.1.79 patch list equals base + candidate; file hashes were not compared, and ZGW_OMO_BIN may name another engine.
- Whether work-broken-card has an unavoidable watcher wait of 20 s or more (longWait left null).
- Whether a gateway attached to a used engine is affected by sessions left by earlier tests (gateway-host, "yes" assumes not).
- Whether any default-harness test actually triggers a call to the 8700 fallback (obstacle 2).
- schema-update packaged test: 3 starts is read from fixtures/schema-update-handoff.ts:189, 263, 283, not observed.
- Judgment call: fixtures that start omo without a bridge are recorded as starter "engine" (startTerminalWorld).
