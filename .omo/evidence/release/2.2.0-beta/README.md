# 2.2.0-beta release checks

Release commit 086f2109 (on dev 5702f101). It differs from the first release commit 8e5492f4 only by the bug 515/516 test
files, their evidence and the release notes lines (`git diff --stat 8e5492f4 086f2109`), and from the tested bug 515/516
tree 123d7175 only by the version files, the CHANGELOG section, the patch notes and the release notes
(`git diff --stat 123d7175 086f2109`). Both differences were tested, so these results are reused:

| Check | Commit | Result | File |
|---|---|---|---|
| `test:all` | 8e5492f4 | pass: unit 5879/0 + 5 single files, contract 327/0 + 3 single files, tree clean | test-all-8e5492f4.txt |
| `test:all` | 6efebb71 (515/516) | pass: unit 5881/0 + 5 single files, contract 327/0 + 3 single files | ../../mutation-guards-515-516/test-all-6efebb71.txt |
| `./android/build.sh test` | 8e5492f4 | BUILD SUCCESSFUL (Android unchanged since) | android-build-test-8e5492f4.txt |
| full `test:mutation` | 8e5492f4 | 295/297; the 2 failures were bugs 515 and 516 | mutation-full-8e5492f4.txt, mutation/ |
| 515/516 mutation | 6efebb71 | question-rebind 81611947, 1513265000, 1881162664 16/16; blocked-main-question 414056494 12/12 | ../../mutation-guards-515-516/ |
| unit (changed tests, doc links, update helper) and `tsc` | 086f2109 | 75/0, tsc clean | this README |
