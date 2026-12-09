# Task 5, attempt 2 - H (happy paths)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t05, branch feat/agent-isolation-8a5b5044-w1-t05, HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (todos 1-4 and 6). Attempt-1 and attempt-2 changes are uncommitted.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only; baseline manifest revision 8 patched hashes verified before every clone). Candidate manifest test/fixtures/agent-isolation-candidate.manifest.json sha256 a4e1cbcace5b98124965769111a59e4f9aed47c8f3247eb512f6ec22ea8c5d81, patches t02, t03, t05. t05 patch host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch sha256 8b2b782ad26bf683f9d90918b5f9c736b7cc010e1fb7f92da8ae5b90953959bf.
- t05 target files (originalSha256 = E1 file, patchedSha256 = after t02+t03+t05):
  - node_modules/@code-yeongyu/senpi/dist/core/agent-session.js: 176250a93f22f27b73a068e996fac5de75b885ce7c114e14b23c04c9905985c2 -> f54d89521a1f74f665135aaf59c5331b442b4f1b8da44e7601b34b473a1d06bf
  - node_modules/@code-yeongyu/senpi/dist/core/skill-access.js: 21f1ab089e97c2128f14c3cba9cff07c8f6737a144923263789e04827b6d3e4b -> b9e208e806ba4975fcfb389160718e95231a9e99d16d3b93054d9c58cebe7403
  - node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skills.js: d2f652c9032a71efbfcb3986c5947225dde262510c24378d52ec0c6bd9a2e034 -> efc6541c1d4e1573a17bf479192d63c0da131d18e36eb0771a7c8e2f889c4509
  - node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/index.js: 26a8dc24d602b74bac72f089471c71f8145091ac18ced3b8a089b31da33f3e06 -> 7712cebef55b593cc575056b4f258f47b0fb017f5b97a4ecfa1d7492a5a6d630
- `git -C <wt> diff --stat` (tracked files; new files listed below):
```
 .../agent-isolation/8a5b5044/qa-index.json         | 243 +++++++++++++++++++
 host/omo-bridge/agent-control.ts                   | 270 ++++++++++++++++++++-
 src/hub.ts                                         |  20 +-
 test/fixtures/agent-control.ts                     |   4 +
 .../agent-isolation-candidate.manifest.json        |  20 +-
 test/unit/agent-web.test.ts                        |   4 +-
 6 files changed, 538 insertions(+), 23 deletions(-)
```
  New: host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch, test/unit/agent-isolation-t05.guards.ts, test/unit/agent-isolation-t05.test.ts, test/mutation/agent-isolation-t05.test.ts (all three test files began in attempt 1).
- sha256 of the final files: {"host/omo-bridge/agent-control.ts": "e7430353cbae8bfe8bfe68e3f2c6acb6a52e3063cb028bb071737d7ab01d35a9", "src/hub.ts": "534432bf6a6df5c6c5f9c7a39269b28c36241ce8b1776145afb86ea91f8d3b18", "test/fixtures/agent-control.ts": "62a5fac1765e840c3cc57e639aa705012ed6b3c0186a75fbbdefc36de0d3e098", "test/fixtures/agent-isolation-candidate.manifest.json": "a4e1cbcace5b98124965769111a59e4f9aed47c8f3247eb512f6ec22ea8c5d81", "test/unit/agent-web.test.ts": "0359c0b3cda13a7b0a9cf9dcad3f43681fa9738e93bb16911f7b4ec786f67758", "host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch": "8b2b782ad26bf683f9d90918b5f9c736b7cc010e1fb7f92da8ae5b90953959bf", "test/unit/agent-isolation-t05.guards.ts": "045dff29d46d23b1bfa5a53f5b01f227a03608e1c4b06e2953da59729c47c6c8", "test/unit/agent-isolation-t05.test.ts": "b2d80f3dd0c09c4385fb4e093bec801c84aee15626dd409df3799562e5b67e19", "test/mutation/agent-isolation-t05.test.ts": "fb2f722597d59aa60a5b3b39f054dd6b6f57b0e395309c7fc2faa0ef77ab0947"}
- Logs: attempt-2/logs/ (home as ~, temp roots as $TMPDIR). Every command ran in the foreground in its own heavy slot as `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy <kind> -- <command>`.

