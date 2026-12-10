# Task 5 - H (happy paths)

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

## Commands (each in its own heavy slot, foreground)
| Command | Exit | Result | Log |
| --- | --- | --- | --- |
| `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-control.test.ts test/contract/agent-control-native.contract.test.ts` (plan QA command, unchanged code) | 0 | 44 pass / 0 fail | logs/baseline-qa.log |
| same, final tree | 0 | 44 pass / 0 fail | logs/final-qa.log |
| `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-isolation-t05.test.ts` on the unchanged production code | 1 | 1 pass / 14 fail (15 guards at that point) | logs/failing-first.log |
| same, final guard file (19) against HEAD production files in a scratch copy (git archive HEAD) | 1 | 1 pass / 18 fail; the only pass is the legacy regression guard | logs/head-final-t05-guards.log |
| same, final tree | 0 | 19 pass / 0 fail | logs/final-t05.log |
| `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bunx tsc --noEmit` | 0 | clean | logs/final-tsc.log |

## Scenarios (guards in test/unit/agent-isolation-t05.guards.ts)
- QA-T05-H "a restarted session of the same extension injects only the newly applied definition's skills": A applied, B saved, so the prompt before the restart has A_SKILL_BODY only and after the restart B_SKILL_BODY only. Before the fix it failed with `after the rotation a is gone`: the old `skillSnapshots` Map (agent-control.ts HEAD:558) was never cleared and injected every entry (PV-31, C04, confirmed by run).
- QA-T05-H "the command menu follows the open session's applied skills": a real Hub and OmoClient over a wire-level RPC double whose `extension_request` is answered by the same agentControl instance. The extension applied a and the Hub's agent file names b, so `hub.commands()` lists skill:a, then skill:b after the session applied b. Before the fix it listed `['skill:b']` (Hub.commands filtered by the saved definition, H-G02, confirmed by run).
- QA-T05-H "each allowed skill is bound to its origin, body digest, package root and declared transitive files": the binding digest equals sha256 of SKILL.md. Resources = exactly 4 declared files: a link, a code span, a transitive link from references/guide.md, and a root-relative code span inside guide.md. URL, mailto, #anchor and code spans outside the package's folders are not files; the undeclared file is not listed. The prompt names `sha256:<digest>`.
- QA-T05-H "a declared file reads the bound snapshot repeatedly without a card": in a managed session that holds read, three reads of the declared file are rewritten to the read-only snapshot copy and allowed by the registered filesystem policy. The bytes stay V1 after the original changes on disk. selects = [], no /internal/agent-tools request (no card), writes to the snapshot are refused, and the knowledge MEMORY.md read is still allowed by its own rule.
- QA-T05-H "the applied fingerprint covers the composed role prompt and the skill manifest" (PV-12): the same inputs give the same fingerprint. A role body change and a skill-bytes change (same definition SHA) each give another fingerprint and manifest digest. Each turn records `prompt` = sha256 of the composed role prompt and skill blocks. The old code hashed the DOM global `prompt` (serialized as nothing).
- QA-T05-H "an unmanaged legacy session keeps its knowledge listing and MEMORY": passes on HEAD and on the final tree (regression guard).
- Counters: agent_tool request cards 0, owner selects 0, temp snapshot roots per bound application 1 (removed on restart, shutdown and failed reload).
