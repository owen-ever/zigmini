# Task 30 progress

## Resume point

- Phase 0 DONE. HEAD `b4bf99dc` (gfix2 merge `7c3fcdfa` + origin/dev 693ebcbe merge `b4bf99dc`). Details are in merge.md.
- Session 1 stopped at a Claude usage limit (operator reset). Session 2 resumed 2026-12-06 at Phase 1.

## Phase 1: what the uncommitted changes already cover (checked at resume, 29 modified files)

- Deploy manifest `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json`: revision 11 chosen (max on every local
  and origin branch and every worktree was 10, checked twice in session 1, the last time right before writing; origin/dev
  693ebcbe). Patches = dev's 21 (unchanged order) + our 16 in candidate order = 37. Files 170. Every `originalSha256`
  recomputed from the stock 5.1.79 tree (equal to dev's for the 99 shared files), every `patchedSha256` recomputed from the
  bytes after all 37 patches. Candidate `<zigmini home>/omo/5.1.79-zgw.11`.
- Patches rebased: only `core/agent-session.js` sections failed on the rev-10 bytes (dev's resume-release-barrier and
  account-hold-recheck). The 10 patches t02, t03, t05, t07, t09, t10, t13, t14, t17, t18 got that section three-way merged
  (`git merge-file`, 0 conflicts) and regenerated; the diff is 34 hunk header lines only. The old chain on rev 3 reproduced
  the old candidate hash exactly. `omo-task.js` (dev review-policy) applies unchanged. No agent-isolation hunk touches
  `beginResume` or the account-hold checks.
- Fixtures: baseline = dev's rev-10 manifest; candidate and pre-t14 = rev-10 original hashes and rev-11 patched hashes.
- `test/fixtures/contract-engine.ts`: `isolationBaseManifest` (refuses a shipped manifest that is base+candidate with other
  hashes), `buildContractTree` builds base 5.1.79-zgw.10 next to the shipped engine, `isolationBaseRoot` is the default
  engine source for the agent-isolation guards/clones (8 guard files + agent-tool-engine.ts switched).
- `src/engine/compat.json`: capabilities `agent_tool_authority`, `agent_tool_authority_binding`. `src/engine/install.ts`: live
  probe `agent_tool_authority_binding`. `test/unit/agent-tool-packaging.guards.ts`: 2 new guards + pin guard updated
  (15/0; fail-first on HEAD install.ts: both new guards fail).
- README: revision 11 section written (verification lines to be completed).
- Engine built with check.ts `buildPatched` into `.t30-root/omo/5.1.79-zgw.11`; installer smoke with both capabilities:
  SMOKE_OK. Same smoke on a clone of dev rev 10: `engine_capability_missing:agent_tool_authority_binding` (fail-first).
- Own contract-engine cache `.t30-root/cec` seeded (deploy 5.1.79-zgw.11 + base 5.1.79-zgw.10).
- F3 live driver fail-first on 9a446aed + rev-10 engine: FAIL as expected (card stayed "unconfirmed", timeout waiting for
  completed; f3-live/failfirst-9a446aed-rev10).
- Phase 2 started: bug 554 anchor re-pointed to the current hub line (not yet run).

## Session 2 progress

- Revision recheck after `git fetch` (origin/dev 693ebcbe): 11 is used only by this worktree.
- F3 live driver on this tree + rev-11 deploy engine: PASS (card completed with result through live frames; f3-live/rev11-deploy).
- Phase 2: (a) bug 554 anchor re-pointed; (b) B-t26-3 guard added to agent-web.guards.ts (exclusion of agentUnavailable and
  cursor-lane options, exact saved unavailable pair, neighbours); (c) V3-1 new guards module agent-tool-blocked-web.guards.ts +
  unit test + mutation spec over app.js 7172/7235; (d) t11 turn guard resets onboarding through its own main session first:
  fail-first in order facts,background,turn: old guard FAIL, new PASS.
- Agent-isolation units with ZGW_OMO_BIN rev 11: all pass (T04/T22 need ZGW_OMO_BIN as test-split sets it).
- Phase 3: NO_ADAPTER_TOOLS (computer, omo_browser_bridge, omo_desktop_toolkit) grantable:false. Pinned old-rule assertions moved
  to the stricter contract (t01 guards, t01-gate API, t26, catalog guard Q01, catalog test counts 89->86). Fail-first with only
  tool-catalog.ts reverted: 8 related failures (+2 unrelated from the copy lacking android/). Real engine policy-gate contract:
  new PASS (not pushed, 0 executions), reverted FAIL (computer pushed).

- Crosswalk written (task-30/crosswalk.md + .json; gaps reported). Drafts: H.md, F.md, A.md, mutation.md, cleanup.md.
- contract-engine guards for isolationBaseManifest/isolationBaseRoot/contractEngineReady base (4 new); `contractEngineReady` takes
  the base manifest as a defaulted parameter.
- Full test:mutation invocation 1 (fresh seeds) is running; fixed so far from its failures (all test-side, by meaning):
  agent-api regions (`private async preview(`), extension `isPeer` lines 2, mutable-core ancestor occurrence 2, editor-update
  copies `agent-model-lanes.js`, importClosure follows module assets (`join(import.meta.dir, ...)`, `new URL(...)`) so every copy
  gets `agent-execution.sb` (f4, tool-permission, t06), new guards: agent-control apply_patch `..` + scan path display,
  agent-files injected read failure (kills files.ts:180), t07 bound shell launch workspace (kills agent-execution.ts:359),
  mutation-closure asset guard.
- test:all queued in the test slot (pid in .t30-root/runs/testall.pid), started before the guard additions above: it must be
  rerun on the final bytes (the unit guard files changed).

- Invocation 2 (270 files, fresh seeds, 20:41): 246 passed, 24 failed. Causes and fixes:
  - engine-5151/engine-5179 guards (9): my cache folder name `cec` lacks `zgw-contract-engine`, which those guards require
    (test/unit/engine-5179-patched.ts:40). Environment, not code. Fix: symlink `.t30-root/zgw-contract-engine -> cec`, used
    from invocation 3 on and for test:all.
  - contract-engine: the mutant tree lacked the isolation fixture manifests and the deploy manifest; spec copy list extended.
  - hub-collaboration-closed: hand mutants `wake-guard-*` offset 4 -> 6 (todo 23 added two lines; this branch).
  - reconcile-stall: anchor broken on origin/dev 693ebcbe itself (bugs 421/412 added `&& this.providerRetries.at(workId) === null`);
    re-anchored by meaning. Pre-existing dev regression.
  - private-strings: two allow-* operators broken on origin/dev itself (7c393cac changed `hit.occurrences.every` to
    `hit.occurrences!.every` and moved the account check to `entry.value`); operators re-pointed. Pre-existing dev regression.
  - security-scan-cli survivor scan.ts:330 (reveal flip) and update-handoff-health survivor handoff-system.ts:100 (missing
    sessionId check deleted): both files identical to origin/dev, so dev coverage gaps exposed by fresh seeds. New guards:
    `scan-reveal-alone-marks-findings-allowable`, `an-open-session-answer-without-a-session-id-fails-the-check-and-closes-nothing`.
  - agent-api (api.ts:161 lane error), agent-tool-permissions-ledger (tool-permissions.ts:664), adapters, catalog, migration:
    their guards were added after invocation 2 ran these files; rerun in invocation 3.
  - agent-session, agent-tool-held, gateway-hosts: `mutation_control_slow` (1016/1028/1975 ms over 1000 ms) while two other
    works ran heavy jobs; rerun, no limit raised.
- Invocation 3 (92 files: invocation-2 failures, invocation-1 passes on older bytes, importers of guard modules edited during
  invocation 2) started 20:44, waiting for a mutation slot held by other works. Log `.t30-root/runs/mutation-inv3.log`.
- Invocation 3 (92 files, slot from 22:01 to 22:34): 85 passed, 7 failed. Causes and fixes:
  - agent-tool-catalog survivor tool-catalog.ts:447 (logical flip): my todo-30 guard asked for `evaluate`, which is not an Aside
    operation name, so `mapped` was null in both versions; the guard now asks for `click` (replayed: all three 447 mutants killed).
  - agent-session survivors hub.ts:3178/3179: region anchor `if (agent) {` now hit the F4 owner-Stop block (gfix) before the
    agent startup block it watched; anchor now carries the startup block's nesting (`\t\t\t\tif (agent) {`, line 4532).
  - engine-5179-failover: the full pristine replay of the deploy manifest reached revision-11 isolation patches whose
    targets are outside the pristine fixture. Every target outside the fixture is now read from the pinned stock tree (as
    the two review-policy files already were), the plugin patches are replayed too, and every manifest file is bound
    (outside list `[]`, bound = all files). Unit 28/0. This failure also hit test:all's unit.
  - mutation_control_slow only (load average ~9.8: Spotlight mds_stores ~200% CPU and another work's swift compile):
    agent-tool-held 2009 ms, engine-5179-restart-contract 3094 ms, gateway-hosts 1347 ms, private-strings 1322 ms. No limit
    raised; rerun.
- Invocation 4 (8 files) queued at 22:34.
- 22:44: orchestrator relayed operator decision 2026-12-06 (card "8a5b5044 단축"): (A) a 4th attempt after 3 failed attempts
  is pre-approved once for todo-30 fixes ("operator pre-approval 12-06 (A)"), no 5th; (B) every gate records commit, tree
  hash, uncommitted diff hash, command, environment, exit code and log path for reuse; (C) keep working around decision
  candidates; (D) stop a heavy run of mine whose result became useless, by exact pid, and record it here.
- Invocation 4 (8 files, 23:18-23:23): 6 passed; engine-5179-restart-contract (control 3003 ms, limit 3000) and
  private-strings (1237 ms, limit 1000) failed on control time only. Dev's own logged controls (release 2.1.0-beta,
  2026-12-03): restart-contract 2250-2452 ms, private-strings 617-893 ms, held 590-789 ms, session ~450 ms. private-strings
  loads only code identical to origin/dev, so its slowdown is load (load average 7-17; another work's test jobs run beside a
  mutation run). A/B under the same load (alternating, origin/dev worktree .t30-root/wt-dev693): held control dev
  276/615/517 ms vs this tree 716/591/684 ms; session dev 527/510/613 vs 732/904/851 ms. So the agent isolation code growth
  (hub.ts, tool modules) makes these controls ~30-50% slower; reported as a risk, no limit raised.
- test:all attempt 1 (23:25-23:41, tree 574ee8d8, uncommitted sha256 0af7289d...): shared 393 files 6487 pass / 5 fail,
  5 alone files pass; TREE_CHECK flagged my two fixes made during the run, so it is not the gate. Failures and causes:
  - 357 package `current candidate ... exact patch bindings` and `... without the payload patch`: the PINNED block was
    revision 10. Updated like the revision-10 commit b722d08f did: revision 11, the 16 isolation patch hashes in `later`,
    `isolationFiles` (the 71 files only they add, node_modules paths); without the payload patch the t09 patch's sdk.js
    context now refuses first (exact `patch_context_mismatch:.../core/sdk.js`).
  - 5179 memory receipts: the fixture pins the manifest's final omo.js hash (updated the same way in bug 430); now the
    revision-11 hash.
  - bug 418 lab `runs the patched code from a check-omo layout`: the lab cloned the engine under test (now revision 11) with
    buildEngineClone, which checked it against the revision-10 baseline. buildEngineClone takes the manifest to check and a
    null candidate; the lab checks against the shipped manifest and adds nothing (dev behaviour, where both were the same).
  - T12 generate_image: failed in 12 ms in the shared process only; passes alone, with the 46 files before it in one process
    (710/0, via the test slot), after t02, after t05-t11, and with TMPDIR under /tmp. Cause not found yet; the assertion now
    carries the tool's content and details as its message so a recurrence names the early return.
- Invocation 5 (15 files: the two timing failures + specs loading the files changed above) started 23:55.
- 2026-12-07: invocation 5 ended while still queued for the mutation slot (log has only `슬롯 대기` lines, no file ran;
  my session ended with an error at ~00:17). No result; started again once as invocation 5b with the same 15 files.
- 00:27 correction: invocation 5 was still alive (pids 94730/94732, cwd this worktree, writing mutation-inv5.log, still
  queued; it had loaded no test yet). Invocation 5b (pids 43610/43612, queued, loaded nothing) was a duplicate, so I
  stopped it by those exact pids at 00:27:04 (rule D). Invocation 5 continues and will run on the current bytes.
- Invocation 5 (00:36-00:38, slot): `MUTATION_RUN files=15 passed=15 failed=0`, exit 0. No source/test file changed after
  its file list was chosen (only the t12 guard at 23:55:29, which it ran after). Mutation gate complete on the final bytes.
- test:all GATE (00:42-00:54; HEAD b4bf99dc, tree 574ee8d8, uncommitted sha256 a2d7494c...; log runs/testall-gate.log,
  record runs/testall-gate.json): shared 393 files 6491 pass / 1 fail, 5 alone files pass, TREE_CHECK clean, exit 1.
  Only failure: T12 generate_image. Its new message shows the tool ended with `ENOENT reading
  .../zgw-t05-engine-*/engine/node_modules/@earendil-works/pi-ai/dist/api/openai-images.js`: the lazy image module of
  t05's engine clone (removed when t05 finished) was used instead of T12's own. Checked: t05 copies the whole engine, T12
  links pi-ai to the base engine (separate copies); no provider scope stays current after t05 (probe `scope: null`);
  pi-ai's image path keeps no other process-global state. How T12 reaches t05's loader is NOT confirmed. Passes alone, after
  t05-t11 in one process, and in the first 47 shared files. Reported as a new bug candidate (this branch's test).

- Android gate (00:54-00:59): exit 0, BUILD SUCCESSFUL, app 644/0/0 skipped (ToolGrantPagesLiveTest 10/10), core 203/0 with the
  existing GatewayLiveTest skip (needs `build.sh test-live`). Evidence `android-gate/`.
- Cleanup done (cleanup.md). Evidence F/mutation/cleanup final sections written.

## Remaining

- doneclaim.json, scan (last, over the final files), report.

## Own resources

- `~/Developer/zigmini-gateway-wt/.t30-root/` (markers, engines, cache, wt-9a446aed detached worktree, runs). Remove at the end.
- `node_modules/` in the worktree (bun install --frozen-lockfile; untracked, never staged).

## For the orchestrator (CHANGELOG / patch notes are not edited here)

- Fixed by this todo: bug 522 (deploy manifest revision 11 + `agent_tool_authority_binding` probe), bug 554 (f3 anchor),
  B-t26-3 (agent-web lane guard), V3-1 (blocked-web guards and spec), t11 order dependency, Phase 3 (computer,
  omo_browser_bridge, omo_desktop_toolkit not grantable).
- New bug candidates (numbers to assign):
  1. (resolved in this todo) T12 shared-process failure: cause confirmed, fixed in the test fixtures (F.md).
  2. origin/dev mutation specs broken on dev itself: reconcile-stall anchor (bugs 421/412), private-strings allow-* operators
     (7c393cac). Fixed here (test-side).
  3. dev coverage gaps found by fresh seeds: scan.ts:330 reveal flag, handoff-system.ts:100 missing session id. Guards added here.
  4. Mutation controls of agent-tool-held / agent-session / gateway-hosts / restart-contract / private-strings near or over
     their 1/10 bound under load; this branch's controls are ~30-50% slower than dev's (A/B). Risk for future runs.
  5. Estimated: test:all's object scan writes `~/.zigmini/cache/security-scan/clean-objects` (cleanup.md).
  6. Runner total limit 3600 s cannot run all 329 specs in one invocation (needs several invocations).
  8. init-deep contracts (dev) leave their model fixture, bridge and engine running when they fail under a plain `bun test`
     (12 processes from 4 runs, on 693ebcbe too); the same 3 init-deep tests fail on clean origin/dev 693ebcbe.
  9. Known contract groups still failing on this branch (not fixed here): agent-api x8 (fake engine without the binding
     capability), Q06/J01 x4, code-tools T10/T19-A/T22-A (t10 registry). test:all is not green because of them.
  7. The required-question-resume mutation spec writes its engine path with the home folder unmasked into its evidence bundle
     (`mutation-runs/...required-question-resume-seed1047007347.json` line 3; masked to `~` here, scan found it).

## T12 investigation (orchestrator 2026-12-07: keep investigating; attempt 1, pre-approval (A) not used)

- Repro (confirmed): one `bun test` with test-split's form (`./`-prefixed paths, fresh `/tmp/zgw-test-*` TMPDIR, clean env,
  own contract cache): first 47 shared files -> 709 pass / 1 fail (T12) (`runs/repro47-a.log`, through the test slot);
  `./test/unit/agent-isolation-t05.test.ts ./test/unit/agent-isolation-t12.test.ts` -> 38 pass / 1 fail (`runs/repro-f-t05-t12.log`);
  T12 alone 8/0. Earlier "passing" repros used paths without `./`: bun takes them as name filters and ran T12 BEFORE t05
  (trace `runs/repro-trace-plain.log`), so they never tested that order.
- Cause (confirmed by trace, `--preload` load tracer in `.t30-root/trace/`): t05's in-process engine (a full APFS clone under
  TMPDIR) loads `@earendil-works/pi-ai` from its clone. T12 then loads its own senpi image modules from its own clone
  (`runs/repro-senpi-dot.log`), but their `@earendil-works/pi-ai` import is answered with the instance already loaded: no pi-ai
  file is read for T12, and the only new load is `openai-images.js` from the t05 clone path (`runs/repro-trace-dot.log`).
  Isolated: a module written into a T12-like engine folder imports `@earendil-works/pi-ai` after t05 and Bun loads no pi-ai
  file (`runs/repro-import-after-t05.log`); alone, the same import loads the base engine's `index.js`
  (`runs/repro-import-alone.log`), although `Bun.resolveSync` names the base copy in both cases
  (`runs/repro-probe-after-t05.log`). t05's `disposeEngine` (afterAll) deleted its clone, so the lazy
  `import("../../api/openai-images.js")` of the loaded instance hit ENOENT. Ruled out: provider-scope leak (probe `scope: null`),
  process-global state in pi-ai's image path, env/cwd.
