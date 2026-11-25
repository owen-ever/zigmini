# Task 9 attempt 2: paused: disk

## Current checkpoint: final scan outstanding

The orchestrator classified the todo 7 failure below as inherited. No exemption or bridge edit was made in this resume. The final standalone boundary test named only `host/omo-bridge/agent-execution.ts` (1 pass, 1 fail); added production lines in non-exempt files contain no flagged engine identifier.

`web/agents.js`: both error maps now translate the gateway lane error into the existing English or Korean explanation. `test/unit/agent-model-lanes.guards.ts`: added a bilingual save/request regression and checked server/display agreement for both provider and API identities. Fail-first save returned `[object Object]` instead of the reason; focused green run passed 138/138. No Android change. Devin: confirmed host tool declarations in `devin-agent/request.js:46`, host tool-call events in `stream-state.js:76-115`, and `toolUse` in `devin-agent.js:93-94`; no `onPayload` in these files. An independent vendor-side tool loop is not established.

Foreground clean commands (prefix and owned-clone setup as below); available disk before each command in KiB:

| Command after prefix | Disk | Exit | Observation |
|---|---:|---:|---|
| `bun install --frozen-lockfile --ignore-scripts` | 17068416 | 0 | 10 packages |
| `bun test test/unit/engine-boundary.test.ts` | 17067320 | 1 | inherited only |
| `bun test test/unit/agent-model-lanes.test.ts -t 'T09 lane save and request errors'` | 17044916 | 1 | intended red |
| `bun test test/unit/agent-model-lanes.test.ts test/unit/agent-model-web.test.ts test/unit/agent-web.test.ts` | 17041028 | 0 | 138/138 |
| `bunx tsc --noEmit` | 17039692 | 0 | final source |
| `bun run test:mutation agent-isolation-t09` (mutation slot) | 17039388 | 0 | engine 1986781002: 12/12; lanes 977606091: 10/10, five server and five display mutants; no survivors |
| `bun test test/unit/voice-host.test.ts` | 17029064 | 0 | 21/21 |
| `bun test test/unit/private-strings.test.ts` | 16805172 | 0 | 28/28; not a substitute for the untracked scan |
| `bun scripts/test-split.ts contract` | 16428524 | 1 | 99 shared files: 291 pass, 19 fail; 3 alone files: 17 pass, 0 fail |

Known authority failure distribution: agent-api 8, collaboration-gaps-restart 4, agent-maintenance 1, agent-session-resume 1, attachment-flow 5. No additional contract failures. The three historical shared-sweep attachment-engine failures **did not reproduce**: 25 attachment-engine cases passed. Raw contract output SHA-256 `a1bf089a723bd65436070f7219be263151a2fda607c64d4cdac64ed947c2aec7`.

Post-sweep `df -k ~`: **11646008 KiB**, below 15 GiB. No additional heavy command, no scan, no account operation. Shared and private engines initially matched 91/91; after cleanup shared hashes, notice content, and mtime remained unchanged. Restored the suite-written collaboration receipt from HEAD. The private clone/test root, installed dependencies, and attachment model logs were moved to Trash separately. Owned processes, queued commands, monitors, test launchd labels, test roots and socket folders remaining: zero. No commit.

Resume only the final temporary-index scan and claim closeout after the disk floor is met; the tested source has not changed. No engine install or test rerun is required for a scan. Earlier checkpoints and results below are historical.

## November 22 resume: inherited todo 7 boundary failure

The production-restart pause below is historical. The current stop is a scope decision, not a disk or account stop. No product or test source was edited in this resume.

At entry: prescribed branch, HEAD `e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b`, 57 entries, none staged, zero prior task processes. Tracked diff: 11 files, 553 insertions and 18 deletions. Private APFS copy matched all 91 shipped hashes. Shared notice SHA and nanosecond mtime matched before and after; 91/91 shared hashes matched again after cleanup.

All three commands below used the exact clean foreground `heavy test` prefix in the resume instructions, with the version directory below an owned `zgw-contract-engine` cache and no `ZGW_OMO_BIN`. Disk readings immediately before launch were 17144492, 17140892, 17137752 KiB respectively.

