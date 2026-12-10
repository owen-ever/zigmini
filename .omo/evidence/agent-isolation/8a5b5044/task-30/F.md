# Task 30 F: deterministic failures, fail-first and gates

All commands ran under `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE` with isolated homes. Heavy
commands went through `bun run heavy <kind> -- ...` with `env -u ZIGMINI_HOME -u ZGW_HOME`, waited in the foreground in 50-second
pieces, with `df -k ~` and fseventsd measured before and after (free disk 78-80 GiB throughout; fseventsd RSS under 20 MB).
Logs: `~/Developer/zigmini-gateway-wt/.t30-root/runs/`.

## Fail-first (each: the same check on the old bytes fails, on the new bytes passes)

| Item | Old bytes | Result old | Result new |
| --- | --- | --- | --- |
| Bug 522 engine capability (installer smoke with both pin capabilities) | clone of dev's 5.1.79-zgw.10 | `engine_capability_missing:agent_tool_authority_binding` | 5.1.79-zgw.11 built by `check.ts` `buildPatched`: SMOKE_OK |
| Bug 522 F3 collaboration live driver (`.omo/evidence/agent-collaboration-292/f3fix-56c69b17/driver/f3fix-live.ts`; real gateway, bridge, engine, scripted model, Aside) | detached worktree at 9a446aed + rev-10 engine | FAIL: card stays `unconfirmed`, timeout waiting for `completed` (`f3-live/failfirst-9a446aed-rev10`) | todo-30 tree + rev-11 deploy engine: PASS, card `completed` with the result through live frames only (`f3-live/rev11-deploy`) |
| Probe guards (`agent-tool-packaging.guards.ts`, 2 new) | HEAD `src/engine/install.ts` (git archive) | both FAIL (`engine_capability_unknown:agent_tool_authority_binding`; wrong-step check) | 15/15 pass |
| t11 turn guard order (facts, background, then turn) | turn guard as in HEAD | FAIL `false == true` (main turn has no tour after an earlier main turn) | PASS |
| Phase 3 browser/desktop tools (catalog units) | copy of the tree with only `src/agent/tool-catalog.ts` from HEAD | 8 related FAIL (t01 routes/status/policy gate x2, t01-gate API route answers `permission_pending` for computer, T01-H counts, t26 state, Q01) + 2 unrelated (the copy had no `android/`) | 571/571 pass |
| Phase 3 real engine (`test/contract/agent-tool-policy-gate.contract.test.ts` with stored grants of computer, omo_browser_bridge, omo_desktop_toolkit) | same copy, rev-11 engine | FAIL `Expected to not contain: "computer"` (the grant reached the engine policy) | PASS: not pushed, executions 0, effects 0, granted `read` still ran, processesLeft 0 |

Limit (Phase 3 real engine): the probe's arguments for the three tools were rejected by the engine as `invalid_params` before its
policy check, so the binding proof there is "never in the pushed policy" (the engine allows a call by policy name only), not a
policy-blocked execution.

## Gates on the final bytes

