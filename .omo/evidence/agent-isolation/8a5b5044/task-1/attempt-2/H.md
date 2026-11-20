# Task 1 attempt 2: H (QA-T01-H)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD 8f0255543a7f4eacc8f621e2ed6c4bfc209486e3 (uncommitted diff).

`git diff --stat` (tracked files):
```
host/omo-bridge/agent-tool-adapters.ts  |  24 ++--
 src/agent/tool-catalog.ts               | 203 +++++++++++++++++++++++++++++---
 src/agent/tool-permission-types.ts      |  14 ++-
 test/unit/agent-tool-adapters.guards.ts |  27 ++---
 test/unit/agent-tool-adapters.test.ts   |  26 +++-
 test/unit/agent-tool-catalog.test.ts    | 164 +++++++++++++++++++++++++-
 6 files changed, 404 insertions(+), 54 deletions(-)
```
Untracked files of this todo: test/contract/agent-tool-registry.contract.test.ts, test/mutation/agent-isolation-t01.test.ts, test/unit/agent-isolation-t01.guards.ts, test/unit/agent-isolation-t01.registry.json.

Engine E1: ~/.zigmini/omo/5.1.51-zgw.8 (read only, APFS-cloned with `cp -cR` into a temp folder per run). Manifest host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json revision 8, sha256 c636fa0e7e1992214048c6fa7e9a270225deeb793afa6bb2a405a644e1f6f527; the contract test runs `verifyHashes(clone, manifest, "patchedSha256")` before it starts the engine.

## What attempt 2 fixed (verifier needs-fix, verify-attempt-1.json)
1. **MCP path (confirmed product defect).** registrationOf matched `builtin:mcp`. The engine registers every MCP extension tool from `<builtin:mcp>` (core/extensions/builtin/mcp/index.js:12, core/resource-loader.js:1133). The code now matches `MCP_EXTENSION_PATH = "<builtin:mcp>"` exactly. The bracket-less form never binds.
2. **MCP dispatch identity carrier (confirmed by code and live run).** E1's getAllTools has no `mcp` field. The engine carries the MCP identity as `getDispatchIdentity(parameters, args)` (permission-system/dispatch-metadata.js). `_agentToolSource` hands the same value to the authority call as `identity: { owner, operation }` (core/agent-session.js ~1318-1327). For an MCP server tool, `operation` is `JSON.stringify([server, tool])` (mcp/invocation.js:9-12). `EngineToolInfo.mcp` is replaced by `EngineToolInfo.identity`. registrationOf binds `mcp/<server>/<tool>` only from a well-formed operation on the real MCP path (new `mcpOperation`). Anything else stays opaque under the harness.
3. **ast-grep owner (new confirmed defect, found by the live registry).** The bundled ast-grep server is `_ast_grep`: omo-ai's omo.js calls `registerMcpServer("_ast_grep", ...)`, and E1's dispatch operations are `["_ast_grep","scan|search|rewrite"]`. The exposed names `mcp__ast_grep_*` are `mcp_` + `_ast_grep` + `_tool`. The catalog rows said owner `ast_grep`, so real registrations could not reach them. The rows are now `mcp/_ast_grep/*`. The audit's owner column (tool-inventory.md T084-T086 `mcp/ast_grep`) was copied from the gateway catalog, not from the engine. The AUDITED_93 owner for these three rows is now `mcp/_ast_grep`.
4. **Fixtures.** Hand-made sourceInfo fixtures are replaced by test/unit/agent-isolation-t01.registry.json, a real E1 getAllTools dump with the engine root written as `<engine>`. The guard helpers build ToolInfo objects with exactly the 13 real getAllTools keys (asserted). Real shapes: base tools `builtin:<name>` builtin/temporary; builtin extensions `<builtin:<id>>` builtin/system; codemode `eval` builtin with root .../senpi-codemode; omo-ai plugin cli/system with root .../omo-ai/plugin (origin `plugin/extensions/omo.js`); a -e file cli/temporary with no root.

