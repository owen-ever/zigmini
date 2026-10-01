# Continuity cutover suite

Run the complete suite from the repository root with one command:

```sh
bun test/runtime/continuity-cutover/run.ts
```

The checked-in profile uses Bun 1.4.2 for the bridge, Node v26.9.0 for native,
and the installed OMO 5.0.1 / senpi 2026.9.27 launcher. Those binaries must
already exist; the suite installs nothing. The immutable `legacy/` sources
and the approved `.omo/evidence/session-continuity/maintenance-rollout/bridge.build.js`
bundle are source-hash checked before runtime creation.

For another installation, copy `fixture.json` and pass `--config` with that
copy. Paths accept `${HOME}/`, `${REPO}/`, absolute paths, or paths relative to
the manifest. `nativeRuntime` selects `node` or `bun`; the corresponding
configured binary and exact version are verified. Source hashes are explicit
review inputs, not regenerated automatically when a check fails.

This is a macOS GUI `launchd` runtime suite. It does **not** deploy production,
modify production jobs, or authorize a cutover.

## Options

```text
--config PATH   fixture manifest
--output PATH   new report directory
--case NAME     all, retirement, eaddrinuse, or replacement
--help          command help
```

The default config is `fixture.json` beside `run.ts`. The command sets
`ZGW_CUTOVER_TEST_CONFIG` to the resolved config path before loading any
scenario module, so source paths, runtime versions, and hashes come from that
manifest.

Without `--output`, each invocation creates a unique directory under
`.omo/evidence/continuity-suite-runs/`. An explicit output path must not
already exist. Every run writes:

- `report.json`: selected cases, exact outcomes or errors, timestamps,
  runtime/source provenance, interruption state, and cleanup errors.
- `summary.md`: a short status and evidence index.
- `logs/`: bridge/operator and process-observer logs saved before runtime deletion.
- `diagnostics/`: preserved copies of registered runtime roots that survived a
  scenario and required suite-level cleanup.

## Scenarios

Cases run sequentially in one Bun process and stop after the first failure.

- `retirement`: proves bounded retirement of the registered legacy fixture.
- `eaddrinuse`: proves failed replacement startup and isolated recovery when
  the approved endpoint is already occupied.
- `replacement`: proves the approved replacement preserves and continues the
  durable session.

Use `--case retirement`, `--case eaddrinuse`, or `--case replacement` to run
one scenario. `--case all` is the default.

## Isolation and cleanup

Scenario runtimes use their manifest-pinned binaries and registered temporary
roots, markers, and `launchd` labels. The suite has no arbitrary home, port, or
service-name overrides and starts no permanent service.

Each scenario owns its normal `finally` cleanup. The suite then audits the
exact entries from `fixture_registry.ts`. For every registered label it checks
`launchctl print gui/<uid>/<label>` and requires both the
`com.zigmini.continuity-fixture-` namespace and the registered marker before
removal. Production labels are never eligible.

If a registered root remains, its diagnostics are copied into the run output
before the suite invokes `cleanupOwned(marker, root, removeJobs)` for that
registration. A runtime or job that cannot be positively proved owned is left
in place and reported as a cleanup failure; cleanup is never silently marked
successful. Already-removed roots still receive exact registered-job absence
and process-absence checks. If diagnostic copying fails, owned processes are
still stopped and the original diagnostic directory is retained and reported.

`SIGINT` and `SIGTERM` request a bounded stop. The active scenario is allowed
to finish its own cleanup, the suite performs its registry audit, writes an
interrupted report, returns nonzero, and does not start another scenario.