Final bytes: HEAD `b4bf99dc69ecc9527261aae846d9ec36b2825976`, tree `574ee8d88741400d767a133e70849135ae425ff3`, plus 68 changed source/test files outside `.omo`
(sha256 over their paths and contents `b400215e1fb1d9b9e1e8fc08d3d66fa94c7449927509c13bd564258235b7b74e`; each file's sha256 in `doneclaim.json`). No source or test file changed
after the last fix (05:31, agent-tool-engine.ts restore). Contract engine for every gate: own cache
`~/Developer/zigmini-gateway-wt/.t30-root/zgw-contract-engine` (deploy `5.1.79-zgw.11` + base `5.1.79-zgw.10`). Records for reuse
(command, state, pid, log): `.t30-root/runs/testall-gate3.json`, `android-gate.json`, `android-gate2.json`.

| Gate | Command (all under `env -u ZIGMINI_HOME -u ZGW_HOME`, `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE`) | Exit | Result | Log |
| --- | --- | --- | --- | --- |
| test:all (gate 3, final) | `bun run heavy test -- perl alarm 5400 bun run test:all` with `ZGW_CONTRACT_ENGINE_CACHE=<own cache>` (05:31-06:53) | 1 | UNIT: shared 393 files 6494 pass / 0 fail, 5 alone files pass. CONTRACT: shared 136 files 22 unique failing names (below), 3 alone files pass. TREE_CHECK clean | `.t30-root/runs/testall-gate3.log` |
| test:all (earlier runs) | gate 1 (00:42) failed in the unit suite on T12 only and never reached the contract suite; gate 2 (02:57-04:20) unit green, contract found T06-A (fixed) | 1 | superseded | `testall-gate.log`, `testall-gate2.log` |
| test:mutation | 8 invocations through `bun run heavy mutation -- bun run test:mutation <files>`, fresh random seed per file | 0 (last runs) | all 329 specs pass on their last run on the final bytes; 0 survivors; see mutation.md | `.t30-root/runs/mutation-*.log`, `mutation-runs/final-coverage.json` |
| Android | `perl alarm 3600 bun run heavy android -- bash -c 'exec env -i ... ZIGMINI_HOME=<own tmp> ZGW_HOME=<own tmp> bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/android-gate -- bash android/build.sh test'` (00:54-00:59) | 0 | BUILD SUCCESSFUL; FIXTURE_SELF 51st grant on page 2; JUnit app 644 tests 0 failures 0 skipped (ToolGrantPagesLiveTest 10/10 ran), core 203 tests 0 failures 1 skipped. Rerun 06:59 on the final bytes (same command, exit 0, FIXTURE_SELF ok): every Gradle test task UP-TO-DATE, i.e. no Android input changed since 00:54; the only changed fixture input (`owned-temp.ts`, an added export) is not used by the fixture's path | `.t30-root/runs/android-gate.log`, `android-gate2.log`, `android-gate/junit-summary.json` (124 suites, 847 tests; raw XML stays in the Android build folders because it holds the tests' authorization header text) |
| scan | `.t30-root/scan.sh` (`zigmini scan` tracked scope, temporary GIT_INDEX_FILE with the 65 changed files and the task-30 evidence added) | see `scan.json` | first run: 8 findings, all in evidence copies (5 `authorization` in raw JUnit XML copies, removed; 3 on one mutation-run JSON written by the required-question-resume spec with an unmasked engine path, masked to `~`); final run in `scan.json` | `.t30-root/runs/scan-final.log`, `scan-final2.log` |

### T12 failure of the first gate run: cause and fix

`T12 generate_image sends references from the copy and publishes under outputs/ only ...` failed in the gate run above (00:42).
- Confirmed (assertion message): the tool returned `provider_error` `ENOENT reading
  .../zgw-t05-engine-*/engine/node_modules/@earendil-works/pi-ai/dist/api/openai-images.js`.
