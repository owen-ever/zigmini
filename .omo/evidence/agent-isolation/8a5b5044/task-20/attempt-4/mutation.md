# Todo 20 attempt 4 mutation (local only, not CI; every run under the deny-exec sandbox, 0 denied tailscale execs)

| Suite | Seed | Candidates | Killed | Survivors |
| --- | --- | --- | --- | --- |
| agent-tool-aside | 959664810 | 282 (+16 fixed) | 298/298 | 0 |
| agent-tool-held | 998295217 | 55 (+1 fixed) | 56/56 | 0 |
| gateway-hosts (first) | 1852927118 | 77 | 73/77 | 4, all in the new confined lookup (below) |
| gateway-hosts (final bytes) | 1498212585 | 75 (+1 EQUIVALENT) | 75/75 | 0 |
| isolated-home (first) | 537017685 | 33 | 33/33 | 0 |
| isolated-home (final bytes) | 459024578 | 33 | 33/33 | 0 |
| agent-isolation-t08 | 478106457 / 293395722 | 104 / 126 (20 each) | 19/20, 20/20 | 1, pre-existing (below) |

- The 4 lookup survivors (src/cli/access.ts tailscaleBin): the empty-root branch duplicated the root-filtered path and the filter
  had no direct guard. Fixed by folding both into one expression (`root ? filtered PATH : PATH`) and a guard row set that calls the
  lookup directly: stand-ins in the root and in root/bin are found, one outside the root is not, an empty PATH finds nothing, and
  without a root the PATH decides. No EQUIVALENT added.
- t08 survivor: unnamedCovers in host/omo-bridge/agent-tool-adapters.ts (todo-16 code, unchanged since 3d7344f8), the same line reported
  in attempt 3 (statement deletion this time). Only the t16 guards test it; outside todo 20, not changed.
- New tests in attempt 4: 3 (isolated-home V3-1 x2, gateway-hosts V3-1 lookup), all mutation sentinels (100%), reaching the new wiring
  (assertNoRealTailscale, guardSpawn root hand-off, tailscaleBin root confinement). The V2-3/V2-4 guard was changed (V3-4), not added.
