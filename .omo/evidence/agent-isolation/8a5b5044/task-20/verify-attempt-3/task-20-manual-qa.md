# Todo 20 independent verification, attempt 3 (manual QA matrix)

Verifier: omo senpi-task child st_01a22b7a (claude-opus-5-5), 2026-12-01. Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20, HEAD 3d7344f8,
attempt 3 uncommitted. All 26 files in attempt-3/doneclaim.json sourceSha256 match, before and after this run.

**Verdict: needs-fix (confidence 0.8).** V2-1 through V2-7 are fixed at the cause. Each one fails first on the attempt-2 bytes and passes on the final bytes with
the same inputs, on the real Aside browser, the real engine with the real agent-control, and a real isolated gateway. Every attempt-1 and attempt-2 confirmed
case still holds. One blocking defect is new: **V3-1** — the test suite now runs this Mac's real tailscale CLI, and a PATH without tailscale no longer stops it.
This verification measured that and was itself affected once (see Disclosure). Findings are in verify-attempt-3.json.

## Trees and method
- `a2` (attempt-2 bytes): 3d7344f8, the six changed product files rebuilt from this verifier's attempt-2 session log, and the unchanged files. All 12 product
  hashes equal attempt-2/doneclaim.json. Attempt-3 tests and fixtures are on top.
- `fin`: worktree files incl. tracked .omo. `diff -rq` against the worktree: identical.
- `fing`: git clone --shared at 3d7344f8 plus the 26 files.
- `fing-ts`: fing with 8 test-harness env filters keeping ZGW_TAILSCALE_ROOT (out/fing-ts-harness-delta.diff).
- `fing-ti`: fing-ts with a test preload that adds the owned empty root to every env a test passes to Bun.spawn/spawnSync. Product bytes are the final bytes in
  every copy. Measured effect of the preload: 2 kernel-denied tailscale execs without it, 0 with it (out/leak-measure.txt).
