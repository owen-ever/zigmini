# Todo 20 mutation (local only, not CI)

Suite: test/mutation/agent-tool-aside.test.ts (guards: test/unit/agent-tool-aside.guards.ts, operators RELATIONAL_FLIP + NUMBER_SHIFT + the
default statement/equality/logical/negation/boolean/literal/return operators of test/fixtures/mutation.ts). Regions added by todo 20:
credentialPath, loopbackHost, bareOrigin (src/agent/aside-targets.ts); clickRefusal, AsideSession.run, stillConfirmed, openOwned, read,
screenshot, navigate (host/omo-bridge/agent-aside.ts). All runs sampled every candidate (ZGW_MUTATION_COUNT=1000), fresh random seeds,
through `bun run heavy mutation` in a clean env.

| Run | Seed | Candidates | Killed | Survivors | Tree |
| --- | --- | --- | --- | --- | --- |
| mut-aside-1 | 419573811 | 270 | 235 | 35 | first post-fix tree |
| mut-aside-2 | 744429317 | 265 | 264 | 1 | after the guard and code-shape changes below |
| mut-aside-3 | 146538241 | 265 | 265 | 0 | FINAL bytes |
| t08 gateway (region moved to credentialPath) | 219758734 | 104 (suite sample 10) | 10 | 0 | FINAL bytes |
| t08 engine | 120103081 | 126 (suite sample 10) | 10 | 0 | FINAL bytes |

Records: mutation-runs/*.json (each with every mutant, its killer and the survivors).

## Survivors of run 1 and what was done (no assertion weakened, no allowlist or rule changed)
- New guards (T20-M in agent-tool-aside.guards.ts) for real untested behavior: navigate result and every post-check branch
  (redirect elsewhere, protected landing, vanished tab, replaced tab), navigate to a protected URL, mapped-IPv6 forms of 0.0.0.0 and 127/8,
  the three-round decode bound, a short page read whole (complete, range), screenshot exact PNG result and the 4,000,000-character limit,
  unparseable CLI output, a read without element destinations, a fill of an unknown ref, open without the tool permission, the Stop
  queue drop and its receipt, and two old survivors:
  - bug 394 (listTabs `origin === null || isProtectedUrl` -> `&&`): a known tab that moved to a credential page of its origin is no longer listed;
  - bug 340 (sessionFor `this.sessionEnded(current)` deletion): after an account switch the old session's owned tabs are lost at once even
    while that process has not exited (fake process that ignores the polite end).
- Code shapes that let a mutant equal the original, changed so the behavior is stated once:
  - AsideSession.run: no default `stopped` (every caller passes it); a script dropped from the queue by a Stop now answers `stopped`
    (was aside_failed; the t18 guard asserts only ok:false and still passes);
  - stillConfirmed returns its own value (no separate `return false`); clickRefusal compared with `!== null`;
  - loopbackHost mapped IPv6: no -1 sentinel and no {1,4} length quantifiers (the URL parser already normalizes groups).
- Run 2 survivor (listTabs `tab.targetId === ""` clause): it was reachable only through an open_owned output with an empty target id,
  which openOwned accepted. Fixed at the cause: openOwned refuses an empty id (target_identity_unclear, guard added); the listTabs clause
  then repeated designate()'s own refusal of an empty id and was removed.

## EQUIVALENT
No new entry. The two existing entries (verify() snapshot delete; execWith `if (!line)` return) still match candidates of the final tree
(checked with enumerateMutants: both ids present among 267).

## Sentinel share
New tests: 21 (18 unit guards T20-F/A/M, 3 real-engine contract cases H/F/A). Mutation sentinels: the 18 guards run by the mutation
suite = 86% (>= 20%); they reach the new wiring (the dispatch-time Stop check in AsideSession.run, clickRefusal, the in-page gate via the
simulated browser, stillConfirmed).

## After the scan fix (final bytes)
| mut-aside-4 | 1801750018 | 265 | 265 | 0 | final bytes (guard literals changed, same cases) |
