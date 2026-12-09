# gfix2 H: causes and changes (gateway work 8a5b5044, wave 5)

Executor: senpi-task child, Claude Opus 5.5. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, base 7e677267, uncommitted. Tests only; no product file, manifest, compat.json, CHANGELOG or patch note changed.

## 1. t11 mutation control at its limit (finding M-CTRL)

### Reproduced

The pristine (7e677267) engine control stopped a run: `mutation_control_slow: 24735 ms is over a tenth of the 240000 ms mutant limit` (logs/c-t11-before-5.log copy in logs/, seed 2005). Other pristine controls in this session: 21814, 22631, 22443, 22318, 23146, 23678, 21744 ms.

### Measured, not guessed (scratch probes under ~/Developer/zigmini-gateway-wt/.gfix2-root/probes, logs time-*.log, trace-1.log)

Per-guard wall time on pristine bytes, two unloaded runs (time-guards.ts loads the guards exactly like test/fixtures/mutation-child.ts):

| Step | ms |
| --- | --- |
| build + first start (inside the first guard) | 6644 / 6296 |
| H own write | 3032 / 2542 |
| H main store | 1332 / 1587 |
| F rootless | 364 / 359 |
| A cross-agent | 2933 / 2555 |
| A history | 207 / 205 |
| H turn | 3078 / 2250 |
| F restart | 5728 / 5799 |
| F facts | 1949 / 1996 |
| F background | 952 / 999 |

Breakdown of the two dominant costs (time-build-1.log, time-calls-1.log, trace-1.log):

- Engine clone: `cp -cR` of the 35,146-entry E2 engine takes 3929-4355 ms (all system time: one clonefile per file). Hash checks take 6-19 ms, patch apply about 50 ms, engine start 2.0-2.3 s, first open about 0.8 s.
- Memory repository seeding: the first write of each new memory repository takes 1.0-2.2 s. A git trace2 capture of the first two guards shows 180 git processes for two first writes (about 90 per repository: config, show, cat-file, diff, status, add, commit, ...). Each git process itself runs about 1 ms; the time is in the sequential spawns. The engine spawns a literal `git` through PATH, which here is /usr/bin/git, the xcrun trampoline: 8.7-9.7 ms per call against 3.2-3.7 ms for the developer git it runs (50-call loops). The suite seeds 7 repositories: guard-own, the operator store, guard-a, guard-b (its refused writes still seed it), guard-prompt, guard-restart and the legacy unmanaged identity.

Prompts (17-30 ms each), slash commands and the facts loop are cheap. A second engine start (the restart guard) takes about 0.9 s.

### Changes (test infrastructure only; every guard assertion is unchanged)

1. test/unit/agent-isolation-t11.guards.ts `cloneTree`: the engine clone is one clonefile(2) call on the directory (bun:ffi into libSystem), 280-300 ms instead of 3.9-4.2 s for the identical tree (35,146 entries; same copy-on-write semantics as `cp -c`). `cp -cR` stays the fallback off macOS or when the call fails (for example another volume).
2. test/fixtures/agent-memory-identity.ts `enginePath`: when the PATH's git is the macOS /usr/bin/git trampoline, the engine's PATH starts with a world-local `git` script that execs the developer git (`xcrun --find git`). Same binary, so git's exec path and templates stay its own (checked: `--exec-path` is the developer libexec, templates load, init and commit work). 5.8 ms against 8.7 ms per call. Rejected alternatives: a symlink breaks Apple git's RUNTIME_PREFIX (exec path and templates resolve next to the link, "templates not found"); prepending the developer bin directory would shadow other tools; DEVELOPER_DIR does not make the trampoline cheaper (9.9-10.2 ms).
3. test/unit/agent-isolation-t11.guards.ts `SEEDED`: three guards that need an agent with a repository but not a first write reuse the agent the first guard seeds (`guard-own`): the cross-agent guard's attacker `b`, the turn guard and the restart guard. That removes three repository seedings (about 3 s). The cross-agent guard keeps two distinct agents (`guard-a` writes first); the restart guard still creates the legacy unmanaged identity. Run alone, each guard still works: the engine seeds the repository on first use.

Rejected: raising any limit or timeout (forbidden), splitting the suite (a mutant would only meet the guards of one half), fewer facts turns (prompts are cheap; the 30-turn bound is part of that guard's meaning).

### Power kept (same kills, per guard)

- Kill matrix (probes/matrix.ts: each mutant tree built like runMutant, then EVERY guard run, not only up to the first failure): pristine and final have the same 16 candidate ids, and for every mutant the set of failing guards is identical (0 lost, 0 gained; logs/matrix-before.jsonl, logs/matrix-after.jsonl). Sole killers stay sole killers: line 5 mutants 5 and 6 only by the restart guard, 7 only by the rootless guard, 11 and 12 (line 20) only by the turn guard, 13 (line 29) only by the facts guard, 15 (line 38) only by the background guard.
- Exhaustive runner runs before and after: see mutation.md.

## 2. B-t26-2: t01 survivor at host/omo-bridge/agent-tool-adapters.ts:441

### Rule

`case "relocation_target"` (lines 438-441): `list_relocation_targets` needs no scope (`resources: []`); `relocate_session` needs a destination: a missing, empty or non-string `target` is `invalid_target`, a named target resolves to the resource `relocation:<target>`, which a grant must name (todo 16, operator plan: "a move needs a grant naming that destination (unnamed covers nothing)"). The line is live and correct (t16 guard "T16 adapters: relocation lists without a scope and moves only to a destination the grant names" asserts the same outcomes).

### Cause (confirmed by code flow and the exhaustive run)

Todo 16 made the relocation tools adapter-ready with this destination check and guarded it in test/unit/agent-isolation-t16.guards.ts. The t01 spec still mutates the region (test/unit/agent-isolation-t01.guards.ts MUTATION_REGIONS, `case "relocation_target"`, 4 lines) but runs only the t01 GUARDS, and no t01 guard asserts the destination rule (its old relocation check moved out with todo 16; NOT_READY no longer lists the relocation tools). The exhaustive pristine t01 run (seed 3333, 10 slices, 163 candidates) has 4 survivors, all in this region: line 440 statement-deletion and equality-flip, line 441 equality-flip and statement-deletion. The verifier saw one of them (441 equality-flip) by sampling.

### Change

New t01 guard "T01 relocation: relocate_session moves only to the destination its grant names, a missing or non-text destination is invalid, and listing needs none (todo 16)". It builds both tools from their real E2 registrations through registrationOf and asserts exact outcomes: a named destination allows with exactly `["relocation:t01-dest"]`; another destination and a grant naming none are `scope_not_granted`; a missing, numeric or empty target is `invalid_target`; listing allows with `[]`; through `run`, the allowed move runs once and the refused one zero times.

### Fail-first

Final bytes: test/unit/agent-tool-catalog.test.ts 40 pass / 0 fail (logs/ff-t01-final.log). The same file with line 441 flipped to `!==` by hand: 39 pass / 1 fail, and the only failure is the new guard (logs/ff-t01-handmut441.log).
