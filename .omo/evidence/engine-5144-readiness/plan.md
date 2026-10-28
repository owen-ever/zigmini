# Engine 5.1.44 readiness

## Fixed scope and inputs

- Owner: gateway work `c2834b3c`, command 1.
- Source: `~/Developer/zigmini-engine-5144-readiness`.
- Branch: `fix/engine-5144-readiness`.
- Remote dev and initial HEAD: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Remote main: `e452e86a218e619d9e639cd6a4b3d92c22c33e0c`.
- Runtime: macOS arm64, Bun 1.4.2, Node 26.9.0.
- Dependencies: `bun install --frozen-lockfile --ignore-scripts`.
- Baseline engine: installed `5.1.35-zgw.8`, read only.
- Candidate: `~/Developer/zigmini-omo-check-5377caaa-lab/engine/omo/5.1.44-zgw`, Senpi `2026.10.21-3`, read only.
- Candidate manifest SHA-256: `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
- The existing eleven behavior patches remain represented by three patch files and 62 target files.
- The gateway release version and Android versionCode are not implementation inputs to change.

The original source and lab remain intact. Original failures and review history remain in
`~/Developer/zigmini-omo-check-5377caaa/.omo/evidence/omo-5144-5377caaa/`.
The original full runs were baseline 131 passed/1 failed and candidate 129 passed/3 failed
at the contract stage. Later targeted successes do not revise those results.

## Completion conditions

1. Bug 200 has a proven root, an explicit notification trigger, event-driven observation,
   and passing assertions through the actual engine and bridge.
2. Session reload validates optional idleMs as numeric, finite and nonnegative, excludes
   only its changing value (and the previously excluded heap metrics), and retains all
   other state preservation assertions.
3. Compatibility, candidate patches, installer and package provenance agree. Runtime
   evidence executes candidate dist with synthetic providers, rather than substituting
   old engine source fixtures.
4. The canonical security rules and actual configured private-string inputs cover every
   submitted file and the full authoritative remote ref set. Zero unresolved findings
   are required for integration. A reduced clone or secret-only CLI exit is insufficient.
5. The final combined tree passes the applicable existing checks below. Original failures,
   separate retries and source identities remain distinct.
6. A single independent final reviewer examines frozen evidence after real runtime QA.
7. Owned temporary test processes and fixture directories are removed. Code, candidates,
   logs, receipts and failure evidence remain available.
8. Required integration, CI and update decisions are explicit. Outstanding security,
   CI or authorization conditions prevent claiming the whole result complete.

## Investigation graph

Three parallel read-only lanes produce `status-investigation.md`,
`candidate-investigation.md` and `security-investigation.md`.
A dependent consistency node produces `investigation-check.md`.
The lead fixes command inputs below before product edits. That node is not the final reviewer.
Implementation scopes are separated after the reports identify the actual files.
Shared documentation and configuration edits are serialized.

## Verification categories

All checks belong to the lead unless a bounded implementation lane is explicitly assigned.
Evidence goes in this directory, with command, input hashes, start/end time in KST,
exit code and original output. Home paths are rendered as `~`; secret values are not logged.

| Category | Command / source | Input and prerequisite | Pass criterion |
| --- | --- | --- | --- |
| Static/type, unit and full contracts | `bun run test:all` | Final tree; explicit candidate `ZGW_OMO_BIN`; isolated test environment | Exit 0 for the complete invocation; no skips or weakened assertions |
| Baseline comparison | Existing notification and reload contract files via `bun test` | Explicit old installed engine; identical applicable test source | Deterministic behavior passes; version expectation differences stay separately classified |
| Candidate real runtime | Existing contract and candidate fixture override paths identified in candidate report | Frozen candidate dist; local fake providers; no real credentials | Observable assertions pass against the candidate; exact source hashes recorded |
| Installer and package | Existing engine install/package tests and package check commands identified in candidate report | Candidate manifest, patch hashes and distribution contents | Correct engine identity and package provenance; no gateway version bump |
| Source mutation | `bun run test:mutation` with affected existing filename filters | Fresh random seed; original mutation runner; affected source and guards | At least 20% of newly written cases are mutation sentinels; zero surviving non-equivalent mutants; reproducible receipt |
| Submitted-file security | Canonical private-strings tests and `scripts/secret-scan.ts --pack` where applicable | Every submitted file, evidence and applicable archive/APK content; actual private list and USER/LOGNAME | Zero unresolved findings; input inventory and rule/source hashes retained |
| Full-history security | Canonical Git-object check, not just secret-only history CLI | Full remote manifest including all actual refs; peeled-tag rows distinguished; actual configured inputs | Zero unresolved findings over the entire fixed set |
| Final independent review | One reviewer after runtime QA and evidence freeze | Final diff plus check receipts, original failures and remaining decisions | No unresolved review blockers; no false full-clearance claim |
| Cleanup | Existing `test/fixtures/owned-processes.py` for owned fixtures | Exact owned fixture roots only | No owned child processes; shared resources untouched |

If `test:all` stops before contracts, run the existing contract command separately to
capture the missing category. Keep the original full invocation failed.
Identical passing input evidence may be reused. A source change invalidates only the
checks affected by that change. Do not add unrelated late gates.

## Isolation, bounds and cleanup

### Fixed command expansion after source inspection

The existing `package-shape.ts` exports functions; invoking it as a CLI is not a
package check. Use `bun test test/unit/package-shape.test.ts` and the install tests.
The focused commands are:

- Baseline and candidate notification/reload: `bun test test/contract/omo-plugin.contract.test.ts test/contract/session-reload.contract.test.ts`.
- Candidate configuration/package: `bun test test/unit/engine-install.test.ts test/unit/engine-adapter.test.ts test/unit/version.test.ts test/unit/package-shape.test.ts test/unit/ci-workflow.test.ts`.
- Actual candidate compaction: `bun test test/unit/engine-compaction-preservation.test.ts`
  with `ZGW_COMPACTION_SOURCE_ROOT` set to the immutable candidate root,
  `ZGW_COMPACTION_IDLE_BASELINE=1` to prevent reapplying the old idle patch to
  already-patched dist, and `ZGW_COMPACTION_EVIDENCE_DIR` set to owned evidence.
  This checks evaluated actual dist modules with synthetic boundaries, not a live provider.
- Final combined source: `bun run test:all`, explicit candidate `ZGW_OMO_BIN`.
- Affected source mutation: `bun run test:mutation engine-adapter engine-install engine-revision omo-status-notify`.
  The notification lane adds the narrowly scoped `omo-status-notify` sentinel.
  Existing version assertions change with the actual compat input, not to hide failures.
- Security: `bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag"`.
  Final `test:all` retains the same full mirror and private-list input.
  New submitted files are staged in the isolated checkout's index for the final suite.
  No commit is created. Do not export `GIT_INDEX_FILE` into the whole unit suite:
  its nested temporary repositories must use their own indexes.

