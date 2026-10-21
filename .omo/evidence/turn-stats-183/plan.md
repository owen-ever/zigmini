# Completed-turn statistics: implementation and evidence

## Source and ownership

- Work: 4e82ccb4, command 1; improvement 183.
- Base: origin/dev a547f246ff9a787bee9795b173dc2700424f7930.
- Workspace: ~/Developer/zigmini-tps-4e82ccb4.
- Integration order: common rules 181, compaction 784504a7, then TPS.
- Engine lane owns a new TPS patch and engine-specific fixtures/tests only.
- Parent owns gateway protocol, persistence/binding, bridge checks, documentation,
  manifest integration, final checks, commits and dev integration.
- Web lane owns web files and turn-stats-web tests.
- Android lane owns Android implementation and associated tests.
- No release version, production link, production database, or phone changes.

## Wire contract

The engine emits structured RPC extension events, not UI notifications:

- `zgw.turn_started`: `{version: 1, turnId: string}`.
- `zgw.turn_stats`: `{version: 1, turnId: string,
  finalMessageTimestamp: number, finalMessageIndex: positiveInteger, stats: TurnStats}`.
- `TurnStats`: optional finite `tokensPerSecond`, `modelDurationMs`,
  `cacheHitPercent`. Rates and durations must be positive. Cache percentage
  is between 0 and 100 inclusive; missing cache usage is unknown.
- The gateway binds the native turn to its registered session and the final
  assistant message by timestamp and one-based assistant position. The position
  prevents two same-millisecond messages from sharing a target. It persists `message.stats` with
  `{itemId, messageSeq, turnId, stats}` once.
- A display attaches only to the matching completed answer, never the latest
  arbitrary answer. Conversation identity remains in the envelope.
- No statistics enter answer text, copy/reference payloads, or notifications.

## Verification gates fixed before implementation

| Scenario | Target and command | Input and pass criteria | Owner/evidence |
| --- | --- | --- | --- |
| Engine semantics | `bun test test/unit/engine-turn-stats.test.ts` | Controlled monotonic clock; text/thinking/tool deltas, hidden reasoning, tool loops, missing usage, sub-500ms windows, error/abort. Preserve TUI behavior and exclude tool wall time. | Engine lane; bounded source mutations and unit output |
| Native propagation | `bun test test/contract/turn-stats.contract.test.ts` with explicit candidate | Real engine, bridge and gateway; structured event reaches stored HTTP/WS data, no notify prose. Subscribe before trigger, bounded timeout. | Parent; candidate hashes and contract output |
| Identity/replay/concurrency | `bun test test/unit/turn-stats.test.ts` and native contract | Duplicate events, stale sessions, two sessions, restored history and gateway-authored reports. Exactly one correct row; no cross-binding. | Parent; unit and contract evidence |
| Web surface | Web guards plus actual desktop/mobile browser | Completed and missing/invalid stats, replay, copy text and narrow viewport. Readable separate metadata, no blank card/overlap. | Web lane plus parent actual QA |
| Android surface | `./android/build.sh test` and owned emulator | Live/history stats, two gateways, ordinary chat and copy behavior. Matching completed answer only. | Android lane plus parent actual QA |
| Final integrated tree | `bun run test:all`; Android build; fixed security gate; `bun run test:mutation` | Common rules, compaction and TPS combined. Explain pre-existing failures without weakening tests. At least 20% new guard cases exercise real bounded random source mutations. | Parent; final source SHA, seeds, killed/survived counts |
| Independent review | Standalone gate review after parent QA | Review the exact final source and captured evidence. Resolve findings before dev merge/push. | Independent reviewer |

Use existing authenticated subscriptions only. Initial live generation budget:
at most three calls, 120 seconds and 512 output tokens each. No metered fallback.
If final engine bytes differ, repeat only the affected evidence with the same
bounded budget and record the cause.

Every heavy command uses the shared heavy-slot wrapper with runtime home
variables unset. Each run has a timeout and asynchronous completion subscription.
Inspect memory and disk before/after heavy runs. Stop owned gateway, bridge,
engine, browser and emulator processes and remove temporary runtime roots.
Keep source, candidates and sanitized evidence. No heavy slot is held while
waiting for compaction.

## Current evidence

- Remote dev SHA confirmed by `git ls-remote`.
- Original TPS builtin uses a 500ms generation threshold, first-to-last delta
  timing except hidden reasoning, and sums assistant timing across tool loops.
- RPC `extension_events` already has a structured forwarding path.
- Implementation and behavior checks are pending.