1. `bun install --frozen-lockfile --ignore-scripts`: exit 0, 10 packages.
2. `bun test test/unit/engine-boundary.test.ts test/unit/generation-snapshot-load.test.ts test/unit/agent-model-lanes.test.ts test/unit/security-baseline.test.ts`: exit 1, 29 pass, 1 fail. All four lane guards, all four generation snapshot guards, and the exact-mode guard passed. The latter's prior failure is now explained: on an owned file, requesting mode 02600 produced 0600 for the inherited non-member group, versus 02600 after setting the owned temporary parent to the effective group. No test or scanner change.
3. `bun test "$RUN_TMP/base-witness/test/unit/engine-boundary.test.ts"`: exit 1, 1 pass, 1 fail. The minimal witness contained only the boundary test and `host/omo-bridge/agent-execution.ts`, each extracted verbatim with `git -C "$WT" show "HEAD:$file"` into the corresponding relative path. Both current and HEAD witnesses report the same unexpected path: `host/omo-bridge/agent-execution.ts`.

Confirmed cause: the executable-code scan in `test/unit/engine-boundary.test.ts` flags the engine-specific registry string at **HEAD** `host/omo-bridge/agent-execution.ts:451`. `git -C "$WT" log -1 -S senpi.restrictedExecution -- host/omo-bridge/agent-execution.ts` identifies `3671a372` (todo 7). The other end of the same key is in the todo 7 engine patch, line 11. Todo 9 changes only an erased type union and a comment in this bridge file. Changing web imports cannot fix the baseline witness. The owner must assign the representation of this existing bridge/engine contract to todo 7 or explicitly classify it as an inherited failure for todo 9. No exemption or key renaming was applied.

The earlier Sonar and Claude contract receipts and TypeScript pass below still stand; no new mutation or final scan was run. Pending: owner disposition, error-line mapping review, private-strings, voice-host, full contract/known-failure comparison, fresh mutation and final scan. Android remains unchanged.

Cleanup: private clone and all three retired session fixtures went to Trash inside the one test root; worktree node_modules went to Trash separately. Owned test processes, queued commands, monitors, browser tabs, launchd labels, test roots and test socket folders left: 0 each. No attachment logs or collaboration receipt changes. The home names-only check pruned protected data: no newer entries in `~/.senpi`; five newer non-data names under `~/.zigmini` were guard state and production logs. Those were not removed. No account or vendor operations.

## Earlier checkpoint

Status: `paused: safe-point`. Main command_seq 71 requested this stop before the production restart. This is not a completion claim. No commit, stash, revert, merge or push was performed.

## Worktree and immutable inputs

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09`.
- Branch: `feat/agent-isolation-8a5b5044-w2e2-t09`.
- HEAD: `e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b`.
- Initial state was exactly the 31 attempt-1 entries. All attempt-1 evidence and the original verifier record remain.
- Shared engine: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`.
- Shipped manifest SHA-256: `6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435`.
- Current candidate manifest SHA-256: `4d53e1e5b470978e107fc5cc21cebe405dbbcba755cabfe457792cba97d8fe9f`; 37 file entries, t09 changes 19 engine files.
- Patch order remains t02, t03, t05, t07, t08, t09. Hashes were recomputed with src/engine/apply-patch.ts, not guessed.
- compat.json and the shipped manifest are unchanged.
- The source of truth for the present pause is this file, not the earlier resolved infrastructure checkpoint in blocked.md.

## Infrastructure decision already resolved

The orchestrator authorized an OWNED APFS clone of the entire versioned engine root. Use it for both AGENT_TOOL_ENGINE_SOURCE and ZGW_CONTRACT_ENGINE_CACHE. Do not restore the old symlink to the shared engine: buildPatched rewrites its modified notice even on a valid existing cache.

The cache variable must name the directory containing `5.1.79-6ba5b04bd562aab0`, because contractEngineDir appends that version/hash component. During this run that directory was `$RUN_TMP/zgw-contract-engine`.

The shared 91 hashes matched before and after the runs. At this safe point the shared ZIGMINI-MODIFIED.md content AND mtime also match the pre-clone baseline:

- SHA-256: `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f`.
- mtimeMs: `1795285185943.2795`.

## Implemented changes

### Engine

All changes are in `host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch`.

