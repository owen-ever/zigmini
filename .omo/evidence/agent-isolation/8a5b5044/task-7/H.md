# Task 7 H: real eval, shell, raw RPC bash and command monitor run in the restricted executor

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07, branch feat/agent-isolation-8a5b5044-w2-t07, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (uncommitted change below).
Candidate engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (baseline revision 8 verified) + candidate t02, t03, t05, t07; candidate manifest sha256 5621581800ba0b6d65ca1a78c82fceb435abf2329e7916c42f28df6cc253e3fe; t07 patch sha256 6dd4ab7dcc8d4e25b3b97ae73918b6045a8a216c5678852bdf03e0d23eb2a20f.
Model: local scripted HTTP fixture only (no paid or subscription model). Production gateway: not called.

```
 host/omo-bridge/agent-control.ts                   |  44 ++++-
 host/omo-bridge/agent-execution.ts                 | 205 ++++++++++++++++++++-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |  24 +++
 .../agent-isolation-candidate.manifest.json        |  37 +++-
 test/fixtures/agent-tool-engine.ts                 |   7 +-
 test/unit/agent-tool-execution.test.ts             |   8 +-
 7 files changed, 317 insertions(+), 10 deletions(-)
```
plus host/omo-check/patches/omo-5.1.51-agent-isolation-t07.patch, test/contract/agent-tool-restricted-exec.contract.inproc.ts, test/mutation/agent-isolation-t07.test.ts, test/unit/agent-isolation-t07.guards.ts (new, untracked).

