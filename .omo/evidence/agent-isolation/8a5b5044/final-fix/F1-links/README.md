# F1-links: final fix of F1-B2, F1-B3, F1-B4, F1-B5 and F1-N1 (work 8a5b5044)

Lane ffix-links, branch feat/agent-isolation-8a5b5044-ffix-links from a9efac34. Finding source: final/F1.md and final/F1-coverage.json
(integration tree). Plan: `~/Developer/zigmini-gateway/.omo/plans/agent-isolation-review-20261114.md` (Verification strategy; todos 7, 8,
12, 17, 18, 22, 23, 29). No product source file changed; four docs files changed (B-F10); three test files added.

## Files

| File | What |
| --- | --- |
| `rows.md` | one section per (row, owner todo) of B2/B3/B4 with verdict, tests and runs; the B5 owner-record table; the skill rows handed back by the ffix-skills lane; the superseded adapter-suite note |
| `runs/records.json` | every run of this lane: command, start, exit, counts, what failed and why |
| `mutation-runs/` | the two seeded runs of `test/mutation/agent-isolation-f1-rows.test.ts` (the failing first run is kept) |
| `probes/p09-native-bash-probe.diff.txt` | the removed P09 and X01 probe cases (source of the P09 finding) |
| `build_qa_index.py` | rebuilds `../../qa-index.json` in place (hash fields, new entries); usage `python3 -I build_qa_index.py <commit>` |
| `crosswalk_gen.py`, `crosswalk.json`, `crosswalk.md` | todo 30's generator with the `#anchor` fix, and its new output (todo 30's own crosswalk files are kept as they were) |
| `anchor-fix-counts.json` | counts with only the anchor fix (unchanged qa-index) |

## Per-row result (B2, B3, B4)

| Row | Owner todo | Evidence (rows.md section) | Result |
| --- | --- | --- | --- |
| RR-05 | 22, 23 | `rows.md#rr-05-t22`, `#rr-05-t23` | linked + new test (F1-RR-05) |
| B-F05 | 23 | `#b-f05-t23` | linked |
| B-F09 | 23 | `#b-f09-t23` | linked + new test (F1-G08/B-F09) |
| D10 | 23 | `#d10-t23` | linked |
| D11 | 22 | `#d11-t22` | linked |
| D12 | 22 | `#d12-t22` | linked |
| D13 | 22, 23 | `#d13-t22`, `#d13-t23` | linked |
| D14 | 23 | `#d14-t23` | linked |
| G02 | 22, 23 | `#g02-t22`, `#g02-t23` | linked + new test (F1-G02) |
| G03 | 22, 23 | `#g03-t22`, `#g03-t23` | new tests (F1-G03 x2) + linked |
| G04 | 22 | `#g04-t22` | linked |
| G07 | 23 | `#g07-t23` | linked |
| G08 | 23 | `#g08-t23` | linked + new test (F1-G08/B-F09) |
| G09 | 22 | `#g09-t22` | linked |
| G11 | 22, 23 | `#g11-t22`, `#g11-t23` | linked |
| G12, G13, G14, G15, G16 | 23 | `#g12-t23` ... `#g16-t23` | linked |
| G19 | 22, 23 | `#g19-t22`, `#g19-t23` | scoped half linked; source_copy entry unmet (no production caller) |
| G19 | 29 | `#g19-t29` | unmet (docs describe a copy no path creates) |
| RR-02, F03, E07 | 18 | `#rr-02-t18`, `#f03-t18`, `#e07-t18` | linked |
| F06 | 17 | `#f06-t17` | linked |
| B-F10 | 29 | `#b-f10-t29` | docs fixed + linked |
| P08 | 12 | `#p08-t12` | linked |
| P09 | 7 | `#p09-t7` | unmet (finding: the native bash call is "Tool bash not found" in a codemode session; nothing runs) |
| P10 | 8 | `#p10-t8` | linked |
| X01 | 8 | `#x01-t8` | unmet (H not deliverable by design; F/A not provable with the current harness) |

