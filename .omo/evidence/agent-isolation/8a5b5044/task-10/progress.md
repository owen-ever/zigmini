# Todo 10: paused at the safe point

> Resumed and finished by attempt 2 (see `attempt-2/` and `doneclaim.json`). The rename defect and the result-key defect are fixed at their root causes; LSP H/F/A pass on the real engine; mutation seed 1347126812 has 0 survivors. Open: AST search/rewrite on the real engine needs an offline ast-grep binary (orchestrator decision). The text below is the historical safe-point checkpoint.

Status: **paused: safe-point**, main command_seq 71. Do not start another implementation step, test, scan or heavy command until the orchestrator resumes this work. No commit, stash, revert, merge or push was made.

## Checkpoint

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t10`.
- Branch: `feat/agent-isolation-8a5b5044-w2e2-t10`.
- HEAD: `cf0ad1d88a5e9dd265c75c56cfa54f306b274b76`.
- All product/test changes are uncommitted and incomplete.
- The orchestrator authorized additive changes to `agent-control.ts`, `agent-execution.ts` and `agent-execution.sb` for this task. This resolved the earlier write-list interpretation; it was not a plan-owner issue.
- Recovery evidence was moved to this `task-10` directory. `task-11/attempt-2` was moved to Trash after its files were moved. Existing Todo 11 evidence is preserved.
- The inherited adapter edit had 121 insertions and 1 deletion. Its recovered SHA is in `logs/recovery.json`; it was retained and extended, not discarded.
- Current source hashes and every executed test result are in `logs/partial-results.json`.

## Implemented, but not accepted

1. `host/omo-bridge/agent-tool-adapters.ts:544` maps LSP/AST arguments into the copied project. `:655` adds `CodeProject`: descriptor reads, bounded copy, sorted SDK file queues, full changed-target checks before the first write, current authority checks and expected descriptor versions. Read calls cannot publish mutations. Resource create/delete operations currently fail explicitly; they are not implemented.
2. `host/omo-bridge/agent-control.ts:894` binds the runner to the current open/session, existing knowledge policy, collaboration check and memory cap. `:1024` registers it with the actual session manager and retires it on shutdown.
3. `host/omo-bridge/agent-execution.ts:520` defines a separate code-process profile allowing only fixed executable/runtime paths. `:556` runs one candidate CLI call, bounds output, stops owned descendants before waiting for inherited stdout/stderr pipes, applies publication only after process cleanup, and moves the root to Trash. It reuses Todo 7's `stopOwnedProcesses`; the original shell profile, shell launch argv, freeze/kill loop and kqueue code were not changed. `agent-execution.sb` is unchanged. Todo 9's image path was not touched.
4. `host/omo-check/patches/omo-5.1.79-agent-isolation-t10.patch` routes real plugin LSP calls and `_ast_grep` execution through the session's trusted runner. It adds one-call modes to the bundled LSP/AST CLIs and path-subtree matching to native resource checks.
5. `test/fixtures/agent-isolation-candidate.manifest.json` appends t10 after t02, t03, t05, t07, t08 and t11. Three new file entries were appended. The shared patched hashes for `omo-ai/plugin/extensions/omo.js` and `permission-system/dispatch.js` changed; main must rederive them when merging Todo 9. No shipping manifest or `src/engine/compat.json` change was made.
6. `test/contract/agent-code-tools.contract.test.ts:17` launches the actual candidate through the existing bridge/engine harness, opens a managed agent session, installs a real Hub binding, pushes stored grants, and invokes the real LSP tool without a model request. `test/fixtures/agent-code-probe.ts` selects fixed test-owned runtime packages through the trusted host configuration, not tool arguments.
7. `test/unit/agent-isolation-t10.guards.ts:10` and `test/mutation/agent-isolation-t10.test.ts:10` add six mutation sentinels and a fresh-seed bounded runner. They have not been run as mutants.

## Evidence so far

| Check | Observed result |
| --- | --- |
| Existing adapter baseline | 52 pass, 0 fail, exit 0 |
| Five new project tests before implementation | 0 pass, 5 fail: missing CodeProject |
| Same five after implementation | 5 pass, 0 fail, exit 0 |
| T10 sentinels + adapters + agent-control | 104 pass, 0 fail, exit 0; before the later stream/forked-pipe edit |
| Real registered-path fail-first | Failed on absent renamed bytes before the native t10 patch; an earlier fixture-only binding failure was fixed first |
| Latest real registered-path run | 0 pass, 1 fail: a real confined rename changed one file, but the required second file stayed unchanged |
| Initial typecheck | Two stdout/stderr type errors; code edited to use the concretely typed spawn handle |
| Latest typecheck | Stopped while queued at the safe point. No passing typecheck result |
| Mutation | Not run; no seed or survivor verdict |
| Recovery-snapshot security scan | Exit 0, didScan true, total 0, baseline revision 6. Not a scan of the implementation |
| E2 source verification | 91/91 shipped hashes verified before source use and again before switching to the owned cache |

The installed editor LSP cannot initialize against TypeScript 7 because that package has no `tsserver.js`. This is separate from tsc. The test server uses an offline APFS clone of cached TypeScript 6.0.3 and the installed `typescript-language-server` package. The fixture initially supplied an unsupported `--tsserver-path` CLI option; it now uses the package's documented `initializationOptions.tsserver.path`.

## Confirmed unresolved defects and limits

- **Cross-file rename is incomplete.** The last native result reported `isError:false`, one edit in `outputs/a.ts`; `outputs/b.ts` retained its import/reference to `value`. The copied `tsconfig.json` and `outputs/b.ts` were inspected in this task's preserved Trash root and both were present. Do not label a cause as confirmed yet. The retained scratch copy is `~/.Trash/zgw-agent-exec-mNVhFz/project`; do not remove evidence referenced here.
- **Result object keys are not scoped.** `agent-tool-adapters.ts:597` walks object values but leaves keys unchanged. The latest native rename returned a scratch `file://` URI as a key in `details.edit.changes`. Add a fail-first test and fix key handling, including outside-scope keys, before claiming result/path isolation.
- **No offline ast-grep binary is installed.** The native AST tool itself returned `BINARY_NOT_FOUND` after probing its configured candidates. Relevant local engine/package/cache checks found none. No vendor download was attempted. Obtain an offline executable from the orchestrator before claiming real AST search/rewrite acceptance; a fake sg is not that proof.
- The real fixture currently covers rename only. The other LSP H cases, AST H cases, full F/A matrix, server restart/revoke/cancel, malicious configuration/plugin tests and forked-pipe cleanup tests remain.
- Narrow project grants, result release, all allowed native resource-operation semantics, runtime selection and source/lock policy composition still need review against the full T10 crosswalk.
- Mutation coverage currently targets project admission and argument mapping, not the new native patch/runner. Extend it before the required fresh-seed run.
- The final call-path regressions, Todo 7 QA including T07-F, typecheck and implementation security scan remain unrun.
- No existing known failure was edited, skipped or reclassified. The 19 authority-unsupported contract cases and 3 shared-process attachment cases remain the baseline exclusions to compare, not blanket permission to ignore other failures.

