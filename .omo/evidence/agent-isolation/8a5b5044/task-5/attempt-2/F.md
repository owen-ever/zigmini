# Task 5, attempt 2 - F (failure paths)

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

## Fail first (attempt-1 tree, APFS scratch copy)
- Scratch: `cp -cR` of the worktree into $TMPDIR/zgw-t05a2-*/a1tree. It holds agent-control.ts restored to attempt 1 (sha256 84ec20d6..., equal to the verifier's attempt-1 hash), the HEAD candidate manifest (no t05) and no t05 patch, plus the attempt-2 test files.
- `bun test test/unit/agent-isolation-t05.test.ts` there: exit 1, 20 pass / 5 fail (logs/fail-first-final.log; earlier iterations logs/fail-first.log). The 5 new guards fail for behavioral reasons:
  - manifest guard: no binding emitted (`actual: undefined`).
  - MCP guard: the MCP service registered `beta` (the non-allowed skill's server).
  - malformed-manifest guard: the engine has no `skillBindingOf` (no applied-manifest intake).
  - changed-file guard: the engine expanded the changed a (`invoked: ["a","a"]`).
  - injected-skill guard: the engine expanded the injected b (`invoked: ["b"]`).
- The 19 attempt-1 guards and the manifest hash test pass on both trees. Worktree (final): 25 pass / 0 fail (logs/final-t05.log, logs/green-isolated.log).
- The fail-first-final log ran the guard file before two later edits, both runtime-neutral for the 5 guards: a type-annotation removal for tsc, and the session teardown below.

## Failure scenarios
- QA-T05-F changed file after the check: agentControl's input check passes. A later input handler rewrites SKILL.md, so the change lands between the gateway check and the engine read. The engine throws `SkillBindingError: skill_changed: a` and expands nothing (`invoked` stays `["a"]` from the earlier good call). Rejected alternative: serving the snapshot body. Refusal keeps engine and gateway on one rule: a skill whose disk bytes differ from the bound ones is "changed" and not usable.
- QA-T05-A changed declarations: after a's mcp.json and d's frontmatter change, a later turn registers nothing (`attached` unchanged). The warning is "changed since it was applied". A server registered earlier from the verified bound bytes stays registered (the engine has no unload signal); that server is the applied snapshot.
- Re-application: when the next application allows no skill, a managed turn registers nothing, and `/skill:d` reveals nothing for that session (no stale reveal map).
- QA-T05-F malformed manifest (real skill-access.js): null, undefined, strings, numbers, `{}`, an empty or non-string sessionId give no binding (the session keeps what it had). A session with a malformed skill list (non-array, null entry, a bad name, filePath, digest or sidecar, a non-object entry) gets a binding with 0 skills (fail closed, never the engine default). Nothing throws.
- Failed reload: the bus last carries an empty binding (manifest guard), so the engine expands no skill and registers no skill server until the next successful application.
