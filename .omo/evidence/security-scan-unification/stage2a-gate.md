# Stage 2a gate: security scan unification

- Branch: `feat/security-baseline-store`.
- Tested source: `bcb3bb50`, todo 12, after todos 8-11.
- `git fetch origin` exited 0. `origin/dev` is `e03406746361c17af210cc24d6658f227f6e7034` and is already an ancestor of HEAD. No new merge was necessary.
- All four upstream handoffs had first line `DONE` before source edits.

## Full gate

Run from `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3-store`:

```sh
BUN_DIR="$(dirname "$(command -v bun)")"
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo" perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all
```

- Exit 0, `STAGE2A_TEST_ALL_EXIT=0`.
- `tsc --noEmit`: passed.
- Unit: 3101 passed, 0 failed, 189 files, 226.59 seconds.
- Contract: 198 passed, 1 existing skip, 0 failed, 64 files, 482.07 seconds.
- Existing skip: packaged beta7 live-old/schema10 update preserves real registered state and completes. No test was disabled by this work.
- Repository security tests used the real legacy list through normal default lookup. Neither baseline override variable was set.
- Full output: `stage2a-gate-test-all.log`. Generated home paths are redacted to `~`.

## Mutation gate

```sh
BUN_DIR="$(dirname "$(command -v bun)")"
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification perl -e 'alarm shift; exec @ARGV' 1200 bun run heavy mutation -- bun run test:mutation security-baseline
```

- Exit 0, `STAGE2A_MUTATION_EXIT=0`.
- Fresh seed: 2022146593. No seed override was set.
- 166 candidates; 20 generated; 20 killed; 0 survivors; 0 exclusions.
- Control passed in 157 ms; mutation run took 2503 ms.
- One suite passed, zero failed, zero timed out, zero not run.
- Receipt: `2026-10-31T114944.324Z-security-baseline-seed2022146593.json`.
- Output: `stage2a-gate-mutation.log`.
- Full tests and mutations used the shared heavy wrapper and stayed within the total-two slot limit.

## Commit and scope audit

- `git log origin/dev..HEAD`: all 16 source/plan/evidence commits have author and committer `owen-ever`.
- No co-author trailer was found, case-insensitively.
- The branch diff contains zero root-based home path prefixes.
- `git diff --check`: exit 0.
- Todo 12 compiler and release regression checks passed: 39 tests, 0 failures. Red and intermediate failed runs remain in `task-12.log`.
- New release cases use synthetic isolated homes and injected external commands. They do not call npm.
- No defect in todos 8-11 required a gate fix.
- No push, dev/main merge, deployment, production state change or installed engine change occurred.
- CHANGELOG and patch notes remain orchestrator-owned and unchanged.
- TypeScript LSP cannot initialize because TypeScript 7.0.2 provides no tsserver.js. The compiler passed.

## Evidence coverage

The full-gate log and mutation receipt were generated after the full suite began. The existing repository security test is run once more after staging these evidence files, so its tracked-file input includes the evidence commit. This is an evidence-input change, not a second full gate.

Result: exit 0, `STAGE2A_EVIDENCE_SECURITY_EXIT=0`. All 23 tests passed with 29 assertions in 72.56 seconds. Tracked files, reachable Git objects, package files and APK sources had zero findings. Output is in `stage2a-gate-security.log`. All commands and mutation supervisors have exited. Temporary test gateways and mutation fixtures completed their normal cleanup.
