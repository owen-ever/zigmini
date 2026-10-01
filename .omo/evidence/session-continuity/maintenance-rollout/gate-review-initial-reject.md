# Final pre-operation gate review

- recommendation: **REJECT**
- confidence: **High** for the two concrete blockers below. The real launchd/native matrix was inspected, not repeated, as required.
- reviewer: `st_01a0f613`, one independent reviewer; no children.
- reviewed workspace: `/Users/janos/Developer/zigmini-gateway-wt/continuity-cutover-gate-20261001`
- reviewed base: `d88833d`; fixed 44-file overlay matches the supplied manifest.
- evidence workspace: `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance` (read-only).
- production disposition: **HOLD**. No deployment, cutover, production signal, job change, Goal change, session rebinding, or host SQLite connection was performed.
- report location: fallback `.omo/evidence/<goal>-gate-review.md`. The required SDK status consultation returned `ULW_LOOP_PLAN_MISSING`; no plan was created or changed.

Path aliases below:

- `R` = reviewed workspace above.
- `M` = evidence workspace above.
- `A` = `.omo/evidence/session-continuity/maintenance-rollout`.
- `H` = `test/runtime/continuity-cutover`.
- `Q` = `M/A/reusable-node-final`.
- `O` = `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai`.

## originalIntent

Finish gateway-only, work-aware idle-only continuity while keeping CURRENT durable parent `01a0f554-3f54-7e0d-a5b6-6acbad6ce47d` and Goal `cfdf3ef3-163f-4b80-ac40-81615089e8cf`. Preserve the original todo/history/model/high thinking/automatic compaction without replay, migration, synthetic restoration, forced drain, or an unverified production change. Provide a reusable isolated test environment after the failed cutover.

The supplied ledger remains **32/32 + 1/2**. The reusable harness is a separate item, not a new denominator or evidence that rollout finished. This reviewer did not edit any ledger.

## desiredOutcome

A locally corrected controller and reusable harness whose demonstrated runtime and cleanup behavior apply to the intended operation. Approval would permit advancing to separately authorized, fresh live preflight, not claim deployment or completion of live continuation.

## userOutcomeReview

The lifecycle correction addresses the actual incident: it watches normal native process exit instead of socket disappearance, binds the effective Submitted KeepAlive owner, removes that owner before continuing the empty bridge, and retains uncertainty/no-replay boundaries. The fixture meaningfully exercises real pinned native/bridge behavior rather than replacing that behavior with a Python bridge model.

Nevertheless, the local artifacts are not ready to advance as verified operational inputs. The controller launches a different Node version from the successful final fixture and live native. Separately, a fixture timeout leaves a referenced filesystem watcher alive after the timeout and runtime deletion; a fresh focused Bun reproduction required external termination. A reusable suite that hangs on this named failure path does not meet bounded-stop/failure-cleanup requirements.

These are not objections to architecture or hypothetical future use. They concern the supplied runtime-parity and reusable failure-cleanup requirements. Nothing here asserts that Node v26.8.2 necessarily corrupts sessions; the failure is that it is an unreviewed runtime substitution that the v26.9.0 proof does not cover.

## blockers

### B1 - Controller does not preserve the verified native executable/runtime

- violatedCriterion: **C5 - production runtime parity / only verified changes reach production**; also limits C8's QA applicability.
- evidencePointer: `R/A/cutover.ts:78-81,271-285,332-350,696-700`; `R/host/omo-bridge/bridge.ts:34-55`; `R/H/actual_environment.ts:98-115`; `R/H/actual_pins.ts:11`; `R/H/fixture.json:3-9`; `Q/report.json:14-20`; `O/bin/omo.js:1,20-24`; `O/bin/lib/bun-runtime.js:15,97-123,184-197`; `O/bin/lib/launcher.js:123-136`.
- observation: The controller passes a new environment with PATH `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin` and no `OMO_RUNTIME` into the replacement bridge. The bridge prepends only pinned package bin directories, then invokes the `#!/usr/bin/env node` launcher. The final fixture instead puts `/Users/janos/.hermes/node/bin` first and explicitly sets `OMO_RUNTIME=node`.
- independent reproduction: Both the controller PATH and the bridge-expanded PATH resolve Node to `/opt/homebrew/bin/node`, **v26.8.2**, real executable `/opt/homebrew/Cellar/node/26.8.2/bin/node`. Read-only `lsof -a -p 40959 -d txt -Fn` identifies live native 40959 as `/Users/janos/.hermes/node/bin/node`; that executable reports **v26.9.0**. `/Users/janos/.bun/bin/bun --version` reports **1.3.14**. Calling only the launcher's decision function under the controller-equivalent environment produced:

