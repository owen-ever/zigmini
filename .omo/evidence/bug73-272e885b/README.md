# Bug 73 detection (work 272e885b) - evidence

- Schema location (read-only, installed packages): store `<agent dir>/gateway/gateway.sqlite`, `PRAGMA user_version`.
  Supported max = migration list length in `node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs:2`
  (5.1.30: `if(t>Le.length)throw new Ne(t,Le.length)`, error class `Ne`, code `gateway_schema_too_new`; 5.1.19: list `ke`).
- Values read 2026-10-14: 5.1.19-zgw 6, 5.1.30-zgw 7, global 5.1.32 7, 5.1.10-zgw no worker file; `~/.omo/agent` store 7.
- Replay: `bridge.log` lines 1-3593 (before the 10-13 07:20 restart) -> 404 schema warnings since the last bridge start;
  with production 5.1.19-zgw the doctor line is `[경고] thread gateway 스키마  저장소 스키마 7 > 운영 OMO 5.1.19-zgw 지원 6.`
- `doctor-this-mac.txt`: one `./doctor.sh` run on this Mac (worktree code, read-only, exit 0).
- `check-omo-5.1.30-isolated-before-fixture-fix.log` + `*-5.1.30-zgw.json`: `ZGW_HOME=/tmp/zgw-bug73-home-272e885b ./check-omo.sh 5.1.30`
  (no `--accept`). Contract 29/29. Unit 888/10: the 10 failures were `omo-check-maintenance.test.ts`, whose fixture
  copied check.ts without the new import; fixed in the next commit (23/23 after the fix).
- `test-all-summary.txt`: `ZGW_OMO_BIN=<isolated 5.1.30-zgw candidate> bun run test:all` -> tsc ok, unit 898/0, contract 97/0.
- `test-mutation.log`, `mutation/`: `bun run test:mutation` (fresh random seeds). Bug 73 suite seed 1739212156 killed 12/12
  (103 candidates, 2 equivalents listed in `test/mutation/thread-gateway-schema.test.ts`). All other suites 0 survivors.
  `required-question-resume` needs `ZGW_OMO_BIN` = patched candidate (without it: `mutation_region_missing`, the production
  OMO has no bug 32/69 patch); rerun with the candidate: seed 2044188715 killed 15/15 (`test-mutation-required-question-resume.log`).
- Full-candidate run during development: seed 1, all 103 candidates killed (not kept).
- Cleanup defect found after the first dev merge (`c1c12c8`): the `recursive: false` mutant of the store-copy cleanup made
  `rmSync` throw, so two fixture copies (`$TMPDIR/zgw-thread-gateway-*`, 8 KB) were left; the real store probe leaves none.
  The mutation runner now removes copies made during each mutant. After the fix: seed 1 all 103 killed, fresh seed
  732745169 killed 12/12 (`test-mutation-thread-gateway-schema-after-cleanup-fix.log`), 0 leftover folders.
