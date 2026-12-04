# facts fix progress (gateway work 8a5b5044, wave 5: no memory facts session for registered agents)

Executor: senpi-task, Claude Opus 5.5. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, base HEAD d5d3db10. No commit.
Operator decision (2026-12-04 card "기억 정리 세션", answer "(나) 등록 에이전트에서는 끔"): no memory facts background session for managed registered-agent sessions; main and work unchanged.

## Engine patch notice (reported first)

An engine patch is needed. The gateway has no per-session switch for facts:
- The facts gate is `factsEnabled()` in omo.js (stock 5.1.79 offset 1213153, function lce, called from Yue): `memory.agents[<identity>].facts.enabled ?? memory.facts.enabled` from OMO's own config (loadConfig from the session cwd and the bridge HOME). The gateway does not write OMO config per session, and a config file would fail open when it is missing.
- The memory component already gets the Hub's trusted session context through the todo-11 patch (`register(a,s,r=zgwMemoryEnv(a,...))`): for `zgw_role: "agent"` the env r carries `ZGW_AGENT_MEMORY_IDENTITY` (or the component is skipped when the root is not trusted). Yue receives `env:r`, lce receives Yue's options, and factsEnabled sits in lce's factsWiringFor scope (`e.env` is the same r).
- Change: one more replace block in the test-only candidate patch host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch: factsEnabled returns false when `e.env` carries the registered-agent identity key. Then the candidate manifests' omo.js patchedSha256 (test/fixtures/agent-isolation-candidate.manifest.json and ...-pre-t14.manifest.json) are re-derived. Not touched: the deploy manifest, src/engine/compat.json.
- Fail closed: every `zgw_role: "agent"` session either has no memory component (untrusted root, existing t11 rule) or has the identity key (facts off). Sessions without the agent role (main, work, unmanaged) keep the stock behavior.

## Resume point

- [x] scratch root ~/Developer/zigmini-gateway-wt/.facts-root (engines e2r3 5.1.79-zgw.3 and contract 5.1.79-3be88f96dda4a94a built offline from the shared stock; shared engine digest 253e8d12... at start), node_modules APFS clone in the worktree (bun.lock/package.json sha256 equal to int)
- [x] fail-first contract on d5d3db10 product bytes (test/contract/agent-memory-facts.contract.test.ts): exit 1, agentFactsRequests 7, 26 facts files under the agents' roots; main 16 turns, work 30 turns (logs ff-facts-pristine.log)
- [x] fix in the t11 patch (one replace block) + candidate manifests re-derived (only omo.js changed: candidate 6ca7fc3d..., pre-t14 9a7fc339...)
- [x] guard (t11 ENGINE_GUARDS "t11 engine F: ... no memory facts run ...") + mutation region `+factsEnabled:()=>{if(`
- [x] dev check: contract + unit t11 on fixed bytes (10/0). The line was then rewritten as one guarded expression (mutation.md); manifests re-derived again (fe6d6068..., df8e27ca...)
- [x] gates once on final bytes (F.md)
- [x] H/F/A/mutation/cleanup.md, doneclaim.json; scan-1 clean
- [ ] final scan with facts/ force-added, then remove ~/Developer/zigmini-gateway-wt/.facts-root, report