## Resume in this order

1. Read this checkpoint, the E2 brief/addendum, common brief and current orchestrator messages. Verify branch/HEAD/status and that no old command or monitor remains. Do not repeat an already completed command without a changed input or a failure to investigate.
2. Recreate only owned offline dependencies and the engine cache, using the commands below. Record a new marker with apply_patch before testing and compare production-home entry names before/after. Keep all generated logs/evidence free of home absolute paths and private values.
3. Diagnose the incomplete real rename using the native request/initialization/project path. Preserve its failing assertion. Fix the cause, not the expected result.
4. Add and fix the object-key result-scope regression. Complete the real H/F/A cases and lifecycle tests; obtain an offline AST binary for its actual operations.
5. Recompute candidate patch hashes through `src/engine/apply-patch.ts`. Keep additions after the existing six patches and record shared-file hash changes. Never modify the shared E2 source, installed engine, shipping manifest or compat file.
6. Run the unit/regression/type/mutation commands below through the shared slots. Recheck disk before each; pause below 15 GiB. The engine contract wrapper includes the T07 restricted-exec and T08 network files. Do not launch a duplicate when a slot is queued.
7. Run every additional test file found by the changed-call-path search. The previous `git grep` found adapter/control/execution consumers in collaboration, history, held/request/permission tests, native control, registry, memory identity, research, aside-hold, resume/races and attachment engine contracts. Trace changed errors and fixture imports too.
8. Append accurate T10 H/F/A/index evidence, run the real final temp-index security scan including all untracked files (didScan true, total 0), verify the real index stayed unchanged, verify the shared 91 hashes and notice bytes, and Trash every owned test root/dependency copy. Leave the task uncommitted for main.

