# Todo 20 attempt 3 mutation (local only, not CI)

Fresh random seeds, `bun run heavy mutation`, clean env with a PATH that has no tailscale and an owned empty ZGW_TAILSCALE_ROOT. Records: mutation-runs/.

| Suite | Run | Seed | Candidates | Fixed | Killed | Survivors |
| --- | --- | --- | --- | --- | --- | --- |
| agent-tool-aside | m-aside | 1981324981 | 282 | 16 script-text | 296/298 | 2 (V2-6 block: a redundant return, an untested `&&`) |
| agent-tool-aside | m-aside2 (final product bytes) | 756716108 | 282 | 16 | 298/298 | 0 |
| agent-tool-held | m-held (file unchanged since) | 152841240 | 55 | 1 signal-drop | 56/56 | 0 |
| gateway-hosts | m-hosts | 180392955 | 73 | - | 72/73 | 1 (type-only `Parameters<...>[0]`) |
| gateway-hosts | m-hosts2 | 278390330 | 72 | - | 72/72 | 0 |
| gateway-hosts | m-hosts3 (final bytes, after the field rename) | 1201218037 | 72 (+1 EQUIVALENT) | - | 72/72 | 0 |
| agent-isolation-t08 | m-t08 | 1258138477 / 147128226 | 104 / 126 (20 each) | - | 19/20, 20/20 | 1 (pre-existing, below) |
| agent-isolation-t08 | m-t08b (final) | 1169155943 / 1922521344 | 104 / 126 | - | 20/20, 20/20 | 0 |

How the survivors were handled (no EQUIVALENT added, no assertion weakened):
- V2-6 `return refuse("protected_target")` deletion: the code had two returns of the same value; restructured so one return serves both, the
  close sits inside `if (post !== "ok")`. `&&` -> `||`: guard rows added (a work tab a click moves to another site is suspended, not closed; a
  borrowed tab landing on /login is never closed).
- `agentTargets(ports: Parameters<typeof gatewayPortList>[0])` -> `[1]`: a type position with no runtime effect; replaced by a named
  `GatewayPorts` interface, so there is no number to mutate.
- t08 survivor: `unnamedCovers` in host/omo-bridge/agent-tool-adapters.ts (todo 16 code, file unchanged since 3d7344f8): `owned_session ||
  owned_thread` -> `&&`. Not equivalent. Pre-existing and outside todo 20: applied by hand on clean 3d7344f8 and on the final tree, the t08
  guards pass (26/0) and the t16 guards kill it (2 fail); logs/t08-survivor-manual.txt. The t08 suite's region overlaps code only the t16
  guards test. Not changed here (another lane's suite); follow-up for the orchestrator.
- The accepted EQUIVALENT (parseTailscale dummy port) still matches a candidate: tailscaleName keeps only a plain hostname.

Redaction: two gateway-hosts records (seed180392955, seed278390330) quoted the source line that read the old field (named like the macOS
multicast-DNS suffix) through `names.`, which the scanner's internal-host rule reads as a host name. Only that identifier was replaced by `names.<machine-names field, then named local>`;
the field is now `machine`.

New tests in attempt 3: 12 (Aside guards V2-2, V2-6; gateway-host guards V2-1 x2, V2-5, V2-3/V2-4, V2-7; Host contract variants launchd,
hang-wrapper, bad-dns; Aside contract V2-1 owner-domain and tailscale-serve) plus 4 more ports in the Aside contract's dev case. Mutation
sentinels: the 7 guards = 58% (>= 20%), reaching the new wiring (agentTargets, gatewayHostNames, gatewayPortList, tailscaleBin,
systemTailscaleAsync, tailscaleName, freshTailscale, the label/submitter bind via 4 new fixed script-text mutants, the click close).
Manual mutant M-O (agent-control passes only the web port) is killed by the real-agent-control contract (logs/manual-mutant-MO.txt).
