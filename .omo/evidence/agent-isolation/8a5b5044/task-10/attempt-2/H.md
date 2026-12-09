# Todo 10, attempt 2 (resumed executor): root cause and happy path

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t10`, branch `feat/agent-isolation-8a5b5044-w2e2-t10`, HEAD `cf0ad1d88a5e9dd265c75c56cfa54f306b274b76` (verified before any edit). All changes are uncommitted. Engine: an owned APFS clone of the shared E2 root under `$RUN/zgw-contract-engine/5.1.79-6ba5b04bd562aab0` (`$RUN` = an owned `/tmp/zgw-t10.*` root). Its 91 shipped hashes and the shared source's 91 hashes were verified with `manifestOf("5.1.79")` + `verifyHashes(..., "patchedSha256")` before use. Every test ran as `env -i HOME PATH USER LOGNAME SHELL TMPDIR=$RUN/tmp LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=$RUN T10_TYPESCRIPT_PACKAGE=$RUN/typescript env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- <command>`, in the foreground, after a `df -g ~` check (38-43 GiB free each time). No ZGW_OMO_BIN.

## Defect 1: a native LSP rename changed only 1 of 2 files

Status: root cause confirmed by reproduction and fixed.

Reproduction outside the gateway (no sandbox, no copy): a patched clone built by `buildEngineClone`, then `bun <clone>/node_modules/omo-ai/plugin/runtime/lsp-daemon/dist/cli.js agent-call` with the same one-call payload the host sends, on a two-file project (`outputs/a.ts` exports `value`, `outputs/b.ts` imports it).

| Probe | Result |
| --- | --- |
| rename at a.ts 1:14 (host initialization) | `Applied 1 edit(s) to 1 file(s)`, b.ts unchanged. Same as the gateway path, so the copy and the sandbox are not the cause. |
| find_references at a.ts 1:14 | 1 reference (a.ts only) |
| diagnostics b.ts | none (b.ts resolves `./a` in its own program) |
| verbose tsserver logs (`initializationOptions.tsserver.logVerbosity`) | Two tsservers. The semantic server log stops at `Starting updateGraphWorker: Project: <copy>/tsconfig.json` (its config lists b.ts). The `--serverMode partialSemantic` server answered `references` with a.ts only. |
| rename with `tsserver.useSyntaxServer: "never"` | `Applied 3 edit(s) to 2 file(s)`, b.ts renamed in the import and the use |

Root cause (confirmed): the one-call runtime sends its only request right after it opens the file. In its default `auto` mode, typescript-language-server answers project-wide requests from its partial-semantic syntax server while the semantic server is still loading the configured project. That server knows only open files. A long-lived daemon hides this because later requests reach the loaded semantic server; a one-call launch never does.

Fix: `host/omo-bridge/agent-execution.ts` `codeInitialization(kind, server)` gives every LSP one-call launch `tsserver.useSyntaxServer: "never"` and keeps the host's other initialization options; `runRestrictedCode` sends it in the payload. AST launches keep their initialization unchanged. No engine change was needed for this.

## Defect 2: result object keys were not scoped

Status: fixed. `scopeCodeResult` mapped values but not keys, so an LSP workspace edit (`details.edit.changes`, keyed by file URI) exposed the scratch copy URI. Keys now go through the same text mapping as values: copy paths name the knowledge folder, other absolute paths and file URIs become `[outside-scope]` and are counted.

## Fail-first

| Command | Before the fix | After the fix |
| --- | --- | --- |
| `bun test test/unit/agent-isolation-t10.test.ts` | 11 pass, 4 fail: `codeInitialization is not a function` (test + sentinel) and keys `file:///private/tmp/.../project/outputs/a.ts`, `file:///etc/hosts` left unmapped (test + sentinel). Log `logs/resume-failfirst-unit.log` | 19 pass, 0 fail (with the later sentinels). Log `logs/resume-unit-t10-after-fix.log` |
| `bun test test/contract/agent-code-tools.contract.test.ts` (preserved test, unchanged assertion) | 0 pass, 1 fail: b.ts kept `value` (previous executor, `logs/partial-results.json`) | 1 pass, 0 fail, `T10_REAL_ENGINE {"operation":"rename","filesChanged":2,"modelRequests":0}`. Log `logs/resume-contract-rename-after-fix.log` |

## QA-T10-H on the real registered engine

Test: `test/contract/agent-code-tools.contract.test.ts` (extended in place). It starts the candidate clone with the bridge harness like production (`omo` RPC, `host/omo-bridge/agent-control.ts` extension), opens a managed agent session, binds it through the Hub binding, pushes the owner's stored grants (`pushSessionPolicy` -> `applied`) and calls the registered tools without a model request. The fixed TypeScript server is test-owned (`test/fixtures/agent-code-probe.ts`): typescript-language-server from node_modules plus an offline APFS copy of the cached TypeScript 6.0.3 package (the workspace TypeScript 7 has no tsserver.js).

Result (log `logs/resume-contract-lsp-hfa.log`): 1 pass, 0 fail, 69 expect calls. Re-run on the final tree (after the registry-key rename, hash recompute and the `apply` cleanup) inside the plan QA batch: pass, same `T10_REAL_ENGINE` line (`logs/resume-callpath-contract-plan.log`).

| Tool | Observed |
| --- | --- |
| lsp_diagnostics b.ts | `No diagnostics found` |
| lsp_goto_definition b.ts 2:22 | location in the knowledge `outputs/a.ts` |
| lsp_find_references a.ts 1:14 | includes the knowledge `outputs/b.ts` |
| lsp_symbols document a.ts | lists `value` |
| lsp_prepare_rename a.ts 1:14 | `Rename available at 1:13-1:18` |
| lsp_rename a.ts 1:14 -> renamed | `Applied 3 edit(s) to 2 file(s)`; both knowledge files changed; result keys name the knowledge folder |