## Real-registry assertion (engine-backed)
Command:
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-registry.contract.test.ts`
-> exit 0, 1 pass / 0 fail (logs/contract.log).

How it runs: E1 clone, isolated HOME and agent dir, no auth. omo-ai printed only its "model profile has no available model" notice, and no model was called. The engine runs as `bun <clone>/node_modules/omo-ai/bin/omo.js --mode rpc -e dump.mjs`. The dump extension records `pi.getAllTools()` on session_start and on every `senpi.rpc.mcp_inventory.changed`. It reads each tool's dispatch operation through a native require of the engine's own dispatch-metadata.js, because extension files load in a separate module namespace (bun-extension-importer.js) and an extension import of that file gets a different registry. A live MCP setup ran:
- `_ast_grep`: the bundled local stdio server, started by omo-ai.
- `context7`, `grep_app`: local stdio fixture servers under the bundled names, set in the isolated agent dir's mcp.json. They replace the bundled http servers, so the run made no network call. The test asserts their descriptions are `fixture <tool>`.

Observed: `AGENT_TOOL_REGISTRY {"engine":"~/.zigmini/omo/5.1.51-zgw.8","manifestRevision":8,"dumps":10,"sessionStartTools":77,"registered":82,"mcp":6,"opaque":0,"routes":{"adapter":82}}`. Each of the 82 real registrations went through registrationOf + describeTool and was checked to be non-opaque with exactly one toolContract row. The 6 MCP tools route to `mcp/_ast_grep/{rewrite,scan,search}`, `mcp/context7/{query-docs,resolve-library-id}` and `mcp/grep_app/searchGitHub`. Each MCP registration without its identity is opaque under the harness. The live dump equals registry.json name-for-name (label, exposure, sourceInfo, identity). The probe tool's -e shape equals `cliExtension`. That shape at the gateway bridge folder is `gateway` (zgw_tool_status bootstrap), and at any other folder it is `extension cli:dump.mjs`.
Failing-first: the same command on the pre-fix production code -> exit 1. `mcp_grep_app_searchGitHub` gave `opaque: true, rows: 0` (logs/failfirst-contract.log).

## QA-T01-H unit command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts` -> exit 0, 85 pass / 0 fail (logs/qa.log).
Failing-first (tests changed, production unchanged) -> exit 1, 80 pass / 5 fail: T01 identity, T01-A, T01 held call, T01-H 93, MCP AST rewrite (logs/failfirst-qa.log). Each failure was an MCP registration landing on `builtin/engine/<name>`, or the ast-grep rewrite getting `external_write` (opaque) where the catalog says `local_write`.

## Which of the 93 come from the real registry and which do not
- **Real E1 registrations (82):** every audited name except the 11 below. registry.json is checked against a live engine by the contract test above.
- **Constructed in the shape of their registrar (11), not registered by E1 in an isolated session:**
  - Gateway tools from the bridge files with -e (cli/temporary at GATEWAY_EXTENSION_DIR): zgw_work_report, zgw_agent_history_search, zgw_attachment_read, zgw_aside, zgw_tool_catalog, zgw_tool_request, zgw_tool_status. They register only in gateway agent or work sessions, which the contract does not start. The -e shape itself is proven live by the probe tool.
  - MCP extension tools that need a resource-capable server or proxy exposure: mcp_list_resources, mcp_read_resource, mcp. These use `<builtin:mcp>` with no identity.
  - web_search_exa: no E1 registration. The websearch extension uses it as its Exa provider's remote MCP tool name (websearch/providers/exa-mcp.js:59). It uses `<builtin:websearch>`.
- The test asserts this split (`NOT_IN_E1`). x_search (conditional) and P01-P10 (provider transforms) are separate capabilities outside the 93, as in attempt 1.

## Regression
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test <the 17 catalog-consumer unit files of attempt 1>` -> exit 0, 318 pass / 0 fail (logs/regression.log).
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bunx tsc --noEmit` -> exit 0 (logs/tsc.log).

Resource teardown: every engine process exited; processes left 0 (the contract test asserts this with ps). Temp folders were moved to the Trash (see cleanup.md).
