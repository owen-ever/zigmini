# Work ff65ebf1: bug 259, formal verification Install button (no overall switch)

Branch `fix/formal-install-button-ff65ebf1`, merged with origin/dev 3398ea74. Test engine for the full test run and the
web screen check: `ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo`
(`src/engine/compat.json` pins omo 5.1.51). Heavy commands ran through `bun run heavy <test|android|mutation>` with
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`.

## Results

- Full test run on this branch before the dev merge (`test-all.txt`): tsc pass, unit 3399/0, contract 198 pass, 1 skip, 0 fail.
- Full test run on the tree merged with origin/dev 3398ea74 (`test-all-merged.txt`): tsc pass, unit 3451/0, contract 196
  pass, 1 skip, 2 fail. Both failures are in `test/contract/update-restart-continuity.contract.test.ts` (bug 264,
  intermittent restart timing). The file alone on the same tree: 2 pass, 0 fail (`update-restart-continuity-rerun.txt`).
- The first full run used the session's engine 5.1.48-zgw.3 by mistake: 31 contract failures, including the compat.json
  version test (`test-all-attempt1-engine-5.1.48.log`, kept locally; logs are git-ignored).
- Android `./android/build.sh test` on the final Android sources (`android-test-final.txt`): BUILD SUCCESSFUL; app 511
  tests, 0 failures; core 150 tests, 0 failures, 1 skipped.
- Mutation (fresh random seeds):
  - Before the revision fix: formal-verification 16/16 (seed 1955402790), settings-text 8/8 (1658289566),
    settings-i18n-web 12/12 (1856531209), tooltip-web 16/16 (620322775).
  - After the revision fix (`mutation-bun.txt`): formal-verification 16/16 (287545219), settings-i18n-web 12/12
    (911421680), settings-text 8/8 (1816073599), tooltip-web 16/16 (658805081).
  - On the tree merged with dev (`mutation-merged.txt`): formal-verification 16/16 (1265974598), settings-i18n-web 12/12
    (1153602583).
  - Android SecuritySettingsMutationTest, every candidate (`ZGW_MUTANTS=all`, `android-mutation-security-settings-all.txt`):
    84/84 killed (seed 3265530057302500), 14 excluded with reasons (13 added in this work, 1 from the generic rule).
    Earlier runs kept as evidence: `-before-revision`, `-boundary-survivor` (the `newerFormal` boundary mutant that led to
    the same-revision guard), `-fresh-before-revision` (seed 3264530297871212, 12/12).
  - The full `./android/build.sh mutation` run (`android-mutation.txt`) failed in ManualMutationTest (2 survivors in
    `manualResultOf$default`, seed 3263492050438319). This work does not touch the manual code; recorded as bug 266.
- New tests: 19 in total (server 3 guards; web 4 guards and 1 plain test; Android 2 guards and 9 plain tests); 9 of 19
  (47 %) are mutation guards.
- Web screen check in an owned headless Chrome (`--mute-audio`, fake media), isolated test gateway and home, fake brew
  through `ZGW_BREW_BIN` (`web-qa.ts`, result `web/web-qa-result.json`, pass true, cleanedUp true): English and Korean,
  1280 px and 390 px; no overall switch, one switch in the group, "Not installed"/"설치 안 됨" with "Install"/"설치";
  Install without Homebrew shows "설치 실패" with the Homebrew cause and the button again; a fake brew that waits shows
  "Installing…" without the button, then "Install failed" with the brew cause. Screenshots (section only) stay local
  (`.omo/**/*.png` is git-ignored).
- Screen check attempts 1 to 3 failed and are kept: 1 and 2 were script waits (`web-qa-attempt1-result.json`,
  `web-qa-attempt2-result.json`); 3 found the real defect fixed by the revision (`web-qa-attempt3-result.json`: the API
  said failed, the row still said 설치 중…).
