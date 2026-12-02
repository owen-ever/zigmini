# Todo 20 independent verification, attempt 4 (manual QA matrix)

Verifier: omo senpi-task child st_01a22b7a (claude-opus-5-5), 2026-12-02. Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20,
HEAD 3d7344f8, attempt 4 uncommitted. All 29 files in attempt-4/doneclaim.json sourceSha256 match the worktree before and after this run.

**Verdict: confirmed (confidence 0.9).** V3-1 is fixed at the cause: with ZGW_TAILSCALE_ROOT the lookup stays inside the root, the preload sets an empty owned root, and guardSpawn hands it to every child whatever env a test builds and refuses a gateway/bridge/maintenance child that could still reach a real CLI. Under a deny-exec sandbox with a developer PATH and the default test env, the attempt-3 bytes reach the real CLI 35 times in the affected files, 4 times in the unit set and 168 times in the contract set; the final bytes 0 times everywhere, with no per-file change needed. Production lookup order is unchanged without a root. V3-4 (PATH never changes) reproduces fail-first deterministically; V3-5 docs say the access.json host in both languages. Every attempt-1..3 confirmed case holds (no browser-facing byte changed). No contract failure is introduced by todo 20. All gates pass; findings are info/low and non-blocking.

## Trees and method
- `fin` (final bytes): `git clone --shared` of the worktree at 3d7344f8 plus every modified and untracked file; equals attempt-4/doneclaim.json (29/29).
- `a3` (attempt-3 bytes): the same, with the 8 files attempt 4 changed put back. 3 of them (test/preload.ts, test/fixtures/isolated-home.ts,
  test/unit/isolated-home.guards.ts) are 3d7344f8 bytes; the other 5 are not in any git object or worktree, so they were rebuilt by
  reversing the executor's exact `rep(path, [(old, new)])` pairs from its session log (probes/rebuild-a3.py.txt). All 26 files equal
  attempt-3/doneclaim.json.
- `base`: clean 3d7344f8 (for the contract failures that are not introduced by todo 20).
- `a3n`: a3 plus the final isolated-home and gateway-hosts guard files (new-guard fail-first). `a3p` / `finp`: a3 / fin plus the verifier probe.
- **Every** test, gateway, mutation, engine build and tsc command ran inside the deny-exec sandbox (probes/heavy4.sh.txt), never outside it:
  `(deny process-exec ...)` for /opt/homebrew/Cellar/tailscale, /opt/homebrew/bin/tailscale, /usr/local/bin/tailscale and Tailscale.app, each
  tagged `T20V4:<run label>` so the kernel log attributes every denial to its run even with runs in parallel. One exception:
  `(allow process-exec (literal "/bin/ps") (with no-sandbox))` - ps is setuid, a sandboxed process cannot exec it, and the owned-process
  cleanup of the harness needs it. Unlike the executor's profile, `sandbox-exec` and `document-reader` get **no** exception: a child that
  escaped this sandbox could also escape the tailscale deny. Product code that applies its own sandbox therefore fails here
  (`sandbox_apply: Operation not permitted`, macOS refuses nesting); those failures are identical on attempt-3 and final bytes.
- Env: `env -i` HOME/USER/LOGNAME/SHELL/TMPDIR/LANG, PATH = nvm node, /opt/homebrew/bin, /usr/local/bin and system dirs (a developer PATH on
  which the real CLI is found), **no ZGW_TAILSCALE_ROOT** (the default `bun run test:all` env), own engines (rev-3 573cc742b3b2b259/70288,
  rev-7 020d94c37a670090/70288, built from the read-only shared stock into an own `zgw-contract-engine` cache).
- Calibration: an inert stub denied by a tagged profile appears in the kernel log with its tag; `/bin/ps` and nested `sandbox-exec` are refused
  inside a plain profile (out/calibration.txt).
