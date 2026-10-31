# test:all with candidate 5.1.51-zgw.3 (work ad0b0974, command 2)

- Tree: branch `fix/compaction-model-sonnet55-fallback` = origin/dev `d42caa4e` (latest at 2026-10-31 17:51 KST) + this change.
- Command: `env -i HOME USER LOGNAME TMPDIR PATH bun run heavy test -- env ZGW_OMO_BIN=<lab>/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run test:all`,
  lab `~/Developer/zigmini-omo-check-ad0b0974`.
- Result: exit 0. tsc clean. Unit: 3023 pass, 0 fail (182 files). Contract: 196 pass, 1 skip, 0 fail (62 files).
- check-omo 5.1.51 (same lab, clean environment): contract 29 pass 0 fail, unit 3023 pass 0 fail, host store
  compatibility "compatible" (schema 10). Result JSON: `check-omo-5.1.51-zgw.3.json`.
