# Bug 300 dev merge gate triage (work e2de2ae7, 2026-11-11 KST)

## Current state (run 3, merged tree ae05bf73 = branch + origin/dev 4c66b3e2)

The privacy-test failures of run 1 are fixed: by user decision the patch now uses a replace block, and the security scan of the branch and dev is exit 0, total 0.
The gate still fails. Nothing was merged into dev. Work paused on main's command 2 (disk free 12 GiB < 15 GiB).

- `test:all` run 3 (`test-all-run3.txt`): unit passed (shared 253, alone 4, failed none). Contract failed: 7 tests in `agent-request-rules`, `diagrams`, `turn-stats`, `work-question-release-native` contracts.
- `test:mutation` run 3 (`test-mutation-run3.txt`): 194 files, 190 passed, 4 failed, 0 timed out, 0 not run. New sentinels passed.
- omo-check run 2 on the replace-block patch (`omo-check-run2.log`, isolated home): `5.1.51-zgw.5` built, integration 29 passed / 0 failed. Its single unit failure was the `attachment-engine` load error that dev 4c66b3e2 (bug 304) has since fixed.
- Same-seed solo runs on branch and on unchanged dev 4c66b3e2 (`triage3-*`) were stopped by command 2 before they finished. They are NOT evidence.

| Test | Failure summary | Survivors / location | Same seed alone (branch) | Fails on unchanged dev | Cause |
|---|---|---|---|---|---|
| contract agent-request-rules, diagrams, turn-stats (6 tests) | fail in under 1 ms at start | none | not run (stopped) | not run (stopped) | GUESS: bug 310 (contracts need `ZGW_OMO_BIN`; local `test:all` does not set it). Recorded on dev. |
| contract work-question-release-native: "reusable QA entrypoint ... SIGTERM" | fails in 16 ms | none | not run | not run | GUESS: same class as bug 310; not confirmed. |
| mutation agent-definition (seed 1388247203) | survivor | `src/agent/fields.ts` (GUESS) | not run | not run | GUESS: bug 307 (recorded). |
| mutation agent-rules (seed 1694162290) | survivors | `src/agent-rules.ts` | earlier seeds: fails on branch and dev | earlier seeds: fails | CONFIRMED pre-existing class (bugs 274/299). |
| mutation release-publish (seed 1836558015) | control killed: missing `src/security/repo-scan.ts` in mutant copy | none | earlier seeds: same | earlier seeds: same | CONFIRMED pre-existing class (bug 308). |
| mutation security-web (seed 196067705) | control killed: missing `web/i18n.js` in mutant copy | none | earlier seeds: same | earlier seeds: same | CONFIRMED pre-existing class (bug 308). |

Run 2 (tree be1b3d54 on dev 653df59f; `test-all-run2.txt`, `test-mutation-run2.txt`, `triage2-*`): every failure reproduced with the same seed on unchanged dev 653df59f, and the 9 files skipped by the 1800 s budget passed alone.

## Run 3 same-seed solo reproduction (main command 3, disk 70 GiB free)

Files: `triage3-branch-*.txt` (branch ae05bf73) and `triage3-dev-4c66b3e2-*.txt` (detached dev 4c66b3e2). Both trees gave the same results.

| Test | Branch alone | Dev 4c66b3e2 alone | Bug |
|---|---|---|---|
| agent-request-rules contract (openai-completions main and work, plus the provenance test in the same file) | fail: "requires an explicit patched ZGW_OMO_BIN candidate" | same | 310 (CONFIRMED by message) |
| diagrams contract: controlled diagrams | fail (reads `ZGW_OMO_BIN`) | same | 310 (CONFIRMED by message) |
| diagrams contract: reusable QA entrypoint ... SIGTERM | fail (reads `ZGW_OMO_BIN`) | same | 310 (CONFIRMED). Correction: this test is in `diagrams.contract.test.ts`, not in work-question-release-native. |
| turn-stats contract (2 tests) | fail: "requires explicit combined candidate ZGW_OMO_BIN" | same | 310 (CONFIRMED by message) |
| work-question-release-native contract | pass (1/0) | pass (1/0) | none: no failure in this file |
| mutation agent-definition seed 1388247203 | fail | fail | 307 (GUESS: same file; survivor id not written to evidence) |
| mutation agent-rules seed 1694162290 | killed 9/16 | killed 9/16 | 299 (bug 274 class) |
| mutation release-publish seed 1836558015 | control killed: missing `src/security/repo-scan.ts` | same | 308 |
| mutation security-web seed 196067705 | control killed: missing `web/i18n.js` | same | 308 |

