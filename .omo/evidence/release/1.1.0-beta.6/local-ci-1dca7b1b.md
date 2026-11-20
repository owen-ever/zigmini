# 1.1.0-beta.6 local checks in place of the failed PR CI (1dca7b1b)

- PR: #33 "Release 1.1.0-beta.6", head `1dca7b1b` (dev), base main `00de21c2`.
- Operator permission: 2026-11-20 KST, inbox question "CI 대체", answer "로컬 검사로 대체 (권장)". It is valid for 1.1.0-beta.6 only and is not reused for any other release. The 1.1.0-beta.5 permission was not used.

## PR CI result (run 44646432252)

| Job | Result |
| --- | --- |
| android | pass (6m27s) |
| unit | fail: shared run 5260 pass, 61 skip, 76 fail (327 files); alone files `private-strings.test.ts` (3 fail) and `voice-host.test.ts` fail; other alone files pass |
| contract | fail: shared run 230 pass, 12 skip, 60 fail (95 files); alone files 3/3 pass |
| mutation | skipped (manual runs only) |

## Comparison with the 1.1.0-beta.5 PR CI (#32, run 43575986187)

The failing test names were taken from both job logs (`(fail)` lines) and compared.

- unit: 79 failing names now, 90 in beta.5. One name is new: `two concurrent applies start one fake per port` (voice-host). It is the known CI timeout of bug 280, and it also failed in the beta.4 PR CI. 12 beta.5 failures did not occur.
- contract: 67 failing names in both runs. The 7 names that differ are unnamed tests (`(unnamed) [<time>]`) whose names differ only in the time text (estimate: same tests). The log has the bug 353 error `cp: invalid option -- 'c'` (9 lines).
- No new kind of failure.

Known causes: bug 353 (macOS-only `cp -c` in the Aside contract helper, confirmed), bugs 278 and 279 (CI security baseline and runner name), bug 280 (voice-host concurrent apply timeout on CI), and the CI-only unit failures recorded in bug 353 (cause not confirmed).

## Local checks

The release commit `f196231d` changes only version files and documents (10 files). The dev merge `1dca7b1b` adds nothing else.

| Check | Result |
| --- | --- |
| `test:all` on tree `066e13dd` (dev `aa8e2ba2` + merge turn work 3680071a, heavy test slot) | exit 0; unit 5408 pass, 0 fail; contract 300 pass, 1 skip, 0 fail |
| `git diff --name-only 066e13dd 120b726a` | only 3 files under `.omo/evidence/merge-turn-3680071a/` |
| `zigmini scan` on the release worktree | exit 0; didScan true, total 0, baseline revision 6 |
| Pack secret pre-check (`scripts/secret-scan.ts --pack <npm pack list> --apk-sources`) | 393 package files and 97 APK source files, total 0 |

The full `scripts/release-pack.ts` and `scripts/release-publish.ts` checks run on the tagged main merge commit before npm publish.
