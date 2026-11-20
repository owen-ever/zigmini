# Task 5 - A (adversarial)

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
- QA-T05-A "a skill body cannot open a host path, another skill, private memory or an undeclared package file". The skill a declares `../../secret.txt`, `../b/SKILL.md`, `../b/references/b.md`, an absolute private-memory path, `~/.omo/memory/notes.md`, an in-package symlink to the memory file, `.`, `../../nowhere.md` and one real file. The binding refuses all of them except the real file (resources = 1, missing = []). Reads of the host secret, b's body, b's reference, the memory file, the link, an undeclared in-package file, a's own SKILL.md and `~/.omo/memory/notes.md` are all not allowed. The policy refuses the snapshot folder itself. None of the private, host or other-skill texts reach the prompt. The engine's own `<available_skills>` listing is removed.
- QA-T05-A "sibling skills in one folder and a nested package stay separate packages": a flat skill x that links y.md has y.md (another skill's body in the same folder) refused, while notes.md is bound. A package that links into a nested registered package has that file refused. Reads follow the same result.
- QA-T05-A "selecting a skill grants no tool, no MCP server and no wider search scope": a skill with frontmatter `allowed-tools: bash eval`, a frontmatter `mcp:` block and an mcp.json sidecar leaves `active` tools identical. bash, eval, mcp, fixture_tool and mcp_fixture_tool are blocked. mcp.json is bound into the digest but is not readable (it may hold server env). grep, find and ls cannot reach the snapshot. A changed sidecar turns the state to `changed`.
- QA-T05-A "a managed agent without the read grant gets no knowledge listing or MEMORY" (PV-13, D20): with write only, the prompt has neither `<agent-files>` nor MEMORY. The role prompt and the write rules (RESEARCH_RULES) stay. With read only, the listing and MEMORY are shown and the write rules are not. With read and write, all are shown.
- Prompt injection (untrusted skill text): link targets in skill text are data. The only effect of a declaration is a read-only copy of a file inside the same package, never a path outside it, a grant, a tool or an MCP server.
- Collaboration G08: the manifest is built only from this session's own `/internal/agent/<id>` definition and its own engine registry (agent-control.ts session_start/bindFrom). There is no input through which a sender's skills reach a recipient, confirmed by code path. Peer sessions keep their CollaborationSnapshots read path, which still cannot read skill files (see risks).

## Adversarial classes
- malformed input: malformed `zgw.agent_skills` reports at the Hub (null entry, string, null) list no skills; malformed registrations (deleted, unreadable, directory or outside root) are reported states. Probed.
- prompt injection: skill text that links host, memory, other-skill and anchor targets. Probed.
- cancel/resume and repeated interruptions: restart, shutdown and failed reload drop the snapshot and the next application rebinds. Probed.
- stale state: a later engine registry change never rebinds silently (rebound, unavailable, changed). Probed.
- dirty worktree: only the listed files changed; .omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl is untouched (git status). Checked.
- hung or long commands: a declared FIFO is refused before any read (stat isFile), so a binding never opens a pipe. Inferred from the code path; no FIFO test.
- flaky tests: no sleeps or polling; the Hub fixture waits on the client ready signal through `within`. Not applicable beyond that.
- misleading success output: failing-first runs, the HEAD comparison and the pinned agent-web failure are recorded, not hidden.
