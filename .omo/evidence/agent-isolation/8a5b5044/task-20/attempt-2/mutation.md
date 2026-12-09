# Todo 20 attempt 2 mutation (local only, not CI)

All runs: fresh random seeds, `bun run heavy mutation` in a clean env, worktree = final product bytes. Records: mutation-runs/*.json.

| Suite | Run | Seed | Candidates | Fixed (always run) | Killed | Survivors |
| --- | --- | --- | --- | --- | --- | --- |
| agent-tool-aside | mut-aside | 1656111787 | 276 | 12 script-text | 282/288 | 6 (guards added, below) |
| agent-tool-aside | mut-aside-2 (final) | 1415781699 | 276 | 12 script-text | 288/288 | 0 |
| agent-tool-held | mut-held (final) | 187761643 | 55 | 1 signal-drop | 56/56 | 0 |
| gateway-hosts (new) | mut-hosts | 1324410564 | 34 | - | 33/34 | 1 (guard added) |
| gateway-hosts | mut-hosts-2 (final) | 1502056859 | 34 | - | 34/34 | 0 |
| agent-isolation-t08 (credentialPath region) | mut-t08 (final) | gateway 549266679 / engine 1991848851 | 104 / 126 (suite samples 20 each) | - | 20/20, 20/20 | 0 |

Survivors of the first runs were real gaps in the guards (no EQUIVALENT added, no assertion weakened):
- script text `localName` -> `tagName`: differs only for prefixed XML elements; the simulator gained `prefix` (tagName `svg:a`) and a guard
  clicks a prefixed SVG /login link in an XHTML page (protected_target).
- `portOf` default 80/443 (shift, flip): guards with gateway origins that carry 443 on http and 80 on https.
- `loopbackHost` early `return false` (flip, deletion): guards send non-loopback, non-gateway hosts to gateway ports (allowed).
- access.json `typeof url === "string" && URL.canParse(url)` -> `||`: an array url passes canParse by coercion; the guard lists it.

V20-7: the Stop signal hand-off now lives in asideExecutor (agent-aside-tool.ts, held regions + guard); the fixed signal-drop mutant
(`adapter.invoke(deps.context(), params, signal)` -> without signal) is killed by the executor guard in every run. agent-control registers
`execute: asideExecutor(...)` and passes no arguments itself (its wiring stays covered by the real-engine contract F6). The browser script
text is covered by 12 fixed text mutants run every time (in-page gate x4 lines, hash route, bind and identity compare, base target, link
ancestor walk, nested-link check, xlink href, localName, navigate catch, open identity, closeTab): all killed.

New tests in attempt 2: 13 (6 Aside unit guards, 1 held guard, 5 gateway-host guards, 1 real-gateway contract) plus the Aside contract's
dev-server case; mutation sentinels: the 12 guards = 92% (>= 20%), reaching the new wiring (clickRefusal unbound, navigate close,
asideExecutor signal, GatewayHostGuard, isProtectedUrl port rule).

## After the scan-literal fix (final bytes)
| agent-tool-aside | mut-aside-3 | 1958515058 | 276 | 12 | 288/288 | 0 |
| gateway-hosts | mut-hosts-3 | 246266243 | 34 | - | 34/34 | 0 |

## Tailscale amendment
| gateway-hosts | amend-mut-hosts | 1539577595 | 42 | - | 41/42 | 1: parseTailscale dummy port 1 -> 2, proven equivalent (hostname of the URL does not depend on its port), added to EQUIVALENT with that reason |
| gateway-hosts | amend-mut-hosts2 (final) | 1270535892 | 41 (+1 excluded) | - | 41/41 | 0 |
