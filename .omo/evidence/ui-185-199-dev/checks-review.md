# Command evidence review

Review date: 2026-10-26
Checkout: `~/Developer/zigmini-ui-184-185-4848f076`
Expected tree: HEAD `36737ad9`; MERGE_HEAD `df09d999ba964479b83688186ac9b78154dc9587`; index tree `50272f08ffed5f967a2e7a363150ab6ebabe439a`.
Observed tree: all three values match.

| Command | Result | Evidence and basis |
| --- | --- | --- |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | FAIL | Raw log `.omo/tmp/ui185199-command5/test-all.log` exists and contains passing test output, but no actual exit-code sentinel was found. Producer report is missing. |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` | FAIL | Raw log `.omo/tmp/ui185199-command5/android.log` exists and contains passing Android test output, but no actual exit-code sentinel was found. Producer report is missing. |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation chat-overflow-web` | FAIL | Report `.omo/evidence/ui-185-199-dev/web-mutation.md` and raw log `.omo/tmp/ui185199-command5/web-mutation.log` agree. The report's seed `1815595379` matches receipt `.omo/evidence/ui-185-199-dev/mutation/web/2026-10-26T031132.533Z-chat-overflow-web-seed1815595379.json`; the log records 24/24 killed, one passing test, and a completed mutation run; the receipt records 24 candidates and an empty `survivors` array. However, the raw log does not show the required actual exit-code sentinel, so exit 0 is not verified. |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- ./android/build.sh mutation <fresh-seed> dev.zigmini.app.HeaderLayoutMutationTest` | FAIL | Raw log `.omo/tmp/ui185199-command5/android-mutation.log` exists but contains only mutation-slot wait messages. No producer report, completion line, exit-code sentinel, or Android mutation receipt exists at `.omo/evidence/ui-185-199-dev/mutation/android/`. The report's seed and zero-survivor claim cannot be verified. |

Only the web mutation producer report is present in the evidence directory. Therefore the three missing producer reports prevent confirming that all producer reports use the same combined source tree. The available web report uses public `~` checkout notation and records the expected HEAD, MERGE_HEAD, and staged tree. No checks were rerun. This evidence review does not establish UI QA completion or authorize dev integration.
