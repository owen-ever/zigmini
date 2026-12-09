# manualQa: todo 30 verify, attempt 1

Paths are relative to `.omo/evidence/agent-isolation/8a5b5044/task-30/verify-attempt-1/` unless they start with `~` or `runs/`
(`runs/` = `~/Developer/zigmini-gateway-wt/.t30-root/runs/`, the executor's records, read only).

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 bytes = doneclaim | brief: worktree bytes match doneclaim.json | files + git | python sha256 of the 78 `sourceSha256` paths; `git rev-parse HEAD^{tree}`; mtimes vs gate 8 start | PASS (78/78, tree 4eabcaf7, nothing newer than 15:31:47) | A-json |
| S2 rev 11 re-derivation | item 1, bug 522 | data (independent applier) | `python3 -I scripts/rederive2.py <worktree> <root> ~/.zigmini/omo/5.1.79 <manifest>` | PASS (170/170 original and patched, 0 unlisted) | A1 |
| S3 rev 10 re-derivation | item 1 | data | same script on `git archive e1f115e9` patches | PASS (99/99) | A2 |
| S4 installer smoke rev 10 vs rev 11 | item 1 | CLI (real engine, `smokeEngine` with compat.json capabilities) | `env -i ... bun scripts/smoke.ts <worktree> <own home> <clone of zgw.10 / zgw.11>` | PASS (rev 10 `engine_capability_missing:agent_tool_authority_binding`, rev 11 SMOKE_OK) | A3 |
| S5 rev 13 simulation | item 1 rebase list | data | dev rev 12 patch list + 16 isolation patches through `rederive2.py` | PASS (38 patches apply; 2 files change) | A4, A5 |
| S6 hand mutants | item 2 | CLI (`bun test` on a clone, baseline then mutant then restore) | `scripts/mut.sh <label> <file> <old> <new> <test>` x8 | PASS (8/8 killed, every baseline green) | A6-A13 |
| S7 Phase 3 catalog | item 3 | CLI (module probe) | `bun scripts/phase3.ts <clone>` | PASS (3 tools not_grantable from every non-MCP source; owner list 7+2) | A14 |
| S8 Phase 3 real engine | item 3 | gate 8 record (rule B) | `AGENT_TOOL_POLICY_GATE` line in `runs/testall-gate8.log:9863` | PASS (not pushed, executions 0; limit: engine answered invalid_params, so the proof is "never in policy", not a policy refusal) | A-gate8 |
| S9 crosswalk spot-check | item 7 | data | `crosswalk-spotcheck.txt` script (22 random rows, seed 20261207) and `crosswalk-status-check.txt` | FAIL for 4/22 sampled rows and 9 over-claimed links (see adversarial X5) | A15, A16 |
| S10 global afterAll hooks | item 6 | CLI (instrumented preload on the clone) | `bun test ./test/unit/gateway-hosts.test.ts ./test/unit/isolated-home.test.ts`; `bun test ./test/unit/agent-isolation-t11.test.ts` | PASS (Tailscale folder 0 files, 0 ms; compile cache 68 files / 1 MB per engine child) | A17, A18 |
| S11 QA-T30-H chained run | item 8 | real registration path | none in the records | FAIL (gap: no chained run; H.md says "composition, not one chained run") | A-H |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behaviour | Verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 engine lacking binding | item 1 | capability spoof / old engine | rev 10 engine refused by the live probe | PASS | A3 |
| X2 guard deletion / logic flip | item 2 | mutation (`&&`->`\|\|`, negation drop, branch forced) | each guard fails on its mutant | PASS | A6-A13 |
| X3 identity mixing | item 3 | another source's key, other owner, MCP key with the same name, case variant | non-MCP keys excluded; MCP grant carries owner+operation, and the engine (agent-isolation patches) matches a grant with an owner only to a call with that owner, so a builtin `computer` call is not covered; `Computer` is a different engine name | PASS | A14 |
| X4 test weakening | item 4 | assertion removal / skip | attachment assertions identical (160 lines, sorted diff empty); code-tools missing input fails (`runs/chk-inputs-pkg.log`), negative capability guards kept (t02:550, t16:602) | PASS | A-diff |
| X5 prose-only completion | item 7 / QA-T30-A | evidence that names a row without covering it | a crosswalk link must point at evidence that covers the row | FAIL: 9 tool rows (T024-T029, T084-T086) count task 4 as linked through a qa-index entry whose status is "not covered by todo 4" | A16 |
| X6 env leak in guard | item 5 | caller value in `ZGW_TAILSCALE_ROOT` | only the test process's own value allowed | PASS (info: the literal "undefined" would pass when the test process has no value) | A-diff |
| X7 crash / ACK loss / revoke / cleanup | QA-T30-F | fault injection | covered by the unit and contract suites in gate 8 (rule B) | PASS (reused) | A-gate8 |
| X8 timing-luck | test discipline | order dependence | t11 order fixed (fail-first `runs/t11-order-reverted.log` failed=1, `runs/t11-order-new.log` failed=0) | PASS | A-t11 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A-json | data | verdict and per-item table | `../verify-attempt-1.json` |
| A1 | log | rev 11 re-derivation | `rederive-rev11.log` |
| A2 | log | rev 10 re-derivation | `rederive-rev10.log` |
| A3 | log | installer smoke rev 10 / rev 11 | `smoke-rev10-rev11.log` |
| A4 | log | rev 13 simulation | `rederive-rev13-sim.log` |
| A5 | data | simulated rev 13 manifest | `manifest-rev13-simulated.json` |
| A6 | log | work.ts:1480 flip | `mut-M1.log` |
| A7 | log | file-core.ts:473 negation | `mut-M2.log` |
| A8 | log | adapters.ts:325 `\|\|`->`&&` | `mut-M3.log` |
| A9 | log | adapters.ts:325 owned_session dropped | `mut-M3b.log` |
| A10 | log | owned-temp atExit flip | `mut-M4.log` |
| A11 | log | app.js 7235 (V3-1) | `mut-M5.log` |
| A12 | log | app.js 7172 (V3-1) | `mut-M5b.log` |
| A13 | log | hub.ts f3 hook (bug 554 anchor) | `mut-M6.log` |
| A14 | log | Phase 3 catalog probe | `phase3-catalog.log` |
| A15 | log | crosswalk spot-check | `crosswalk-spotcheck.txt` |
| A16 | log | crosswalk negative-status links | `crosswalk-status-check.txt` |
| A17 | log | hook cost, no engine | `hook-probe-unit.log` |
| A18 | log | hook cost, one engine child | `hook-probe-t11.log` |
| A-gate8 | log | executor gate 8 (reused, rule B) | `runs/testall-gate8.log` |
| A-t11 | log | t11 order fail-first (reused) | `runs/t11-order-reverted.log`, `runs/t11-order-new.log` |
| A-diff | data | trial merges and scripts | `trial-merge-*.merged`, `scripts/` |
| A-H | doc | executor's own statement of the QA-T30-H gap | `../H.md` ("QA-T30-H" section) |