`T10_REAL_ENGINE {"readers":5,"outsideRefused":1,"renameFilesChanged":2,"revokedRenameChanged":0,"releases":8,"modelRequests":0}`.

## AST search/rewrite (orchestrator decision: provision the pinned runtime)

Provisioning (engine's own path): `omo-ai/plugin/skills/ast-grep/install.sh` (SOURCE: upstream ast-grep-skill @ 3148c69, "ast-grep 0.45.0") pins `PINNED_VERSION="0.45.0"` (install.sh:35) and downloads `https://github.com/ast-grep/ast-grep/releases/download/<pin>/app-<triple>.zip` into `$OMO_AST_GREP_BIN_DIR/sg` (install.sh:33, 193-220). It pins no checksum. Run as `env -i HOME=<owned empty home> PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR=<owned> OMO_AST_GREP_BIN_DIR=<owned temp root>/ast-grep/bin bash install.sh --method=github`: exit 0. Recorded: asset `app-aarch64-apple-darwin.zip` SHA-256 `ec2e3680f4f84c68b48420bcca01d21389787c7318b52083dde6f46ac12ad946` (separate fetch of the same pinned URL), installed `sg` SHA-256 `92b5c91bad81864bc2f9ee223e9cf8579abc201fe4d1027b092b0227c472977b` (= the zip's `ast-grep` member), `sg --version` = `ast-grep 0.45.0`, ad-hoc signed. The isolated home stayed empty; real `~/.cache/omo-ast-grep`, `~/.omo`, `~/.senpi`, `~/.zigmini` and Homebrew were not written. Public GitHub release only; no account.

Host defect found and fixed (confirmed by code flow and fail-first): the restricted code launch overrides the engine's binary resolution with the host's choice (t10 patch: `resolveSgPath: () => request.server.command[0]`), and the host's default (`fixedCodeServer`) looked only at PATH. So `OMO_AST_GREP_SG_PATH` and the pinned runtime the bundled skill provisions (`~/.omo/runtime/ast-grep/<platform-arch>/sg`) were never used. `agent-execution.ts` `astGrepExecutable()` now follows the engine's own order (`runtime/ast-grep-mcp/cli.js:428-473`: env override, OMO runtime, `OMO_AST_GREP_BIN_DIR`, PATH, Homebrew) with the engine's `--version` must answer "ast-grep" rule (cli.js:538-546). The code launch also now uses the registered `executionHost().sandboxExec` like Todo 7's launches instead of a hardcoded `/usr/bin/sandbox-exec` (same binary by default).

Real AST run: `test/contract/agent-code-tools.contract.test.ts` "T10 restricted launch runs the pinned ast-grep ..." with `OMO_AST_GREP_SG_PATH=<owned>/ast-grep/bin/sg`, the candidate engine's own `ast-grep-mcp/cli.js` (t10 one-call mode) as the entry, under the code profile's `sandbox-exec`, over a descriptor copy, through `CodeProject` admission and `scopeCodeResult`, with the release to the Trash (agent-control's runCode wiring). Log `logs/ast-green-contract.log`, final run `logs/final-contract-plan.log`: pass. `T10_REAL_AST {"searchFiles":3,"refusedSetChanged":0,"rewriteFilesChanged":2,"outsideRefused":2,"revokedRewriteChanged":0,"releases":6}`.

| Call | Observed |
| --- | --- |
| search `console.log($A)` over outputs + source | matches `outputs/a.ts`, `outputs/b.ts`, `source/c.ts`; workdir reported as the knowledge folder |
| rewrite -> `logger.info($A)` over outputs | `applied: true`; both outputs files changed, source/c.ts unchanged |

Fail-first (scratch APFS copies of the worktree, never the worktree; both moved to the Trash):
- old PATH-only resolver: `{"error":"agent_code_runtime_missing:ast"}`, the case fails (`logs/ast-failfirst-old-resolver.log`);
- per-target write admission removed (`CodeProject.apply` `check(..., true, bytes)`): the mixed rewrite into read-only `source/` is applied instead of refused, the F assertion fails (`logs/ast-failfirst-no-write-check.log`).

### Not proven: the managed agent's registered MCP path (outside todo 10)

Tried on the real engine started like production (harness bridge, agent-control, MCP extension on, bundled `_ast_grep` registered, network servers replaced by local stdio fixtures, offline):
1. `agent_tool_not_allowed` (`logs/ast-failfirst-contract-2.log`). Confirmed by code flow: `src/agent/tool-delivery.ts:594-596` `grantedToolNames` exposes an MCP grant by its server tool name (`search`, from `enginePolicy` :104-105); agent-control keeps only names the engine registered (`agent-control.ts:771`) and its `tool_call` gate checks the engine name `mcp__ast_grep_search` (:1110). No code maps an MCP grant to its exposed name, so a managed agent cannot call any granted MCP tool. Also: names are filtered at push time, so MCP tools that register after the bind's push (bug 63 timing) stay hidden until the next push.
2. With the engine names exposed by the test through the same bound command: the engine refuses in a real model turn (local scripted provider) with "MCP invocation name no longer identifies this operation." (`logs/ast-failfirst-contract-7.log`), the operation fence of `mcp/invocation.js:101-108` (identity WeakMap keyed by the registered `parameters` object, `permission-system/dispatch-metadata.js:4-10`). The same fence passes in the T08 contract's non-agent session. Cause inferred, not confirmed: the managed session's runtime tool carries a different `parameters` object than the registered one.
Both sit in tool delivery / the engine's MCP dispatch (todos 1, 2 and 8), not in todo 10's files; reported for the plan owner. The registered-path AST case was therefore not kept as a test.