161 test citations, each checked by name against a passing line of a cited run log. Linked tests ran on this lane's tree (a9efac34 plus the
three new test files and the docs; src/ and host/ unchanged): unit 773 tests (771 pass; the 2 failures were T22-D10 guards without an
engine, 21/21 with ZGW_OMO_BIN), collaboration contracts 38/0, stop/goal contracts 26/0, network contract 8/0, provider contract 6 pass
(the 2 failures were this lane's removed probes). Details: `runs/records.json`.

## New tests and mutation

`test/unit/agent-isolation-f1-rows.guards.ts` (5 guards, run by `test/unit/agent-isolation-f1-rows.test.ts`, 5/0):
F1-G02, F1-G03 (two), F1-RR-05, F1-G08/B-F09. Mutation spec `test/mutation/agent-isolation-f1-rows.test.ts` samples one-line mutants of
store.ts (agent_question_only; settle evidence) and collaboration-admission.ts (directed targets). Watched: 4 of 5 new tests (80 %).
- Run 1, seed 1260559421: 11/12 killed; the survivor was a tool-delivery.ts `usable()` epoch clause that the G08 guard does not claim, so
  that region was removed (kept as failure evidence).
- Run 2, seed 754593136: 13 candidates, 12 sampled, 12/12 killed, 0 survivors, 0 excluded.
- G08 is held twice (the ledger reads one agent's rows; the policy keeps that agent's grants), so no one-line mutant can break it. Run
  g08-failcheck-2: the guard fails with both checks removed and passes with either one alone.
- Each new guard was first run on the current code (pass) and each sampled mutant made it fail (run 2), which is the fail-before evidence.

## Product and docs changes

- Docs (B-F10, todo 29's part): docs/manual.md, docs/manual.ko.md, docs/operator.md, docs/operator.ko.md say that before the migration
  card is answered, Revoke all tool access does not take a legacy agent's own tools (code: tool-delivery.ts withSessionBaseline; guard
  "a blocked legacy agent keeps only its own tools").
- No product code fix: no tested row exposed a code defect. Three findings are recorded unmet and reported to main as bug candidates
  (G19 source_copy has no caller while the manual describes it; P09 native bash schema sent though bash is eval-only; X01 has no
  x_search fixture), each with its owner todo.

## qa-index.json (B5)

`build_qa_index.py` (its docstring defines the fields):
- every entry: `sourceSha`, `sourceDiffSha256`, `inputHash`, `evidenceSha256`;
- 76 owner-record entries for todos 18 and 20-30, plus 12 rows of todos 1 and 17 that the old index only had under a combined ID
  (88 rows of the table in rows.md);
- 37 F1-links entries (rows.md sections; unmet parts start with "not covered");
- 49 skill entries handed back by the ffix-skills lane (commit ac3bdb5a; evidence `final-fix/F1-B1/README.md` on that branch);
- 165 entries of todos 1, 8, 13, 14, 16 that ran the deleted adapter suite: `superseded` plus `final-fix/F2-B1/README.md` (ffix-adapters
  lane, commit e34f5ccc, on that branch).
Result: 710 entries (536 kept, 174 added), every todo 1-30 present. The plan names `EVIDENCE/qa-index.json` in the repository, so that file
was updated in place (no copy outside the repository exists).

## Crosswalk counts (rows covered / partial / not covered)

| Section | todo 30 (task-30/crosswalk.json) | anchor fix only | now |
| --- | --- | --- | --- |
| audit (136) | 54 / 34 / 48 | 58 / 39 / 39 | 135 / 0 / 1 |
| added (12) | 7 / 4 / 1 | 7 / 4 / 1 | 10 / 2 / 0 |
| tools (96) | 69 / 16 / 11 | 74 / 11 / 11 | 86 / 9 / 1 |
| skills (31) | 1 / 30 / 0 | 1 / 30 / 0 | 19 / 12 / 0 |

Remaining gaps: audit G19 (unmet, above); added P09 and X01 (unmet, above); tools T024-T029 and T084-T086 (todo 4's own entries say "not
covered by todo 4", handed off to todo 10, as F1 classed them), T066 schedule_wakeup (todo 17 records it only as not applicable); skills
S01/S03/S11/S28 (unmet needs of the ffix-skills lane), S27/S31 (F/A only, command_seq 318), S02/S05/S11/S14/S15/S24/S29/S31 owner todos the
skills lane did not cover. The crosswalk reads the two other lanes' README files from their branches (`--also-ref`); those links hold only
once the branches are integrated.

## Not done here

- F1-B1 tests, F1-B6 gates, F2: other lanes.
- CHANGELOG.md and docs/patch-notes-next.md: not touched (orchestrator).
