# Final verification - security scan unification (work 1cedcbe3, gateway part)

Branch `feat/security-scan-unification-v2`, tree at `042aef6b` + evidence `8f595c79`. origin/dev `e0340674` is contained (no movement since the stage 1 merge).

## Final gate (clean env, real legacy list via default lookup, engine 5.1.51-zgw.3 candidate, heavy test slot)
- `final3-test-all.log`: tsc pass; unit 3258 pass, 0 fail (195 files); contract 198 pass, 1 skip, 0 fail (64 files); EXIT=0.
- Repository security check: SECURITY_BASELINE_SOURCE legacy-list for tracked files, Git objects and package/APK; zero findings.

## Final mutation (fresh random seeds, all 7 touched bundles)
- `final3-mutation.log`: 7/7 passed, 0 survivors. Seeds: private-dex 1721011930 (12/12), private-strings 1526908210 (20/20), secret-scan 1671304860 (20/20), security-baseline 2098638974 (20/20), security-scan-cli 550081936 (24/24), security-web 892096753 (24/24), private-git-scope (receipt in this folder).
- Equivalent mutants added in this work (with reasons in test/mutation/private-strings.test.ts): the entropy check in the occurrence map (todo 19) and the no-hit shortcut in locatedPrivate (fix 042aef6b).
- 20% rule: task-F6.json counts 150 new guard functions vs 37 new test() blocks, ratio 0.80.

## Android (unchanged since F5)
- `final-android.log`: ./android/build.sh test exit 0; 615 tests, 614 pass, 1 skip. The F2/F4 fixes touched no Android file.

## Final checks
- F1 compliance, F2 quality, F4 ideal state: first round FAILED (F2-1..F2-4, F4-02, F1-05); fixed in 7339480e, 042aef6b and 9f068260; re-review (r-review) found F2-1 still open for colliding archive identities, fixed in 042aef6b with collision regressions through the real Git and gate paths.
- F3 end-to-end QA on an isolated gateway: task-F3.md, pass.
- F5 and F6: superseded by the final gate and final mutation above.

## Known limits (outside this work)
- Real hash-file sync (`zigmini scan --sync-hashes` on this repository) needs a real gateway baseline, which needs the owner-permitted production import. Synthetic acceptance passed (task-17.json).
- History: the local, never-pushed stage 1 commits contained a false-positive blob (public account name in the legacy list). Per the owner's answer the final branch was rebuilt from the same commits with only that fixture line changed (tree identical, 44 commits). The original local branch is kept, not deleted.
