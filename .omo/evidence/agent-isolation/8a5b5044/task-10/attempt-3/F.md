# Todo 10, attempt 3: F (failure cases) on the registered path

Same tree, engine, runtime and command prefix as `H.md`. Every case below runs in `test/contract/agent-code-tools.contract.test.ts` from a scripted model turn through the engine's registered tool (`logs/contract-rerun5.log`, 5 of 5 runs), unless a unit log is named.

| QA-T10-F scenario | Case | Observed |
| --- | --- | --- |
| Second target of a multi-file change is forbidden | `mcp__ast_grep_rewrite` over `outputs` and the read-only `source` | `agent_source_read_only`; all three files unchanged (byte compare before/after); the writable-only rewrite then changes exactly `outputs/a.ts` and `outputs/b.ts` |
| Permission revoked | owner revokes `_ast_grep/rewrite` (product `revokeGrant` + `pushSessionPolicy`), then the model calls it | `Tool mcp__ast_grep_rewrite not found` (no longer exposed); 0 bytes changed. LSP: revoked `lsp_rename` -> `Tool lsp_rename not found`, 0 bytes |
| Server end / restart | every code launch (7 AST, 8 LSP) emits `zgw.agent_exec` `released`; its root is gone (moved to the Trash) | `released()` checks phase and root absence for each; AST releases exactly 7 (the refused, ungranted and revoked calls never launched) |
| Target replaced after the check | `CodeProject` descriptor version check | unit sentinels "replacement of the second descriptor prevents the first write", "rejects a replaced target with the same bytes" (`logs/unit-2.log`, mutation) |
| Late registration | a granted MCP tool registers after the push (`late_docs` lists its tools only after the FIFO gate) | activated with no further push (`pushes` count unchanged), the model call returns `fixture answer lookup`; its ungranted sibling `mcp_late_docs_private` is never offered and its call ends `Tool ... not found` |
| Hung or long command | todo 7's shared release path (timeout, surviving descendant stopped) | T07-F cases in `agent-tool-restricted-exec.contract.inproc.ts`, run inside the plan batch (`qa.md`) |

Unit-level F (no spawn in the guard module, F5): ast-grep candidate order with an injected `--version` probe: the override, `$CODEX_HOME/runtime/ast-grep/<slug>/sg` before `~/.omo/runtime/...` (F6), a failing or non-ast-grep answer falls through, a directory or an empty file is never probed. The real `--version` spawn (exit code non-zero refused) stays in the non-sentinel unit test.