- Repro (confirmed, test-split's form: `./` paths, fresh `/tmp/zgw-test-*` TMPDIR): `bun test ./test/unit/agent-isolation-t05.test.ts
  ./test/unit/agent-isolation-t12.test.ts` 38/1; T12 alone 8/0. Paths without `./` are name filters and bun ran T12 first, so the
  earlier "passing" repros never ran t05 before T12.
- Cause (confirmed by a `--preload` load trace): after t05's in-process engine loaded `@earendil-works/pi-ai` from its clone, T12's
  own senpi image modules (loaded from T12's clone) get that loaded instance for their `@earendil-works/pi-ai` import; Bun reads no
  pi-ai file for T12 (alone it loads the base engine's copy; `Bun.resolveSync` names the base copy either way). t05's
  `disposeEngine` had deleted its clone in afterAll, so the instance's lazy `import("../../api/openai-images.js")` failed.
  Ruled out: provider-scope leak, process-global state in pi-ai's image path, env/cwd.
- Fix (test fixtures): `removeOwnedTempAtExit` in `test/fixtures/owned-temp.ts`; the in-process engine clones of t05, t08, t09
  and t12 are removed at process exit instead of in afterAll. Same command after the fix: 39/0. New watched guard in
  `owned-temp.guards.ts`. The test was not changed or weakened.

### Contract failures of the final test:all (gate 3), each accounted for

Classified 2026-12-07 07:03-07:15 against clean origin/dev f57dcd50 (worktree `.t30-root/wt-devF`, deps `bun install --frozen-lockfile`,
its own rev-10 engine = `5.1.79-zgw.10` of my cache, byte-identical manifest), each file alone in the test slot (`runs/devF-contracts.log`).
The old "known 19" list (compared with our own 474dcca5) is not used as pre-existing evidence.

| Name(s) | Fails on clean dev? | Cause | Status |
| --- | --- | --- | --- |
| agent-api contract x8 (trusted HTTP lifecycle; startup warnings rejected/missing/non-array/null; delete with open native question; native close refusal; deletion admission) | no (dev 12/0) | this branch (confirmed by run): todo 2's `hub.ts` (cf3f5ded) opens a managed agent session only on an engine advertising `agent_tool_authority_binding`; the harness fake answered `get_protocol_info` with `{ mode: "multi" }`, so `/api/commands` got 503. Fixed: new `test/fixtures/engine-capabilities.ts` (the list from `src/engine/compat.json`, which the shipped rev-11 engine advertises, `host-capabilities.js:137`) used by the harness, `test/fixtures/agent-session.ts` (was a hardcoded copy) and `REQUIRED_ENGINE_CAPABILITIES`. Same command: 4/8 (`runs/ff-agent-api-before.log`) -> 12/0 (`runs/fix-after.log`). Negative tests kept: t02 guard (engine without the capability refused, no open_session) and t16 guard; units 128/0 (`runs/units-cap.log`) | fixed |
| attachment-flow Q06, J01 ux/isolation/traversal/revoke | no (dev 9/0) | this branch (confirmed by gate log + code flow): the attachment world ran agents on the 5.1.51 attachment candidate (`attachments-293`, zgw.4), which has the 474 authority but not todo 2's binding, so the Hub answered `agent_authority_unsupported` (gate 3 log, Q06 events). Fixed like T21 already ran: `withAgentWorld` runs these scenarios on the agent isolation candidate (`buildEngineClone`); their text attachments need no document support; assertions unchanged. Same file: 5 fail (gate 3) -> 10/0 (`runs/fix-after.log`) | fixed |
| agent-code-tools T10 x3, T19-A, T22-A | file not on dev (todo 10 test) | this branch (confirmed by code flow): `test/fixtures/agent-code-probe.ts` throws at load without `T10_TYPESCRIPT_PACKAGE` (a TypeScript with `lib/tsserver.js`; the repo's TypeScript 7 has none) and the contract needs `T10_AST_GREP_SG` (pinned ast-grep 0.45.0); test:all sets neither, so the probe's `t10.registry` handler never registers. Todo 10 provisioned both by hand (bun cache typescript@6.0.3, `install.sh --method=github`). No offline pinned source exists in the repo | NOT fixed: needs a decision (see progress.md) |
| init-deep-run-claim x2, init-deep-work x1 | yes, same errors (`inbox_rpc_event_timeout:ZGW_INIT_DEEP_IDLE_READY` / `hold read` / `explicit read`) | ~~pre-existing on origin/dev~~ superseded (attempt 2/3 correction below): fails identically on clean dev in this environment | recorded, not fixed |
| main-question-nonblocking "a required main question ends main's turn at once ..." | no (passes alone on both trees, 2/0) | collateral of init-deep-work in the shared run (`inbox_fixture_stopped` from its fixture cleanup, `init-deep-work.contract.test.ts:126`) | follows the init-deep item |

Fixed by this todo (not in gate 3): T06-A cleanup in `agent-tool-engine.contract.inproc` (gate 2; failing before in todo 11's verify).
Cause confirmed by an env diff logged in a clone: no value differed, only `ZGW_OMO_BIN` moved to the end (the fixture deletes it,
line 661, and sets its own; the restore assigned the saved values over it). The restore now clears the environment and reapplies
the snapshot in order. Same command: 21/1 -> 22/0.

Found while checking: the init-deep contracts, when they fail under a plain `bun test` (not test-split), leave their model fixture,
bridge and engine daemon running (12 processes from my 4 alone reruns, on both trees); I stopped them by pid and removed their
folders (cleanup.md). Reported as a candidate.

### Android skip

`dev.zigmini.core.GatewayLiveTest.realGatewayAuthInboxCasNativePermissionRestartAndRegressions` skipped by its assumption
`run ./android/build.sh test-live`: it needs a real gateway's LAN/trusted/pending ids (`ZGW_TEST_LAN` and 5 others), which only
`build.sh test-live` provides. The file is unchanged from origin/dev and todo 28's gate shows the same single skip. The live test of
the todo-28 fixture (`ToolGrantPagesLiveTest`, 10 tests) ran with none skipped.


## Final gates (2026-12-07, final bytes)

Source bytes of every gate below: HEAD `c98e183b7d53efc8362eb015c04ebecc03f8b795` (merge 4, origin/dev e1f115e9), tree
`4eabcaf7c12a35fa76aaf41cb63a1d848c7df002`, uncommitted source as in `doneclaim.json` sourceSha256. The uncommitted-diff hashes in the
records differ only by `.omo` evidence written between runs (the source files did not change after 15:35; gate 8's TREE_CHECK lists
only 3 evidence files written by me during the run).

| Gate | Command | Env | Result | Record / log |
|---|---|---|---|---|
| test:all (gate 8, 15:35-17:01) | `env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' 10800 bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run test --clean-env -- env ZGW_CONTRACT_ENGINE_CACHE=<.t30-root/zgw-contract-engine> bun run test:all` | launcher clean env (HOME PATH USER LOGNAME SHELL TMPDIR, LANG=en_US.UTF-8), PI_SESSION_FILE kept for the slot record | exit 1. tsc 0; UNIT 393 shared + 5 alone, all pass; CONTRACT 136 shared: 512 pass / 1 skip / 4 fail, 3 alone pass; TREE_CHECK changed=3 (my evidence files only) | `.t30-root/runs/testall-gate8.json`, `.log` (uncommitted be383d3acea2680b) |
| Android (gate 4, 16:33-16:45) | `... heavy-slot.ts run android --clean-env -- bash -c 'env ZIGMINI_HOME=<own> ZGW_HOME=<own> bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/android-gate2 -- bash android/build.sh test'` after removing `android/{app,core}/build/{test-results,reports}` | same | exit 0; `:core:test` and `:app:testDebugUnitTest` executed (not UP-TO-DATE); 124 classes, 847 tests, 0 failures, 1 skip (GatewayLiveTest, `test-live` only); ToolGrantPagesLiveTest 10/10 | `.t30-root/runs/android-gate4.json`, `.log`; `android-gate2/junit-summary.json` |
| test:mutation | invocations 11b (heavy-slot), 14 (61 specs loading final hub.ts or t04 guards) on the final bytes; earlier invocations cover the other specs (mutation.md) | `heavy-slot.ts run mutation --clean-env` | 11b 1/1 (16/16 killed); 14: 62 files passed, 0 failed | `.t30-root/runs/mutation-inv11b.log`, `mutation-inv14.log` |
| scan | `sh .t30-root/scan.sh <n>` (last) | see below | see "Scan" | `.t30-root/runs/scan-<n>.log` |

Void runs (stopped by exact pid, rule D, nothing reported from them): gate 5 (10:20, bug-558 guard found), gate 6 (14:26, queued, t04
survivor), gate 7 (15:30, hub.ts restructure for dev's mutant), Android 11436 (16:07, queued while Docker was off). Gate 5b
(11:25-12:50) ran fully on bytes later changed; its findings are below.

### Failures of gate 8 against clean dev

Clean dev reference: worktree `.t30-root/wt-devF`. These four files were run there on f57dcd50; f57dcd50..e1f115e9 changes only
`.omo/evidence/bug563-*`, CHANGELOG.md and docs/patch-notes-next.md (no test input), so that result stands for e1f115e9 (rule B).

| Failing test (gate 8) | Clean dev | Verdict |
|---|---|---|
| init-deep-run-claim: explicit run waits while another explicit run holds the repository | fails the same way | fails identically on clean dev in this environment |
| init-deep-run-claim: explicit run waits while the advisor's Run now run holds the repository | fails the same way | fails identically on clean dev in this environment |
| init-deep-work: Init-deep card delivered, a child shows none, Run now refused | fails the same way | fails identically on clean dev in this environment |
| main-question-nonblocking: a required main question ends main's turn at once | fails in the shared run after init-deep-work (`inbox_fixture_stopped`); passes alone on both trees | collateral of init-deep-work in the shared run; same in this environment on clean dev (not "pre-existing on dev", see the correction below) |

### Found and fixed in this session (gates 5/5b)

- bug-558 guard vs todo-20 spawn guard (`heavy-slot.guards.ts`): fail-first 40/1 -> 41/0 (merge.md).
- Bug 556 regression from merge 3 (`Hub.interrupt`): alone 6/1 here, 7/0 clean dev -> 7/0 (merge.md). Final form keeps dev's line
  verbatim under dev's condition, with our idle branch nested, so dev's stop-mark-dropped mutant still compiles.
- t04 survivor `src/agent/file-core.ts:473`: new guard, real 29/0, mutant clone 28/1.

### Open: `(unnamed)` hook timeout (gate 5b only; not in gate 8)

Gate 5b reported `(fail) (unnamed) [5649 ms] a beforeEach/afterEach hook timed out` right after work-stop-evidence, the last shared
contract file. Ruled out: work-stop-evidence's own hooks (beforeAll/afterAll have 240 s limits; the file passes alone 6/0, and in
gate 8). Proven by gate-log order: it is a preload-level global afterAll at the end of the shared run (test/preload.ts). Candidates,
not proven which: dev's bug-451 `useTestCompileCache` (synchronous `rmSync` of the run's compile-cache folder; size grows with the
run's engine children; Bun's default 5 s hook limit) or todo 20's removal of an empty Tailscale folder (trivial). Not fixed;
reported for a bug number. It did not recur in gate 8 (same file order).

