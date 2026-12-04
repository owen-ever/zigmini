# H: what changed and why (facts fix, gateway work 8a5b5044 wave 5)

Operator decision 2026-12-04, card "기억 정리 세션", answer "(나) 등록 에이전트에서는 끔": no OMO memory facts background session for registered-agent sessions. Main and work sessions unchanged. Agents keep MEMORY.md and the memory tool.

## Cause (confirmed by code and the fail-first run)

- The facts run is gated only by `factsEnabled()` in omo.js (stock 5.1.79, function `lce`, `factsWiringFor`): `memory.agents[<identity>].facts.enabled ?? memory.facts.enabled` from OMO's own config. `enqueueSettled`, `onSettled` (launch), `reconcilePending`, `reconcileExtractor` and `launchExtractor` all check it.
- No gateway-side per-session switch exists: the value comes from OMO config files (bridge HOME and project `.omo` walked up from the cwd), not from the session open. A config file would also fail open when missing.
- The facts session's parent id is `facts-<runId>` (gfix verify-attempt-1 notes, section 3), so it inherits no agent authority. Fail-first run on d5d3db10 product bytes (logs/ff-facts-pristine.log): 7 facts-persona requests carrying the agents' markers, 26 facts files under the two agents' roots.

## Fix (engine patch, test-only candidate set)

- host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch, one more `@@ replace @@` block:
  `factsEnabled:()=>{let t=k5(...);return void 0===e.env?.[zgwIdentityKey]&&(t.agents[n.identity]?.facts?.enabled??t.facts.enabled)}`
- `e.env` there is the env the t11 patch already computes per session (`register(a,s,r=zgwMemoryEnv(a,...))`, passed as `Yue({...,env:r})`, then `lce(e,...)`). For `zgw_role: "agent"` it carries `ZGW_AGENT_MEMORY_IDENTITY`; the facts gate is then false. Every caller of the gate (enqueue, launch, reconcile) stops, so no queue entry and no facts session is created.
- Fail closed: an agent-role session either has no memory component at all (untrusted or missing root, existing t11 rule, `zgwClosed`) or has the identity key (facts off). The key is set from the role, not from `zgw_tool_authority`, so an agent session without a pushed policy is also off (contract: agent-b). Sessions without the agent role (main, work, unmanaged) keep the stock expression unchanged.
- Candidate manifests re-derived (scratch derive script: apply the manifest's patches with src/engine/apply-patch.ts to my own E2 r3 copy): only omo.js changed. candidate.manifest.json omo.js patchedSha256 fa6dd984... -> fe6d6068...; candidate-pre-t14.manifest.json 65aa1ccd... -> df8e27ca.... All other files (82 and 61) re-derive to their recorded hashes; originals verified.
- Not changed: the deploy manifest, src/engine/compat.json, src/, host/omo-bridge, CHANGELOG.md, docs/patch-notes-next.md. No user doc mentions agent memory or facts (grep of docs, README, android/README), so no doc pair changed.

## Tests

- New contract test/contract/agent-memory-facts.contract.test.ts (real candidate engine via buildEngineClone, Hub trusted contexts, local scripted model): agent-a (managed, gateway policy pushed) and agent-b (agent role, no policy) run 30 turns each (stock: first facts request after 15); then main and then work sessions each drive turns until their own facts request arrives (exact signal; bounded by 30 turns plus MEMORY_WAIT_MS); one more agent turn each. Asserts 0 facts requests with an agent marker, no facts files under either agent root, and facts files in the shared root.
- Shared helpers in test/fixtures/agent-memory-identity.ts: `factsPaths`, `factsRequests` (records facts-persona requests from `engine.payloads`; `driveUntil(marker, turn)`).
- New guard in test/unit/agent-isolation-t11.guards.ts ENGINE_GUARDS: "t11 engine F: a registered agent session's settled turns start no memory facts run; a main session's still do"; new engine mutation region `+factsEnabled:()=>{let t=k5(`.
- Why the absence check is sound: the stock engine sends the agent's facts request during its own turn loop (turn 15, probe B; fail-first 7 requests). After the agent loop, the main and work controls each wait on a positive facts request, and a final agent turn ends at its agent_end. No sleep is used.