```json
{"execPath":"/opt/homebrew/Cellar/node/26.8.2/bin/node","bunCandidate":"/Users/janos/.bun/bin/bun","decision":{"reexec":false}}
```

The inspected launcher uses `process.execve(process.execPath, ...)` for the engine, so the Node selection propagates. No native host was launched to establish this finding.

- related startup issue: `futurePlist` preserves arbitrary existing PATH values and adds only Compose project identity. The inspected existing gateway/checker plist PATHs do not select the verified Hermes Node first. `start.sh:86-94` uses inherited PATH when it must launch a bridge. Thus correcting only a fixture setting does not establish future-boot parity either. Pin/package version checks are not executable/runtime checks.
- smallest fix: Bind the intended native runtime and executable/version into the reviewed plan; preserve that selection in the immediate replacement and future startup environment, reject drift before teardown, and verify the same effective selection in the isolated proof. Keep vendor/native files untouched. Generate fresh hashes and a fresh applicable plan after the local correction; do not treat current Node-native PASS receipts as proof of the controller's present launch environment.

### B2 - Timeout leaks a referenced watcher and prevents bounded suite exit

- violatedCriterion: **C6 - reusable execution with bounded stop and cleanup on success/failure**.
- evidencePointer: `R/H/actual_events.ts:25-63`; callers `:104`, `R/H/actual_operator_fixture.ts:76`, `R/H/actual_failure.ts:61`; suite signal/termination path `R/H/run.ts:79-87,172-182`; promised behavior `R/H/README.md:65-84`.
- observation: `within` rejects and clears its timer but does not cancel the underlying work. `waitForPath` closes its `FSWatcher` only on a matching path or watcher error. When the readiness/socket/receipt file never arrives, the timeout leaves the watcher referenced. Neither normal root deletion nor returning a nonzero `process.exitCode` disposes it. The suite's SIGINT/SIGTERM handlers only mark an interruption while that work runs.
- independent reproduction: An isolated **Bun 1.4.2** child imported the actual frozen `waitForPath`, watched a nonexistent file in a reviewer-owned temporary directory, and deterministically fired the exact timeout callback (no polling or fixed sleep). It awaited the expected rejection, removed the directory, and printed completion. Its process still did not exit within a bounded 2-second exit wait. The reviewer then terminated and joined only that owned child and removed its temporary root.

Exact result:

```json
{"outcome":"process retained after settled timeout and root deletion","stdout":"timeout rejected\nscenario-done\n","stderr":""}
```

Cleanup result: `{"code":null,"signal":"SIGTERM"}`. This is a failing behavioral probe, not a failed test suppressed to obtain the 73-test pass.

Core of the in-memory reproduction (executed with the actual helper, not written into the workspace):

```js
const real = globalThis.setTimeout;
const callbacks = [];
globalThis.setTimeout = (callback, delay, ...args) => {
  callbacks.push(callback);
  return real(callback, delay, ...args);
};
const pending = waitForPath(root + "/missing.ready", "gate timeout probe");
globalThis.setTimeout = real;
if (callbacks.length !== 1) throw new Error("unexpected timer inventory");
callbacks[0]();
try {
  await pending;
  throw new Error("timeout not rejected");
} catch (error) {
  if (!String(error).includes("timed out")) throw error;
  console.log("timeout rejected");
}
rmSync(root, { recursive: true, force: true });
console.log("scenario-done");
```

The parent subscribed to the child's exit and completion output before awaiting them, bounded the exit wait, and killed/joined the child in `finally`. Only the deadline was controlled; filesystem watching and the Bun event loop were real.

- smallest fix: Give the path watcher an owner that closes it on every settlement, including timeout/cancellation. Ensure early failures dispose other already-started observers/clients rather than leaving them live until unrelated events. Add a deterministic timeout/early-failure check that requires the isolated runner to exit and its exact resources to be absent. A forced exit is not a substitute for cleanup.