No failure is caused by this change, and no failure lies outside bugs 299, 307, 308 and 310.

## Run 1 (tree c8684b85, line-diff patch)

Branch `fix/memory-receipts-e2de2ae7` at c8684b85 (origin/dev 653df59f already merged; no new dev commits).
Baseline for "fails before the change": detached worktree at origin/dev 653df59f.
Result: the gate failed. Nothing was merged into dev.

Runs (clean `env -i`, heavy slots):
- `test:all`: `test-all.txt` (unit failed only in `test/unit/private-strings.test.ts`, 3 tests). Run 1 without `node_modules` (`tsc` missing) is kept as `test-all-run1-no-node-modules.txt`.
- `test:mutation`: `test-mutation.txt` (192 files, 183 passed, 9 failed). Run 1 without `node_modules`: `test-mutation-run1-no-node-modules.txt` (7 failed).
- Same-seed solo runs: `triage-branch-solo.txt` (this branch), `triage-dev-653df59f-solo.txt` (unchanged dev).
- New sentinel `engine-5151-memory-receipts`: seed 791811087 killed 5/5 (`mutation/`), and passed again inside the full run (`mutation-final/`).

| Test | Failure summary | Survivors / location | Same seed alone (branch) | Fails on unchanged dev 653df59f | Cause |
|---|---|---|---|---|---|
| private-strings: every file git tracks has no private string | 24 findings: email 2, internal-host 10, credential-assignment 12 | `host/omo-check/patches/omo-5.1.51-memory-receipts.patch` lines 4 and 6 | not a seeded test | no (file is new) | CONFIRMED: caused by this change. The unified diff must carry the whole 853 KB minified line 11 of `omo-ai/plugin/extensions/omo.js` twice; the stock line holds sample values that match these rules. |
| private-strings: every commit, tag and file reachable from the refs | same 24 findings | same patch file (commit c8684b85) | not seeded | no | CONFIRMED: same cause. |
| private-strings: files npm would pack and APK sources | same findings | same patch file (packed under `host/`) | not seeded | no | CONFIRMED: same cause. |
| mutation agent-rules (seed 1167007868) | killed 11/16 | `src/agent-rules.ts` mapping guards | fails (11/16) | fails (11/16) | CONFIRMED pre-existing (bug 274). |
| mutation agent-web (seed 614443671) | killed 23/24 | `web/agents.js` / hub agent filter | fails (23/24) | fails (23/24) | CONFIRMED pre-existing; root cause not investigated (GUESS: weak guard). |
| mutation release-pack (seed 182962591) | killed 19/20 | `scripts/release-pack.ts` | fails (19/20) | fails (19/20) | CONFIRMED pre-existing; GUESS: weak guard. |
| mutation release-publish (seed 327743078) | control killed: missing `src/security/repo-scan.ts` in the mutant copy | none (control) | fails | fails | CONFIRMED pre-existing; GUESS: mutant copy list misses a dependency. |
| mutation security-check (seed 287425402) | full run: control slow 1249 ms > 1000 ms | none | passes 16/16 | passes 16/16 | Flaky under load (counted as failure). GUESS: two heavy slots ran at once. |
| mutation security-scan-cli (seed 1845307733) | control slow (5002 ms full run, 1082 ms alone) | none | fails (1082 ms) | fails (1074 ms) | CONFIRMED pre-existing; control is slower than the 1/10 limit even alone. |
| mutation security-web (seed 294625793) | control killed: missing `web/i18n.js` in the mutant copy | none | fails | fails | CONFIRMED pre-existing; GUESS: copy list misses a dependency. |
| mutation setup-wizard (seed 2131159628) | full run: control slow 1235 ms | none | passes 24/24 | passes 24/24 | Flaky under load (counted as failure). |
| mutation attachment-engine (seed unknown) | `invalid_mutation_seed` and `host_mutation_clone_failed` before any mutant | none | fails | fails | CONFIRMED pre-existing; GUESS: the test needs inputs the runner does not give. |

Inside the omo-check run (isolated `ZGW_HOME`, `omo-check.log`): the `5.1.51-zgw.5` build applied all nine patches, and the integration tests passed 29/0. Its unit step failed the same private-strings test plus others hidden by output truncation; that step ran with an isolated home and is not the gate.