- Every heavy run used PATH without tailscale (bun Cellar dir, system dirs, nvm node), ZGW_TAILSCALE_ROOT pointing at an owned empty folder, a clean env -i,
  `bun run heavy`, perl alarm, and df and fseventsd checks. A machine-wide 0.1 s process sampler recorded any tailscale process (logs/*.tshits; the counts are
  in each filtered log).
- Engines: own rev-3 (5.1.79-zgw.3, patches of 47607f41) and rev-7 (5.1.79-zgw.7), built from the read-only shared stock into the own cache. The shared engine
  digest is unchanged.

## surfaceEvidence
| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | V2-1, V2-2, V2-6, V20-1..3 | **real Aside browser**: production AsideAdapter, persistent `aside repl`, pages on the LAN address, a dev server and a front name `<random>.localhost` on 127.0.0.1, a gateway-port stand-in | `bun probes/real-aside-v3.ts.txt <a2\|fin>` (same inputs) | PASS (a2 fails, final refuses), with V3-2 noted | A1, A2 |
| S2 | V2-1 through the real agent-control | real engine 5.1.79-zgw.3 + candidate patches, bridge harness, fake CLI on the simulated browser | `bun test test/contract/v3-aside-proxy.contract.test.ts -t V3PROBE` in probe copies of a2 and fin | PASS: a2 opens https://<name>/ and reads the admin marker for owner-domain, access.json tailscale and the Tailscale name read by `freshTailscale` from a CLI stub; final refuses every scheme/port incl. :8443 and `<NAME>.:8700`, a dev port opens | A3 |
| S3 | V2-3, V2-4, V2-5, Host guard | executor Host contract (5 Tailscale variants) on a real isolated gateway | `bun test test/contract/gateway-host.contract.test.ts` on a2 and fin | PASS: a2 2/3 (launchd, hang-wrapper, bad-dns fail), final 5/0 | A4 |
| S4 | V2-4, V2-5, Host bypass forms | verifier Host probe on a real isolated gateway | `VP_TS=<stub\|none\|hang-wrapper\|bad-dns> bun test test/contract/v2-host-probe.contract.test.ts` on a2 and fin | PASS: wrapper startup 20473 -> 3123 ms; malformed name: a2 exits before listening, final starts and answers 403; all attempt-2 rows identical | A5 |
| S5 | split rule, cache, V2-5, EQUIVALENT | `bun probes/rule-probe.ts.txt fin` (in-memory Tailscale runs) | see artifact | PASS, with V3-3 noted | A6 |
| S6 | V3-1 (test isolation) | the product's systemTailscaleAsync and two gateway-starting unit files, under a kernel sandbox that denies exec of every real tailscale location | `sandbox-exec -f probes/no-tailscale.sb.txt bun probes/ts-default-env.ts.txt fin`; `SB=1 heavy.sh <fing\|fing-ti> ... enroll.test.ts app-download.test.ts` + `log show` | **FAIL (V3-1)**: default env attempts `/opt/homebrew/bin/tailscale` (EPERM); 2 denied execs uninstrumented, 0 instrumented | A7 |
| S7 | t08 survivor claim | manual mutant `owned_session \|\| owned_thread` -> `&&` | `bun test test/unit/agent-isolation-t08.test.ts` and `-t16.test.ts` on clean 3d7344f8 and final | CONFIRMED: t08 26/0 on both (survives), t16 19/2 on both (killed) | A8 |
| S8 | plan QA | heavy test | `bun test test/unit/agent-tool-aside.test.ts test/contract/agent-tool-aside-hold.contract.test.ts` | PASS: final (fresh copy) 71/0; a2 67/4 | A9 |

## adversarialCases
| id | criterion | class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | V2-1 | front name in a real browser (owner domain from access.json), case + trailing dot | refused, 0 requests | PASS (a2: opened, page served) | A1, A2 |
| X2 | V2-1 | dev page linking to / redirecting to the front name | link refused before dispatch; redirect landing closed, no read | PASS (the redirect itself reaches the name: page-initiated) | A1 |
| X3 | V2-1 | https on a gateway port via a machine name (127.0.0.1, localhost, interface address, <machine>[dot]local) | protected | PASS | A6 |
| X4 | V2-1 | IDN front name (Unicode in access.json, punycode URL), other ports, wss | protected | PASS | A6 |
| X5 | V2-1 | front name that is also an interface address | executor risk 1: machine name, gateway ports only | as stated (V3-5) | A6 |
| X6 | V2-1 | stale cached names after an access.json change / Tailscale rename | agent rule follows the gateway | **gap <= 30 s / <= 60 s (V3-3)** | A6 |
| X7 | V2-1 | Tailscale name from the CLI (not access.json) through agent-control | refused | PASS (stub run by freshTailscale) | A3 |
| X8 | V2-2 | label for= a submit with formaction to /login or the gateway; label wrapping a submit | refused before dispatch | PASS, 0 hits (a2: /login and gateway hit) | A1, A2 |
| X9 | V2-2 | benign submit with formmethod=post | still clicks | PASS (POST reached) | A1 |
| X10 | V2-6 | click that redirects an owned tab to /login | tab closed, receipt | PASS `clicked_to_protected:closed` (a2: tab left) | A1, A2 |
| X11 | V2-6 | page-JS click that lands an owned tab on the gateway port | tab closed | **FAIL (V3-2)**: origin_changed, tab open on the gateway page until shutdown | A1 |
| X12 | V2-3 | ZGW_TAILSCALE_ROOT abuse in production | none | PASS: the plist env is a fixed list plus the owner's own config; PATH is searched first anyway, so the variable grants nothing PATH does not | - |
| X13 | V2-4 | wrapper whose child holds stdout | <= ~3 s | PASS 3.1 s | A5 |
| X14 | V2-5 | malformed or odd DNS names | names nothing, no throw | PASS (`..` yields `.`, harmless) | A6 |
| X15 | Host guard | attempt-2 alias forms, duplicate Host, absolute-form, ws alias | unchanged | PASS (identical rows) | A5 |
| X16 | test isolation | a test env without the root reaches the real CLI | never | **FAIL (V3-1)** | A7 |

## Executor-stated residual risks
1. A front name that is an interface address stays a machine name. True (X5).
2. A proxy name that is neither in access.json nor Tailscale gets forbidden_host. True (attempt-2 rows: alias 403).
3. The Tailscale name is read at most once a minute. True. The access.json side lags by up to 30 s, which the executor does not state (V3-3).
4. JS popups and `<a ping>` are page-initiated. True. Also, a page-JS click to another protected origin leaves the owned tab open (V3-2).

## Disclosure
During my first unit sweep (git-backed copy, tailscale-free PATH, owned root set), the machine-wide sampler recorded `/opt/homebrew/bin/tailscale status --json`
under 4 pids. At least two of those runs come from my sweep: enroll.test.ts and app-download.test.ts start a gateway with an env built from scratch, which
reaches the real CLI (S6 measures exactly 2 such execs). Another lane was running tests at the same time, so the other two are not attributed. The CLI call is
read-only; no `tailscale serve`, no configuration change. I stopped the chain at once, measured the cause under the kernel sandbox, and ran every later gate in
`fing-ti`. Afterwards: 0 real-binary samples.

## Gates on the final bytes
| gate | result |
| --- | --- |
| tsc | exit 0 |
| plan QA, fresh copy | 71/0 (a2 67/4) |
| units (instrumented git-backed, 372 non-timing) | 6131/3: merge-check, 17/0 alone. First sweep 6046/12: cascade from the V2-3/V2-4 guard's PATH (V3-4); each affected file passes alone |
| timing list alone | all 8 pass |
| contracts b1-b8 | 12/0, 18/0, 32/0, 58/0, 17/1 (hook timeout under load; engine wrapper alone 5/0), 72/2 (diagrams pinned engine, as before), 61/0, 14/2 (my preload overrode the Host contract's stub root, fixed and 5/0 in the probe copy; provider-process alone 1/0) |
| code tools / research+control-native | 4/0 / 46/0 |
| rev-7 policy-gate + registry | 2/0 |
| ownership x3 | 48/0 |
| task-16 probes | 16/0 |
| known failures | 11/19, same 19 names |
| mutation (fresh seeds) | aside 298/298, held 56/56, gateway-hosts 72/72, t08 20/20 + 20/20; sentinels 7/12 (58%) and among the killers |
| manifest re-derive | 16 patches, 83/83, sha256 06dbcc48...0880; engine untouched |
| scan | see verify-attempt-3.json `scan` |

## artifactRefs
| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | json | real Aside run, final bytes | real-aside/real-aside-final.json |
| A2 | json | real Aside run, attempt-2 bytes (same inputs) | real-aside/real-aside-attempt2-bytes.json |
| A3 | json | front-name probe through the real agent-control | contract-evidence/p-fin, p-a2; probes/v3-appended.ts.txt |
| A4 | json/log | executor Host contract, 5 variants | contract-evidence/hc-fin, hc-a2; logs/hostcontract-*.filtered.txt |
| A5 | json | verifier Host probe variants | contract-evidence/hp-fin, hp-a2 |
| A6 | json | rule matrix, IDN, interface-address front name, cache windows, odd DNS names, EQUIVALENT fuzz | out/rule-probe-final.json |
| A7 | text | real-CLI reachability under the default test env; leak measurement | out/tailscale-default-test-env.txt, out/leak-measure.txt, out/sandbox-denials.txt |
| A8 | log | unnamedCovers mutant on clean 3d7344f8 and final | logs/mut16-*.filtered.txt |
| A9 | log/json | plan QA final and a2 | logs/planqa-*.filtered.txt; contract-evidence/planqa-* |
| A10 | log | all gate runs | logs/*.filtered.txt, logs/*summary.txt |
| A11 | json | mutation records | mutation-runs/ |
| A12 | text | probe and runner sources | probes/ |
