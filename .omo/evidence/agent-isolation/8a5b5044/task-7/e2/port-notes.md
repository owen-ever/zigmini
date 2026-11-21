# Agent isolation 8a5b5044, todo 7 on E2 (OMO 5.1.79), phase A

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2, branch feat/agent-isolation-8a5b5044-w2e2, HEAD 0f60d73b (integration branch, verified before the merge: clean tree).
Merge in progress, not committed: `git merge --no-ff --no-commit feat/agent-isolation-8a5b5044-w2-t07` (3671a372, todo 7 attempt 3, verified on E1).

## E2 source check (before use)

- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw.
- host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json: sha256 6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435, revision 1, 14 patches, 91 files; all 91 E2 files = patchedSha256 (0 missing, 0 mismatches).
- `omo --version`: `omo 5.1.79 (engine: senpi 2026.11.18-3)`.

## Step 1: merge conflicts

- .omo/evidence/agent-isolation/8a5b5044/qa-index.json: base 165 rows; ours (integration) adds 14 (todo 1 on E2), theirs (t07) adds 20 (todo 7). The 165 base rows are unchanged on both sides. Resolution: ours' 179 rows in order, then theirs' 20 new rows; 199 rows, 0 duplicates (by full row), valid JSON, same 1-space format as before. Staged (resolution).
- test/fixtures/agent-isolation-candidate.manifest.json: resolved to the E2 candidate: the integration branch's E2 manifest (base agent-isolation-baseline.manifest.json = shipped 5.1.79 revision 1, revision 2, "about" unchanged) with patches t02, t03, t05 + omo-5.1.79-agent-isolation-t07.patch, and hashes recomputed (step 2). Staged (resolution).
- Merged without conflict: host/omo-bridge/agent-control.ts, agent-execution.ts, agent-execution.sb, test/fixtures/agent-tool-engine.ts (diff against HEAD = only t07's startExecHost block and its start/teardown lines; the E2 baseline verification and the home guard are unchanged), test/contract/agent-tool-engine.contract.test.ts, agent-tool-isolation.contract.test.ts, test/unit/agent-tool-execution.test.ts, and the new t07 files.

## Step 2: patch port

Method: e2-port/port-notes.md (stage-wise `git merge-file`, resolve by meaning, new patch = unified diff E2 stage k-1 -> resolved stage). Hand-resolved blocks and the meaning checks of the clean ones: conflict-blocks.md.

| Patch | Targets | Merge result | E1 hunks | E2 hunks | sha256 |
|---|---|---|---|---|---|
| omo-5.1.79-agent-isolation-t07.patch | permission-system/dispatch.js, core/tools/bash.js, core/agent-session.js, terminal/tools/spawn.js, terminal/tools/bash.js, terminal/tools/monitor.js, senpi-codemode src/tool/eval-tool.ts, src/tool/run-eval-cell.ts | 7 blocks in 3 files (core bash.js 3, spawn.js 1, terminal bash.js 3) | 17 | 17 | a6f8306856b17bd37cdab212a4ccf127e3c9ba90a43d58e92d0b99ec83e8be73 |

- Replay: E2 + t02, t03, t05 (5.1.79) + the new t07 patch through src/engine/apply-patch.ts gives exactly the resolved stage texts (8/8 files equal). All 8 resolved files parse (node --check for .js, Bun TS transpiler for .ts).
- Overlap with omo-5.1.79-agent-tool-authority.patch: eval-tool.ts (enforceAgentIsolation, agentAuthorityGoverns from the authority port) merged cleanly; t07 only adds the params argument, the isolate:false refusal and agentSandboxLimits. agent-session.js and dispatch.js merged cleanly on top of the t02/t03/t05 E2 stages (the authority patch's requiredAuthorities is what restrictedExecutor's refusing fallback reads). connection-handler.js is not a t07 target.
- Removed: host/omo-check/patches/omo-5.1.51-agent-isolation-t07.patch (working tree only; the merge brought it in).
- Unchanged: src/engine/compat.json, host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json, the home guard (homeGuardProfile), the exec host rules of todo 7 attempt 3 (test/fixtures/agent-exec-host.py, startExecHost).

## Candidate manifest (recomputed with the repo applier)

test/fixtures/agent-isolation-candidate.manifest.json sha256 25e4f85808e87274e381a263550e90d76dd258d55ac506b4d05de5cafe94721a: 15 files. agent-session.js and dispatch.js patchedSha256 updated (after t07); 6 new files (core/tools/bash.js, terminal/tools/spawn.js, terminal/tools/bash.js, terminal/tools/monitor.js, eval-tool.ts, run-eval-cell.ts) with originalSha256 = the E2 file (eval-tool.ts is in the shipped manifest: equal to its patchedSha256) and patchedSha256 = after the four candidate patches. Every file any candidate patch touches is listed (0 missing). buildEngineClone verified it in every engine run below (engine description: `candidate omo-5.1.79-agent-isolation-t02.patch, ..., omo-5.1.79-agent-isolation-t07.patch; candidate manifest sha256 25e4f858...`).

## Test-side edits (E1 names and defaults to E2, no assertion change)

- test/unit/agent-isolation-t07.guards.ts: PATCH and T02 -> omo-5.1.79-agent-isolation-t07/t02.patch; engineSource default -> contractEngineRoot() (as t02/t05 guards on E2; the old default was the installed E1 ~/.zigmini/omo/5.1.51-zgw.8); "E1" wording -> "E2". ENGINE_MUTATION_REGIONS anchors exist unchanged in the new patch's dispatch.js section.
- test/mutation/agent-isolation-t07.test.ts: comments and the evidence target name (5.1.79 patch).
- host/omo-bridge/agent-execution.ts: one doc comment (patch name).
- test/contract/agent-tool-restricted-exec.contract.inproc.ts: one doc comment (E2 clone).
