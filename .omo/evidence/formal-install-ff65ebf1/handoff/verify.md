# Bug 259 lane verification

Worktree: `~/Developer/zigmini-gateway-wt/formal-install-button-ff65ebf1`

## Lane results

- Web: **FAIL** — `web.md` exists, but its reported four-file test run had 59 pass and 1 fail. `test/unit/tooltip-web.test.ts:39` still expects the removed `settings.formal.detail` tooltip.
- Android: **PASS** — `android.md` exists and reports `./android/build.sh test` exit 0, `BUILD SUCCESSFUL`, with 510 app tests and 150 core tests (one skipped).
- Docs: **PASS** — `docs.md` exists and reports the documentation phrase scan clean and the changed-file scan free of real home paths. Its reported diff was seven files, all in the documentation scope.

## Six requested checks

1. Lane handoff files — **PASS**
   ```
   EXISTS .omo/evidence/formal-install-ff65ebf1/handoff/web.md
   EXISTS .omo/evidence/formal-install-ff65ebf1/handoff/android.md
   EXISTS .omo/evidence/formal-install-ff65ebf1/handoff/docs.md
   ```

2. Changed-file scope — **FAIL**
   `git status --short` showed changes in the requested lane scopes, expected untracked `node_modules`, and two untracked mutation evidence files outside `.omo/evidence/formal-install-ff65ebf1/**`:
   ```
   ?? .omo/evidence/mutation/2026-11-02T052457.509Z-formal-verification-seed1955402790.json
   ?? .omo/evidence/mutation/2026-11-02T052459.228Z-settings-text-seed1658289566.json
   ```
   `git diff --stat` reported 23 changed tracked files and 511 insertions, 96 deletions. The tracked files are within the declared lane scopes. `node_modules` was the expected untracked symlink.

3. Clean-environment typecheck — **PASS**, exit 0
   ```
   $ tsc --noEmit
   TYPECHECK_EXIT=0
   ```

4. Requested unit tests — **FAIL**, 59 pass, 1 fail
   ```
   test/unit/tooltip-web.test.ts:39
   error: expect(received).toEqual(expected)
   Expected includes "settings.formal.detail"; received does not.
   59 pass
   1 tests failed
   UNIT_EXIT=1
   ```

5. Removed formal switch identifiers — **PASS**, no hits (grep exit 1)
   ```
   REMOVED_IDS_EXIT=1
   ```

6. `/Users/` scan over changed tracked files — **FAIL**, two matches
   ```
   docs/operator.ko.md:243: ... (/Users/<이름>/…, /home/<이름>/…)
   docs/operator.md:220: ... (/Users/<name>/…, /home/<name>/…)
   HOME_SCAN_EXIT=0
   ```
   These are documented pattern examples, not actual home paths. The literal scan nevertheless found both.
