# Runtime generation retry guard repair

The `openWaiting` guard now exercises the actual `GenerationRouter` with its injected clock and wait. The test holds the first injected wait, advances the fake clock to one millisecond before the deadline, then releases that wait. The next refusal must wait exactly 1 ms and the following open must succeed. No wall-clock sleep is used.

## Verification

- Focused normal guard: `env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/runtime-generations.test.ts` — exit 0; 25 passed, 0 failed.
- Replay: seed `921744478`, sample 24, candidates 194, budget 120000 ms. Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=921744478 ZGW_MUTATION_COUNT=24 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180-dev/repair/replay HOME=/tmp/zgw-diagrams-repair-runtime-home-921744478 bun run heavy mutation -- bun test test/mutation/runtime-generations.test.ts` — exit 0; 24/24 killed in 12369 ms. The original `src/omo/generations.ts` line 275 `left <= 1` mutant was killed by `bug118-open-waits-with-one-millisecond-left-and-accepts-the-retry` (10 s mutant timeout).
- Fresh sample: seed `1642700391`, sample 24, candidates 194, budget 120000 ms. Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1642700391 ZGW_MUTATION_COUNT=24 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180-dev/repair/fresh HOME=/tmp/zgw-diagrams-repair-runtime-home-1642700391 bun run heavy mutation -- bun test test/mutation/runtime-generations.test.ts` — exit 0; 24/24 killed in 2312 ms.

Mutation JSON outputs are stored in the separate `replay/` and `fresh/` directories. Original failure evidence under `mutation/` was preserved. Temporary runtime homes: `/tmp/zgw-diagrams-repair-runtime-home-921744478` and `/tmp/zgw-diagrams-repair-runtime-home-1642700391`.
