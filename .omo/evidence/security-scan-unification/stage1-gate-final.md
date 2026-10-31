# Stage 1 gate (final) - security scan unification

- Branch `feat/security-engine-move` at `1ccaa7d8` (includes merge of origin/dev `e0340674`, engine pin 5.1.51-zgw.3), merged into `feat/security-scan-unification`.
- Earlier gate run (`stage1-gate-test-all.log`, commit `5b1d8275`): 9 failures in package-shape and release-pack guards (fixtures lacked `src/security/repo-scan.ts`). Fixed in `1ccaa7d8`.
- Second run with the work session's environment: 1 failure in `test/unit/bridge-omo-pin.test.ts`, caused by inherited `ZGW_RUNTIME_ENGINE` (production engine). Not a code defect; the session environment leaks production values.
- Final run, clean environment like dev's own evidence: `env -i HOME USER LOGNAME TMPDIR PATH=<bun + system dirs> ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all`. The repository security check read the real legacy list through its default lookup (no baseline override).
- Result: tsc pass; unit 3062 pass, 0 fail (185 files); contract 196 pass, 1 skip, 0 fail (62 files); exit 0. Log: `stage1-gate-test-all-clean-env.log`.
- Mutation: bundles private-strings, private-git-scope, private-dex, secret-scan passed in todo 5 (receipts in this folder); security-baseline passed in todo 6. The origin/dev merge touched no src/security file or mutation bundle.
