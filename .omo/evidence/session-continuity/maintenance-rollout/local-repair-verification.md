# Local cutover correction: not operational approval

User decision: keep the current conversation. The revised fixed target is
`01a0f554-3f54-7e0d-a5b6-6acbad6ce47d`, session
`zgw-main-20261001T023850Z.jsonl`, Goal
`cfdf3ef3-163f-4b80-ac40-81615089e8cf`. The previous parent, paused Goal and
run-a/run-b records were not modified or rebound. Progress remains
**32/32 + 1/2**.

## Implemented locally

- Capture the effective Submitted KeepAlive bridge owner, its PID,
  invocation, environment, process-group properties and stop timeout in
  the reviewed plan. Unknown or changed ownership is HOLD.
- Bind the new helper hashes into the plan and recheck controller/helper bytes
  after the current turn settles, before gateway teardown.
- Require the effective external operator to match the reviewed invocation,
  have `AbandonProcessGroup`, and not have KeepAlive before any Goal pause.
- Start an identity-bound kernel exit observer before gateway teardown.
  The observer only observes; it cannot signal either target.
- Require normal native `NOTE_EXIT` with `NOTE_EXITSTATUS`, not socket
  disappearance or parent reaping, before retiring its bridge owner.
- Remove the exact bridge job before TERM/CONT, validate process identities
  before signals, and require normal bridge exit, absent owner/process group
  and vacant replacement endpoints before startup.
  Manager removal and process reaping are asynchronous, so the controller
  waits for their positive final state rather than checking too early or
  treating a quiet interval as proof.
- Do not automatically continue a frozen bridge after an uncertain drain
  request. That could launch an unreviewed native generation.
- Keep existing no-replay behavior after a resume attempt and no blind
  database/history restoration after partial bootstrap.

## Checks actually run

- Combined focused Bun suite: **73 pass, 0 fail, 120 assertions**, exit 0.
  Includes controller, process-exit, bridge-owner, startup-deploy, fake-provider,
  manifest and reusable-runner tests across seven files.
- Strict fixture and controller TypeScript configurations: exit 0.
- Whole-repository `tsc --noEmit`: exit 0.
- `uvx basedpyright` for process-exit.py and both runtime Python observers:
  zero errors, warnings or notes. `uvx ruff check --no-cache`: exit 0.
- Controller build: exit 0, 54479 bytes, SHA256
  `b13f613262fe96a35a6c23f8bcfa159f33f90ffc7b93b4ddd730bc2e1aa6bfed`.
- Reusable CLI build: exit 0, 88754 bytes, SHA256
  `0476f5e2327ff0e22ea258f3abf2ce6974f74f5572f6022d5938d7ff6e25c43f`.
- `git diff --check`: exit 0. LSP executables remain unavailable on the tool
  PATH; strict direct compilers were used without suppressions.

Final actual-surface command (exit 0):

```sh
/opt/homebrew/bin/bun test/runtime/continuity-cutover/run.ts \
  --output .omo/evidence/session-continuity/maintenance-rollout/reusable-node-final
```

The final manifest pins the production runtime combination: Bun 1.4.2 bridge,
Node v26.9.0 native, OMO 5.0.1 / engine 2026.9.27. The test proves the native
executable with lsof rather than assuming its argv survives process.title.
All three cases pass: exact normal retirement, EADDRINUSE orphan inventory and
recovery, and successful replacement followed by one unfinished-todo effect
and one reply. Reconnect adds no effect or reply. Same durable UUID, history
prefix, Goal bytes, unfinished todo, model, high thinking and auto-compaction
survive. Replacement processes survive operator exit and removal of its job.

`reusable-node-final/report.json` is the machine receipt; 31 logs are preserved
under its `logs/` sibling. Cleanup audit reports no errors. Exact registered
jobs, owned processes and random runtime roots are absent. The old fixed
version-probe cache and generated ruff cache were also removed after checking
that no process held them; source and historical evidence were retained.

## Recorded failures and corrections

The first exit-observer run failed because the installed system Python 3.9
does not give `select.kqueue` a context-manager interface. The observer now
uses `contextlib.closing`; the real-process tests passed afterward.

A regression test then made a native fixture exit with status 7. Before
`NOTE_EXITSTATUS` validation, the test failed because the observer reported
successful native exit. After the change it rejects with
`process_abnormal_exit:native`; normal exit and wrong-incarnation cases also
pass. All fixture children are explicitly joined in test cleanup.

## Read-only entry-point check

`bun cutover.ts plan` exited 0. It matched the current parent and Goal above,
container `eb5bda37ca78`, and the effective legacy Submitted KeepAlive owner
at `gui/501/com.zigmini.omo-bridge`, PID 36602. The plan included all three
lifecycle helper hashes and checked the container source against `54214ac`.

This was only `plan`, not `check`, `execute`, a Goal command or deployment.
Its digest is not a final execution approval and becomes stale after further
code or protected-state changes.

## Remaining gates

The earlier Python-model and Bun-native results remain historical evidence in
`launchd-fixture/`. Permanent sources moved to `test/runtime/continuity-cutover/`.
The final Node-native matrix above supersedes them for runtime parity. The
first Node attempt exposed Darwin's 104-byte Unix socket path limit; random
canonical `/private/tmp` roots keep socket paths short. The reusable suite
accepts an explicit reviewed manifest, rejects output reuse, records errors,
preserves logs, and audits only its exact registered fixture resources.

Still required before production:

- Independent review of the revised controller, harness and complete evidence.
- A fresh applicable live plan, safe execution prerequisites, and actual
  post-restart continuation checks.

No production process signal, launchd mutation, deployment, session rebinding,
configuration change or cutover retry was performed for these checks.
