# H: where OMO reflection and dream start, and the gate (gateway work 8a5b5044, wave 5)

Operator decision (2026-12-05 card, question 1, answer "(가)"): until a separate-process memory worker exists, OMO's automatic background memory is off for registered-agent sessions: facts (40e4af2f), reflection and dream. The kibitzer stays as it is. Main, work and unmanaged sessions stay stock. Agents keep MEMORY.md and the memory tool.

Code read in the read-only shared stock engine (~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine, 5.1.79 omo-ai/plugin/extensions/omo.js, offsets are of that file). Everything below is confirmed by code flow unless marked.

## Reflection: every path ends in the per-identity runtime built by `m(t)` in `lce`

`lce(e, t, n, r)` (offset 1209365) is the memory wiring of one memory component (one per session, `Yue({... env: r})` with `r = zgwMemoryEnv(...)` from the t11 patch; the facts verifier showed `e.env` there is the per-session env). `m(t)` (offset 1210098) builds and caches the reflection runtime `(e.createRuntime ?? jee)(t, {...})`. `jee` (offset 989961) holds the reservation store (`iY`), the runner (`eee`, which spawns the `-p` process through memory-run-supervisor.mjs), `launch` and `reconcile` (recovery of stranded or queued runs through `_ee`).

| Trigger | Path | Reaches |
| --- | --- | --- |
| step count (25 by default) and accepted compaction | `S5` agent_settled (888433) -> `triggerSessionFor(n)` (1213609) -> `a = m(o)`; `a.store.evaluate` -> `a.launch(run)` | `m` |
| `/reflect` and `requestManualReflection` | `reflectionSink.request` (1247052) -> `h(t) = runtimeFor = m`; `n.store.evaluate` -> `n.launch` | `m` |
| old queued, parked or stranded runs | `onSettled` -> `y(i).reconcile(...)` (1258132), the stale-lock reaper `settle: i.reconcile` (1246863), `Iue({reconcile: n.reconcile})` in the sink | `m(...).reconcile` -> `_ee({launch: f})` inside `jee` |
| a parked run after the active one ends | `jee`'s internal `c.launch(n).then(e => f(e.launch))` | only after a launch through `m` |

No other caller launches reflection: `.launch(` appears 5 times in omo.js (992582 inside `jee`, 1041718 dream via `g`, 1210821 `g`'s wrapper, 1214283 trigger, 1247607 sink); omo-memory-commands.js and omo-memory-palace.js contain no reflection spawn (the palace's one `-p` is the /palace HTML generator with `--tools none`, an operator command, not reflection or dream). The memory maintenance (`Vne`: repo gc, retention, host sweep) launches nothing.

## Dream: every origin resolves its session through `g(e)` in `lce`

`Une` (1039145) is the dream scheduler. idle (timer armed on agent_settled through `resolveSession`), shutdown (`shutdownEvaluator` -> `resolveSessionById`), pressure (`requestPressureDream` -> `resolveSessionById`) and manual (`/dream`, `requestManualDream` -> `resolveActiveSession`) all resolve the session through `lce`'s `dreamSessionFor` / `dreamSessionById`, which both call `g(e)` (1210589). `g` returns `{store: m(t).store, launch: e => m(t).launch(e)}`; undefined means "no session": no idle timer is armed, shutdown and pressure do nothing, manual answers "dreaming is not available without a bound memory session". Idle timers are in memory only, so no dream schedule survives a reopen; a reserved dream run is relaunched only through `reconcile` (above).

## The gate (one test-only candidate patch, host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch)

- `lce` header: `zgwBg = void 0 === e.env?.[zgwIdentityKey]`. Every agent-role session with a memory component carries the key (t11 `zgwMemoryEnv`; untrusted roots get no memory component at all), so the gate fails closed for every agent session, managed or not.
- `m(t)`: `(zgwBg ? e.createRuntime ?? jee : zgwNoRuntime)(t, {...})`. For an agent session no reflection runtime is built: `zgwNoRuntime` has `store.evaluate -> null` (trigger and manual reflection reserve nothing; the sink reports "reflection reservation rejected"), `launch` and `reconcile` do nothing (no queued, parked or stranded run from before the change is launched), `settled` resolves. `jee`, the store and the runner are never created, so nothing is written under the agent's `reflection/` state.
- `g(e)`: `t = zgwBg ? s(e) : void 0`, so every dream origin finds no session for an agent.
- `factsEnabled` now reads the same flag (`return zgwBg && (stock)`), the same behavior as 40e4af2f.
- For a session without the key `zgwBg` is true and each changed expression is the stock expression: main, work and unmanaged sessions keep stock behavior (byte diff of the patched engine: F.md).
- Not changed: the kibitzer (recall sidecar, `roe`, in-process, held to a managed agent's own model by todo 14), the memory tool, MEMORY.md projection, deploy manifest, src/engine/compat.json.
