# Parent final checks

## Repository gate

Command, from the isolated repair clone:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo" \
  bun run test:all
```

- Final monitor: `mon_0PDDD01H3JGYW4JJ`, exit 0.
- Typecheck passed.
- Unit command: 2,443 cases across 155 files, 199.98 seconds.
- Contract command: 133 cases across 47 files, 380.50 seconds.
- The earlier 2,442/1 unit result and its correction are retained in
  `backend-implementation.md`. The existing failing assertion was not changed.
- The ENOTDIR assertion added after the mutation survivor also ran in the
  corrected and final mutation controls. Final separate typecheck:
  `mon_V4VWHCBF4YJVP9D0`, exit 0.

## Android and actual use

- Full Android command, exact APK and source hashes: `android-final.md`.
- Parent actual APK actions, all seven captures, and resource cleanup:
  `manual-qa.md`.
- No production setting write, model probe, restart or phone installation.

## Mutation

- `mutation-summary.md` records the failed first sample, same-seed correction
  and final fresh seed 664894299.
- Final 16/16 killed, survivors empty. At least four distinct new ordinary
  cases detected real code mutants: 4/15 = 26.7%, above the 20% requirement.

## Canonical submitted-file and artifact security

Command:

```sh
bun scripts/secret-scan.ts --root . \
  --pack .omo/evidence/notification-repair-2d405bc1/submission-files.txt \
  --out .cache/notification-security-after.json
```

- Run under the shared test slot and the same clean environment.
- Monitor `mon_ZYD5S1XDNM6QDG4B`, exit 0.
- 40 listed inputs: code, documents, test/evidence text, seven PNGs and the APK.
- Findings: total 0, failing 0, secret 0, personal 0.
- Existing policy inputs: 16 registered hashes and 44 private-list terms.
  No private values were printed or copied into this receipt.
- The text pass reported eight skipped binary files. This is not the binary
  verdict. `secret-scan.ts:268` also calls canonical `scanPrivateFiles`, which
  recursively scans APK ZIP entries and validates/reads DEX strings. That
  binary-aware pass is included in the zero findings. PNG string scanning does
  not perform OCR; the parent also inspected every actual APK screenshot.
- The first scan found two `user-home-path` matches in an unchanged synthetic
  host-media fixture in `test/unit/hub.test.ts`. The integrated private-string
  gate already classified its placeholder account as non-personal. The parent
  kept the same runtime input and expectation but constructs the synthetic path
  at runtime, as required for positive fixtures. Neither scanner nor allow-list
  was changed. The first scan's categories/counts remain documented here.
- Canonical Git-tracked-file/account-name guard after staging new files:
  `mon_X3K370RQ73BPM2NW`, 1 passed, 0 failed, exit 0 (9.78 seconds).
- The extra Hub check after the synthetic-path-only edit first timed out waiting
  for shared slots (`mon_65VBEZQDZQ1D6F32`); its test process did not start.
  The actual execution `mon_JP0H0VW837JGZA4H` then passed all 123 Hub cases,
  0 failed, exit 0 (548 ms). No unchanged full suite was repeated for this
  fixture-only edit.

## External integration boundary

The successful repository gate uses this isolated origin/dev clone's 23 refs. It does not
clear the separately confirmed full-origin, 173-entry mirror's 14,922 findings.
That number is a finding count, not a distinct-secret count. The earlier beta.7
39-ref release input is also different. No full-origin scan was repeated, no refs
were deleted, and no history/allow-list was changed.

At the original verification handoff, commits, dev merge and push were not
authorized. The later required inbox answer permits commits and dev integration
after the existing security blocker is resolved; see `integration-authorization.md`.
Release, deployment and phone installation remain unauthorized.
The four post-publication documentation edits in the separate
release-prep checkout remain untouched. Any later authorized integration must
preserve those hunks and keep the diagram feature separate.
