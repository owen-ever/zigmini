# A: adversarial checks and limits

- Fail-open paths checked (code): `zgwMemoryEnv` returns the env unchanged only when `zgw_role` is not "agent". For an agent role it returns either `zgwClosed` (memory component skipped, so no facts) or an env with the identity key (facts gate false). The memory component's env is the only `env` Yue and lce receive (`Yue({...,env:r})`, `h=lce(e,...)`), so the gate cannot see a different env.
- Unknown managed flag: the gate does not read `zgw_tool_authority`; agent-b in the contract (agent role, no policy push) gets no facts run either.
- Persisted queue: `reconcilePending`, `reconcileExtractor` and `launchExtractor` also check the gate, so queue files left by an older engine are not launched for an agent session (code read; not separately probed).
- Main/work regression: both controls produce a facts request in each of the 3 contract runs; the main control is also in the guard. The equality-flip mutant (main off, agents on) is killed by `facts_request_timeout:GUARD_FACTS_MAIN`.
- Provider-process contract: the gfix verifier traced facts-session sends into that contract's windows; after this fix they no longer come from an agent session (3/3 pass, logs/g-provider-x3.log).
- Not covered (estimated, out of this decision's scope): OMO's other memory background personas (reflection, dream, kibitzer) for agent sessions are not changed or probed here. The operator decision named only the facts session; this is a follow-up candidate for main.
- No user doc mentions agent memory or facts, so the user-visible change (agents lose automatic fact extraction) has no doc to update here; CHANGELOG/patch notes are owned by todo 29.