## Requirement breakdown

Criterion IDs are local traceability labels for the supplied brief, not additional requirements.

| ID | Supplied requirement | Finding |
| --- | --- | --- |
| C1 | Frozen scope; gateway-only product; no vendor/native edits or main-tree installs | PASS. All 44 overlay hashes match. `git diff 60451b4 -- src host web Dockerfile compose.yaml deploy.sh package.json bun.lock` is empty. Legacy snapshots equal `54214ac` blobs. Only this report is a persistent reviewer artifact. |
| C2 | Keep current UUID/Goal and exact todo/history/model/high/compaction, no migration/restoration | PASS for inspected local controller boundaries and fixture comparisons, not live continuation. `cutover.ts:25-31,170-201,218-268,706-718` binds current identities and exact state/prefix comparisons. Native tool display no longer overrides durable custom todo state. |
| C3 | Native-owned drain, real normal exit, not socket disappearance/forced drain | PASS for correction. `process-exit.py:52-83` subscribes before ready, rechecks identities, and requires normal zero exit. `cutover.ts:624-654` starts it before gateway stop and waits native exit before retirement. Fresh abnormal-exit and wrong-incarnation tests pass. |
| C4 | Exact launchd owner retirement; no respawn; one-shot operator descendants survive | PASS for inspected order and supplied actual scenarios. Owner properties/environment/timeout bind to the plan; rechecks precede exact removal and TERM/CONT. Effective external operator PID/args/AbandonProcessGroup/no-KeepAlive gate precedes Goal pause. Actual survival is source-enforced and reported in both replacement routes. |
| C5 | Verified actual runtime parity | **FAIL B1**. Node v26.9.0 fixture/live executable versus v26.8.2 controller resolution. |
| C6 | Reusable CLI/config/reporting/isolation and bounded cleanup on failure | PARTIAL: CLI, manifests, output non-reuse, registered-job restrictions, and successful-case cleanup verified. **FAIL B2** on timeout liveness/cleanup. |
| C7 | No blind rollback, synthetic state restoration, forced native kill, duplicate resume | PASS for controller. Stage-specific HOLDs, no post-drain automatic CONT on uncertain outcome, exclusive run directory and resume marker, no resume retry in catch/finally. Wire-loss/repeated-resume tests freshly pass. |
| C8 | Meaningful actual QA; distinguish verification from deployment | PARTIAL. Three real-runtime cases and code-enforced comparisons are supported by matching sources/logs/report. They do not cover the controller's actual runtime environment (B1), and green focused tests missed B2. Live cutover remains explicitly pending. |
| C9 | Startup only via start.sh -> deploy.sh; no host live SQLite open | PASS by source and startup tests. Controller DB operations run through Docker; it was not executed in this review. No host SQLite database was opened. |

## Three scenario traces

### 1. Retirement

`actual_retirement.ts:51-172` starts an isolated Submitted KeepAlive legacy job, creates todo and Goal through real native tools, pauses the Goal, establishes high thinking and unfinished work, closes the client, and arms the actual production exit observer. It freezes only the bridge, requests native SIGUSR1, awaits native and descendant exit, requires only the stopped bridge to remain, removes the registered job, sends TERM then CONT, and awaits normal bridge exit. Job/workload absence is required before a result is returned.

`Q/report.json:41-100` records bridge/native 86633/86635, descendant 86645, no restart log, high/auto-compaction, and zero cleanup actions. `logs/zgw-actual-launchd-retirement-RVDweK/bridge.stderr.log:1-4` contains Node native startup and native generation drain. The socket is not the exit barrier.

### 2. EADDRINUSE, orphan drain, and recovery

`actual_failure.ts:48-136` first retires the legacy generation, then starts the approved replacement under a real one-shot operator while an owned server occupies the port. Exit/log observers are armed before releasing startup. The failed bridge leaves exactly one orphan root, whose executable and socket ownership are checked. The operator exits normally and its job is removed. The orphan receives native SIGUSR1 and must exit normally before recovery uses the same stored session; `assertPreserved` compares history prefix, Goal bytes, todo, and controls.

