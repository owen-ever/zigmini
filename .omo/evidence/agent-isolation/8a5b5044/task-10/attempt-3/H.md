# Todo 10, attempt 3: H (happy path) on the registered path

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t10`, branch `feat/agent-isolation-8a5b5044-w2e2-t10`, HEAD `cf0ad1d88a5e9dd265c75c56cfa54f306b274b76` plus uncommitted attempt-2 and attempt-3 changes (`git diff --stat` in `doneclaim-attempt-3.json`).

Engine: APFS clone of `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0` into the owned temp root (`$RUN`), 91/91 hashes of the shipped 5.1.79 manifest verified on the shared source and on the clone before use. `AGENT_TOOL_ENGINE_SOURCE=$RUN/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`, `ZGW_CONTRACT_ENGINE_CACHE=$RUN/zgw-contract-engine` (the folder that holds `5.1.79-<key>`, as `test/fixtures/contract-engine.ts:27` reads it). No `ZGW_OMO_BIN`. The candidate (manifest `test/fixtures/agent-isolation-candidate.manifest.json`, patches t02, t03, t05, t07, t08, t11, t10) is built per test by `buildEngineClone`; re-derived with `src/engine/apply-patch.ts`: 25 listed files, all patched hashes match, 0 unlisted.

ast-grep: pinned 0.45.0 provisioned by the engine's own `omo-ai/plugin/skills/ast-grep/install.sh --method=github` with isolated `HOME`, `TMPDIR`, `OMO_AST_GREP_BIN_DIR`, `XDG_CACHE_HOME` under `$RUN/ast` (`logs/ast-install.log`). `sg --version` = `ast-grep 0.45.0`, sg sha256 `92b5c91bad81864bc2f9ee223e9cf8579abc201fe4d1027b092b0227c472977b` (the same as the verifier's). The contract copies it to `~/.omo/runtime/ast-grep/darwin-arm64/sg` of the session's isolated home (the place the bundled skill provisions it), so the host resolves it with `astGrepExecutable()` exactly like production; no `OMO_AST_GREP_*` or `CODEX_HOME` reaches the bridge.

Command prefix (every run, foreground, one heavy slot each, `df -k ~` checked first, 15+ GiB free every time):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR=$SHORT LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=... ZGW_CONTRACT_ENGINE_CACHE=... T10_TYPESCRIPT_PACKAGE=$RUN/typescript T10_AST_GREP_SG=$RUN/ast/bin/sg env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- <command>` (`$SHORT` is an owned `/tmp/zt10a3.*` folder: the harness socket path must stay under 103 bytes).

## The registered-path contract (F2)

`test/contract/agent-code-tools.contract.test.ts`, two cases. Each starts the real candidate engine like production (the bridge harness launches `omo --mode rpc` with the bridge's agent-control extension), opens a managed agent session with `managedAgentContext`, installs a real Hub binding (`AgentToolBindings.bind`, `zgw.agent_tool_bind`), stores the owner's grants through the real Store decision flow and pushes them with the product `pushSessionPolicy`. Every tool runs from a real model turn: the local scripted provider `test/fixtures/agent-code-model.ts` answers a `T10_CALL` prompt with exactly that tool call; the engine runs it through its registered tool, the agent-control gate, the engine authority and (for AST) the MCP dispatch and the t10 restricted launch. No helper is called directly. The provider config names only the local fixture; every request is logged with the tool names the engine offered.

1. LSP (T024-T029): granted `lsp_diagnostics`, `lsp_goto_definition`, `lsp_find_references`, `lsp_symbols`, `lsp_prepare_rename`, `lsp_rename` over a 2-file TypeScript project. Readers answer from the whole project; rename edits both files (`Applied 3 edit(s) to 2 file(s)`). `T10_REAL_ENGINE {"readers":5,"outsideRefused":1,"renameFilesChanged":2,"revokedRenameChanged":0,"releases":8,"localModelRequests":18}`.
2. `_ast_grep` and MCP (T084-T086, B-A01, D19): grants `_ast_grep/search`, `_ast_grep/scan`, `_ast_grep/rewrite` scoped to the knowledge folder and `late_docs/lookup`; MCP enabled with local stdio fixtures (context7 and grep_app shadowed by local fixtures under their bundled names: no network). The granted `_ast_grep` tools become active under the engine's registered names. Search (T085) and scan with an inline rule (T084) report `outputs/a.ts`, `outputs/b.ts`, `source/c.ts` named by the knowledge folder. Rewrite (T086) over the writable files applies to both as one change set. `T10_REAL_AST {"searchFiles":3,"scanFiles":3,"refusedSetChanged":0,"rewriteFilesChanged":2,"outsideRefused":3,"ungrantedRefused":2,"lateGrantedCalls":1,"revokedRewriteChanged":0,"releases":7,"localModelRequests":22}`.

Results: `logs/contract-rerun5.log`: `--rerun-each 5`, 10 pass, 0 fail, 760 expects, EXIT=0. Final plan-QA batch: `qa.md`.

## Fail first

| Step | Log | Result |
| --- | --- | --- |
| New contract on the unchanged attempt-2 code | `logs/ff-contract-2.log` | LSP case pass; AST case fail: `timeout waiting for t10 activation of mcp__ast_grep_search` (F3: the granted MCP tool is never exposed) |
| After the F3 fix, before F1 | `logs/ff-f1-2.log` | the granted `mcp__ast_grep_search` runs from the model turn and is refused `ToolExecError: Error: agent_code_scope_denied` (F1) |
| After F1 | `logs/contract-4.log`, `logs/contract-rerun5.log` | pass |
| New unit sentinels on the unchanged code | `logs/ff-unit.log` | 20 pass / 3 fail: `astGrepExecutable` ignores the injected probe and spawns (F5/F6), `toolExposure` missing, `mcp__ast_grep_search` not exposed (F3) |
| After the fixes | `logs/unit-2.log` | 23 pass / 0 fail |

## Root causes found on the way (confirmed)

- The engine loads `permission-system/dispatch-metadata.js` twice (native import and the extension loader). A single published global, set by the other instance, answered nothing for every MCP registration (scratch probe `logs/diag-2.log`: `"same":false`, `viaGlobal:null`, `viaNative:{...operation...}`). Fix: every instance adds its lookup to one shared set; agent-control asks each.
- The first version of the late-registration fixture gated the server with `fs.watch` on its folder. The macOS directory watch dropped the gate's creation in 2 of 5 runs (`logs/diag-4.log`: 3 pass, 2 fail; the failing server log shows three early `watch_event exists=false`, then nothing). This is a fixture defect (the product never saw `tools/list_changed`). Fix: the gate is a FIFO the server opens read-write at start; the test writes it non-blocking (ENXIO at once if the server never opened it). After the fix 10/10 (`logs/contract-rerun5.log`).
