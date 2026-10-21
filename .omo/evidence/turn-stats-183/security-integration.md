# TPS security prerequisite integration

Date: 2026-10-21 KST. Work command: 7.

## Source and scope

- Branch: `feat/turn-stats-4e82ccb4`.
- Checked source HEAD: `8774f61`.
- Reused `ea2f91598f24ba70e2f3192bb8a7fc74a2a8b144` in full as `e10ae73`.
- Reused `ec205bbe8c97ec7a6bbc36d9e91679cbad5f3c24` in full as `8774f61`.
- Only the first commit's CHANGELOG conflict needed resolution. Both security
  entries and existing TPS entries were retained. The diagnostics feature
  ancestor was not imported.
- Four prepared native TPS integration files remain uncommitted and unexecuted.
  Type checking and the tracked-file security gate included their current
  contents through intent-to-add entries. Native tests require the final engine.

The following 14 files match the verified predecessor checkout byte-for-byte:

- `.omo/evidence/apk-security/apk-list.txt`
- `.omo/evidence/apk-security/debug-journal.md`
- The three JSON files in `.omo/evidence/apk-security/mutation/`
- `docs/security-check.md`
- `scripts/dex-strings.ts`
- `scripts/private-strings.ts`
- `test/fixtures/private-dex.ts`
- `test/mutation/private-dex.test.ts`
- `test/mutation/private-strings.test.ts`
- `test/mutation/secret-scan.test.ts`
- `test/unit/private-dex.guards.ts`
- `test/unit/private-dex.test.ts`

No security rule, allowlist or private-value list was changed.

## Checks on the integrated source

Run through the shared `test` heavy slot:

```sh
bun run typecheck
bun test test/unit/private-dex.test.ts test/unit/private-strings.test.ts test/unit/secret-scan.test.ts test/unit/security-check.test.ts test/unit/doc-links.test.ts
```

Result: exit 0, 125 passed, 0 failed, 214 assertions. Type checking passed.
The run includes all tracked files, every reachable Git ref's files and
messages, npm package files and Android sources. These checks found no private
values. DEX guards, direct CLI regressions, message security checks and document
links also passed.

The predecessor's committed mutation evidence is retained unchanged. This
prerequisite integration does not claim a new mutation run.

## Frozen APK

The original APK and its read-only frozen copy have the same SHA-256:

`f9113fdc38f762419551ee00ee3d0cd5a834bf3052c69b4dcb534ab33eccefd3`

```sh
bun scripts/secret-scan.ts --pack .omo/evidence/turn-stats-183/apk-frozen-files.txt --out .omo/tmp/tps-apk-integrated-frozen.json
```

Result: exit 0; total 0, failing 0, secret 0, personal 0.
Hashes of both APK files were equal before and after this run. Neither file was
rebuilt or replaced. The prior two-finding comparison remains recorded in
`apk-security-comparison.json`; this receipt supersedes only its statement that
the TPS branch had not yet imported the correction.

## Remaining work

This is prerequisite evidence, not final TPS completion. The combined engine
candidate must follow verified compaction dev integration. Its revision remains
unassigned. Real engine contracts, bounded authenticated provider calls, final
integrated checks, independent review and dev integration remain pending.
No production engine, release version, tag, installation or phone was changed.

Both check monitors exited 0 and released their heavy slots. No service was
started by these checks. Existing runtime cleanup from web and Android QA remains
unchanged.