- Fix (test fixtures, the owner of the deletion): `test/fixtures/owned-temp.ts` `removeOwnedTempAtExit` (removeOwnedTemp's checks,
  run at process exit); `disposeEngine` of t05, t08, t09, t12 (the in-process engine clones) restores the environment at once and
  hands the clone to it. t11 runs its engine in a child process and stops it first (unchanged). New watched guard in
  `owned-temp.guards.ts` (child process: folders stay while it runs, are gone after exit, one already gone is skipped).
- Fail-first with the same command: before 38/1, after 39/0 (`runs/repro-f-t05-t12-after.log`); owned-temp unit 8/0; tsc clean.
- Mutation invocation 6: the 84 specs whose import closure contains the changed files (`runs/mutation-inv6-files.json`).
  82 pass; survivors t08 `agent-tool-adapters.ts:325` and owned-temp `atExit.size` flip, both killed by new guard cases
  (verified on clones with only that mutant). Invocation 7 (t08, owned-temp): 2/2 pass, exit 0.
- test:all gate 2 (02:17 queued, ran 02:57-04:20; log `runs/testall-gate2.log`): UNIT suite all green (shared 393: 6494/0,
  5 alone pass). CONTRACT suite (never reached in the earlier gate runs, which stopped at the unit failure): 488 pass /
  23 fail shared, 3 alone pass, TREE_CHECK clean. 24 unique failing names:
  - 13 on todo 26/27's known list (`task-27/gates/g7-known-names.txt`): agent-api contract x8, Q06, J01 x4.
  - 5 `agent-code-tools.contract` (T10 x3, T19-A, T22-A): `Unknown extension RPC request: t10.registry`; todo 26 recorded this
    group as known (needs T10_AST_GREP_SG and the t10 registry, same on pristine).
  - init-deep-run-claim x2, init-deep-work x1: same names fail alone on these bytes AND on a clean 693ebcbe worktree
    (`runs/alone-reruns.log`): pre-existing on origin/dev.
  - main-question-nonblocking: passes alone on both trees (2/0); its shared-run failure is `inbox_fixture_stopped` from
    init-deep-work's fixture cleanup (stack in the gate log).
  - T06-A cleanup (`agent-tool-engine.contract.inproc`): fails alone too (21/1). Cause confirmed by a logged env diff in a
    clone: no value differs, only `ZGW_OMO_BIN` moved to the end; the fixture deletes it (line 661) and sets its own, and the
    restore assigned the saved values over it. Recorded failing before in todo 11's verify. Fix: the restore clears the
    environment and reapplies the saved snapshot in order (`test/fixtures/agent-tool-engine.ts`). Same command: 21/1 -> 22/0.
