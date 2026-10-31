# Full test:mutation run (work ad0b0974)

- Date: 2026-10-31 17:10-17:29 KST. Clean environment (`env -i` with HOME, USER, LOGNAME, TMPDIR, PATH), `bun run heavy mutation`,
  `ZGW_OMO_BIN` = candidate `5.1.51-zgw.2`, `ZGW_MUTATION_TOTAL_S=7200`, fresh random seed per file. Raw per-file
  results: `mutation-full/` (home paths written as `~`, temp paths as `<tmp>`).
- Result: `MUTATION_RUN files=130 passed=124 failed=6 timedOut=0 notRun=0 seconds=1097`.

## engine-5151-failover (the file this work changed)

Seed `547871016`: 10/11 killed. Every one of the six new long-context regions was killed; the survivor is in the
provider-failover region from work 3ca0f87f (bug 240).

| Patch | Operator | Result |
| --- | --- | --- |
| omo-5.1.51-provider-failover.patch | one-m-phrase-dropped | killed |
| omo-5.1.51-provider-failover.patch | summary-request-id-reused | killed |
| omo-5.1.51-provider-failover.patch | summary-affinity-dropped | killed |
| omo-5.1.51-provider-failover.patch | logical-flip | SURVIVED |
| omo-5.1.51-provider-failover.patch | original-dropped | killed |
| omo-5.1.51-compaction-long-context.patch | equality-flip | killed |
| omo-5.1.51-compaction-long-context.patch | legacy-check-negated | killed |
| omo-5.1.51-compaction-long-context.patch | sonnet-minor-ignored | killed |
| omo-5.1.51-compaction-long-context.patch | equality-flip | killed |
| omo-5.1.51-compaction-long-context.patch | remaining-sonnets-dropped | killed |
| omo-5.1.51-compaction-long-context.patch | equality-flip | killed |

A separate scratch check applied all 19 mutants of the six long-context regions: 19 killed
(`long-context-mutants-exhaustive.json`).

## Failed files

| File | Seed | Result | Cause | Same seed on origin/dev `c22797c4` copy |
| --- | --- | --- | --- | --- |
| engine-5151-failover | 547871016 | 1 survivor (failover.js `selectError !== null &&` -> `||`) | new bug 240 | survives (8/9) |
| fresh-install-check | 1955450512 | 19/20 | new bug 241 | survives (19/20) |
| schema-guard | 1146744632 | 15/16 (`>` -> `>=` inside a message string) | new bug 242 | survives (15/16) |
| harness-mcp-isolation | 560609296 | control failed ("omo bridge exited before ready") | known bug 228 | not re-run |
| rpc-host-gc | 1405690920 | control slow 1065 ms | known bug 239 | not re-run |
| version | 1817585824 | control killed (default-compat-pin-is-reported) | known bug 229 | not re-run |

None of the failing regions is in a file or region this work changed.
