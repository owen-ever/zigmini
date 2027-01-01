# Bug 1002: the programs our engine downloads come from our own repositories

Work 5b3fa4a5, branch `fix/desktop-engine-1002-5b3fa4a5`. Code: `7e6e87a37` and `c4e968548`. Merged: dev `74009af41` and the Windows file search of work cd9bcdc5 (`529dff1d8`, bug 1003) in `e4ea3d55f`. Engine 0.0.7-beta was built from that and pinned in `daaebd38e` (sha256 `8f7f7b89…`, revision 8). It is not published.

## Fails before, passes after

| Check | Engine without the patches | With the patches |
| --- | --- | --- |
| The engine's own download code asks for every file of every platform (real repositories) | stops: HTTP 404 for `senpi-desktop-engine-darwin-arm64` | all files, 5 s |
| `test/engine-source/omo-desktop-engine-source.test.ts`, `omo-comment-checker-source.test.ts` | every guard of the patch fails with an assertion | pass |
| `tools/gateway-chain.ts`: an engine that a bridge of the gateway started, in a home of its own | computer use: `native-unavailable`, no program. Comment checker: downloaded and works | the program is downloaded from our repository and runs. Comment checker: works |
| `tools/checker.mjs`: the program in the cache was swapped for another file (Mac and a real Windows 10 PC) | taken as it is | not started; the right one is downloaded again |
| `tools/check.mjs`: first use of computer use on the real Windows 10 PC | HTTP 404 for both files, `native-unavailable` | downloaded from our repository, started in 0.9 s, self test passes |
| `tools/packed-engine.mjs`: the packed engine finds files on the real Windows 10 PC (207 searches; first four at the same time) | 42 right; the first four wrong | 207 right; the first four right |

```text
with the patches every file for every platform, ms 5010
without the patches stops: engine_build_download:darwin-arm64:senpi-desktop-engine-darwin-arm64: HTTP 404
mirror desktop []
mirror checker []
```

The tools and their full output are in `~/Documents/zigmini-output/computer-use-1002-20270101/`.

## Tests

- New and changed tests, `tsc --noEmit`, `security-check`, `agent-web`, `doc-links`, `doc-tests`: pass. The first run found a wrong marker word in a new test and two missing lines in the list of `doc-tests.test.ts`; both are fixed and were run again.
- Names against v3.3.2-beta, v4.0.0-beta and v4.2.0-beta (`check-970.ts`): 447, 447 and 456 compared, no mismatch.
- Upstream's own `release.test.ts` of the comment checker no longer fits the patched code. It stays as it is, because it isn't in the built engine (`host/omo-check/source/README.md`).

## Mutation tests

- `bun run test:mutation` on `349081b3c` chose 15 of 587 files; 12 passed (seeds in `.omo/evidence/mutation/`). All 5,710 anchors were found.
  - `mirrors` (seed 833510946) let two mutants live. One compared names that cannot be equal, and that code is simpler now. The other was a gap: no grammar had a known and an unknown license.
  - `agent-android` (seed 1362008481) reached its limit of 270 s. The symptom is that of bug 981. Its code did not change here.
  - `version-particle` (seed 1054068455): a gap of that test, written down as bug 1015. Its code did not change here.
- Then every mutant of the three new files ran, not a sample. The first time two of 107 lived in `mirrors`, both about the notices, and two guards were added. The second time all 150 were killed: `sweep-all-mutants.txt`.
- New guards: 34 in three files. 32 of them run against the mutants. The other 2 compare the list of the files that a patch changes.

- On the tree with the pinned engine (`daaebd38e`, new seeds): 16 files, 15 passed, `agent-android` among them. `version-particle` (seed 472489790) failed at the same place as before, bug 1015.

## The built engine

- Against 0.0.6-beta: three more patches (`glob-windows-fd`, `desktop-engine-source`, `comment-checker-source`). The tools, the sources and the packages from npm are the same.
- `omo-computer-use.js`, `category-coverage/index.js` and `omo.js` have our addresses, and no file has a download address of upstream's.
- The first build stopped at its last step: the new check found four links in the README of the bundled ast-grep skill that nobody had written into the list. They are links for a person. Run on the file of 0.0.6-beta, the check now names exactly the three download addresses that this work moved.
- `test:engine-source` on `e4ea3d55f`: 112 files, 2,308 passed, 0 failed, 0 skipped.
- `test:all` on `daaebd38e`: exit 0, 11300 passed, 0 failed, 25 skipped.
- The update from the engine before: `engine-handoff-chain` with the published 0.0.6-beta (sha256 `0fad267f…`) as `ZGW_STORE_OLD_ENGINE` and the built 0.0.7-beta: 2 passed, 0 skipped. An idle main conversation moves at once, a work in the middle of a turn moves at its next step, and the old engine exits by itself.
  - The run before that failed in both cases, also from 0.0.7-beta to itself. The cause was the tool that kept the session records: it put hard links on the session files, and the engine does not append to a session file with more than one link (senpi `session-owned-append.ts:56`). With copies instead of links, and nothing else changed, both passed.
- Not checked: the real screen (a screenshot, typing, clicking, the stop keys), Windows arm64, an Intel Mac and Linux. The checks used the made-up screen of the program.

## The two repositories

Every file was downloaded without a login and has upstream's SHA-256.

| Repository | Tag | Files |
| --- | --- | --- |
| `owen-ever/zigmini-desktop-engine` | `v5.1.188` | 6 programs, the checksum file, license and notices |
| `owen-ever/zigmini-comment-checker` | `v0.8.0` | 5 archives, the checksum file, license and notices |

The notices file of the first one was replaced once after the upload, because two notices from inside packages were missing (wayland-protocols, tracing-core). The programs and the tag did not change.