- Mutation invocation 8: the 10 specs whose closure contains `test/fixtures/agent-tool-engine.ts`: 10/10, exit 0.
- test:all gate 3 on the final bytes (05:31-06:53, `runs/testall-gate3.json`): unit green; contract 22 unique failing names, all
  accounted for in F.md (13 known list, 5 known code-tools group, 3 pre-existing on origin/dev, 1 collateral). T06-A passes.
- Android rerun 06:59 (same command): exit 0, Gradle test tasks UP-TO-DATE (no Android input changed); 00:54 result stands.

## Classification on clean origin/dev and fixes (orchestrator 2026-12-07, attempt 1)

- `git fetch`: origin/dev f57dcd50 (bugs 555/556). Clean detached worktree `.t30-root/wt-devF`; 6 failing contract files alone
  (`runs/devF-contracts.log`): agent-api 12/0, attachment-flow 9/0 (both this branch's regressions), agent-code-tools absent,
  init-deep-run-claim 0/2 and init-deep-work 0/1 (same errors as ours: pre-existing), main-question 2/0.
- agent-api x8 fixed (fake engine capabilities from one shared source `test/fixtures/engine-capabilities.ts`): 4/8 -> 12/0.
- attachment-flow Q06 + J01 x4 fixed (agents run on the isolation candidate via `withAgentWorld`, as T21 did): 10/0.
- Units importing the changed fixtures incl. t02/t16 negative guards: 128/0. tsc clean.
- The dev run leaked the init-deep trio again (2x model fixture + bridge + engine, cwd in its /tmp test folders): stopped by exact
  pid 24202/24203/24205/28641/28642/28643 at ~07:16, folders removed (`runs/devF-initdeep-leak.txt`). Bug candidate (pre-existing).
- STOPPED before the dev merge and the final test:all: the code-tools group needs a decision (below). Mutation reruns for the
  changed fixtures wait for the merge too (the merge changes hub.ts/work.ts, which those specs load).

### Decision candidate for main: how agent-code-tools.contract gets its two inputs in test:all

Cause (code flow): the contract needs `T10_TYPESCRIPT_PACKAGE` (TypeScript with `lib/tsserver.js`) and `T10_AST_GREP_SG` (ast-grep
0.45.0, the engine's `install.sh` pin); test:all provides neither; todo 10 supplied them by hand. Options:
1. (recommended) Pinned dev dependencies: an npm alias for TypeScript 6.0.3 (tsserver) and `@ast-grep/cli` 0.45.0; the contract
   defaults to them (env still overrides). Changes package.json dependencies and bun.lock (not versions); `bun install` needs the
   registry once, as today.
2. The contract provisions both at run time into the contract cache (npm tarball / GitHub release with pinned hashes): network
   inside test:all.
3. Keep them as hand-provided inputs and run this file outside test:all (a separate gate): test:all stays red or loses coverage.

### Orchestrator decision 2026-12-07: option 1 (pinned dev dependencies) - done

- package.json devDependencies +2 (exact): `@ast-grep/cli` 0.45.0, `typescript-tsserver` `npm:typescript@6.0.3`. `bun install`
  (online once) updated bun.lock: additions only (the two packages, ast-grep's 7 platform packages, detect-libc). No version field
  or other dependency changed. Bun blocked @ast-grep/cli's postinstall; not needed (the platform package ships the binaries).
- Checks: `./node_modules/.bin/tsc -v` = 7.0.2 (tsc unchanged), alias `typescript-tsserver` 6.0.3 has lib/tsserver.js;
  `@ast-grep/cli-darwin-arm64/ast-grep --version` = 0.45.0 (install.sh pin; install.sh installs the release's `ast-grep` as sg;
  the package's `sg` is a deprecated shim that needs its sibling, so the default is `ast-grep`).
- Contract: `codeToolInput()` resolves both from node_modules, the env variables override, a missing input throws
  `<NAME> missing: <path> (run bun install, or set <NAME>)`. Fail-first, same command: 0/5 (`runs/ff-codetools-before.log`:
  `T10_AST_GREP_SG is required`, `Unknown extension RPC request: t10.registry`) -> 5/0 (`runs/fix-codetools-after.log`).
  Bad override `T10_AST_GREP_SG=/nonexistent/ast-grep`: the test FAILS with `T10_AST_GREP_SG missing: /nonexistent/ast-grep`.
  package-shape, release-pack, doc-links 47/0 (`runs/chk-inputs-pkg.log`). THIRD_PARTY_NOTICES lists shipped/bundled parts only
  (existing dev tools are not listed), so no notice change.

### After option 1: merges, mutation, stop on the fseventsd rule (2026-12-07)

- Merge 3 `f0244309` (origin/dev f57dcd50) and merge 4 `c98e183b` (origin/dev e1f115e9, docs only) committed as owen-ever;
  conflicts and incoming commits in merge.md. Manifest revision on dev at both fetches: 10 (keep 11; bug 562's revision 12 not on dev).
  My two devDependency lines re-applied on top of dev's license change; `bun install --frozen-lockfile`: no changes. tsc 0.
- Mutation: 131 of 329 specs load a file changed since the 329/329 run (merge files + my fixes; `runs/mutation-inv9-files.json`).
  9a 66/66, 9b 65/66: survivor `src/work.ts:1480` logical flip of dev's bug 421 clause (`&& this.providerRetries.at(workId) === null`),
  never reached on dev because dev's anchor was broken. New guard `router-a-non-candidate-without-a-provider-retry-runs-no-stall-check`
  (real 84/0; a clone with only the `||` mutant fails: wholeReads 1). Invocation 10 (reconcile-stall, fresh seed): 1/1, exit 0.
  All 131 pass on their last run.
- Gate 4 (final test:all) started 09:15 (HEAD c98e183b, tree 4eabcaf7, uncommitted sha256 5878556d..., `runs/testall-gate4.json`),
  queued for the test slot behind two other works' mutation runs (pids 35375, 35673). It never started a test.
- fseventsd RSS rose 206 (09:19) -> 296 -> 393 -> 512 (09:42) -> 531 -> 551 -> 570 -> 590 MB (09:45): above 500 MB for more than 60 s.
  Per the binding rule I stopped my queued gate 4 by exact pids 51546/51547 at 09:45:53 (rule D: result void, nothing ran).
  Not caused by my runs (none of mine was running; estimated: the two mutation runs holding the slots).
- Android: the 00:54 pass predates a change in the live fixture's import closure (`test/fixtures/owned-temp.ts`); the 06:59 rerun
  was Gradle UP-TO-DATE. To do: remove the test tasks' own outputs (`android/{app,core}/build/test-results` and reports) so Gradle
  reruns, inside the todo-28 live fixture.

Resume point: when fseventsd is back under 500 MB: start gate 4 again (same command), then Android forced rerun, classify any
failure against `.t30-root/wt-devF` refreshed to the merged dev, scan last, doneclaim.

### Resume 2026-12-07 10:0x (fseventsd recovered)


- `test/unit/heavy-slot.guards.ts` (dev, bug 558) asserts the exact env keys of a `--clean-env` child. This branch's test spawn guard
  (`test/fixtures/isolated-home.ts` guardSpawn + `test/preload.ts`, todo 20 verifier V3-1) gives every test child the test process's
  empty `ZGW_TAILSCALE_ROOT`, so the child also had that key (confirmed: gate log and alone run 40/1, `runs/ff-heavyslot-before.log`).
  Resolution by the meaning of both: the guard expects the harness key only when the test process has one, and only with that exact
  value (a caller value would still fail). Same command: 40/1 -> 41/0 (`runs/fix-heavyslot-after.log`). The test:all run that found it
  (pids 70111.., started 10:06) was stopped at 10:20:04 by exact pid (rule D): it could not be the gate.
- Mutation invocation 11 (heavy-slot, the spec loading the changed guard) started 10:24.

- test:all gate 5b (10:42 queued, ran 11:25-12:50; HEAD c98e183b, tree 4eabcaf7, uncommitted 55408ec0; record `runs/testall-gate5b.json`): exit 1.
  UNIT shared 393 + 5 alone: all pass. CONTRACT shared 136: 511 pass / 6 fail, 3 alone pass; TREE_CHECK clean. Failures: init-deep x3,
  main-question (collateral), bug 556 `stop_during_reconnect` (provider-retry-resume-native), `(unnamed)` hook timeout in
  work-stop-evidence (T18). New ~/.zigmini files: node compile-cache only (some under Bun 1.4.4, which none of my runs use).
- Heavy-slot mutation 11b (fresh seed 720515168): 16/16 killed, exit 0.

- Bug 556 merge regression fixed in `src/hub.ts` interrupt(): dev's line kept verbatim under dev's condition (`!rt.sessionId ||
  !rt.running`) ahead of our idle branch (dev's provider-retry spec anchors that exact line). provider-retry-resume-native: this tree
  6/1 before, 7/0 after; clean dev 7/0 (`runs/alone-final.log`, `runs/fix556-after2.log`). hub + provider-retry units exit 0.
- work-stop-evidence `(unnamed)`: passes alone 6/0. Proven (gate log order): it is the last shared contract file and the failing
  hook is a preload-level global afterAll at the end of the shared run (the file's own hooks have 240 s limits). Not proven which
  of the two: dev's bug-451 `useTestCompileCache` (synchronous rm of the run's compile-cache folder, cost grows with the engine
  children of the run; estimated) or todo 20's removal of an empty Tailscale folder. Not fixed (reported).
- Mutation invocation 12 (61 specs loading hub.ts): 59 pass; t04 survivor `src/agent/file-core.ts:473` (negation removal of the
  `unlocked` lock check, todo 24 path never guarded): new guard `T04 D09: an unlocked move moves a free file and refuses one another
  descriptor holds locked` (real 29/0, clone with only that mutant 28/1); provider-retry anchor missing (my first fix rewrote dev's
  line; restored verbatim). Invocation 13 (61 specs: hub.ts + t04 guard closure) started 14:38. Gates 5b and 6 void (bytes changed);
  gate 6 was stopped while queued (pid 97090, 14:26:30, rule D).
- origin/dev 5fd23c26 carries manifest revision 12 (fetch 13:55); per the orchestrator's later rule this lane stays at revision 11
  (merge.md).

- Android gate 3 (launcher pid 11436, queued 15:52:54 for the android slot): stopped by exact pid at 16:07:19 while it only waited for a
  slot (rule D). Reason: main notice 15:55, Docker Desktop off since 10:04; the run could only fail with bug 568's misleading
  "build tool image missing". Superseded: Docker on again; Android gate 4 (pid 97944, 16:33-16:45, HEAD c98e183b, tree 4eabcaf7, uncommitted 38746ef0) exit 0, :core:test and :app:testDebugUnitTest executed (outputs removed first), 847 tests 0 failures 1 skip (GatewayLiveTest, test-live only), ToolGrantPagesLiveTest 10/10 inside the todo-28 fixture; `runs/android-gate4.log`, `android-gate2/junit-summary.json`. Earlier status was: Not a pass and not a code failure. Rerun (forced, inside
  the todo-28 live fixture) when main reports Docker on.

- 17:0x RESUME POINT: gate 8 test:all done (4 failures, all pre-existing on clean dev), Android gate 4 pass (forced, live 10/10),
  mutation green on final bytes (inv14), evidence + doneclaim written. Remaining: scan LAST (after main's production "update
  finished" notice, since the scan asks the production gateway's revision), then fold the scan result into doneclaim, trash+prune
  wt-devF. No heavy command until that notice.

- Attempt 2 (17:3x): V1 chained QA-T30-H driver `test/contract/agent-isolation-chain.contract.test.ts`; V2 crosswalk regenerated by
  `.t30-root/crosswalk_gen.py` (negative-status entries never count). Bug candidate (no number): when a queued heavy command is stopped
  while it waits for a slot, the launcher's wait record stays behind (seen after the rule-D stops of gate 6 / Android 11436; reported by
  the verifier). Bug candidate (no number): init-deep contracts leave their processes when they fail under plain `bun test`.

- Attempt 3 (18:2x-18:5x): W1 todo-30 rows mapped through task-30/crosswalk-t30.json (generator includes todo 30; RR-15, H-R08 covered;
  RR-09, H-R03, B07, G20 partial on other tasks' links); chain step 7 (H-R03/RR-09) and W2 boundary assertions added to the driver;
  real chain 1/0 (`runs/t30h-chain-a3b.log`), leak copy fails at the public-outputs assertion (`runs/t30h-chain-leak2.log`); F.md W5 strikes
  and G20 record; H.md W3 note. No product file changed; no mutation spec loads the driver.

## Done (2026-12-07 01:1x)

- Gates on the final bytes: test:all exit 1 (only T12, candidate 1), mutation 329/329, Android exit 0, scan exit 0 total 0.
  Evidence H/F/A/mutation/cleanup/merge/crosswalk + doneclaim.json + scan.json. Only the Phase 0 merges are committed.

- During the fail-first run `~/.zigmini/logs/gateway.log` and `bridge.log` changed: the production gateway was busy
  (health `busy:true`) and writes its own logs; the test ran with an isolated home. Not caused by the test.
