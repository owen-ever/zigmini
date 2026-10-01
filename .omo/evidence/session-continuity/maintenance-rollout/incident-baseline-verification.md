# Failed-controller baseline verification

This is a baseline, not a fix or an operational approval. The controller still
contains the service-owner and native-exit defects identified in the incident
assessment.

Repository: `session-continuity-maintenance`, commit `d88833d`.
No controller or product source was changed for this run.

## Commands and results

```text
./node_modules/.bin/tsc -p .omo/evidence/session-continuity/maintenance-rollout/cutover.tsconfig.json
exit 0; no diagnostics

/opt/homebrew/bin/bun test ./.omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts ./test/unit/startup-deploy.test.ts
46 pass
0 fail
65 expect() calls
Ran 46 tests across 2 files. [1.63s]
exit 0

/opt/homebrew/bin/bun build .omo/evidence/session-continuity/maintenance-rollout/cutover.ts --target=bun
exit 0
stdout bundle: 46687 bytes
SHA256: 5a56e4713ea755e32d0331239103111ca9c4af1462552c9b923a69ef8d48e3a6
```

The bundle was captured in memory, not written over the reviewed operator or
any production file. These tests use temporary fixture roots and ephemeral
ports. The startup tests replace external commands inside their own fixture;
they do not run production `start.sh` or deploy a container.

## Interpretation

The existing suite passes with the known production-breaking implementation.
It does not exercise the Submitted KeepAlive owner, native process exit versus
socket shielding, or the complete failed-start recovery boundary. Its result
must not be represented as proof that the cutover is safe.

The LSP tool could not start `typescript-language-server` because that command
was absent from its PATH. The repository-local executable exists, and the
strict compiler command above ran successfully. No package installation or
global tooling configuration was changed.

## Cleanup

After the run, the system temporary directory contained no
`zgw-cutover-boundary-*` or `zgw-startup-deploy-*` roots. The tests' `finally`
blocks stopped their ephemeral servers and removed their runtime fixtures.
The compiler and build commands exited. No gateway, bridge, native host,
launchd job, watcher, or persistent test process was started by this baseline.

Separate launchd lifecycle work is confined to the independently owned
`launchd-fixture/` directory. Its result and cleanup are not covered by this
baseline.
