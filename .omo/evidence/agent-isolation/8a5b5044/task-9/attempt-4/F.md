# Todo 9 attempt 4: root causes and fixes (R1, R2, G)

All engine lines are in the candidate engine (E2 + t02, t03, t05, t07, t08, t09 applied by src/engine/apply-patch.ts). "Confirmed" means
reproduced on the real engine (logs/process-red3.log) or traced in code.

## R1: hidden and computed Claude SDK controls (confirmed)

Root cause. The attempt-3 check listed the payload's keys with Object.keys (enumerable string keys only) at the top level and in
controlLeaves, and then returned the hook's own object. The anthropic-subscription lane hands that same object to query():
stream.js:123-124 (`replacement === undefined ? queryOptions : replacement`), auth-attempt.js:65 (`input.query({ prompt, options:
auth.options })`), stream.js:199 (`getSdkBoundary().query({ ...input, prompt })`, the options object itself, no copy). The Claude Agent
SDK reads options by name (sdk.mjs destructuring), which also reads non-enumerable own keys. So a key the check never saw reached
Claude Code as a flag, and an accessor could answer the check and the SDK's later read differently.

Fix (choice: send exactly what was checked, rather than only widening the enumeration). Widening the key list alone would still hand
the SDK the hook's object, which a getter, a later write through a retained reference, or a nested hidden key can change after the
check. The check now builds the request the SDK gets:

- dispatch.js:375 controlData: a fresh plain copy of a value. Plain objects and arrays are rebuilt (Object.getOwnPropertyNames, so
  non-enumerable string keys are seen), functions and class instances keep identity. A proxy, an accessor or a non-enumerable key at any
  depth is UNSTABLE and refuses the request. Keys are defined, not assigned (an own "__proto__" key cannot become the prototype). Symbol
  keys are left out: the SDK never reads a symbol, and the engine's own payload markers are symbols (server-search-fallback.js
  disableServerSearch, which the governed search hooks put on every governed request); refusing them refused every governed turn
  (logs/unit-green.log, first green attempt).
- dispatch.js:427 claudeSdkRequest: copies every own string key of the hooked payload with one copy map (shared and cyclic references
  keep their shape, dispatch.js:431), refuses at the first hidden or computed key, then compares each non-hookable key's leaves with the
  baseline. It returns `sent`, the copy.
- dispatch.js:463-470 assertAgentProviderRequest: the provider-native name check runs on the copy and the copy is returned, so the hook
  result that reaches stream.js buildOptions and query() is the checked data. An ungoverned session still gets its payload unchanged.
- dispatch.js:397 controlLeaves now walks data copies only (the descriptor branch with the attempt-3 survivor is gone).

## R2: shared mutable deny hooks (confirmed)

Root cause. tools.js:46-61 exported one unfrozen HOST_TOOL_DENIAL_HOOKS object, options.js:248 put that same object into every query,
and the attempt-3 baseline was read from the payload being built. A hook that emptied it in place was refused once, but the shared
object stayed empty, so every later baseline and send of the process had PreToolUse [] (logs/process-red3.log: plainAfter and
hostAllowedAfter sent with hostDenyHooks false).

Fix.

- tools.js:50 HOST_TOOL_DENIAL_HOOKS is frozen at every level (object, PreToolUse list, entry, hooks list).
- tools.js:68 hostToolDenialHooks() gives each query its own plain copy (same matcher and same hook function); options.js:248 uses it.
  The resident-session fingerprint is unchanged (session-sync.js hashes HOST_TOOL_POLICY_FINGERPRINT, not the object), so no resident
  process is retired.
- dispatch.js:4 and :419: the baseline of "hooks" is always the engine's frozen constant, never what the payload holds, so even a
  payload whose hooks were emptied before the baseline was taken is refused.
- tools.d.ts declares hostToolDenialHooks.

## G: mutation survivor (confirmed by attempt-3 verifier)

The survivor line (`field !== undefined && "value" in field` in the old controlLeaves) no longer exists: controlData and
claudeSdkRequest replace it. The new guard in test/unit/agent-isolation-t09.guards.ts (last ENGINE_GUARDS entry) has accessors nested in
a control object (settings, a hooks entry) and in hookable lists (a tools element, an allowedTools element), hidden nested keys
(hooks entry, mcpServers), a cyclic added key, shared references, and the copy's property descriptors. ENGINE_MUTATION_REGIONS covers
controlData, claudeSdkRequest and hostToolDenialHooks.

## Harness: real-process ready wait (confirmed symptom, cause in the OS layer unknown)

test/contract/agent-tool-provider-process.contract.test.ts waited for session_start through fs.watch on the extension folder. On this
Mac fs.watch delivered no event at all, even for a write from the same process, in $TMPDIR and in /tmp (logs/watch-probe.txt). Two runs
timed out while ready.txt held "ready" 3 s after start (logs/process-red.log, logs/process-red2.log); an atomic write-then-rename did
not help. The probe now tells the test over a loopback socket the test opens before it starts the engine (an exact event, no polling,
no file watch). The todo 1 file agent-tool-policy-gate.contract.test.ts has the same wait and was not changed (not in this todo's
files); see the DoneClaim risks.

## Shared-file edits

dispatch.js is also patched by earlier candidate patches: its candidate patchedSha256 changed from 0ba87417b17c (attempt 3) to the value
in test/fixtures/agent-isolation-candidate.manifest.json. tools.js, options.js and tools.d.ts are new t09 entries (originalSha256 = the
E2 file). compat.json and the shipped gateway-port manifest are unchanged.
</content>
</invoke>
