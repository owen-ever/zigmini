# Full test:mutation run (work 3ca0f87f)

- Date: 2026-10-31 14:13-14:30 KST. Clean environment, `ZGW_OMO_BIN` = candidate `5.1.51-zgw` (six-patch build,
  before bug 237), `ZGW_MUTATION_TOTAL_S=7200`, fresh random seed per file. Raw per-file results: `mutation-full/`.
- Result: `MUTATION_RUN files=130 passed=124 failed=6 timedOut=0 notRun=0 seconds=999`. check-omo ran at the same time
  for the first five minutes (two heavy slots).

| File | Result | Cause | Related to this work |
| --- | --- | --- | --- |
| engine-5151-failover | pass 5/5 (six-patch build) | - | new file |
| cli-setup | 1 survivor | known bug 232 | no |
| harness-mcp-isolation | control failed | known bug 228 (socket path length) | no |
| version | control killed | known bug 229 (guard expects 5.1.44) | no |
| engine-install | 15/16, survivor `agentDir && version === pin.omo` logical flip | new bug 238; same seed survives on an origin/dev copy | no |
| private-git-scope | control slow 512 ms under load | re-run alone: 9/9 pass | no |
| rpc-host-gc | control slow ~1 s | new bug 239; origin/dev copy fails once and passes once | no |

After bug 237 (seventh patch, `agent-session.js` only) the affected file was re-run:
`engine-5151-failover` seed 1711708026, 9/9. No other mutation file reads the 5.1.51 patches.