- Patch :132-165: assertAgentProviderModel and scopeAgentModelRuntime. Each SDK session gets a view of the shared runtime. prepareRequest captures the prepared target model and checks the final payload after onPayload. The view unwraps another view before rebinding, preventing one session's authority from leaking into a later session that reuses its runtime.
- Patch :190: SDK construction installs the scoped runtime and matching ModelRegistry.
- Patch :19 and :208: model switch and startup refuse cursor-cli-oauth for governed sessions.
- Patch :232: auxiliary transformPayload requires its actual target; it does not borrow the foreground model.
- Patch :672, :692, :703, :726 and :739: speculative summary, both OpenAI remote compaction implementations and cache keepalive pass the actual request model.
- Patch :753: ProviderRequestPreparation's declaration now has the model argument.
- The final fence interprets Claude SDK WebSearch/WebFetch as web_search/webfetch, rejects unknown native names/preset tool lists, and leaves stock host-captured tools on their existing host path.
- Probe-back, /btw, job-widget author and look_at already use the session runtime/registry, so they reach the same final boundary.

### Gateway and web

- `src/agent/model-lanes.ts:1-21`: canonical server classification, typed error, assertion and localized explanation. Save and startup share this rule.
- `src/agent/api.ts:152,407,431,488`: preview, create, defaults save and definition save check the lane before writing.
- `src/hub.ts:590,1323,1343,1370,3919`: availability metadata, global-change propagation, conversation choice, follow-global and stored-model startup checks.
- `src/main.ts:1090,1104`: model-setting refusal is HTTP 400 with stable agent_model_lane_unsupported code.
- `web/agent-model-lanes.js:4`: UI-only classification for displaying a saved blocked pair even while unavailable from the model list. The server DOES NOT import this web module anymore.
- `web/agents.js:742,758,777`, `web/app.js:6296`, `web/agents.d.ts`, `web/i18n/agents.js`: preserve the disabled saved model, omit it from actionable choices and show the reason in English/Korean.
- Stored records are not deleted or rewritten.

Important correction from broad QA: the first implementation imported the UI rule from src. Generation snapshots do not ship web modules. That caused TWO unit failures. The latest source moves the canonical server rule under src and keeps the web helper for display. The focused rerun was queued and cancelled by this safe point, so this correction is not yet runtime-verified.

### Tests

- `test/unit/agent-isolation-t09.guards.ts`: four added guards for runner target identity, external lanes, Claude names and SDK/runtime ownership. It also tests runtime reuse across managed and main sessions.
- `test/unit/agent-model-lanes.guards.ts` and `.test.ts`: four guards for save refusal, stored startup refusal/preservation, permitted/default lanes and editor selection.
- `test/contract/agent-tool-provider-process.contract.test.ts`: real omo.js --mode rpc one-argument auxiliary Sonar regression, with candidate overrides for the red run.
- `test/contract/agent-tool-provider.contract.inproc.ts`: registered late Claude SDK hook test, plus main/work controls. The local transport is SDK-shaped; it never invokes Claude.
- `test/mutation/agent-isolation-t09.test.ts`: mandatory SDK-scope-removal and runner-foreground-substitution mutants, plus lane-rule mutants. The server-rule region was added after the last successful mutation run and still needs a new run.
- qa-index.json has 24 appended attempt-2 rows. Earlier rows were preserved.

## Lane findings

Confirmed: Cursor CLI launches an external agent with its own tools and has no host final payload/tool dispatcher. It is blocked for registered agents.

Confirmed: Devin serializes host tool definitions and returns toolCall/toolUse events to the host. It lacks onPayload but is not implemented like Cursor CLI. Hidden vendor-side autonomous execution remains unproven; Devin is not blanket-denied.

Confirmed: Cursor API has onPayload and host execHandlers. Claude SDK has onPayload and host-captured stock tools. Other audited chat/image adapters have onPayload; System One classifiers delegate to the shared classifier callback; Vertex Model Garden delegates to OpenAI completions.

Sources and the full lane list are in A.md, investigation.md and the historical blocked.md. No actual vendor service or paid/subscription model was used for testing.

## Verified results so far

All tests used clean env and heavy slots. ZGW_OMO_BIN was not set by this executor. Runner scripts set it internally when building their owned cache.