`Q/report.json:102-157` records port 49789, orphan 87455 with PPID 1, normal orphan drain and recovery. `logs/zgw-actual-launchd-eaddrinuse-KE1FWn/replacement.stderr.log:3-20` independently contains actual bundle EADDRINUSE and subsequent native drain. `preFailureDescendants:[]` is not treated as proof that startup had no child: the post-exit orphan inventory proves the opposite. Recovery's log says `restarting in 1000ms`; source callback scheduling is not itself a respawn, and the source-enforced final workload checks plus fresh absence audit found no surviving process.

### 3. Replacement, operator survival, continuation, reconnect

`actual_survival.ts:34-133` subscribes to operator/process exit before release, checks the same bridge/native incarnations, bridge PPID 1, and TCP/Unix ownership after operator exit and again after job removal. `actual_replacement.ts:31-109` reopens the SAME durable fixture parent, compares protected state, performs one explicit continuation, reconnects without another prompt, and compares real native-history counts plus provider request counts.

`Q/report.json:160-229` records durable UUID `56a265e5-2b7a-49fb-9c2d-74f8675ececc`, one user input, one reply, one successful todo result before/after reconnect, and two provider requests unchanged by reconnect. Real native logs show the two frontend disconnects and drain. The provider returns model tool calls; it does not write the Goal/todo/session stores. This is an actual todo effect, not a fake effect counter. This fixture UUID is not represented as the live parent's UUID.

## Relevant edges checked

1. Wrong durable parent, extra worker/parent, lingering attachment: `parentRow` fails closed; focused tests cover each.
2. Missing/active stream, compaction, bash, retry, queue, pending question: `assertIdle` refuses; visible idle is not promoted into hidden-wake proof.
3. Missing drain capability or wrong engine: protocol admission refuses before destructive work.
4. Wrong process incarnation / abnormal native exit: exact kqueue helper rejects; fresh real-child tests cover both.
5. Effective owner config/PID drift: plan-bound owner properties/environment/stop timeout and repeated comparisons prevent retiring an unproved manager.
6. Native drain uncertain: bridge remains frozen after a drain request; no automatic CONT/restart fallback.
7. Owner removal and process reaping are asynchronous: controller waits positive owner/group absence; it does not use a quiet interval as proof.
8. Occupied replacement endpoint/failed-start orphan: actual EADDRINUSE path inventoried and natively drained before same-parent recovery.
9. External operator missing AbandonProcessGroup, KeepAlive, wrong PID/args/domain: before-pause admission rejects; actual isolated descendant survival is separately exercised.
10. Lost public resume response/repeated dispatch: exclusive marker prevents a second wire send; uncertainty is retained.
11. Malformed authoritative todo: HOLD; derived display result cannot erase valid custom state.
12. Runtime selection mismatch: **B1**, despite OMO package/version pins matching.
13. Readiness/receipt/socket timeout: **B2**, despite the successful matrix's cleanup being clean.

## Evidence audit and fresh verification

### Freshly reproduced in R

- **One invocation**, no rerun: `/opt/homebrew/bin/bun test test/runtime/continuity-cutover ./.omo/evidence/session-continuity/maintenance-rollout/cutover.test.ts ./.omo/evidence/session-continuity/maintenance-rollout/process-exit.test.ts ./.omo/evidence/session-continuity/maintenance-rollout/bridge-owner.test.ts ./test/unit/startup-deploy.test.ts` -> **73 pass, 0 fail, 120 assertions, seven files**, exit 0.
- `./node_modules/.bin/tsc -p H/tsconfig.json --noEmit`, controller `-p A/cutover.tsconfig.json --noEmit`, and repository `tsc --noEmit` -> exit 0.
- `uvx --offline basedpyright A/process-exit.py H/actual_wait_exit.py H/actual_log_watch.py` -> zero errors/warnings/notes. `uvx --offline ruff check --no-cache` for the same files -> exit 0.
- CLI `bun H/run.ts --help` -> exit 0 without loading a native scenario or creating a report directory.
- In-memory `Bun.build`, `target:"bun", write:false`:
  - controller: 54,479 bytes, SHA256 `b13f613262fe96a35a6c23f8bcfa159f33f90ffc7b93b4ddd730bc2e1aa6bfed`;
  - suite: 88,754 bytes, SHA256 `0476f5e2327ff0e22ea258f3abf2ce6974f74f5572f6022d5938d7ff6e25c43f`.
  Both equal supplied receipts.
