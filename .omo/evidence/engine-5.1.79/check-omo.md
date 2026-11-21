# Engine 5.1.79: isolated check-omo (procedure step 4-1, work 383c012a)

Command (isolated home, no `--accept`, production gateway URL replaced by a closed port):
`bun run heavy omo-check -- env ZGW_HOME=<tmp> ZIGMINI_HOME=<tmp> ZGW_TRUSTED_URL=http://127.0.0.1:9 NPM_CONFIG_USERCONFIG=<tmp>/npmrc-empty ./check-omo.sh 5.1.79`, 2026-11-21 17:52-18:01 KST, tree `d59692e8` + uncommitted mutation-test fix.

## Run 1: stopped before install (bug 417)

- Log: `engine_version_invalid`; the start line shows an npm warning in place of the version.
- Cause (code): `host/omo-check/check.ts:186` returns stdout followed by stderr; `resolveVersion` (`:207-208`) takes the last line. npm warns on stderr about an unknown key in the user npm config, so the warning became the version. Not fixed in this work.
- Run 2 adds an empty npm user config to the isolated environment (test isolation, not a fix).

## Run 2

- Stock 5.1.79 installed, `5.1.79-zgw` built from the 14-patch manifest in the isolated home.
- Thread store report: shared store schema 10, candidate supports 14, compatibility `compatible` (the tool reads the schema number of `~/.omo/agent/gateway/gateway.sqlite`; it does not touch `~/.zigmini/data`).
- Integration tests: 29 pass, 0 fail.
- Unit tests: 5495 pass, 8 fail. All 8 are `test/unit/engine-compaction-original-package.test.ts`, error `compaction_original_lab_needs_contract_engine`.
- Cause of the 8 (code, bug 418): `test/fixtures/engine/compaction-original/lab.ts` `engineRoots()` accepts only a contract test engine path (`zgw-contract-engine`). check-omo passes `$ZGW_HOME/omo/5.1.79-zgw`. The same check is on origin/dev `2ae64e81`, so it fails the same way for any version. The same 8 tests pass on the contract test engine (the final `test:all`).
- Result file: `checks/2026-11-21T09-01-23-164Z-5.1.79-zgw.json` (`passed: false`, `hostCompatibility: compatible`) in the isolated home; the isolated home was moved to the Trash after this summary.