## Mechanism (traced, then proven by the runs below)
- Engine patch `host/omo-check/patches/omo-5.1.51-agent-isolation-t07.patch` (applies after t02, t03, t05; test-only candidate manifest only):
  - `permission-system/dispatch.js`: `restrictedExecutor(session)` reads the per-session registry `Symbol.for("senpi.restrictedExecution")`; a managed session (todo 2's `requireExternalPermissionAuthority` marker) without an executor gets a refusing one (`agent_exec_restricted_unavailable`). `prepareRestrictedLaunch` refuses an aborted request before `prepare`, refuses and releases an incomplete launch, and releases on an abort during `prepare`.
  - `terminal/tools/spawn.js` (PTY bash, command monitor and its restore): the launch's shell, argv, cwd and env replace the configured shell, the cwd and `getEnv()`/overrides; the launch is released on exit (also stop/teardown); `released` settles with it.
  - `terminal/tools/bash.js`: foreground passes `kind` and the signal, awaits the release before the result (note appended; a failed release is the error). `monitor.js`: kind `monitor`.
  - `core/tools/bash.js`: `restrictedShellOperations` (core bash/powershell tools); `agent-session.js executeBash` (raw RPC bash) uses it for a session with an executor, never host or extension operations.
  - codemode `eval-tool.ts`: an explicit `isolate:false` is refused (`agent_eval_isolate_required`), not rewritten; `agentSandboxLimits` caps memory 64 MiB / 300 s; `run-eval-cell.ts` applies it after settings and `SENPI_CODEMODE_SANDBOX_MEMORY_MB`.
- Gateway `host/omo-bridge/agent-execution.ts`: `createRestrictedExecutor` (owned root `zgw-agent-exec-*` under the temp folder, copy, `launchArgs` = `/usr/bin/env -i` + the four constants + `sandbox-exec -f agent-execution.sb -D WORK_ROOT=<root>` + interpreter, release = stop owned processes, publish new/changed single-link regular outputs through `publish`, move the root to the Trash, report), `ownedProcesses`/`stopOwnedProcesses`, `installRestrictedExecution` (retirement leaves a refusing executor).
- `host/omo-bridge/agent-control.ts`: registers the executor for every agent session at session_start (retired at shutdown); copy-in only under the read grant (descriptor copy through `scanCopy`), publication only under the write grant (`AgentContentFiles.publish` + the write boundary `pathDenial`); the grants are the Hub's pushed policy of the current open. Managed sessions may now ask for `bash`, `powershell`, `eval`, `monitor` (held call, card, allow), like the web tools.

Target files (originalSha256 = E1 file, patchedSha256 = after t02/t03/t05/t07):

| file | originalSha256 | patchedSha256 |
| --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | 176250a93f22f27b73a068e996fac5de75b885ce7c114e14b23c04c9905985c2 | 0b6e2ea0579531a191c5ad1057286b8b608c0a351147a4b9222e85aa974907bf |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js` | 0966ee6a7e3ddaab8242fce7cba75e7a83af64e97a3e08bcd5ab1b8ea4248365 | 437430aaa9e80e9f5d16eefbc37718a2610c53f9ccadbfd09ab18a5591dfac28 |
| `@code-yeongyu/senpi/dist/core/tools/bash.js` | f7f7ded2fe77b2cd44603e8e2b6982e8c63e0f17e317504ec41ad3464a4cd45c | 4f90d81ddf3300ae16f0f57751bd4bd9c23fee020db15c89d2398a3848bf3430 |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/spawn.js` | 54251723063cf309739f1ae342726ff2bfd37d7df5f29dfb3f0041fbaaa34d57 | 5fc1a0f8790bee62b4be07b86dd087bc527db6aefd15f1b0d22c54842039eaea |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash.js` | 70c649d1dbe99c7359363da5f4b4aff677acc862dc36913c019883eb7ed32f33 | a71a5ed5c0645ea189ca4cf4390f74998bbec9c632b9e530be483636f65a6f50 |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/monitor.js` | a03e0a164267f4324989bf5a38d9b555fe07582871e6f0bd2e6bcfbb9f057e22 | ee150a2194817b1c4d6b39a850a1b49f804c1a21556b862e58db99a478326acf |
| `@code-yeongyu/senpi-codemode/src/tool/eval-tool.ts` | 5ee8e1aca3f0ca73067c0da7387051c95211e784288a25c153b9c9112640f49f | 0a69d1791932200180ca3b775225919bfbb9657d5cf6640fc7fa841f73c28756 |
| `@code-yeongyu/senpi-codemode/src/tool/run-eval-cell.ts` | 0339df236a53579f7026c16e244c363438c76922ab28d76b8184246f5897f43c | 8c4a65003b2590dca273552ae18de7fb13756f86073f9a8055f787034e6b3871 |

## Runs
- Plan QA + todo-6 QA, final tree: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/unit/agent-tool-execution.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` -> exit 0; outer 36 pass / 0 fail; agent-tool-engine.contract.inproc 22/0, agent-tool-authority-boundary 9/0, agent-tool-restricted-exec 9/0; every fixture receipt `{"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}` [logs/qa-final.log].
- Earlier plan QA run on the same command (without harness-cleanup) after the first green: exit 0, 31/0 [logs/qa-1.log]; todo-6 QA alone: exit 0 [logs/qa-t06.log] (superseded by qa-final for the final tree).

## QA-T07-H cases (registered path, test/contract/agent-tool-restricted-exec.contract.inproc.ts)
| case | observed |
| --- | --- |
| T07-H bash (held call -> card -> owner allow -> production deliverer) | `calc=42`; HOME and cwd = the owned root `.../zgw-agent-exec-*`; MEMORY.md and source/doc.txt readable from the copy (read grant); `outputs/r.txt` published into knowledge/outputs through the file adapter (note `[agent_exec_outputs] {"published":["outputs/r.txt"],"refused":[]}`); root gone; owned processes 0; the next direct call runs in a new root |
| T07-H raw RPC bash | `rpc-home=<root>`, `token=none`; release event kind `rpc`; root gone |
| T07-H monitor | held -> allow -> `Monitor started`; release kind `monitor`; `outputs/m.txt` published with `mon-home=<root>`; root gone |
| T07-H eval | held -> allow -> `42` in QuickJS; `typeof process/require/Bun/Deno` all undefined; production routing eval -> `tools.bash` ran in the executor (`nested-home=<root>`, kind bash, root gone) |
| Isolation contract T07 launch (test/contract/agent-tool-isolation.contract.test.ts) | the executor's real launch argv with a caller env holding a token: `42 <root>`, copy readable, env names only HOME/TMPDIR/PATH/LANG (+PWD/SHLVL/_ that bash sets), token absent; release published `outputs/r.txt`, root moved to the Trash |

Counters (final QA): fixture external calls 0; engineChanged 0; release events with root left 0.
Note: bash and monitor are eval-only tools while codemode is registered (engine eval-only routing), and a held call nested in an eval cell gets no card yet (plan todo 15), so their grants are asked on the direct path of a session without codemode (settings `disabledBuiltinExtensions` + codemode); the eval case then runs bash through eval with that grant.
