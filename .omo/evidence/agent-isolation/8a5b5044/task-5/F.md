# Task 5 - F (failure and readiness states)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t05 (branch feat/agent-isolation-8a5b5044-w1-t05), HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (todos 1,2,3,4,6), changes uncommitted.
- Engine: no native patch for todo 5 (no host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch), so no candidate manifest or hash applies. The installed E1 5.1.51-zgw.8 was read only, to trace the skill shapes (core/skills.js loadSkillFromFile, agent-session.js getCommands and _expandSkillTokens, extensions/builtin/mcp/skills.js) and, for the t04 regression, as AGENT_TOOL_ENGINE_SOURCE.
- `git diff --stat`:
```
 host/omo-bridge/agent-control.ts | 253 +++++++++++++++++++++++++++++++++++++--
 src/hub.ts                       |  20 +++-
 2 files changed, 254 insertions(+), 19 deletions(-)
```
  New files: test/unit/agent-isolation-t05.guards.ts, test/unit/agent-isolation-t05.test.ts, test/mutation/agent-isolation-t05.test.ts.
- sha256 of the final files: {"host/omo-bridge/agent-control.ts": "84ec20d685d6d0d74072b80402f4a5dfff4b8786c2559d7efc16e92e4d454da6", "src/hub.ts": "534432bf6a6df5c6c5f9c7a39269b28c36241ce8b1776145afb86ea91f8d3b18", "test/unit/agent-isolation-t05.guards.ts": "8603f74e3de9bfa2b70ddbb5962cc60ec0390664d9d2f5d38ca595111c3e8b33", "test/unit/agent-isolation-t05.test.ts": "dbdd55109ef0ca062d3ee409d2c0a726ac6cb01bc537adc128e85968f1e58438", "test/mutation/agent-isolation-t05.test.ts": "4e62ec241189615f5dca05129a0b15e071e4d966b09e1483ac9140b6c3350966"}
- Logs: .omo/evidence/agent-isolation/8a5b5044/task-5/logs/ (temp prefixes shown as $TMPDIR, home as ~).

## Scenarios
- QA-T05-F "a same-name file change keeps the applied body, reports changed and refuses the engine's re-read invocation": after SKILL.md changes on disk the prompt still injects the bound V1 bytes. `zgw.agent_skills` reports `changed`, and `/skill:a`, `$a` and `please use $skill:a` are handled with warning `skill_changed:a`: the engine's `_expandSkillTokens` re-reads the file on disk (agent-session.js, zgw.8), so the invocation runs only while disk equals the snapshot. A restart applies V2 and is `ready`.
- QA-T05-F "a missing declared file and a rebound skill name report their exact state": `missing_resource` with missing `["references/gone.md"]`, still invocable. When the name c is registered to another package, it is `rebound` and `/skill:c` is handled. When c's registration disappears, it is `unavailable`. The prompt keeps the applied c snapshot (C_BODY) and never the new file (OTHER_BODY).
- QA-T05-F "not installed, or from the knowledge project": `unavailable` and `untrusted`, neither injected nor invocable, warning `skill_untrusted:p`.
- QA-T05-F "each untrusted origin and each unreadable registration is reported, and the others still bind". Expected states: project registration outside agents/ = untrusted; user registration inside agents/ = untrusted; body outside its package root = untrusted; deleted body = unavailable; mode 000 body = unavailable; the good skill = ready and injected alone. The session starts, and the snapshot root holds only the good skill's folder (no partial copy).
- QA-T05-F "pending": with a command list that names no locations (the FakeExtension default) and before a turn, the state is `pending` and `/skill:research` is handled. The first turn's registration then binds it, and the invocation continues.
- QA-T05-F "over_cap": 257 declared files (> SKILL_LIMITS.files 256), so the skill is `over_cap`, not injected, and nothing of its partial copy is left.
- QA-T05-F "a failed reload or shutdown drops the bound snapshot and its temp folder": after a 404 reload the snapshot file and its zgw-agent-skills-* root are gone. The RPC reports `{ready:false, skills:[]}` and the policy refuses the old path.
- QA-T05-F menu "lists ready and missing_resource skills and hides a changed one": skill:a and skill:m are shown, the changed c is hidden. Malformed reports (`{skills:[null, ...]}`, `{skills:"a"}`, `null`) and a failed request show no skill rows (unknown never falls back to the saved allowlist).
- mixed/unknown applied state: the Hub menu reads the live session manifest; unknown means none. The `agent.applied` record is unchanged: binding the skill digest into it and the API state are todo 25's (see DoneClaim risks).

## Regression runs (final tree)
| Command | Exit | Result | Log |
| --- | --- | --- | --- |
| `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8 bun run heavy test -- bun test test/unit/agent- test/unit/hub test/unit/manual-compact test/unit/rotation test/unit/thinking-scope test/unit/forced-rotation test/unit/compaction` | 1 | 1566 pass / 3 fail | logs/final-related-unit.log |
| `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test <8 contract files: agent-session, agent-api, session-controls, cold-session-controls, agent-session-resume, agent-maintenance, maintenance-guard, agent-collaboration-fixture>` | 1 | 30 pass / 10 fail | logs/final-related-contract.log |
| same 8 contract files on HEAD production files (scratch copy) | 1 | 27 pass / 13 fail; the 10 worktree failures are a subset of these 13 | logs/head-related-contract.log |
| `bun test test/unit/agent-collaboration-tool-permission.test.ts test/unit/agent-web.test.ts` on HEAD (scratch copy) | 1 | 109 pass / 2 fail (Q07-T8, Q07-T11) | logs/head-q07-agentweb.log |
| t04 guards with AGENT_TOOL_ENGINE_SOURCE on the worktree | 0 | 28 pass / 0 fail | logs/t04-with-engine.log |

The 3 unit failures:
1. and 2. Q07-T8 and Q07-T11 (agent-collaboration-tool-permission: 409 instead of 400). They fail the same way on HEAD, so they predate this change.
3. test/unit/agent-web.test.ts:1774 "the gateway's command list for an agent conversation drops skills outside the allowlist and keeps the rest". It pins the replaced source lines `const visible = conv.agentId ? allowedAgentCommands(commands, this.agentSkills(conv.agentId)) : commands;` and `mergeAgentDefinition(files.read(agentId), files.readDefaults()).fields.skills` by `toContain`. Those lines are exactly the saved-definition menu that H-G02 requires to change. The file is outside this todo's write scope, so it is left failing and reported (DoneClaim risks). Its behavioral assertions on `allowedAgentCommands` still hold; only the two source-text pins fail.
