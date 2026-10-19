# Work 256e74a3: gateway OMO 5.1.30 -> 5.1.35 (senpi 2026.10.16)

Candidate: `5.1.35-zgw`, built by `buildPatched("5.1.35")` in an isolated home
(`/private/tmp/zgw-omo5135-256e74a3-home`, removed after the work). Every gate ran
with the shared heavy lock, a time limit and the operator `ZGW_*`/`ZIGMINI_*`
variables removed. `ZGW_OMO_BIN` pointed at the candidate.

| Gate | Tree | Result | File |
| --- | --- | --- | --- |
| `ZGW_HOME=<isolated> ./check-omo.sh 5.1.35` (no `--accept`) | b1d069a + c7cd9b5 | contract 29/0, unit 1680/0, pass | `check-omo-5.1.35.txt` |
| `bun run test:all` | merged dcd4bd6 (origin/dev 1befd57) | tsc ok, unit 1684/0, contract 105/0 | `merged/test-all-summary.txt` |
| `bun run test:mutation` (new random seeds) | merged dcd4bd6 | 68/69 suites; one survivor in `src/omo/generations.ts` (bug 123), reproduced with seed 1939046677 on origin/dev 1befd57 alone, not caused by this work | `merged/mutation-summary.txt` |
| `update-restart-continuity.contract.test.ts` x5 | merged dcd4bd6 | 5/5 | `merged/contract/` |
| same x5 before the dev merge | 9cb77ef | 3/5; both failures were `session_path_in_use` (bug 118, fixed on dev 1befd57) | `pre-merge/contract/` |
| Update rehearsal: registry zigmini 0.8.0-beta.1 -> broken HEAD package -> HEAD package | 9cb77ef | 18 passed, 0 failed, 1 skipped (voice) | `update-rehearsal-steps.txt`, `update-rehearsal.json` |

Update rehearsal (a temporary copy of `scripts/fresh-install-check.ts`, not
committed): 0.8.0-beta.1 from npm set up `5.1.30-zgw`. An update to a broken
build of this tree built `5.1.35-zgw`, failed, rolled back (`rolledBack=true`)
and left `omo/current` at `5.1.30-zgw` with 0.8.0-beta.1 `omo=ready`. An update
to this tree switched `omo/current` to `5.1.35-zgw`, `omo=ready`, with
`omo/LICENSE-ACCEPTED.json` byte-identical and no new permission consent. The
run cleaned up its launchd labels, processes, ports and folders.

Test changes forced by upstream or the pin: `engine-adapter.guards.ts` and
`version.guards.ts` assert the pin literally; `model-thinking.contract.test.ts`
reads the per-model thinking memory from `state.json` (senpi 2026.10.13).

LAN addresses and token prefixes in the rehearsal files are masked.
