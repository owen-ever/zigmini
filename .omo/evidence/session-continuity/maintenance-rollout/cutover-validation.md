# Cutover controller validation

Preparation only. No live cutover was attempted. The native bootstrap and
reconnect proof artifacts predating this task were not edited or rerun.

## Parent drain revision

The initial legacy-readiness limitation below is retained as preparation
history. Parent resolved the execution mechanism with installed native's
advertised `generation_handoff` drain, not a fabricated zero-wake result:

- `gateway-drain-bootstrap-proof.ts`, `bash_232`, exit 0: native-enforced
  drain followed by same-parent restoration and one private write.
- `gateway-drain-busy-bootstrap-proof.ts`, `bash_233`, exit 0: a real native
  bash RPC stayed held on an HTTP event latch after `host_superseded`; native
  socket removal waited until release and one actual bash effect. Same UUID,
  Goal/todo/model/high/auto-compaction/history then survived bootstrap, followed
  by one continuation and one explicitly answered native write.
- Original proofs and raw artifacts remain untouched in the idle worktree's
  `gateway-surface/` directory. These are isolated proofs, not live cutover.

The controller pauses/resumes through the owning gateway WebSocket, preserving
the native requester instead of creating observer-owned continuation work.
The durable resume marker still precedes dispatch and forbids replay after
response loss. Gateway echo is only admission evidence; the actual Goal file
must show the same Goal resumed.

Review hashing now binds stable identity, source/config/services, Goal objective
and todo. It excludes only volatile history and Goal usage hashes, which this
turn itself changes; exact quiescent bytes remain mandatory before/after
teardown. Existing upgraded-runtime full wake checks were not relaxed.

Final parent run `mon_WFDSFTWY960AEVAM` / `bash_237`, exit 0:
strict compiler, **42 tests / 59 assertions / 0 failures**, static audit with
no violations, and controller bundle. Earlier closure-narrowing and event-catch
diagnostics were corrected, not suppressed. The same command performed a
read-only nonattaching legacy history probe: **2,258 native entries** exactly
matched the persisted prefix, hash
`bdfb56709b4c8bf771f54caf425dee95f7518f8297ce98d4b0e5f2d8cd5c6cc4`.
No pause, reload, signal or service change occurred.

### Exact Goal bytes regression

Independent operator gate B1 found that semantic Goal equality did not enforce
the additionally claimed raw-byte invariant. The focused regression failed in
`mon_F7DBYTDBFG1XTBTM` / `bash_241`: identical parsed Goal with different original
bytes was accepted. `assertPreserved` now also requires `goalBytes.equals`.

`mon_WVYJAFK2Y4K47YBF` / `bash_244` exited 0: strict compiler, **45 tests /
64 assertions / 0 failures** (43 controller tests and 2 startup tests),
static audit without violations, and rebuilt controller bundle. The prior
rejection is retained in `operator-gate.md`; the same reviewer subsequently
delivered **APPROVE** in its B1-only re-review. No runtime operation was performed.

## Original preparation record

The remaining sections describe the initial preparer's revision, not current
counts, hashes or the resolved legacy-drain approach. Current evidence is above
and in the operator gate.

### Delivered files

All are in this directory:

- `cutover.ts`: one-time controller, read-only plan/check, explicit execute.
- `cutover.test.ts`: focused isolated boundary and public-RPC wire tests.
- `cutover.tsconfig.json`: strict compiler coverage for these otherwise
  excluded evidence-directory files; `skipLibCheck` is false.
- `cutover.build.js`: controller build artifact, not an installed service.
- `CUTOVER.md`: invocation, prerequisites, exact stage/recovery boundaries,
  legacy observability blocker, operator registration/cleanup instructions.
- `cutover-validation.md`: this evidence ledger.

No product commit was made by this task. Parent-owned `review.md`, the three
original bundles and prior proof files were left untouched. The parent
separately committed startup changes in `1f3832f` and `cfbeda9`.

## Final checks

Working directory:
`/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`.

