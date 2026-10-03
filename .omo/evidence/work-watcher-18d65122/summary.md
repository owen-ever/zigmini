# Work watcher evidence (work 18d65122)

Branch `feat/work-watcher-18d65122`, base dev `f391938`. Logs and screenshots in this folder are local (ignored by git); this file records what they showed.

| Check | Command / runtime | Result |
|---|---|---|
| Watcher rules and production cases | `bun test test/unit/work-watch.test.ts test/unit/work-status.test.ts test/unit/work-status-web.test.ts test/unit/work.test.ts` | pass (after review fixes: 544 unit tests in the full unit run) |
| Repository gate on the unit branch | `bun run test:all` (`test-all-branch.log`) | tsc ok, 542 unit pass, 68 contract pass, exit 0 (before review fixes) |
| Real status-request round trip | `bun test test/e2e/work-watch.test.ts`, isolated OMO 5.1.10-zgw + fake model + real gateway (`e2e/`, `e2e-after-review/`) | pass twice: work ends its turn with no report, one `instruct` with `watcher: status_request` is prompted to the worker session (not main), the work's `completed` report is recorded for command seq 2 |
| Web rendering | Aside (BrowserSkill instance `chrome`) own background Agent Window, `focused:false`, isolated gateway with 15 s/30 s thresholds; no emulation | `web/board-broken-tip.png`: 고장 (red) and 응답 없음 (warn) cards, hover tip shows name + reason line; clicking the broken card cleared its slot (`board-after-dismiss.png`, API slots `[null, B:unresponsive, ...]`). Session stopped, `bsk session list` = `[]`. The QA build showed "0분" for a 15 s threshold; the note now uses seconds below one minute. |
| Android | `./android/build.sh test`, `screens`, `apk` (child task st_01a103d4) | core 57 pass (1 live test skipped), app 81 pass, 9 screenshots `work-status-watcher-*` inspected, APK `dev.zigmini.app` 0.7.0-beta.5 / 7, SHA256 `a328e3d635d51195969b7f63e0e973c165e7f1057defaff9768c2aa6de97cd4f` (built before merging latest dev) |
| Independent review | child task st_01a103de | 1 blocking + 3 should-fix, all fixed: recovery keeps reconciliation signals (pause / beginObserving / resume), unknown runtime is never acted on, unobserved runs get the tool allowance, report window starts at the latest command's acceptance, reports match by command seq, resumed activity re-judges and refreshes the board |
| After merging latest dev `516edca` (merge `9eb7dbb`) | `bun run test:all` (`test-all-merged.log`); `./android/build.sh test`, `screens`, `apk` (`android-*-merged.log`) | tsc ok, 569 unit pass, 68 contract pass; Android BUILD SUCCESSFUL x3, 173 JUnit tests (1 live test skipped, 0 failed), 9 watcher screenshots; APK 0.7.0-beta.5 / 7 unchanged, SHA256 `9b737178be40184ee9be5d7eba019666c5910f19bde82a94ac1a469a3abe48fa` |

Cleanup: QA gateway, isolated OMO, fake model and RPC proxy stopped (no process left, temp roots removed); browser session stopped; Android build containers and the dedicated Gradle cache volume removed.
