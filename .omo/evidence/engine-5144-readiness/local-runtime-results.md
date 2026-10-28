# Local engine readiness checks

This record distinguishes local test results from full security clearance, CI and updates.
The installed `5.1.35-zgw.8`, original preflight and original candidate remain unchanged.

## Installer reproduction

`installer-candidate.log` records exit 0. The existing installer APIs used an owned
copy of pristine 5.1.44, reproduced `5.1.44-zgw`, checked all 62 original and 62 patched
hashes, and completed the real RPC handshake/session/extension smoke check.
The candidate's 62 patched hashes still matched after smoke.
The copied baseline's 62 patched hashes also matched its existing manifest.
This did not install or select an operational engine.

## Baseline notification and reload

`baseline-notify-reload.log` records 12 passes, zero failures and exit 0 through
the owned copy of `5.1.35-zgw.8`.
The command covers the real client event sentinel, the plugin contract file and
the reload contract. Explicit notification uses a test-owned extension command,
the exact session and token, and a pre-registered event observer.
The original preflight failures remain separate.

The reload test SHA-256 is
`abad04e656143584df2bf658514d0b8371837a757ae53f02d90d6b2613f6a900`.
It exactly matches the separately authorized preflight correction.

## Candidate actual-dist fixture

The first run failed while resolving `core/session-entry-file.js` from the old
sparse module map. This is a fixture input gap when selecting the newer dist,
not proof of an engine behavior regression. Original output is retained in
`candidate-dist-compaction.log` and its evidence directory.
The follow-up fixture change reads missing dependencies only from the explicitly
selected candidate and records the module input hashes. All assertions remain.
Follow-up results are recorded separately; the first run is not rewritten.

The second invocation loaded the new file dependency but failed the remote
synthetic scenarios because the old resolver did not resolve the candidate's
new package export. The fixture now resolves that module from the selected
installation. It does not stub out the module or change the expected behavior.

`candidate-dist-compaction-attempt3.log` records 87 passes, zero failures and
exit 0. Its `idle-source-identity.json` contains 2,611 evaluation records for
47 unique candidate modules. All 47 recorded SHA-256 values matched the selected
candidate files in the lead's subsequent read-only comparison.
The SDK refusal adapter boundary still supplies synthetic outcomes from its
existing fixture; this is not a live SDK/provider test.

## Final source type and unit invocation

`candidate-full-suite-attempt2.log` records the complete `bun run test:all`
invocation after removing the invalid inherited Git index.
The typecheck passed. Unit results are 2,433 passes and one failure across
2,434 tests / 155 files, with 6,312 assertions.
The only failed test is the full remote-history security check: 14,922 findings.
The full command exited 1. The contract command did not run through `&&`.
The separately started `candidate-contract-suite.log` records 132 contract passes,
zero failures and exit 0. It executes the owned `5.1.44-zgw` candidate, including
version compatibility, explicit notification and reload preservation.
This separate success does not turn the original `test:all` result into a pass.

The same unit invocation passed the canonical tracked-file check, the npm-pack
and APK-source security check, package shape, candidate pin guards and the new
real-client notification guard. Source files and submitted evidence were staged
in the owned checkout's normal index; no commit was created.

## Diff formatting

The complete staged `git diff HEAD --check` reports trailing spaces in the
immutable preflight compaction patch and the preserved assertion-output logs.
Those bytes are retained to preserve candidate and original-failure identity.
The source/document diff outside `.patch` and `.log` files passes that check.
No formatting exemption or scanner rule was added.

## Remaining gates

Source mutation passed with fresh seed 2344381302: 47 mutants killed across four
bundles, zero survivors. Package dry-run and command 2's supplemental submitted-file
checks also passed. The single independent reviewer accepted the local implementation
and evidence but rejected overall readiness for full-history security and missing CI.
Only the planned last check of the newly written review/handoff evidence remains
among the authorized local checks.
The full remote-history check has already failed with 14,922 findings.
No exact-candidate CI, real-provider call, commit, integration or update occurred.
