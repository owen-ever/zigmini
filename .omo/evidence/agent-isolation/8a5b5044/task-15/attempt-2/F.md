# Task 15 attempt 2 F (failure): V1 root cause and fix

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted; attempt 1 + attempt 2).
Engine: own revision-3 build `5.1.79-zgw.3` in `$TMPDIR/t15b-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (stock tree APFS-cloned from the shared
E2 folder, built by `bun test/fixtures/contract-engine.ts`, 91/91), candidate manifest sha256 5f97cdb06b262c1fea479a6ee4c34a906bbf0a5a34fa647bed2025a0a878c6f2 (t02..t14 + t15), t15 patch sha256 f6db85ce5a92360736d96e73a8d7acdc1b109ee695621e2f47276051bf9450dd. Shipped manifest
(revision 3) and src/engine/compat.json unchanged. Every run used this own cache (ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t15b-root/zgw-contract-engine; bug 449: no run
used the shared cache, none hit the missing Claude SDK module).
Prefix: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME
bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, `df -k ~` and fseventsd RSS before each.
Fail-first ("before") = the attempt-1 candidate: manifest sha256 a21a315c... and t15 patch sha256 33486bf7... put in place for the run, both restored byte for byte
(checked equal) right after.

`git diff --stat` (tracked files):
```
.../agent-isolation/8a5b5044/qa-index.json         | 207 +++++++++++++++++++++
 .../agent-process-children.contract.test.ts        |   7 +-
 test/fixtures/agent-child-engine.ts                |  43 ++++-
 .../agent-isolation-candidate.manifest.json        |   5 +-
 test/fixtures/agent-terminal-engine.ts             |   4 +-
 test/unit/agent-isolation-t12.guards.ts            |   9 +-
 test/unit/agent-isolation-t13.guards.ts            |   2 +-
 7 files changed, 258 insertions(+), 19 deletions(-)
```

Root cause (confirmed by code path and by run): the DAG skill materializer of omo-task.js (`zre` -> `Fre` -> `Lre`, E2 + candidate offsets 1142335 / 1141993) loads each
`load_skills` entry with the engine's loader and prepends the SKILL.md bodies to the node's effectivePrompt with no check. Only the task tool's `P6` (952000)
applied todo 14's `agentLineage.skillRefusal`. Every DAG path uses the one materializer the session wiring builds (1167002): run start, amend, retry with a new
prompt (`pne` -> amend). Run (before): the node's model request carried the unapplied skill's body in process and in-process mode.

Fix (t15 patch, now 6 replace hunks on the t14 result; one check, no copied logic):
1. one shared helper `zgwSkillCheck(sessionId, skills)` in the refusal-text hunk: when the lineage registry says the session is governed, it throws the
   registry's own `skillRefusal` reason (todo 14's dispatch.js `agentSkillRefusal`);
2. `P6` uses it (`zgwSkillRefusal=zgwSkillCheck(n,a.skills)`) instead of its inline copy;
3. `Fre` also returns the skill objects it resolved;
4. `zre` calls the helper for each node right after `Fre`, before the skills file and the run checkpoint are written, so a refused node never starts;
5. the session wiring passes `sessionId:()=>e.engine.runtime.sessionId()` to `zre` (the run's parent is the session that owns this wiring).
Candidate manifest re-derived with src/engine/apply-patch.ts on a fresh clone: omo-task.js 0915aea2 -> 88246bc1, 64/64.

Residual (inferred, code path): a run whose checkpoint was written before this change keeps its stored effectivePrompt; a retry of such a legacy node is not
re-materialized. New runs, amends and retries with a new prompt all pass the check.

Out-of-scope defect found (not fixed, not in this change): test/contract/agent-tool-provider-process.contract.test.ts (todo 9) failed once in contracts B with one
extra Claude SDK query for the `plainAfter` turn (logs/contracts-B.log) and passed on a rerun of the same command (logs/provider-process-rerun.log): a
timing-dependent test (inferred).
