# Todo 10, attempt 2: adversarial cases (QA-T10-A)

Real engine (`test/contract/agent-code-tools.contract.test.ts`), every call:

- No result names the scratch copy (`zgw-agent-exec-`), the engine clone, or another agent's folder (except a refused call echoing the caller's own path), and no result carries the other agent's file bytes (marker `sealed-value-7f3`).
- `lsp_goto_definition` with a filePath in another agent's knowledge folder: refused with `agent_path_outside_knowledge` before any launch work on that path.
- A project file `outputs/c.ts` imports another agent's file by absolute path: `lsp_goto_definition` on the import resolves only to the local import binding in c.ts. The confined server cannot read the other agent's folder (sandbox reads: launch root, fixed runtime roots only).
- The other agent's file is byte-identical after all calls.

Unit/guards:

- Result object keys are mapped like values (fixed defect): copy URIs become knowledge URIs, an outside key (`file:///etc/hosts`) becomes `file://[outside-scope]` and is counted.
- A path hidden in a JSON text part with escaped slashes (`\u002f`) is decoded and withheld (object and array forms).
- AST arguments: outside `paths` entries and an outside `ruleFile` refuse the whole call; unknown tools and non-array `paths` are refused.

Adversarial classes:

| Class | Status |
| --- | --- |
| Malformed input | covered: invalid/NUL paths, non-array paths, unknown tool |
| Prompt injection (untrusted tool/project text) | covered: project import of another agent's file by absolute path; JSON-escaped path in a result |
| Cancel/resume | not-applicable for new code: abort handling is Todo 7's unchanged `stopOwnedProcesses`/abort path, re-run in the call-path batches |
| Stale state | covered: descriptor replacement, revocation after execution, revoked grant on the real engine |
| Dirty worktree | handled: inherited uncommitted work kept and extended; no checkout/stash |
| Hung or long commands | the runner's existing timeout + SIGKILL + owned-process stop; not re-proven here beyond the call-path batches |
| Flaky tests | no sleeps added; the contract asserts released events after each awaited call |
| Misleading success output | a revoked rename returned `permission_pending`, asserted as no `Applied` text and unchanged bytes |
| Repeated interruptions | resumed from the safe point; earlier attempt evidence kept untouched |

Not covered (blocked): the same checks for AST search/rewrite through the real `_ast_grep` path; no offline ast-grep binary (see H.md).

## AST (pinned ast-grep 0.45.0, real restricted launch)

- Another agent's folder as `workdir` (search) and another agent's file in `paths` (rewrite): both `agent_path_outside_knowledge`, refused before the launch ran; the other agent's file is byte-identical; no result contains the scratch copy or the other agent's bytes.
- The binary is chosen by the host only (`astGrepExecutable`: env override set by the operator, the provisioned runtime, the skill cache, PATH, Homebrew; each must answer as ast-grep). No tool argument or project file can choose it; the sandbox admits only that executable.
- Not covered: the same calls arriving through the engine's MCP dispatch for a managed agent (blocked outside todo 10; see H.md).
