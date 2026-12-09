# Todo 10 scope decision

Historical recovery checkpoint. Current implementation, test results and safe-point cleanup are in `progress.md`, `doneclaim.json` and `logs/safe-point-cleanup.json`.

Historical status: needs-plan-owner-decision. Resolved by the orchestrator in this session: agent-control.ts, agent-execution.ts and agent-execution.sb are authorized for this integration. The prior file-list interpretation was not a plan-owner issue. The source findings below are retained as the implementation baseline.

## Binding file limit

`common-brief.md`, Hard rules 3: "Edit only the files your prompt allows."

Plan Todo 10 Files: `host/omo-bridge/agent-tool-adapters.ts`; native LSP/AST tools and server-start patches. The execution brief also permits its test-only candidate manifest, tests and evidence. It does not name `host/omo-bridge/agent-control.ts`, `host/omo-bridge/agent-execution.ts`, or `host/omo-bridge/agent-execution.sb` as Todo 10 write paths.

## Confirmed source facts

1. `src/agent/tool-delivery.ts:103-116` forwards each usable grant's resources into the engine policy. `src/agent/tool-catalog.ts:296-305` gates that delivery. LSP/AST are not the pending `owned_thread` class. A helper-only change does not change that policy or native execution.
2. `host/omo-bridge/agent-control.ts:890-905` constructs the registered session's restricted executor. Its copy callback checks the separate `read` name and copies knowledge; its publication callback checks the separate `write` name and publishes one file. `:990` installs this executor against the real session manager.
3. `host/omo-bridge/agent-execution.ts:179-207` defines a shell/monitor/RPC launch contract. It has no LSP/AST request, approved project/resources, full change-set admission or scoped result-publication callback. `:233-277` enumerates and publishes shell outputs individually. These callbacks are not an all-target preflight for LSP rename or AST rewrite.
4. `host/omo-bridge/agent-execution.sb:10-15` permits the selected interpreter and system executables. `:22-37` limits file contents to system paths, interpreter directory and the launch copy. The existing Bash launch does not grant the packaged LSP runtime and its language-server executable a read/execute route.
5. E2 `node_modules/omo-ai/plugin/extensions/omo.js`, bundled function `n3` near byte 855433, calls `callToolViaDaemon` with cwd and project/user configuration paths. Its AST registration near byte 749 registers `_ast_grep` as a stdio server. Neither call uses the gateway's restricted executor.
6. E2 `node_modules/omo-ai/plugin/runtime/lsp-daemon/dist/cli.js:1514-1532` starts the language server using `spawn` with its prepared command, cwd and environment. `:3408-3422` plans and commits workspace edits. `:2472-2481` supplies pathname-based default write/rename/remove operations. These existing native workspace checks are real, but they are not the gateway's current identity, knowledge lock and descriptor boundary.
7. E2 `node_modules/omo-ai/plugin/runtime/ast-grep-mcp/cli.js:648-661` starts ast-grep using its input executable, cwd and environment, also outside the gateway launch registry.

## Decision requested

Authorize a focused extension of the Todo 10 write set to:

- `host/omo-bridge/agent-control.ts`: bind the real session's approved project, current authority and knowledge write policy to the LSP/AST runner.
- `host/omo-bridge/agent-execution.ts`: reuse the existing restricted launch ownership, process cleanup and Trash lifecycle for a code-tool launch; admit all output changes before applying any.
- `host/omo-bridge/agent-execution.sb`, if the chosen launch needs it: admit only the fixed candidate runtime/server executable, without opening a general host runtime or project-selected executable.

The owner may instead name an existing trusted integration seam and its allowed files. The need for these particular files is an implementation assessment from the traced contracts, not a claim that no other design is mathematically possible.

## Rejected alternatives

- Treating `codeCallArgs` or string redaction as implementation: neither confines the server nor validates the actual apply boundary.
- Calling the existing Bash executor with a new kind and accepting its output publication: it has different copy/write grant semantics and per-file publication.
- Making the native patch maintain a second gateway identity/knowledge-lock/executor implementation: duplicates shared security contracts instead of reusing them.
- Editing the additional host files without resolving the explicit write-set restriction.

## Validation limitation

The requested language-server reference query failed before analysis: "Could not find a valid TypeScript installation." This worktree has no `node_modules`. No package was fetched and no global LSP configuration was changed. Literal import/export searches and the source reads above support the report; there is no successful LSP or typecheck result.
