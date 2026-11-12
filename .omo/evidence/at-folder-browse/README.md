# @ folder browse (work 24c0c101) - verification evidence

Branch feat/at-folder-browse. Home paths written as ~.

| Check | Command | Result |
| --- | --- | --- |
| Web unit | bun test test/unit/attachment-compose.test.ts | 62 pass, 0 fail |
| test:all (tree 73c56bfb + origin/dev 599c1b44) | env -i ... bun run heavy test -- bun run test:all | exit 0; unit shared=305 alone=4 failed=none; contract shared=91 alone=3 failed=none |
| Android | env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test | BUILD SUCCESSFUL in 5m 40s |
| Android mutation | ./android/build.sh mutation "" dev.zigmini.app.HostPathMutationTest | seed=22756286881781, 7/7 killed (android-mutation-seed22756286881781.txt) |
| Web attachment mutation | bun run heavy mutation -- bun run test:mutation attachment-compose | seed=1840842854, 2 pass, 0 survivors |
| Web attachment mutation (manual seeds) | ZGW_MUTATION_SEED=<s> bun test test/mutation/attachment-compose.test.ts | seeds 2,5,8,13,21,34,55,89,144,233,777,320376508,1,3,4242,11: 0 survivors after test fixes |
| Full test:mutation | bun run heavy mutation -- bun run test:mutation | files=244 passed=240 failed=4; attachment-compose (seed 320376508, fixed in 73c56bfb); 3 untouched files recorded as bug 336 |
| Security scan | ~/.bun/bin/zigmini scan <worktree> | exit 0, findings 0 |

Web screen check: owned headless Chrome (--mute-audio) on test/fixtures/attachments/web/server.ts.
Aside CLI was tried first: the first-run tour took focus in the background tab and the input blur closed the menu (web/tour.js:377 -> web/app.js:2799).

## Command 2: Mac files button removed (commit c6fe5375)

| Check | Result |
| --- | --- |
| Android ./android/build.sh test | BUILD SUCCESSFUL in 3m 35s, exit 0 |
| Web attachment unit | 61 pass, 0 fail |
| Web attachment mutation (test:mutation attachment-compose) | seed=1312670912, exit 0, 0 survivors |
| Manual seeds 7, 99, 1234, 56789, 24680 | 0 survivors |
| Final test:all | exit 0; unit shared=305 alone=4 failed=none; contract shared=91 alone=3 failed=none |
| zigmini scan (final tree) | exit 0, findings 0 |

Screens: screens/5-no-file-button.png, 6-at-menu-no-button.png, 7-mobile-no-button.png (owned headless Chrome).