## Exact preparation commands after RESUME

Run only after main resumes the task, from this worktree. These commands copy local files; they make no registry/vendor request.

```sh
WT="$HOME/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t10"
SHARED="$HOME/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0"
GIT_MASTER=1 git -C "$WT" branch --show-current
GIT_MASTER=1 git -C "$WT" rev-parse HEAD
GIT_MASTER=1 git -C "$WT" status --short
df -g "$HOME"
T10_RUN="$(mktemp -d /tmp/zgw-t10.XXXXXX)"
mkdir -p "$T10_RUN/zgw-contract-engine" "$T10_RUN/tmp"
cp -cR "$SHARED" "$T10_RUN/zgw-contract-engine/5.1.79-6ba5b04bd562aab0"
cmp "$WT/bun.lock" "$HOME/Developer/zigmini-gateway/bun.lock"
cp -cR "$HOME/Developer/zigmini-gateway/node_modules" "$WT/node_modules"
cp -cR "$HOME/.bun/install/cache/typescript@6.0.3@@@1" "$T10_RUN/typescript"
T10_ENGINE="$T10_RUN/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw"
cd "$WT"
```

Use the repository's `manifestOf` and `verifyHashes` to verify all 91 hashes in both `$T10_ENGINE` and `$SHARED/omo/5.1.79-zgw`. Hash the shared `ZIGMINI-MODIFIED.md` before and after; its safe-point expected SHA-256 is `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f`. `ZGW_CONTRACT_ENGINE_CACHE` must be `$T10_RUN`, containing the owned `zgw-contract-engine` directory. Do not recreate the earlier shared symlink.

Define the clean test wrapper once in the resumed shell; it runs one command in one shared slot:

```sh
t10run() {
 env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" \
  TMPDIR="$T10_RUN/tmp" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$T10_ENGINE" \
  ZGW_CONTRACT_ENGINE_CACHE="$T10_RUN" T10_TYPESCRIPT_PACKAGE="$T10_RUN/typescript" \
  bun run heavy "$@"
}
df -g "$HOME"
t10run test -- bun test test/contract/agent-code-tools.contract.test.ts
df -g "$HOME"
t10run test -- bun test test/unit/agent-isolation-t10.test.ts test/unit/agent-tool-adapters.test.ts test/unit/agent-control.test.ts
df -g "$HOME"
t10run test -- bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts
df -g "$HOME"
t10run test -- bun test test/unit/agent-tool-execution.test.ts test/unit/agent-isolation-t08.test.ts test/unit/agent-isolation-t03.test.ts test/unit/agent-isolation-t04.test.ts test/unit/agent-isolation-t05.test.ts
df -g "$HOME"
t10run test -- bunx tsc --noEmit
df -g "$HOME"
t10run mutation -- bun run test:mutation agent-isolation-t10
```

Use the async execution tools required by the host, but do not claim a run completed from a monitor handle or a cancelled watch's exit code. Preserve actual command exit and output. The last tsc watch was cancelled while queued, despite its watcher subsequently emitting exit code 0.

## Safe-point cleanup

The queued typecheck was stopped. A ps snapshot before final folder cleanup found zero processes matching this task's owned roots and executable paths. Final Trash and shared-source receipts are recorded in `logs/safe-point-cleanup.json`; no final implementation test/scan is implied by those housekeeping checks.
