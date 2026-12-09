# task-1 E2 mutation

Command (exit 0): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy mutation -- bun run test:mutation agent-isolation-t01` with `ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation-runs` (log `logs/r9-mutation-t01.log`).

- Fresh random seed **1221841455**, sample 20 of 138 candidates (116 before the change; the new regions add the not-provided mapping, `adapterReadyOf`, and the adapter `relocation_target`/`owned_thread` case). **Killed 20/20, survivors 0, excluded 0**, 1706 ms. Replay with `ZGW_MUTATION_SEED=1221841455`. Runner JSON: `mutation-runs/2026-11-21T125353.123Z-agent-isolation-t01-seed1221841455.json`.
- The sample hit the new `adapterReadyOf` line (equality flip, killed by T01-F), and the new 5.1.79 guard killed a `heldToolRequest` number shift.
- Sentinel share: there are 4 new test cases (3 guards in test/unit/agent-isolation-t01.guards.ts, which the mutation run executes, plus 1 test in agent-tool-catalog.test.ts). 3 of the 4 are mutation sentinels (75%, at least 20% required). The adapted existing tests (routes guard, T01-H, adapters session-list guard, registry contract) are not counted as new.

| Mutant | Operator | Killed by |
| --- | --- | --- |
| src/agent/tool-catalog.ts:399 | statement-deletion | T01 metadata_only |
| src/agent/tool-catalog.ts:230 | literal-swap | T01 identity |
| src/agent/tool-catalog.ts:261 | boolean-flip | T01-F |
| src/agent/tool-catalog.ts:225 | equality-flip | T01 identity |
| src/agent/tool-catalog.ts:309 | boolean-flip | T01 status |
| src/agent/tool-catalog.ts:309 | statement-deletion | T01 status |
| src/agent/tool-catalog.ts:226 | equality-flip | T01 identity |
| src/agent/tool-catalog.ts:195 | statement-deletion | T01 identity |
| src/agent/tool-catalog.ts:307 | number-shift | T01 status |
| src/agent/tool-catalog.ts:306 | equality-flip | T01 status |
| src/agent/tool-catalog.ts:230 | literal-swap | T01 identity |
| src/agent/tool-catalog.ts:375 | number-shift | T01 5.1.79 new |
| src/agent/tool-catalog.ts:394 | logical-flip | T01-A |
| src/agent/tool-catalog.ts:156 | equality-flip | T01-F |
| src/agent/tool-catalog.ts:194 | number-shift | T01 identity |
| src/agent/tool-catalog.ts:394 | equality-flip | T01 reload |
| src/agent/tool-catalog.ts:373 | equality-flip | T01 held call |
| host/omo-bridge/agent-tool-adapters.ts:291 | statement-deletion | T01 routes |
| src/agent/tool-catalog.ts:195 | logical-flip | T01 identity |
| src/agent/tool-catalog.ts:264 | boolean-flip | T01 execution |