- `git diff --check` -> exit 0. All 44 source hashes matched before review and after focused validators/builds. Six actual-runtime provenance hashes also matched the referenced files.
- Fresh readonly audit of all six recorded runtime roots: absent. All six registered launchd labels: exact service-not-found/113, not generic command failure. `ownedProcesses` against each recorded marker returned `[]`.
- Separate runtime-resolution probe -> **B1** reproduced.
- Separate deterministic timeout/liveness probe -> **B2** reproduced; its owned child was terminated/joined and root removed in `finally`.

LSP was unavailable in tool PATH (`typescript-language-server`, `basedpyright-langserver`); the directory diagnostic also selected Markdown and had no configured server. No installation/config change was made. Direct compilers/checkers above are the static evidence, not a claimed LSP pass. No repository lint/security script is configured in `package.json`; Python lint was run explicitly. The root TypeScript config is strict with indexed-access checks, but lacks `exactOptionalPropertyTypes` and retains `skipLibCheck:true`; the controller config overrides skipLibCheck to false. Do not read compiler success as satisfying every optional skill preference.

### Actual QA reused, not rerun

Read `M/A/pre-operation-qa.md`, `verification-receipts.json`, `local-repair-verification.md`, incident investigation, `Q/report.json`, `Q/summary.md`, and all substantive lines from the 31 preserved logs (six operator logs are empty). The logged ports, roots, Node warnings, EADDRINUSE stack, drain messages, and requester disconnects agree with the scenario report. Parent's actual suite exit-0 receipt was inspected. No actual launchd/native suite, Docker replacement, live controller plan/check/execute, or live continuation was rerun by this reviewer.

## Direct programming and remove-ai-slops review

Consulted installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and TypeScript/Python language references. Applied their review criteria directly; editing/delegation workflows were not invoked because this is a read-only gate.

| Criterion | Direct finding |
| --- | --- |
| Excessive/useless tests | The new normal/abnormal/incarnation tests, owner-admission cases, display-versus-durable todo regression, and config/cleanup boundary tests distinguish real failures. Counts alone did not prevent B1/B2. No new prose pin was found. |
| Deletion-only / merely checking requested removal | None. The todo regression asserts preserved authoritative data with a conflicting display payload, not source-text deletion. |
| Tautology / implementation mirroring | No blocker from the focused assertions themselves. Native continuation counts derive from actual entries; expected values are one intended input/effect/reply, not recomputation of production output. Several report booleans are literals reached after assertions, not independent archived measurements. |
| Mock fidelity | HTTP fake replaces only model service behavior. Native persistence, todo/Goal tools, bridge, launchd and exits are real in parent QA. Cleanup command fake covers label restrictions, not real launchd lifecycle; those claims rely on actual scenarios. The fixture environment diverges from the controller: **B1**, a concrete false-confidence problem. |
| Determinism / async ownership | New focused tests use event subscriptions and bounded waits; process-exit fixtures use input latches and join children. Immutable real bridge startup/backoff sleeps are production behavior, not artificial test pass conditions. Timeout cancellation is incomplete: **B2**. |
| Needless production extraction/parsing/normalization | Exit helper is a real OS boundary shared by controller and harness. Owner parser covers external launchctl output; custom todo parsing covers durable protocol state. No unrelated production abstraction or native/vendor edit was introduced. Canonical comparison is justified for structured state alongside explicit byte comparisons. |
| Obvious comments / complexity | Most added comments explain uncertainty and ordering. Controller remains large: 779 measured nonblank/non-`//`/non-`#` lines; controller tests 296. This is maintenance burden, not a reason to broaden the gate into a refactor. |
| Defensive checks / errors | Identity, endpoint, process-group and launchd checks guard real external/asynchronous boundaries, not redundant setters/getters. Top-level catches retain errors. Some fixture-local launchctl helpers collapse nonzero inspection into absence, but suite-level audit separately distinguishes the exact missing-service error and fails on other errors. |
| Dead code / speculative surface | `actual_events.ts` exports `waitForLog` and `monitorProcessOutput` with no callers in the inspected harness. `actual_runtime.ts` remains a second runner without the main CLI's report/audit envelope. These are nonblocking maintenance notes; documented reuse uses `run.ts`. |
| Duplication / hidden costs / boundary purity | Small duplicated canonicalization and several one-use scenario helpers are present; no material correctness/performance requirement fails because of them. Trusted-domain types are mostly readonly; external payloads narrow from unknown. No new type-error suppression was found. |
| Missing coverage | The green seven-file suite lacked effective launch-environment parity and watcher-timeout teardown assertions. Both are now concrete findings, not requests for speculative coverage. |
| Scope drift | No inbox/new scheduler/migration/native patch/production deployment was added. Existing main-only 60451b4 product bytes are unchanged. |

