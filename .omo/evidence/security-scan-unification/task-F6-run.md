# F6 mutation execution receipt

CONFIRMED: tested HEAD `1c830fd3d753a1f8583353040116a0e68150044b`.
Branch: `feat/security-scan-unification-v2`.
The foreground wait for `/tmp/zgw-secscan-1cedcbe3/handoff/int-3.md` exited 0; its first line was `DONE`.

## Exact command

The command ran from `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3`.

```sh
BUN_DIR="$(dirname "$(command -v bun)")"
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/bash \
  TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification \
  perl -e 'alarm shift; exec @ARGV' 5400 \
  bun run heavy mutation -- bun run test:mutation \
  private-strings private-git-scope private-dex secret-scan \
  security-baseline security-scan-cli security-web
```

The shell used `pipefail`. It replaced the home prefix with `~` before saving stdout/stderr to `task-F6-run.log`. That generated log is ignored by Git; this receipt and the seven JSON receipts preserve the committable results. No mutation seed, count, timeout override, synthetic security baseline, agent engine path, production port, ZIGMINI_HOME, or ZGW_HOME was inherited. The foreground command exited before any result processing or handoff.

## Results

CONFIRMED by the generated receipts referenced in `task-F6.json`:

| Bundle | Fresh seed | Mutants | Killed | Survivors | Timeout kills included |
| --- | ---: | ---: | ---: | ---: | ---: |
| private-strings | 1801826924 | 20 | 20 | 0 | 2 |
| private-git-scope | 2046904913 | 9 | 9 | 0 | 0 |
| private-dex | 1430351323 | 12 | 12 | 0 | 0 |
| secret-scan | 2087518523 | 20 | 20 | 0 | 0 |
| security-baseline | 1397272498 | 20 | 20 | 0 | 0 |
| security-scan-cli | 471006242 | 24 | 24 | 0 | 0 |
| security-web | 1474367654 | 24 | 24 | 0 | 3 |
| Total | - | 129 | 129 | 0 | 5 |

```text
MUTATION_RUN files=7 passed=7 failed=0 timedOut=0 notRun=0 seconds=56
F6_EXIT_CODE=0
HEAVY_LOCK_RELEASED_EXIT=0
```

The five timeout kills are mutant subprocess deadlines, not bundle timeouts. Their raw receipt verdict remains `timeout`; no limit was raised or verdict changed. The existing runner treats these non-null `killedBy` outcomes as killed. The other 124 mutants were killed by guards. The two explicitly recorded unmutated controls passed and are not included in the 129 mutants.

## Appendix B count

CONFIRMED: the baseline is `e03406746361c17af210cc24d6658f227f6e7034`, the merge base with origin/dev at execution. This excludes unrelated engine and persona work already present before Work A. The tested tree contains 150 new guard function source definitions and 37 new direct test block source call sites. Parameterized factories count once. A renamed existing function or test title does not count as new. The per-file inventory and counting method are in `task-F6.json`.

`150 / (37 + 150) = 150 / 187 = 0.8021390374331551`, or **80.2139%**. The required minimum is 20%.

## Scope and disposition

No source, test, configuration, exclusion, or timeout changed. No commit was created, as explicitly requested. Evidence remains uncommitted for the orchestrator. No out-of-scope bug was established. The shared mutation lock was absent after the runner exited.

CONFIRMED: JSON parsing and assertion checks matched every summary seed, mutant count, verdict category, survivor list, total, inventory sum, and ratio to the raw receipts and counted source inventory. All own evidence files passed the home-prefix check. HEAD remained unchanged and the tracked diff was empty. LSP diagnostics could not run because the configured Biome executable is not installed. No dependency was installed because this node may write evidence only.
