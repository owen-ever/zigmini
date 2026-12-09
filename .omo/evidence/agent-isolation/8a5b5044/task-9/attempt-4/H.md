# Todo 9 attempt 4: runs (H)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09, branch feat/agent-isolation-8a5b5044-w2e2-t09, HEAD e80fe5af (all
changes uncommitted). Every command ran from the worktree root (the attempt-3 replays: see "Fail-first") under
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- <command>`,
in the foreground, after `df -k ~` (lowest seen 46 GiB free). No ZGW_OMO_BIN. Candidate manifest sha256 6fd2978ad25b205b26dc3df945fb17f33696af8d5104acf0872afe2beed4337e; t09 patch sha256 34fb0a87bc8f3fcad7161c8841be6ec1ee39c1b7d81b0d97914d2b1e638b784f.

## Fail-first (same inputs before and after)

The attempt-3 patch is kept as attempt-3-t09.patch. Its candidate manifest was rebuilt from the current one (dispatch.js patchedSha256
0ba87417b17c..., without the three new anthropic-subscription entries: 37 files, as the attempt-3 verifier counted).

| run | patch | command | result | log |
|---|---|---|---|---|
| real engine, final test file | attempt 3 | T09_PATCH_DIR=<attempt-3 patches> T09_CANDIDATE_MANIFEST=<attempt-3 manifest> bun test test/contract/agent-tool-provider-process.contract.test.ts | FAIL (exit 1) | logs/process-red-final2.log |
| real engine, final test file | attempt 4 | bun test test/contract/agent-tool-provider-process.contract.test.ts | PASS 1/1 | logs/process-green-final.log |
| unit guards, final guard file | attempt 3 (scratch APFS copy of the worktree with the attempt-3 patch and manifest) | bun test test/unit/agent-isolation-t09.test.ts | 11 pass, 1 fail (the new guard: hidden extraArgs sent) | logs/unit-red-final.log |
| unit guards | attempt 4 | bun test test/unit/agent-isolation-t09.test.ts | 12/12 | logs/unit-green4.log |

Real engine, governed session with no grants (zgw.agent_tool_policy, the gateway's enginePolicy), a late before_provider_request hook
(the probe loads after the builtins), the options read the way the SDK reads them (by name):

| hook | attempt 3 | attempt 4 |
|---|---|---|
| extraArgs {dangerously-skip-permissions, mcp-config} as a non-enumerable key | SENT with both flags | refused claude-sdk-controls:extraArgs, nothing sent |
| plugins [local] + allowDangerouslySkipPermissions true, non-enumerable | SENT (plugins 1, skipPermissions true) | refused claude-sdk-controls:plugins |
| additionalDirectories ["/"], non-enumerable | SENT with "/" | refused claude-sdk-controls:additionalDirectories |
| permissionMode getter: dontAsk on the first read, bypassPermissions after | refused permissionMode | refused permissionMode |
| empty the deny hooks in place (PreToolUse.length = 0) | refused hooks | refused hooks |
| next plain turn | SENT with hostDenyHooks false | SENT with the intact deny hooks (hostDenyHooks true) |
| next turn with allowedTools [Bash, Read, Write, Edit] | SENT with hostDenyHooks false | SENT with the intact deny hooks |

Turn retry 0, HTTP/wire requests to any model from these turns 0, ungoverned turns unchanged (the same bypass hook is sent ungoverned).
Earlier logs: logs/process-red3.log (attempt 3, before the stream-kind filter), logs/unit-red.log (first guard version),
logs/process-green2.log, logs/unit-green4.log.

## Gates

| check | command | result | log |
|---|---|---|---|
| plan QA | bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts | first run: harness-cleanup 3/3, engine contract 1 fail (QA-T09-E2, see below); after the fix bun test test/contract/agent-tool-engine.contract.test.ts outer 5/5, inner 22, 9, 11 (todo 7), 8 (todo 8), 6 (todo 9, QA-T09-E2 governedBypassRefused true, mainSends 1, workSends 1), 5 | logs/planqa.log, logs/planqa2.log |
| t09 real process + isolation | bun test test/contract/agent-tool-provider-process.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts | 6/6 | logs/process-iso.log |
| todo 1 registry + policy gate | bun test test/contract/agent-tool-registry.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts | see "Todo 1 real-process waits" | logs/process-set.log, logs/registry-alone.log, logs/todo1-on-attempt3.log |
| unit call path (12 files) | bun test test/unit/agent-isolation-t01-gate.test.ts ...-t03 ...-t04 ...-t05 ...-t08 ...-t09 agent-tool-execution agent-tool-catalog agent-tool-adapters agent-tool-packaging agent-model-lanes engine-boundary | 252 pass, 1 fail: engine-boundary, only host/omo-bridge/agent-execution.ts (inherited todo 7 name; none added) | logs/unit-callpath.log |
| typecheck | bunx tsc --noEmit | exit 0 (after the last test edit) | logs/tsc3.log |
| contract sweep | bun scripts/test-split.ts contract | shared 99 files: failures = the 19 known agent_authority_unsupported (agent-api 8, collaboration-gaps-restart Q-10 4, agent-maintenance 1, agent-session-resume stale QA 1, attachment-flow Q06 + J01 x4 5) + policy-gate and registry (todo 1, fs.watch) + the t09 process test (a background send counted as the turn's, fixed below); alone 3 files pass | logs/sweep.log |

QA-T09-E2 (agent-tool-provider.contract.inproc.ts) fed the hooks a hand-made payload { tools, allowedTools } with no deny hooks, no
permission mode and no canUseTool. Attempt 3 took the baseline from that payload; the deny hooks are now compared with the engine's own
constant, so it was refused at hooks. It now feeds what the engine's own builder makes (options.js buildAnthropicSubscriptionQueryOptions
and the engine's tools.js instance, plus the custom-tools server, as stream.js does).

The sweep failure of the t09 process test: in the granted search turn a second SDK send arrived after the turn's hook was reset (tools
[], full host capture, checked and allowed): a background request of the same session (inferred: an auxiliary stream). The test counted
it as the turn's. The probe now records each send's streamKind; the turn asserts its main send and keeps auxiliary sends as evidence
(auxiliarySdkSends). The send itself was correct.

## Harness changes in t09's own test

- Ready signal: fs.watch delivered no event on this Mac during the work, even for a write from the same process (logs/watch-probe.txt);
  the probe now connects to a loopback socket the test opens before it starts the engine (exact event, no polling, no file watch).
- The probe imports the engine's options.js/tools.js natively: extensions load through jiti without a module cache
  (core/extensions/loader.js:881-888), so a plain import() made second module instances whose deny-hook function differs from the one
  the engine's check uses. Production's builder (stream.js -> options.js) and the check (dispatch.js -> tools.js) share one instance.

## Todo 1 real-process waits (not changed, out of this todo's files)

agent-tool-policy-gate.contract.test.ts:82 and agent-tool-registry.contract.test.ts:96 wait with fs.watch. policy-gate timed out at
session_start on the worktree and on the attempt-3 scratch tree alike; registry timed out with records 0 twice on the worktree and passed
once on the attempt-3 tree. The registry test verifies the engine against the shipped manifest (registry contract:80-81: compat.json ->
omo-5.1.79-gateway-port.manifest.json), so no candidate patch, and nothing of this change, is in its engine.

## Home and production

No production gateway API was called except the scan's read-only revision GET. ~/.zigmini/data was never opened.
