# Completed-command evidence review

Date: 2026-10-26. Combined source tree: `50272f08ffed5f967a2e7a363150ab6ebabe439a`.

The native DAG initially marked producers complete when they ended a turn with
commands still running. `checks-review.md` preserves the resulting premature
missing-evidence verdict. The parent waited for the actual commands and reports,
read the completed output and inspected the receipts. No successful command was
repeated to repair that orchestration state.

| Command | Result | Actual evidence |
| --- | --- | --- |
| `bun run test:all` inside heavy test | PASS | `test-all.md`; raw log has typecheck followed by 2,610 passing unit tests and 151 passing contract tests, zero failures; completed command exit 0 |
| `./android/build.sh test` inside heavy android | PASS | `android.md`; raw log ends with `BUILD SUCCESSFUL in 3m 53s`; completed command exit 0 |
| Focused web mutation inside heavy mutation | PASS | `web-mutation.md`; seed 1815595379; actual JSON has 24 selected/killed mutants and empty survivors; exit 0 |
| Focused Android mutation inside heavy mutation | PASS | `android-mutation.md`; seed 2103343213; actual receipt has 14 behavioral kills, zero survivors and two justified equivalents; raw marker `MUTATION_EXIT=0` |

The full-suite log explicitly records PASS for every proposed tracked file and
every Git object reachable from retained refs. Actual USER, LOGNAME and the
private list were preserved. Historical PR 1-19 roots alone are excluded by the
unchanged incoming policy; PR 20/21 and shared reachable history remain checked.

All code checks used the same staged source tree. Final added evidence and
documentation will also pass the fixed file/history gate before dev integration.
The parent directly inspected the six new web PNGs and interaction report;
Android same-input reuse is explained in `ui-qa.md`.

The first web-server start was interrupted while waiting for a slot, before it
created a fixture. The replacement used the previously documented clean
environment to avoid inherited gateway token/runtime controls. No product
source or detection rule was changed for this environment correction.
