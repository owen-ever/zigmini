# Final gate of work ad9fe476 (bugs 464, 465, 466, 467, 468, 334)

Integrated tree: `5969516c` (this branch merged with origin/dev `dea0753c`). Commands ran from the work tree under the shared heavy slots.

| Check | Command | Result |
| --- | --- | --- |
| Full tests | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... bun run test:all` | exit 0 on 5969516c: unit shared 352 / alone 5, contract shared 105 / alone 3, no failure, TREE_CHECK clean (also exit 0 on 4c2e7f4b) |
| Android | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` | exit 0 on 4c2e7f4b, BUILD SUCCESSFUL: app 610 pass, core 192 (1 skipped live test), debug APK; android/ unchanged from 4c2e7f4b to 5969516c |
| Mutation (fresh seeds) | `bun run test:mutation web-card-lines manual-layout private-git-scope`, `./android/build.sh mutation "" dev.zigmini.app.GatewayFailureMutationTest` | web 2120481236 16/16, manual 1993492595 2/2, Git scope 824349437 13/13, Android 1295259743106036 12/12; no survivor; equivalents listed with reasons |
| Security scan | repo `sh bin/zigmini scan <tree>` (full scope, fixed bug 468) and installed `zigmini scan <tree> --scope tracked` (operator-approved substitute until bug 468 ships) | both exit 0, status complete, didScan true, total 0, baseline revision 6 verified |

Earlier runs on this branch:
- test:all on c1effd18 failed only in the private-data Git check (ENOBUFS, bug 468); the installed `zigmini scan` stopped with scan_execution_failed for the same reason.
- test:all on 4c2e7f4b (first run) failed 18 contract tests because `~/.zigmini/omo/5.1.51-zgw.4` was missing (bug 471). With the operator's decision the folder was rebuilt (manifest revision 4, `buildPatched`) and restored; the six affected contract files then passed 39/39 and the next test:all passed.
- Two Android runs waited forever: wrapping `./android/build.sh` in `env -i` inside `bun run heavy android` removed `ZGW_HEAVY_SLOT`, so the nested slot request waited on its own parent. Rerun without `env -i`.
- The first private-git-scope mutation run stopped on mutation_control_slow (668 ms over 500 ms) because the new batch guard was heavy; the guard was made lighter (219 ms) without changing limits.

Raw logs (*.raw.log) stay local and are not committed because they hold absolute paths.
