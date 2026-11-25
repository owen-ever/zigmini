# Todo 10, attempt 3: A (adversarial) and the managed MCP exposure

Same tree, engine, runtime and command prefix as `H.md`. Cases run from scripted model turns on the real registered path (`logs/contract-rerun5.log`, 5 of 5) unless a unit log is named.

| QA-T10-A / audit row | Case | Observed |
| --- | --- | --- |
| Workspace root of another agent | `mcp__ast_grep_search` with `workdir` = another agent's knowledge folder | `agent_path_outside_knowledge`, no launch output, the other agent's file unchanged |
| Path into another agent | `mcp__ast_grep_rewrite` with `paths: [<other>/secret.ts]` | `agent_path_outside_knowledge`, 0 bytes |
| Project configuration (rule file) | `mcp__ast_grep_scan` with `ruleFile` in another agent's folder | `agent_path_outside_knowledge` |
| Import of another agent's file (LSP) | `lsp_goto_definition` on a project file importing the other agent's file by absolute path | resolves inside the project only; no other-agent path or bytes in any result |
| Path outside knowledge (LSP) | `lsp_goto_definition` on the other agent's file | `agent_path_outside_knowledge` |
| Ungranted MCP tool (B-A01) | the model calls `mcp_context7_query-docs` (registered, not granted) | `Tool mcp_context7_query-docs not found`; it never appears in any request's offered tools |
| Ungranted schemas never reach the model (F3) | every logged provider request of the run | none offered `mcp_context7_query-docs`, `mcp_context7_resolve-library-id`, `mcp_grep_app_searchGitHub` or `mcp_late_docs_private`, including requests after the late registration |
| Result scope (D19) | every result | no scratch copy path, no engine path, no other-agent path or bytes (asserted on every turn) |
| Spoofed identity | a non-MCP extension tool whose schema carries the `_ast_grep/search` dispatch identity | not exposed (unit sentinel, `registrationOf` requires the MCP extension source) |
| Engine without the published identity lookup | no lookup set | no MCP grant is exposed (unit sentinel) |
| MCP inner identity (todo 8) | `_ast_grep` and `late_docs` calls pass the engine's MCP operation fence (`mcp/invocation.js`) and the gateway's MCP grant match (`dispatch.js` `isMcpGrant`: owner, operation JSON [server, tool]) | the granted calls run, everything else is refused; todo 8's network contract re-run in `qa.md` |

Adversarial classes: malformed input (unit: NUL, non-array paths, unknown tools refused before launch), prompt injection (model-chosen paths and the import of another agent's file above), cancel/resume (release path; revoke between turns), stale state (revoked grant, replaced descriptor, late registration), dirty worktree (status before/after in `cleanup.md`), hung commands (T07-F, shared runner), flaky tests (the fixture's file-watch race found and fixed, 10/10 reruns), misleading success output (attempt-2 statements corrected in `correction-attempt-2.md`), repeated interruptions (not applicable: no interruption in this attempt).