- Heavy slots: see verify-attempt-4.json `launchers` (per run, from each log's pre-check line); every run after main's command_seq 357 note used the origin/dev heavy-dev launcher

## surfaceEvidence
| id | criterion | surface | exact invocation (inside heavy4.sh: env -i, deny-exec sandbox, perl alarm, heavy slot) | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | V3-1 fail-first, affected files | real isolated gateways/bridges started by the 11 affected files | `bun test test/unit/enroll.test.ts test/unit/app-download.test.ts test/contract/{startup-generations,update-restart-continuity,housekeeping,work-question-handoff,agent-collaboration-gaps-restart,notification-activation-native,question-notifications,schema-update-handoff,gateway-host}.contract.test.ts` on a3 and fin | PASS: 35 -> 0 denied, 59/4 both (known Q-10) | A1 |
| S2 | V3-1 whole sets | every unit and contract file | `bun test test/unit`; `bun test <cb1..cb5>` (129 contract files, executor's split) on a3 and fin | PASS: units 4 -> 0, contracts 168 -> 0 denied; no final-only failure | A2, A3 |
| S3 | V3-1 mechanism, V3-4 | verifier probe in the real test process (preload, guardSpawn, product lookup) | `bun test test/probe/t20v4-probe.test.ts` on a3p and finp | PASS: see perCase | A4 |
| S4 | new guards | isolated-home + gateway-hosts guard suites | `bun test test/unit/isolated-home.test.ts test/unit/gateway-hosts.test.ts` on a3n and finp | PASS: a3 19/4, final 23/0 | A5 |
| S5 | contract failures | the final-bytes failing files on clean 3d7344f8 | `bun test <31 files>` on base; bug 131 alone on fin, a3, base | PASS: none introduced by todo 20 | A3, A6 |
| S6 | Aside / attempt-1..3 cases | plan QA on a fresh copy (simulated browser + real engine hold contract) | `bun test test/unit/agent-tool-aside.test.ts test/contract/agent-tool-aside-hold.contract.test.ts` | PASS 71/0 | A7 |

## adversarialCases
| id | criterion | class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | V3-1 | developer PATH with /opt/homebrew/bin, default env (no root) | no real exec | PASS (a3: exec attempted, kernel-denied) | A4 |
| X2 | V3-1 | child env built from scratch / ZGW_* filtered / empty {} | root reaches the child | PASS (a3: none) | A4 |
| X3 | V3-1 | test removes the root then starts a gateway with a dev PATH | refused before start | PASS test_real_tailscale (a3: started) | A4 |
| X4 | V3-1 | a test's own stand-in root (Host contract) | kept | PASS (/t20v4/own kept; Host contract passes in the set) | A4, A3 |
| X5 | V3-1 production | no root: dev PATH, launchd PATH, empty PATH | attempt-3 order | PASS /opt/homebrew/bin/tailscale each (resolution only) | A4 |
| X6 | V3-1 | root '/' | confined | NOT CONFINED (V4-2, info: test-only seam, never set to '/') | A4 |
| X7 | V3-4 | guard cut at 150 ms, next test in the same file | PATH/root unchanged | PASS (a3: changed, reproduced) | A4 |
| X8 | sandbox | executor's no-sandbox exceptions for sandbox-exec/document-reader | not needed for the claim | 0 denied without them (V4-1, info) | A2, A3 |
| X9 | bug 131 | batch neighbour's fixture error | not a todo-20 failure | PASS alone 1/0 on fin, a3, base | A6 |

## Gates on the final bytes
| gate | result |
| --- | --- |
| tsc | exit 0, 0 errors (sandboxed) |
| units | whole unit set 6166/55, 0 denied; failures = attempt-3 set (sandbox) + git-guard noise (alone 38/0) |
| contracts | whole set 472/107, 0 denied; see contracts |
| affectedV31 | 59/4 (known Q-10), 0 denied |
| newGuards | 23/0 |
| planQaFreshCopy | 71/0 |
| rev7PolicyGateRegistry | 2/0 (own 5.1.79-zgw.7) |
| ownershipX3 | 48/0 |
| task16Probes | 16/0 |
| t13t19AndAuthorityGuard | in the whole contract set: every failing test there is one of the classified ones above |
| knownFailures | same 19 names |
| mutation | {"gateway-hosts": "seed 1032450743, 75/75", "isolated-home": "seed 1821182281, 33/33", "agent-tool-aside": "seed 845869777, 298/298", "agent-tool-held": "seed 905134312, 56/56", "t08": "gateway seed 1016593223 20/20, engine seed 1435527370 20/20", "survivors": 0, "sentinels": "new attempt-4 tests that are first killers: 'V3-1 with a root' x4, 'v3-1-a-gateway-or-bridge' x2 (2 of 3 new tests, 67%); changed V2-3/V2-4 guard x5", "deniedExecs": 0} |
| manifestRederive | 16 patches, 83/83, sha256 06dbcc48789d80367a73ae18aa36ea7bb770fb3422456c649e44207a9ddb0880; engine/manifests untouched |
| engines | own rev-3 573cc742b3b2b259/70288 before and after; own rev-7 020d94c37a670090/70288 -> a9b57b14c1f855ff/70289 (the product's prepared marker, as in attempt 2); shared 8672cc4e1b46f927/70291 before and after |
| scan | SCAN |

## Contract failures on the final bytes
- Whole set: attempt-3 471/108 with 168 denied; final 472/107 with 0 denied. Final-only failures: none.
- Known 19: all present, none new or gone. Executor's 44: 43 fail here; provider-process passed on the final bytes (failed on attempt-3 bytes: load flake).
- Executor's 25 others: the rev-7 pair and 21 more fail identically on clean 3d7344f8 in this sandbox; bug 131 passes alone on all three trees (batch noise `inbox_fixture_stopped`); provider-process is the known load flake. No contract failure is introduced by todo 20. 23 of the executor's 25 'others' (incl. the rev-7 pair) fail identically on clean 3d7344f8 in the same sandbox; bug 131 is cross-file noise (alone 1/0 on final, attempt-3 and base); provider-process is the known load flake. Whether those 21 base-failing tests pass outside the sandbox was not checked (rule: nothing outside the sandbox).
- 64 more failures on both trees and base than the executor saw, from this profile's missing sandbox-exec/document-reader exception (30 show sandbox_apply refused in their own block) and environment requirements (T10 TypeScript package, pinned diagram engine).
- Per-test table: out/contracts.json (`rows`, `executorOthers`).

## artifactRefs
| id | kind | path |
| --- | --- | --- |
| A1 | log | logs/aff-a3.filtered.txt, logs/aff-fin.filtered.txt |
| A2 | log/json | logs/units-*.filtered.txt, out/units-compare.json |
| A3 | log/json | logs/cb*-a3.filtered.txt, logs/cb*-fin.filtered.txt, logs/base-failfiles.filtered.txt, out/contracts.json, out/cb*.json |
| A4 | log/test | logs/probe-a3.filtered.txt, logs/probe-fin.filtered.txt, logs/probe-fin2.filtered.txt, probes/t20v4-probe.test.ts.txt |
| A5 | log | logs/newguards-a3.filtered.txt, logs/newguards-fin.filtered.txt |
| A6 | log | logs/held-*.filtered.txt, logs/gitguard-*.filtered.txt |
| A7 | log | logs/planqa.filtered.txt, rev7, ownership-x3, t16-probes, tsc, rederive filtered logs |
| A8 | json | mutation-runs/ |
| A9 | text | sandbox-profiles/, out/calibration.txt, probes/heavy4.sh.txt, probes/rebuild-a3.py.txt |