The full-history mirror will be a new owned `~/Developer/zigmini-engine-5144-history.git`
created with unfiltered `git clone --mirror`. Compare it to the remote before and after
acquisition. Preserve original mirrors from other works. Retain ref/object hashes and
aggregate counts without exposing values. The canonical test's existing `places`
reporter will additionally print counts by rule; this is reporting only and does not
change detection, exceptions, test inputs or zero-finding assertions.

No new provider-specific claim/commit assertion is presumed covered by the old source
fixture. The actual candidate RPC contracts and actual-dist synthetic compaction check
must be identified separately in the final coverage report.

2026-10-23 runtime finding: the first actual-dist compaction run failed because
the old sparse module map did not contain the candidate's new
`core/session-entry-file.js` dependency. Preserve `candidate-dist-compaction.log`.
The affected verification change is limited to reading missing module inputs from
the explicit candidate root and recording their hashes. Preserve the old sparse
mode and all behavior assertions. Re-run only this failed category before the final
combined checks; do not alter candidate bytes to satisfy the fixture.

The preflight candidate manifest and patch bytes remain exact. Installer reproduction
uses the existing `installStock`/`buildPatched`/`smokeEngine` APIs in an owned lab, with
the existing pristine installation copied as input; package shape checks and a dry-run
pack inventory bind the added manifest/patch bytes to distribution. A candidate copy
may be created by the existing installer, but no existing candidate label is overwritten.

The lead owns the security reporting/file fixes and paired docs. The notification
lane owns its contract/reload tests and event-delivery sentinel. The candidate lane
owns the four candidate input files, compat and the two existing pin expectations.
The implementation graph ends with a typecheck node. The lead runs the listed
runtime/full/mutation/security gates sequentially, followed by one final reviewer.

2026-10-23 execution correction: the first combined invocation inherited the
separate submission index into the pre-push fixtures. Three temporary-repository
tests failed while constructing their base commits (`invalid object` /
`Error building trees`). That misconfigured invocation was stopped and retained,
not counted as a product failure or pass. The corrected complete invocation uses
the isolated checkout's normal index, with no `GIT_INDEX_FILE` environment.
The authoritative full-history mirror and actual private-list inputs stay unchanged.

Use `env -u ZIGMINI_HOME -u ZGW_HOME -u CI -u ZGW_HEAVY_SLOTS -u ZGW_HEAVY_SLOT bun run heavy <kind> -- <command>`.
The wrapper uses the real home for shared slots; the child uses an isolated HOME and
runtime home. Keep actual USER and LOGNAME. Do not inherit provider keys or RPC controls.
Do not omit the configured private-string list from canonical security checks.
Whole test commands have a 30-minute bound. Mutation files and the whole mutation run
use the repository's bounded runner and fresh seeds. Start long commands with monitors.
Serialize this work's heavy commands; obey the shared total limit of two.

The existing mutation runner still references its legacy lock. Select an owned lock
path through its existing environment input when wrapped by the canonical heavy slot;
do not use the obsolete global lock or change runner behavior as unrelated cleanup.

Before and after heavy work, inspect disk space, fseventsd and large Bun/Node processes.
Initial observation: 43 GiB free; fseventsd approximately 10 MiB RSS.
Use short task-owned temporary paths for Unix sockets. Clean fixture roots through the
existing owner-aware process helper, then remove only this work's disposable test homes.
No browser/UI change is planned; actual engine RPC/bridge behavior is the relevant surface.

## Authorization boundaries

Local isolated branch creation, in-scope reversible fixes and non-destructive local
checks are authorized. Commits, dev integration/push, history rewriting/ref deletion,
credential rotation, PRs, CI, tags, publication, installed-engine changes, gateway
restart/update, phone installation and real-provider tests are not authorized.
Prepare a concrete required inbox decision before any such action.
The October 21 history-cleanup permission and prior release exceptions do not apply.

Unrelated diagram180, later ASD wording, UI185/199, paused notification196/197,
diagnostics and beta.7 post-publication documentation are not imported.
The installed engine's failed conversation summary is read-only incident context.
Its precise original cause and any candidate fix remain unproven.
