# Todo 17 call paths and the resume run list

## Changed functions and their callers (git grep on e475e13d + worktree, engine grep on the rev-3 build)
- Engine (t17 patch): dispatch.js new exports agentGoverned, agentWakeStopped, agentWakeReleaseNeeded, agentWakeAdmission, agentBlockerKey,
  agentGoalBlockedTurns, agentGoalBlockedRefusal (callers: goal/index.js, goal/lifecycle-helpers.js, schedule/live-delivery.js only).
  goal/lifecycle-helpers.js admitAndQueueGoalContinuation (callers: goal/monitor-continuation.js #admitAndQueue, goal/session-start-continuation.js
  queueGoalContinuation). goal/tool-registration.js registerGoalTools (caller goal/index.js). goal/direct-input-lifecycle.js onDisposition (caller
  goal/index.js). schedule/live-delivery.js registerLiveDelivery (caller schedule/index.js). The same code also sits in dist/bundle/chunks
  (session-worker.js, chunk-FRUDQUE5.js), used only by the compiled binary (dist/modes/rpc/session-worker-start.js: isBunBinary); the npm install
  loads dist/modes/rpc/session-worker.js and the patched dist modules (shown by the post-fix contract).
- Gateway fixtures changed by the merge resolution: engineSource / buildEngineClone / engineDescription (test/fixtures/agent-tool-engine.ts),
  contractEngineRoot (test/fixtures/contract-engine.ts), LINKED of the todo 13 loader (test/unit/agent-isolation-t13.guards.ts).
- Every contract that starts a candidate engine (startTerminalWorld, startAgentToolEngine, buildEngineClone) runs the patched goal and schedule
  extensions, so all of them are on the call path.
- host/omo-bridge/agent-tool-adapters.ts: unchanged (self_state rows already limit a call to the caller's own session).

## Units (one heavy test slot)
bun test test/unit/agent-isolation-t17.test.ts test/unit/agent-isolation-t13.test.ts test/unit/agent-isolation-t14.test.ts test/unit/agent-isolation-t16.test.ts
test/unit/agent-isolation-t01-gate.test.ts test/unit/agent-isolation-t03.test.ts test/unit/agent-isolation-t04.test.ts test/unit/agent-isolation-t05.test.ts
test/unit/agent-isolation-t08.test.ts test/unit/agent-isolation-t09.test.ts test/unit/agent-isolation-t10.test.ts test/unit/agent-isolation-t11.test.ts
test/unit/agent-isolation-t12.test.ts test/unit/agent-tool-request.test.ts test/unit/contract-engine.test.ts test/unit/agent-tool-adapters.test.ts
test/unit/agent-tool-catalog.test.ts test/unit/engine-boundary.test.ts test/unit/work-watch.test.ts

## Contracts on the candidate engine (one heavy test slot, AGENT_TOOL_ENGINE_SOURCE = rev-3 build)
bun test test/contract/agent-goal-wake.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/agent-tool-migration.contract.test.ts
test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts
test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-tool-provider-process.contract.test.ts test/contract/agent-terminal-handles.contract.test.ts
test/contract/agent-thread-ownership.contract.test.ts test/contract/agent-native-children.contract.test.ts test/contract/agent-process-children.contract.test.ts
test/contract/agent-memory-identity.contract.test.ts test/contract/agent-media-tools.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts
test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/harness-cleanup.contract.test.ts
(ownership contract x1 here; todo 16's x3 is not repeated: its code and inputs are unchanged except the t17 patch on other files.)

## Contracts on the shipped revision-7 build (one slot, AGENT_TOOL_ENGINE_SOURCE = rev-7 build)
bun test test/contract/agent-tool-policy-gate.contract.test.ts test/contract/agent-tool-registry.contract.test.ts

## Not run (with reason)
- test/contract/agent-code-tools.contract.test.ts: needs the todo 10 inputs (TypeScript and ast-grep packages); the t17 patch touches none of its files.
- Units that only name the goal tools (work.test, main-goal-setting, continuity, reconcile-stall): they never load the changed engine or fixture code.