| Check | Result |
| --- | --- |
| Original task-9 unit baseline | 6 pass, 0 fail |
| First real regression guards, original code | 1 pass, 5 expected product failures |
| Latest focused engine/gateway guards before server-rule relocation | 14 pass, 0 fail |
| Registered plan QA and cleanup | exit 0; engine 22, authority 9, restricted execution 11, network 8, provider 5; outer run 8 pass |
| Real-process exact old one-argument Sonar request | original candidate failed: actual stop/null error |
| Real-process fixed Sonar side request | 1 pass; side wire 0, retry/fallback 0 |
| Real registered late Claude hook | original failed; fixed 1 pass, governed sends 0, main 1, work 1, vendor calls 0 |
| Runtime-reuse regression | failed before root-unwrapping correction; passed after |
| Latest TypeScript, AFTER final source and test typing corrections | exit 0 |
| Mutation before server-rule relocation | engine seed 365853386: 12/12 killed; lanes seed 704434390: 10/10 killed; 0 survivors |
| Earlier mutation finding | lane seed 95590075 had 3 survivors; inherited/unset-model coverage was added, with the passing fresh run above |
| Partial security scan before later edits | complete/didScan true, revision 6, total 0; NOT a final-tree scan |
| Web component QA | 8 final English/Korean x light/dark x desktop/phone captures; disabled saved identity retained, warning visible, no horizontal overflow, checked replacement selected correctly |

Android code was not changed. Its existing Chat.kt:211 error renderer shows the gateway's saved provider/model and localized explanation. Native Android screenshots were not taken. The conditional Android build has not been needed.

## Interrupted runs and exact outstanding failures

Safe-point SIGINT was sent to all three outstanding commands. No replacement run was started.

1. `bun run test:all`: exit 130. Its shared unit sweep FINISHED: 5684 pass, 3 fail across 343 files (368.61 s).
   - `test/unit/engine-boundary.test.ts`: server import of web module. Corrected under src after the failure; recheck pending.
   - `test/unit/generation-snapshot-load.test.ts`: same root cause. Corrected; recheck pending.
   - `test/unit/security-baseline.test.ts`, guard `read-requires-exact-0600-mode-and-a-regular-owned-file`: not corrected. The failed assertion is security-baseline.guards.ts:308. Investigation found the custom /tmp root's group is NOT a process group member, while the normal TMPDIR's group is. The hypothesis is that the OS strips a setgid bit on that non-member-group file, leaving 0600. This is NOT yet a confirmed cause. Do not edit scanner code, allowlists, the test or its expected modes.
   - Isolated android-build-lock: 8 pass. Isolated decision-reconcile: 9 pass.
   - Isolated private-strings was interrupted during the Git-object scan; no final result. voice-host did not start.
2. `bun scripts/test-split.ts contract`: exit 130, interrupted during the shared sweep. No final counts. The known 19 authority failures and 3 attachment shared-sweep failures have NOT been revalidated.
3. `bun test test/unit/generation-snapshot-load.test.ts test/unit/security-baseline.test.ts test/unit/agent-model-lanes.test.ts`: cancelled while waiting for a heavy test slot; exit 1, NO tests ran.

Do not treat earlier successful mutation as coverage of the newly relocated server-rule source. Do not treat the full unit/contract sweeps as completed.

## Resume order

1. Verify this exact branch/HEAD, dirty files, and absence of surviving owned commands. Read this file and the original E2 brief. Keep all previous evidence.
2. Create a fresh OWNED engine clone as below. Check shared and clone 91 hashes; record shared modified-notice content/mtime. Reinstall locked node_modules.
3. Recheck the two packaging failures and lane guards. Diagnose the security-baseline mode failure on an owned file and correct only the fixture environment if the group hypothesis is confirmed.
4. Finish interrupted unit-only files private-strings and voice-host separately. Reuse the 5684 shared successes and the two completed isolated files unless new source/input changes affect them.
5. Finish the contract sweep and compare the exact known failure set. It covers registry/policy-gate and remaining call-path consumers. Direct plan QA already passed; rerun only when an affected change requires it.
6. Run fresh task-9 mutation now that the canonical server rule lives under src and its mutation region is present. No exclusions or weakened assertions.
7. Audit final error presentation and server/UI lane parity, update final H/F/A/QA index and DoneClaim. In particular saveErrorLine/errorLine currently have no dedicated mapping for the new error code; the editor's adjacent unavailable explanation exists.
8. Final temporary-index scan including untracked files; shared hash/notice check; owned cleanup; final report.

## Exact command setup for resume

Use HOME-expanded paths with every Git invocation. Do not run these until main resumes this task.