```sh
./node_modules/.bin/tsc -p .omo/evidence/session-continuity/maintenance-rollout/cutover.tsconfig.json
bun test ./.omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts
bun /Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/programming/scripts/typescript/check-no-excuse-rules.ts \
  .omo/evidence/session-continuity/maintenance-rollout/cutover.ts \
  .omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts
bun build .omo/evidence/session-continuity/maintenance-rollout/cutover.ts \
  --target=bun --outfile .omo/evidence/session-continuity/maintenance-rollout/cutover.build.js
bun .omo/evidence/session-continuity/maintenance-rollout/cutover.ts plan
```

Final combined run: `bash_24`, monitor `mon_ZVGEW2B3D40CXCJD`, exit **0**.

```text
40 pass
0 fail
50 expect() calls
Ran 40 tests across 1 file. [14.00ms]
No violations in 2 file(s).
Bundled 3 modules in 2ms
cutover.build.js 40.96 KB
```

The compiler emitted no errors. The test command passed in a single run;
there are no sleeps, polling loops, skipped tests, ordinary user prompts,
or production native processes in these tests. Two wire tests use the real
`OmoClient` with an owned authenticated WebSocket fixture bound to port `0`.
They check one `/goal resume` request and prevention of another dispatch,
including loss of the first response. Tests also reject missing/positive
wake evidence, worker/parent ownership ambiguity, active native state,
unresolved tools, wrong database ownership, changed protected state and
execution from a tool-owned process.

`git diff --check` exited **0**. Focused scans of the two new TypeScript files
found no suppressions, `test.skip`, `test.only`, `as any`, `as unknown`,
TODO or FIXME placeholders.

LSP diagnostics were attempted for both TypeScript files. The harness could
not find `typescript-language-server` on its PATH despite its existing
worktree-local installation. No package/global/LSP configuration was changed:
that would exceed the authorized artifact-only scope. The existing local
TypeScript compiler with the explicit artifact tsconfig was the diagnostic
gate instead. This is not a claim of clean LSP output.

## Real read-only surface checks

`plan` was actually run against the existing local Docker/native/service
state, not a fixture. It succeeded at both the parent startup commits:

- `bash_24`: checkout `1f3832f795fd7fffe9aafad6ae88d7815db28d68`,
  exit **0**.
- `bash_26`, monitor `mon_0YDDRXH87S6DFH7B`: checkout
  `cfbeda9670ea66857d6ebccdd18b111b5374be9a`, exit **0**.

The latter historical review hash was
`d8f2659e178c9ae850f97dd5cf1b08b79d063a9e1c5eb5caed2f064ceead1b9e`.
It is evidence of a successful plan, **not a live execution approval**.
The active parent can append history or change Goal accounting, so root must
review a fresh plan after the required controlled pause/quiescence.

The source input fingerprint was
`1087517aa2a70d8c7715728b3b898d6e1b521b5b3d59ef7a17939d802a84576d`.
The plan verified the full source blob inventory packaged in the live
container (`src`, `web`, `package.json`, `bun.lock`) against `54214ac`, and the
maintenance product inputs against `60451b4`. No tag-based inference or
worktree-name-based Compose project inference is used.

Observed live identities:

```text
container: 93e94385500a31a5cf8f16a9ca8c873f09b63a9cc95763a8d36f0d423e53ecf9
name: zigmini-gateway-gateway-1
image tag: zigmini-gateway:dev
image ID: sha256:ce3e3d5d5b807553e45d319d3863edcddcfb8b7ae9533ec6281f98e0fce14706
Compose project: zigmini-gateway
bridge: 33796, parent 1, start Tue Sep 29 07:54:31 2026
command: /opt/homebrew/bin/bun /Users/janos/Developer/zigmini-gateway/host/omo-bridge/bridge.ts
native: 33800, parent 33796, start Tue Sep 29 07:54:31 2026
socket owner: 33800, /Users/janos/.zigmini-gateway/run/omo-rpc.sock
pin: /Users/janos/.zigmini-gateway/omo/5.0.1
```

The gateway's main conversation binding was queried read-only **inside the
running container**, using `bun:sqlite`. No host live SQLite was opened.
Initial direct observer inspection used only protocol, registry and state
queries, with no attachment/open command and unconditional observer cleanup.

Actual `check` command:

