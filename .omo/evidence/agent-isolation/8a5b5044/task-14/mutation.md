# Task 14 mutation

Runner: test/mutation/agent-isolation-t14.test.ts (local only, not CI). Guards: test/unit/agent-isolation-t14.guards.ts (it reuses the todo 13 loader: E2 dispatch.js
with every candidate patch's dispatch section applied by src/engine/apply-patch.ts in the manifest's order). No guard starts a process (controls well under the 30 000 ms limit;
a whole run of 22 mutants takes about 4 s).
- gateway suite: MUTATION_REGIONS = intersectGrants (host/omo-bridge/agent-tool-adapters.ts), GUARDS, 6 sampled of 9.
- engine suite: ENGINE_MUTATION_REGIONS = '+' lines of host/omo-check/patches/omo-5.1.79-agent-isolation-t14.patch (restrictedExecutor body, the lineage registry's
  governed, liveAgentParent, agentParentView, inheritedPermissionAuthority, inheritAgentAuthority, agentAllowedModels, assertAgentChildModel, agentSkillRefusal,
  agentInheritedFilesystemPolicy, the agentExecOwner child branch), ENGINE_GUARDS, 16 sampled of 55.
Operators: the fixture's set plus RELATIONAL_FLIP. Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_CONTRACT_ENGINE_CACHE=<owned>
AGENT_TOOL_ENGINE_SOURCE=<owned revision-3 build> ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation-runs env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --
perl -e 'alarm shift; exec @ARGV' 1200 bun run test:mutation agent-isolation-t14` (ZGW_MUTATION_SEED for a replay, ZGW_MUTATION_SLICE=1/1 for every candidate).

| Run | Seed | Result | Log |
|---|---|---|---|
| 1 (fresh) | 1953901352 | stopped before any mutant: region anchor `+export function restrictedExecutor(session) {` is a context line of the patch (harness, fixed: anchor on its '+' body, 8 lines) | logs/mutation-1.log |
| 2 (fresh) | 1104106475 | 21/22 killed, 1 survivor (inheritAgentAuthority first guard `\|\|` -> `&&`) | logs/mutation-2.log |
| 3 (replay of 2) | 1104106475 | 22/22 killed, 0 survivors (survivor recorded EQUIVALENT, reason below) | logs/mutation-3-replay.log |
| 4 (fresh) | 302980446 | 21/22 killed, 1 survivor (agentParentView `parent === null` -> `!==`) | logs/mutation-4-fresh.log |
| 5 (all candidates) | 1338954447 | 62/64 killed, 2 survivors (agentSkillRefusal path check, both `\|\|` -> `&&`) | logs/mutation-5-all.log |
| 6 (all candidates) | 830982257 | 64/64 killed, 0 survivors | logs/mutation-6-all.log |
| 7 (replay of 4) | 302980446 | 22/22 killed, 0 survivors | logs/mutation-7-replay.log |
| 8 (fresh, final) | 1289844725 | 22/22 killed, 0 survivors, exit 0 | logs/mutation-8-fresh.log |

Survivors and what was done:
1. inheritAgentAuthority `typeof parentId !== "string" || parentId === session.getSessionId()` -> `&&`: EQUIVALENT. A non-string or unknown id finds no session in the
   id-keyed lineage map and returns false at the next check; the session's own id finds the session itself, which the ancestor walk (it starts at that parent) refuses
   before anything is set. Every input returns false with no state change. Recorded with this reason in the runner's EQUIVALENT table.
2. agentParentView `parent === null` -> `!==`: not equivalent (a live parent's session manager would be returned instead of its view). The parent-gone guard now asserts
   the live parent's view (`agentParentView(child) === lineageView`); runs 6-8 kill it.
3. and 4. agentSkillRefusal `entry === undefined || typeof skill.location !== "string" || realpathSync(...) !== entry.filePath`, either `||` -> `&&`: not equivalent. A
   byte-identical copy of the bound skill at another path, and a `file:` URL of the bound file, would pass. The skill guard now refuses both
   (`skill_not_applied: bound`); runs 6-8 kill them.

Sentinel share: 16 new test cases (9 contract cases, 7 unit guards); the 7 guards are the mutation sentinels (44 percent, at least ceil(16 x 0.2) = 4).
Mutation JSON files: mutation-runs/*-agent-isolation-t14-seed{1104106475,302980446,1338954447,830982257,1289844725}.json (run 1 wrote none).