## What attempt 2 changed (fixes for verify-attempt-1.json)
1. Engine (defects 1-3): a new engine patch omo-5.1.51-agent-isolation-t05.patch, written against the revision-8 sources after t02+t03. It adds the applied skill manifest to the engine.
   - skill-access.js: `SKILL_BINDING_EVENT` ("zgw.skill_binding"), `skillBindingOf` (shape check that fails closed), `boundSkill` (same name and same canonical file), `skillTextDigest` and `SkillBindingError`.
   - agent-session.js: each runner's event bus keeps the binding per session id. `_expandSkillTokens` refuses a skill the manifest does not bind (`skill_not_applied`). It also refuses a body whose digest is not the bound digest at the read itself (`skill_changed`). The check sits right after `readSkillFileChecked`, so there is no gap between check and use.
   - mcp/index.js and mcp/skills.js: for a session with a binding, discovery uses only bound skills. A declaration is read uncached every turn and parsed from the bytes whose digest matched (mcp.json sidecar digest, or the SKILL.md digest for a frontmatter block). A sidecar that changed, appeared or vanished registers no server. A session without a binding keeps the engine's own discovery.
2. Gateway: agent-control emits the binding on the session's extension bus (`pi.events`). At the start of every session_start it emits an empty binding (fail closed until bound). After `bindSkills` it emits the bound skills: name, canonical body path, body digest, mcp.json digest. `skillBinding()` builds the payload.
3. Test-only candidate manifest: t05 patch added; agent-session.js patched hash updated; 3 new target files. src/engine/compat.json, the production gateway-port manifest and the installed engine are unchanged.
4. Defect 4: test/unit/agent-web.test.ts:1776-1777 now pins the new menu source (`allowedAgentCommands(commands, await this.appliedSkills(conv.id, sessionId))`) and its applied-state filter (`report.skills.filter((entry) => entry.state === "ready" || entry.state === "missing_resource")`). The other assertions in that test are unchanged.
5. Test fixture: FakeExtension has `events` (records bus events, optional forward to a real engine bus), because agent-control now uses the real `pi.events`.

## Commands
| Command | Exit | Result | Log |
| --- | --- | --- | --- |
| `bun test test/unit/agent-isolation-t05.test.ts` (final tree) | 0 | 25 pass / 0 fail (19 attempt-1 guards, 5 new guards, 1 manifest hash test) | logs/final-t05.log |
| plan QA `bun test test/unit/agent-control.test.ts test/contract/agent-control-native.contract.test.ts` | 0 | 44 pass / 0 fail | logs/qa-plan.log |
| `bun test test/unit/agent-web.test.ts` | 0 | 99 pass / 0 fail (attempt 1: 1 fail at :1776) | logs/agent-web.log |
| t03/t04 `bun test test/unit/agent-isolation-t03.test.ts test/unit/agent-isolation-t04.test.ts` | 0 | 43 pass / 0 fail | logs/t03-t04.log |
| todo-3 QA `bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts` | 0 | all pass (6 + 8 inproc, 3 wrappers) with the t05 candidate engine | logs/qa-todo3.log |
| todo-6 QA `bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` | 1 | 19/22 inproc pass; T06-H, T06-F resume admission and T06-F provider send fail with HTTP 409 from /internal/agent-tools/request. They are pre-existing: they fail identically on the attempt-1 tree (logs/a1tree-qa-todo6.log) and on HEAD 862a1388 production files with the HEAD manifest, without t05 (logs/head-qa-todo6.log). | logs/qa-todo6.log |
| related unit set `bun test test/unit/agent- test/unit/hub test/unit/manual-compact test/unit/rotation test/unit/thinking-scope test/unit/forced-rotation test/unit/compaction` (re-run because the shared FakeExtension and agent-control changed) | 1 | 1573 pass / 2 fail: Q07-T8 and Q07-T11, which the verifier showed fail on HEAD. The agent-web failure is gone. | logs/related-unit.log |
| `bunx tsc --noEmit` | 0 | clean | logs/tsc.log |

## Happy scenarios (guards in test/unit/agent-isolation-t05.guards.ts)
- QA-T05-H "the engine receives each application's manifest": after a restart the bus carries first `{sessionId, manifest: null, skills: []}`, then exactly a's binding: canonical path, sha256 of the body, sha256 of mcp.json. Installed but not allowed b is absent. The manifest digest equals the zgw.agent_skills report.
- QA-T05-A "skill MCP discovery..." (happy half): on the real candidate MCP extension, a bound sidecar (alpha) and a bound frontmatter block (delta) reach the MCP service exactly once (`attached = [["alpha","delta"]]`). `/skill:a` reveals `mcp_alpha_t`. An unmanaged session on the same bus keeps the engine's discovery and reveal behavior.
- QA-T05-F "an invocation whose skill file changes..." (happy half): in a real candidate-engine agent session running the real agentControl, `/skill:a` on the unchanged file expands (`skill_invocation` names a). The turn then stops at ModelNotReadyError, because no provider is configured and nothing is sent.
- The menu, body and MCP discovery now share one snapshot. The menu reads zgw.agent_skills (attempt 1), the prompt injects the bound bodies (attempt 1), and the engine's expansion and MCP discovery accept only bytes with the bound digests (attempt 2).