### Correction (attempt 2, verifier V3)

"Pre-existing on dev" above is too strong for the init-deep trio: dev's own test:all at 057e94a7 (evidence commit 59c35bd9) passed these
files. They fail identically on clean dev bytes in this environment (same three error strings in `runs/devF-contracts.log`), so they are
environment-dependent; this branch does not cause them. main-question-nonblocking stays collateral of init-deep-work in the shared run.

### F3 live driver and the final bytes

The F3 live pass on the revision-11 deploy engine (`f3-live/rev11-deploy/checks.json`) ran 2026-12-06 09:19, before merges 3 and 4 and the
bug-556 `hub.ts` fix, so it is not a run on the final bytes. On the final bytes the agent session and collaboration path on the deploy
engine is covered by the chained QA-T30-H run (H.md) and by gate 8.

### G20 on the integrated path (attempt 3, crosswalk row collaboration:G20, todo 30's part)

The refusal of a continuation under a changed definition is `src/store.ts:1610`: an activation that continues a started execution must
carry the definitionSha its request activation started with, else `version_conflict` (409). On the final product bytes with the rev-11
contract engine, gate 8 (`.t30-root/runs/testall-gate8.json`, HEAD c98e183b, tree 4eabcaf7; product bytes unchanged since, only the chain
driver and evidence changed) passed both real-engine tests that drive it through the gaps rig (real engine, bridge, Hub, ingress):
- `agent-collaboration-gaps-engine.contract.test.ts` "Q-13 a definition reload between the applied-SHA handshake and bind ..." : the
  waiting request ends `version_conflict`, later requests bind and record the actually applied SHA, a file edit without a native reload
  keeps recording the applied one (`(pass)` in `runs/testall-gate8.log`);
- "Q-13 a cold restore that reapplies a different definition never continues the waiting request and records version_conflict" (`(pass)`).
Reused under rule B (same product bytes, same command). Whether the immutable provenance of model, skills and body is guaranteed is a separate
question the row itself sets aside; not claimed here.