```sh
WT="$HOME/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09"
SHARED="$HOME/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine"
git -C "$WT" branch --show-current
git -C "$WT" rev-parse HEAD
git -C "$WT" status --short --untracked-files=all
df -k "$HOME"
RUN_TMP=$(mktemp -d /tmp/z9-t09-XXXXXX)
mkdir "$RUN_TMP/zgw-contract-engine"
cp -cR "$SHARED/5.1.79-6ba5b04bd562aab0" "$RUN_TMP/zgw-contract-engine/5.1.79-6ba5b04bd562aab0"
ENGINE="$RUN_TMP/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw"
CACHE="$RUN_TMP/zgw-contract-engine"
cd "$WT"
bun install --frozen-lockfile --ignore-scripts
```

Before every heavy command: `df -k "$HOME"`; below 15 GiB stop with paused: disk. For each command below substitute the same clean prefix:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$ENGINE" ZGW_CONTRACT_ENGINE_CACHE="$CACHE" env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/engine-boundary.test.ts test/unit/generation-snapshot-load.test.ts test/unit/agent-model-lanes.test.ts
```

Other commands, one per corresponding heavy slot:

```sh
bun test test/unit/security-baseline.test.ts
bun test test/unit/private-strings.test.ts
bun test test/unit/voice-host.test.ts
bun scripts/test-split.ts contract
bunx tsc --noEmit
```

Mutation, with the same clean variables:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$ENGINE" ZGW_CONTRACT_ENGINE_CACHE="$CACHE" ZGW_MUTATION_TMP_BASE="$RUN_TMP" ZGW_MUTATION_EVIDENCE_DIR="$WT/.omo/evidence/agent-isolation/8a5b5044/task-9/attempt-2/mutation-runs" env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation agent-isolation-t09
```

Final scan, real index untouched:

```sh
GIT_INDEX_FILE="$RUN_TMP/scan-index" git -C "$WT" read-tree HEAD
GIT_INDEX_FILE="$RUN_TMP/scan-index" git -C "$WT" add -A
GIT_INDEX_FILE="$RUN_TMP/scan-index" "$HOME/.bun/bin/zigmini" scan "$WT"
```

No baseline override, synthetic private list, installed-engine edit, vendor call, commit or shared cache write. Move only owned roots to Trash. The cleanup receipt below is completed after the safe-point moves.

## Safe-point cleanup

All three commands have terminal outcomes. Two active runs exited 130; the queued focused check exited 1 without running tests. Browser and local fixture server were already closed.

Moved, with absolute source paths checked before the move:

- `/private/tmp/z9e2-st01a2005c` -> `~/.Trash/zgw-t09-safe-point-run-492a288d-1534-4ef2-8190-3c8f3226c52e`. This includes the OWNED engine clone and 387 top-level fixture/cache entries. Four socket/kernel folders were inside the root: three senpi-codemode folders and senpi-rpc-host-locks.
- `/private/tmp/zgw-t09-attempt2-scan-st01a2005c` -> `~/.Trash/zgw-t09-safe-point-scan-624aff0e-6d66-47cf-90ad-b51ca3476c2b`.
- This worktree's installed node_modules -> `~/.Trash/zgw-t09-safe-point-modules-dd687266-4c7a-4639-8c62-d3e0894e8b28`.

After the moves, ps matching both owned temporary roots, the earlier temporary root and this worktree returned no task process (the checking shell and its child were excluded).

Final counts: owned processes 0, running commands 0, queued commands 0, browser tabs 0, launchd test labels 0, temporary roots left 0, owned socket folders left 0. Safe-point roots moved: 3.

The shared engine was checked again after the stop and moves: 91/91 hashes match, 0 mismatches; modified-notice content and mtime unchanged. The real Git index has no staged change. Branch/HEAD are unchanged. Collaboration f3 receipts and attachment model-log paths show no worktree change.

No final scan or new heavy command was started after the safe-point request. All source changes remain uncommitted for the next executor.

The remaining session todo entries were dropped solely to close this stopped executor's live queue after main's safe-point instruction. They were not completed or removed from scope; the Resume order above preserves every outstanding item for the next executor.

## Closeout (orchestrator, 2026-11-22 10:52 UTC)

Final temporary-index scan: exit 0, SECURITY_SCAN_SUMMARY didScan true, total 0, revision 6, 59 paths vs HEAD, real index unchanged. doneclaim-attempt-2.json set to done. Next: independent verification (heavy; waits for free disk >= 15 GiB).
