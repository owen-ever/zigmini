# Android header mutation test

- Date: 2026-10-26
- Prerequisite: `.omo/tmp/ui185199-command5/android.log` records `BUILD SUCCESSFUL in 3m 53s`; `android.md` records the completed command's exit code 0.
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo" ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/ui-185-199-dev/mutation/android" bun run heavy mutation -- ./android/build.sh mutation 2103343213 dev.zigmini.app.HeaderLayoutMutationTest`
- Exit: 0
- Seed: 2103343213
- Mutants: 16 generated; 14 selected; 14 behaviorally killed; 0 survivors.
- Excluded: 2 mutations changed a dead store to the inline marker `$i$a$-let-ScreensKt$headerLeadMaxWidth$1`, which is never read.
- Receipt: `mutation/android/android-header-layout-20261026-121537-seed2103343213.txt`
- Raw log: `.omo/tmp/ui185199-command5/android-mutation.log` (ignored); its final marker is `MUTATION_EXIT=0`.
- Containers: the existing Android build script ran its temporary build container. No container owned by this run remained afterward; unrelated pre-existing containers were not changed.
- Reporting correction: the initial report named a nonexistent prerequisite log and misstated that no container had started. The parent corrected those statements against the actual logs without changing the test result or receipt.
