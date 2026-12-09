# Todo 7 on E2 (OMO 5.1.79): verification (step 3)

Tree: worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2 at 0f60d73b with the merge of 3671a372 in progress (resolved, uncommitted), the ported omo-5.1.79-agent-isolation-t07.patch and candidate manifest sha256 25e4f85808e87274e381a263550e90d76dd258d55ac506b4d05de5cafe94721a (port-notes.md).
Engine: E2 source (91 hashes verified, port-notes.md). Every engine run's clone reported `candidate omo-5.1.79-agent-isolation-t02.patch, omo-5.1.79-agent-isolation-t03.patch, omo-5.1.79-agent-isolation-t05.patch, omo-5.1.79-agent-isolation-t07.patch; candidate manifest sha256 25e4f858...` (logs/qa-t07.log); no 5.1.51 name appears in that log.
Environment: runs.json (clean env, one heavy slot per command, foreground, `df -k ~` before each: lowest free 59.3 GiB). ZGW_CONTRACT_ENGINE_CACHE = $TMPDIR/zgw-t07e2-cache/zgw-contract-engine, an owned symlink to the E2 engine folder (the other work's $TMPDIR/zgw-contract-engine cache was neither read nor rebuilt). node_modules: `bun install --frozen-lockfile --ignore-scripts` (5 locked dev dependencies; ignored by git; moved to the Trash at the end).

| Run | Command | Result |
|---|---|---|
| tsc | bunx tsc --noEmit | exit 0 |
| qa-t07 | bun test test/unit/agent-tool-execution.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts | exit 0, 44 pass / 0 fail; inner: engine contract 22/0, authority boundary 9/0, restricted exec 11/0 (T07-F timeout, escaped descendant, fork-chain: stopped 6, chainRunning 0, rootLeft 0; copy/abort/publish), t07 unit guards incl. fork-chain, kqueue-failure and churn guards |
| registry-policy-gate | bun test test/contract/agent-tool-registry.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts | exit 0, 2 pass / 0 fail (todo 1 on E2 still holds: registry maps every E2 tool; stored grants for thread_close, thread_archive, js_kernel_guard, thread_bind run nothing, a granted read runs) |
| sweep | call-path sweep (below) | exit 1, 1433 pass / 3 fail (A) |
| repro-fork-chain-1..5 | bun task-7/e2/repro/probe-runaway.ts <scratch> | 5/5 exit 0, 20/20 trials as required (below) |
| section-a-19 | the five section-A files | exit 1, 8 pass / 19 fail: the known 19, identical |
| mutation-fresh | bun run test:mutation agent-isolation-t07 | seed 431904942, 24/24 killed, 0 survivors (mutation.md) |

Unit file: test/unit/agent-isolation-t07.guards.ts runs through test/unit/agent-tool-execution.test.ts (GUARDS, ENGINE_GUARDS on E2 dispatch.js, FIXTURE_GUARDS) inside qa-t07 and again in the sweep (test/unit/agent-).

Todo 6 QA: its command (`bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`) is a subset of qa-t07 on the same tree and input; both files passed there (engine 22/0 incl. the QA-T06 guards and evidence line, harness-cleanup pass), so it was not run a second time.

## Call-path sweep

git grep of the t07 symbols (agent-execution, agent-exec-host, agent-control, agent-tool-engine.ts, agent-isolation-t07) and of the fixtures they reach (test/fixtures/agent-control.ts, agent-collaboration-extension-native.ts, agent-tool-engine-*): attempt 2/3's sweep list plus profile-prompt.test.ts, agent-collaboration-extension.contract.test.ts, agent-research.contract.test.ts and attachment-engine.contract.test.ts:

`bun test test/unit/agent- test/unit/release-pack.test.ts test/unit/engine-revision.test.ts test/unit/profile-prompt.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-control-native.contract.test.ts test/contract/agent-collaboration-extension.contract.test.ts test/contract/agent-research.contract.test.ts test/contract/attachment-engine.contract.test.ts`

-> 81 files, 1433 pass / 3 fail. Q07-T8 and Q07-T11 (finding C on E1) pass here (fixed on the integration branch).

### A. Not caused by the port: 3 attachment-engine cases in the shared sweep process

`document RPC rejects a PDF with forged MIME before native admission`, `native managed RPC persists queued provenance across reopen, compaction, replay and revoke`, `actual Claude subscription adapter emits document pages through its SDK prompt boundary`, each `SyntaxError: Export named 'normalizeDocumentInput' | 'documentReferenceSchema' not found in module '@earendil-works/pi-ai'`.

| Tree | Engine | attachment-engine.contract.test.ts alone | same sweep |
|---|---|---|---|
| this tree (port) | E2 | 25 pass / 0 fail (logs/attachment-engine-alone.log) | 1433 / 3, these 3 (logs/sweep.log) |
| 0f60d73b clean git archive | E2 | 25 / 0 (logs/cmp-0f60d73b-attachment-engine.log) | 1411 / 3, the same 3 (logs/cmp-0f60d73b-sweep.log) |
| E1 3671a372 clean git archive | E1 ~/.zigmini/omo/5.1.51-zgw.8 read only (AGENT_TOOL_ENGINE_SOURCE, ZGW_OMO_BIN) | 25 / 0 (logs/cmp-e1-3671a372-attachment-engine.log) | 1423 / 5: the same 3 plus Q07-T8, Q07-T11 (logs/cmp-e1-3671a372-sweep.log) |

Confirmed: identical failures without the port on both E2 0f60d73b and E1 3671a372, and the file passes alone on all three trees; the +22 passes over 0f60d73b are the t07 tests. Cause (estimated, not proven): module state shared with an earlier file of the same bun test process resolves '@earendil-works/pi-ai' to a copy without the attachment exports. Not fixed here (not caused by this port; for the plan owner).

The 19 `agent_authority_unsupported` failures of e2-port/verify.md section A (their files reach agent-control through the bridge): run section-a-19, `bun test test/contract/agent-api.contract.test.ts test/contract/agent-collaboration-gaps-restart.contract.test.ts test/contract/agent-maintenance.contract.test.ts test/contract/agent-session-resume.contract.test.ts test/contract/attachment-flow.contract.test.ts` -> 8 pass / 19 fail, exactly the listed set (agent-api 8, gaps-restart Q-10 x4, agent-maintenance 1, agent-session-resume "stale QA 11/12/13" 1, attachment-flow Q06, J01-ux/isolation/traversal/revoke 5; logs/section-a-19.log). Unchanged by the port. Side effect of attachment-flow: the untracked .omo/evidence/attachments-293/runtime/model-logs/ (9 files) was moved to the Trash; the tracked agent-collaboration-292 f3-receipts.jsonl was not changed (git status clean).

## Fork-and-exit repro (verify-attempt-2 finding D2) on E2

repro/probe-runaway.ts = verify-attempt-2/repro/probe-runaway.ts with only its import pointed at this worktree's host/omo-bridge/agent-execution.ts. Each run: 4 trials (tight, tight-2, 1 ms pause, 10 ms pause) of a setsid'd perl chain that forks and exits in a loop inside a real launch (self-limited to 20 s), then release.

- 5 runs, 20 trials: release resolved 20/20 (stopped 3-5 for the tight chains, 1 for the paused ones; 114-131 ms), group alive right after release 0/20 and 1 s later 0/20, root left 0/20, the probe's own cleanup kills 0, roots left in the parent 0 (repro/results.json, logs/repro-fork-chain-*.log).
- Process safety: every chain's process group id was recorded from the run output and checked after each run (kill -0 on that group only): 0 alive, 0 killed by me; `ps -E` sweep for my scratch path after each run: 0 processes.
- On E1 attempt 2 the same repro failed 4 of 5 (agent_exec_processes_left after ~100 ms, chain alive, root left); attempt 3's stop fixed it on E1 and this shows it holds on E2.
