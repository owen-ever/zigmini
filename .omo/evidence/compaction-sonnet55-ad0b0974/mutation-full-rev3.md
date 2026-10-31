# Full test:mutation run, revision 3 (work ad0b0974, command 2)

- Date: 2026-10-31 17:47-18:01 KST. Clean environment, `bun run heavy mutation`, `ZGW_OMO_BIN` = candidate `5.1.51-zgw.3`,
  `ZGW_MUTATION_TOTAL_S=7200`, fresh random seed per file. Other works ran mutation commands on this Mac at the same time.
  Raw per-file results: `mutation-full-rev3/` (home paths written as `~`, temp paths as `<tmp>`).
- Result: `MUTATION_RUN files=130 passed=120 failed=10 timedOut=0 notRun=0 seconds=845`.

## engine-5151-failover (the file this work changed)

Seed `1261937854`: 18/19 killed. Every sampled long-context mutant was killed; the survivor is in the provider-failover
region (bug 240). A separate scratch check applied all 33 mutants of the 14 long-context regions: 33 killed
(`rev3-long-context-mutants-exhaustive.json`).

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
| omo-5.1.51-compaction-long-context.patch | sonnet-order-reversed | killed |
| omo-5.1.51-compaction-long-context.patch | main-before-newest-sonnet | killed |
| omo-5.1.51-compaction-long-context.patch | failover-comparison-flip | killed |
| omo-5.1.51-compaction-long-context.patch | block-skip-dropped | killed |
| omo-5.1.51-compaction-long-context.patch | first-block-overwritten | killed |
| omo-5.1.51-compaction-long-context.patch | blocked-cause-dropped | killed |
| omo-5.1.51-compaction-long-context.patch | first-cause-dropped | killed |
| omo-5.1.51-compaction-long-context.patch | tried-ignored | killed |
| omo-5.1.51-compaction-long-context.patch | tried-not-recorded | killed |
| omo-5.1.51-compaction-long-context.patch | logical-flip | killed |
| omo-5.1.51-compaction-long-context.patch | first-overwritten | killed |

## Failed files

| File | Seed | Result | Cause | Same seed on origin/dev copy |
| --- | --- | --- | --- | --- |
| cli-setup | 1057451143 | 19/20 (`code === 0` -> `code === 1`) | known bug 232 | not re-run |
| engine-5151-failover | 1261937854 | 18/19 (failover.js selectError condition) | bug 240 | same line as the first run (c22797c4 copy) |
| engine-install | 442549448 | 15/16 (`&&` -> `||` schema precheck) | known bug 238 | not re-run |
| fresh-install-check | 1257630697 | 19/20 (line 66 deleted) | bug 241 | same line as the first run (c22797c4 copy) |
| harness-mcp-isolation | 1481583096 | control failed | known bug 228 | not re-run |
| persona-history | 781597567 | 14/15 (persona-control.ts:104 `&&` -> `||`) | new bug 243 | survives on `d42caa4e` copy (14/15) |
| private-strings | 2032394165 | 19/20 (private-strings.ts:165 `true` -> `false`) | new bug 244 | survives on `d42caa4e` copy (19/20) |
| rpc-host-gc | 1212099030 | control slow 1025 ms | known bug 239 | not re-run |
| schema-guard | 1534799115 | 15/16 (`>` -> `>=` in a message) | bug 242 | same line as the first run (c22797c4 copy) |
| version | 1081239476 | control killed | known bug 229 | not re-run |

None of the failing regions is in a file or region this work changed.
