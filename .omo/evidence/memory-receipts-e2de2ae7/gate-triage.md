# Bug 300 dev merge gate triage (work e2de2ae7, 2026-11-11 KST)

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
