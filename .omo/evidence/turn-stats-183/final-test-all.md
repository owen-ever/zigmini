# Final combined type, unit and contract check

Tested index tree: `f74e0850ef13ea3bcd4033ece3a6571a8d4123c4`.
Verified upstream parent: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99`.
Actual immutable candidate: `5.1.35-zgw.8`.

Monitor `mon_MCETSMDZHCARWVM9` ran:

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="${LOGNAME:-$USER}" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 ZGW_OMO_BIN=/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8/node_modules/omo-ai/bin/omo.js bun run heavy test -- bun run test:all
```

Result: exit 0. Type checking passed. Unit tests: **2432 passed, zero failed**
across 154 files (199.65 seconds). Contracts: **132 passed, zero failed** across
46 files (375.36 seconds). The chain includes the existing tracked-file,
reachable-history, package/source security gates; no scanner rule or allowlist
was changed.

The extra contract includes actual final native loader registration, the
in-memory managed-account store and an SDK boundary that throws its offline
sentinel before a provider query. This run made no actual subscription call.

## Preserved failures

`final-first-run-findings.md` records the old revision assertion, malformed DEX
fixture and parent's missing USER environment, plus the stale precomment/body
expectation. Their corrections preserve their original behavior assertions.

The preceding full run `mon_VG1PZGZHYFS07AVZ` passed all 2432 units but one of
131 contracts timed out: the existing second-prompt/steering RPC case. No code
or assertion was changed for that timeout. Its isolated diagnostic
`mon_B0701CEND3TMWVBA` passed (1 passed, zero failed, exit 0; 2.93 seconds).
The cause of the one timeout remains unconfirmed. The final complete run above
also passed that unchanged case; the prior failure is not erased.

## Limits

This receipt is not a final feature approval or dev-push claim. Actual
subscription attempt 3 returned output usage 644 and failed its 512 acceptance
bound. All three original attempts remain consumed. Fresh full mutation,
independent final review and the unresolved actual-provider gate remain separate.