### Prior code review coverage

`M/A/review.md` explicitly contains programming/remove-ai-slops coverage, including useless/deletion-only/tautological/implementation-mirroring tests, parsing, async cleanup and scope. It is a **historical product/OP1/OP2 report**, with old parent identities and earlier source scope; it does not review this current 44-file correction. No separate current-overlay code-review report or notepad path was supplied/found. This report's direct review supplies the current coverage without treating that old approval or executor prose as a substitute. Missing separate review/notepad inputs are provenance notes, not invented blockers.

## Exact evidence gaps and nonblocking notes

1. The preserved actual QA logs do not include raw before/after Goal files, complete native session entries, lsof executable output, effective operator job output, or per-process `.ready.json`/`.result.json` observer receipts. Successful-source assertions and machine report support these claims, but those raw comparisons cannot be independently reconstructed from the 31 logs. `actual_cleanup.ts:12-29` preserves `.log`/`.events.jsonl`, not ordinary JSON/JSONL snapshots. This is an evidence-quality note, not a missing artifact explicitly required as a separate success criterion.
2. B1 is not just that raw evidence gap: direct runtime resolution proves actual controller/fixture mismatch. B2 is independently reproduced, not inferred from an absent failure test.
3. Full Docker replacement, real current-parent preservation/resume, fresh effective live plan and safe external prerequisites remain unperformed here, intentionally. No local approval would complete those gates.
4. `CUTOVER.md:301-307` still says 61 tests and actual integration pending, while its opening and current receipts describe the completed Node-native matrix and 73 tests. Update the stale validation paragraph when revising the gate inputs; it is conservative/stale, not a false deployed claim.
5. No current notepad path was provided. `local-repair-verification.md` and the incident investigation were consulted as history; neither was silently relabeled a notepad.

## Checked artifact paths

- All 44 files in `M/A/verification-receipts.json:sourceSha256`: four tracked diff files; bridge-owner and process-exit modules/tests; local-repair verification; all `R/H` modules, tests, manifests, README and immutable legacy snapshots. Tracked diff inspected with `git diff d88833d`; untracked files read separately.
- `M/A/{pre-operation-qa.md,verification-receipts.json,local-repair-verification.md,incident-20261001-b-investigation.md,review.md}`.
- `Q/{report.json,summary.md,logs/**}`: 31 log files indexed and substantive content inspected.
- Referenced approved bundle and wrapper/launcher files: all six QA provenance hashes checked; legacy files additionally compared to `54214ac` Git blobs.
- `R/{start.sh,package.json,tsconfig.json}`, `R/test/unit/startup-deploy.test.ts`, relevant `host/omo-bridge/{bridge.ts,continuity-control.ts}`, source objects/log for `d88833d`, `71c8ab7`, `60451b4`.
- `O/bin/{omo.js,lib/bun-runtime.js,lib/launcher.js}`.
- Read-only `/Users/janos/Library/LaunchAgents/{com.zigmini.gateway.plist,com.zigmini.omo-check.plist}`; executable version outputs and live native 40959 executable ownership.
- Installed skill documents named above.

## Terminal disposition

**REJECT the frozen controller + reusable harness as ready for the next operational gate.** Fix **C5/B1 runtime parity** and **C6/B2 timeout cleanup**, verify the corrected local artifacts, and keep live preflight/rollout pending. Existing normal-exit/owner-retirement and same-parent fixture results remain useful evidence; they are not revoked or misrepresented as live production success.

The reviewer made no code fix, commit, install, service mutation, native/vendor edit, deployment, cutover, Goal/session change, or host live SQLite access. The review worktree was not unlocked or removed. Only this gate report was written as a persistent artifact.
