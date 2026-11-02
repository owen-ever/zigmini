# Todo 19: pre-change evidence

Source: `04d2da73`, branch `feat/security-scan-cli`.

## CI account-name behavior

CONFIRMED: `.github/workflows/ci.yml:34` runs `bun test test/unit` without a baseline-mode declaration.
The pre-migration implementation adds the executing account name through `withUser`; the migrated implementation preserves that behavior through `machineTerms` in `src/security/terms.ts:55` and `loadPrivateSet` in `src/security/repo-scan.ts:356`.
An account name of at least three characters is lowercased and added once, including for a hash-only source. Short names are omitted. No real account value was printed or recorded.

Executed before editing the repository test or CI:

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" PATH="$CLEAN_PATH" LANG=en_US.UTF-8 \
  bun test test/unit/private-strings.test.ts --test-name-pattern baseline-loading-adds-the-mac-user-name-once
```

Exit 0: 1 pass, 0 fail, 22 filtered out. The existing guard checks the account term on legacy and hash-only paths with synthetic machine values.

## Red test for the declared CI mode

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" PATH="$CLEAN_PATH" LANG=en_US.UTF-8 \
  ZGW_SECURITY_BASELINE=hash-only \
  ZGW_SECURITY_BASELINE_FILE=/tmp/zgw-task19-absent/baseline \
  ZIGMINI_PRIVATE_STRINGS=/tmp/zgw-task19-absent/list \
  bun test test/unit/private-strings.test.ts --test-name-pattern 'every file git tracks'
```

Exit 1: 0 pass, 1 fail, 22 filtered out. Error: `private_scan_baseline_missing`.
The source migration already fails closed for missing explicit sources, but the repository test does not yet honor the explicit CI hash-only declaration.

`CLEAN_PATH` is the Bun binary directory followed by `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`.
No production files were moved or modified.
