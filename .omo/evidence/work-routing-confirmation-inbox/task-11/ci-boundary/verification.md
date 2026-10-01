# Native contract lane correction

The production-pin contract lane accidentally included two Task7 candidate-only
native receipt cases. `test/runtime/README.md` explicitly keeps candidate-only
contracts separate from the unchanged production pin.

## Reproduction

Frozen source: `145e56f`, isolated worktree `task11-ci-baseline`.

```text
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo \
  bun test test/contract/bridge-continuity.contract.test.ts \
  -t "real native pending permission"
```

Monitor `mon_BMEZNDQE1031WZ87` / `bash_135` failed at
`expect(ui.nativePermission).toBeDefined()`: 0 pass, 1 fail, exit 1.
No installed runtime was modified.

## Correction and verification

The two native test bodies moved verbatim to
`test/runtime/bridge-continuity.test.ts`. A byte comparison confirmed that their
assertions and behavior did not change. Nine wire transport tests remain in the
production-pin contract file. The full inbox E2E imports the relocated native
tests as well, making its planned final run 22 cases rather than 20.

On the frozen tree with only this relocation, monitor
`mon_366X044GYX9WFJA0` / `bash_136` ran:

```text
ZGW_OMO_BIN=<unchanged installed 5.0.1> bun test test/contract
54 pass, 0 fail

ZGW_OMO_BIN=<approved isolated Task7 candidate> \
  bun test test/runtime/bridge-continuity.test.ts
2 pass, 0 fail

chain exit 0
```

Compiler validation on the same frozen tree passed with the repository's
external `tsc --noEmit` and type roots; `TYPECHECK_EXIT=0`, diff check exit 0
(`mon_4K2NEQB9NP6NBAFY` / `bash_140`). The first combined check timed out at an
interactive Git pager; the corrected command disabled that pager explicitly.

The actual-native replay produced one user-sourced `once` receipt after two
client response attempts. The native-host-loss case retained one original prompt
write and delivered zero stale native responses; the work stayed `unknown` and
the answer stayed `needs_review`.

Raw fixture archives remain in `production-pin/`, `candidate/`, and `red/`.
Harness and wire-fixture teardown removed owned runtime roots and processes.
No test was skipped, deleted, or weakened to make the installed pin pass.

The CI push trigger now includes the acceptance branch and version tags.
Previously neither this branch nor a `v*` tag could trigger the existing
main/PR-only workflow. This configuration change is not a claim that remote CI
has already passed.