```sh
bun .omo/evidence/session-continuity/maintenance-rollout/cutover.ts check
```

`bash_20`, monitor `mon_7691THM2RFCCS0K4`, exited **2**:

```json
{
  "status": "HOLD",
  "code": "gateway_not_quiescent",
  "detail": null
}
```

This is an expected safety refusal on the live active parent, not a passed
live cutover. It occurred before any pause, maintenance acquisition, backup,
signal, service edit or resume. This live check did not reach the later wake
readiness gate. The separate legacy observability limitation is established
by inspection of installed `connection-handler.js` state projection,
`agent-session.js` activity/command handling, the task extension veto, and the
old versus new model-control/continuity-control modules; it is not being
presented as an observed downstream error from this check.

## Failures encountered and corrected

- Initial `plan`, `bash_13`, exited **2** because Darwin `pgrep -P 33796`
  returned no child even though `ps` showed native PID `33800` and `lsof`
  proved its RPC socket ownership. The controller now derives the unique
  child from the process table and still checks its identity/socket.
- The first process-table edit exposed three strict TypeScript diagnostics
  concerning a possibly undefined child PID (`bash_18`, exit **1**).
  Explicit numeric narrowing fixed them; no suppression was added.
- Initial and subsequent isolated test runs passed (40/0/50). After the
  process fix and final source-gate changes, the full final command above
  again passed in one run.
- The original exact-HEAD gate was replaced after the parent committed the
  authorized startup delta. Ancestry, exact scoped product bytes, exact
  startup replacement, bundle hashes and a fresh checkout HEAD in the plan
  now establish the source boundary. Both approved startup commits passed
  the real plan entry point.

## Cleanup and live-state exclusion audit

- Both WebSocket fixtures close their observer and server and remove their
  uniquely named `zgw-cutover-boundary-*` temporary directories in `finally`,
  also on connection failure.
- Post-run inspection of the actual `$TMPDIR` found **zero** directories with
  that prefix. No fixture child process, container, native runtime or launchd
  job was started by the tests.
- All validation command monitors completed. None is a persistent watch.
- The production container, old bridge/native PIDs and process start times
  remained unchanged after validation.
- Actual gateway LaunchAgent SHA-256 remained
  `86e795eeb5280a092fbe7a7f04b721a8d02fcbb2145d9937cdf1cf722607a1c2`.
- Actual checker LaunchAgent SHA-256 remained
  `9c74655ad3038ce9436536021aaa7bf007f2357a4b7e5408d0a1963ffeb3756f`.
- The only pre-existing tracked modification remaining in the workspace
  audit was the parent's `review.md`; this task did not edit it. New files
  from this task are exclusively the six artifacts listed above.
- No execute invocation passed the external-operator boundary. A focused
  test deliberately invoked `execute` from a tool-owned process and verified
  immediate `external_launchd_operator_required`, before any plan/runtime
  command.
- No live Goal pause/resume, reload, gateway/bridge stop, maintenance
  acquisition, SQLite backup, deployment, pin/config/model/permission change,
  actual LaunchAgent change, operator registration, notification, message to
  a person, memo work, Task7/archive mutation, product edit or commit occurred.

## Artifact SHA-256

```text
29d193329fd39425186988a499584ae6423fb0c6b9dc07c88df95d4829d6f359  cutover.ts
e808715eb4b7f6951813f7822eeec3f7d3f4303256657c43d95827a7a77fa45a  cutover.test.ts
b8cd0a52f7e3605c02c8f15bed854d6a4ddbf177c3e286a308b1babd4fd76b3f  cutover.build.js
```

## What remains unexecuted

The full controller's production sequence and rollback boundaries have not
been driven end to end against Docker/launchd/native production. The isolated
tests are not that proof. The prior approved OP1 native cold-bootstrap and
OP2 reconnect/reload experiments remain distinct evidence.

Live execution remains blocked until full legacy ownership observability and
all current positive preconditions in `CUTOVER.md` are satisfied. This task
does not weaken the ordinary unfinished-Goal guard or solve that blocker by
changing product/native source. The choice was fail-closed preparation over
an unsafe executable approximation. Root owns the blocker resolution,
controller review, actual cutover and final state check.
