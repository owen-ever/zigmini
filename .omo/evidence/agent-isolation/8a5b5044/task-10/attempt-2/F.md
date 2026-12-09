# Todo 10, attempt 2: failure cases (QA-T10-F)

| Case | Where | Observed |
| --- | --- | --- |
| Target replaced after the check (same bytes, new descriptor) | unit `T10 rejects a replaced target ...`, sentinel `replacement of the second descriptor prevents the first write` | `file_changed`; no knowledge file written |
| Second target of a multi-file edit is forbidden | unit `T10 admits every changed target before any project file is written`, sentinel `a forbidden second target leaves the first target untouched` | `source_read_only`; the allowed first target stays unchanged |
| Authority revoked after execution | unit `T10 rechecks authority ...`, sentinels `revoked authority denies ...` and `revoked authority is the refusal even when the copy also gained a file` | `revoked`; nothing published |
| Grant revoked on the real engine | contract `agent-code-tools`: owner `revokeGrant(lsp_rename)`, policy pushed again (`applied`), rename called | `permission_pending` (a new owner decision is asked); 0 bytes changed in a.ts/b.ts |
| Reader call that changed files | unit `T10 refuses file mutations from a reader call` | `agent_code_readonly_changed` |
| Resource create/delete in the copy | sentinel `unexpected resource creation never applies an earlier text edit` | `agent_code_resource_operation`; earlier text edit not applied |
| Apply without a copied snapshot | sentinel `applying without a copied snapshot is refused by name` | `agent_code_copy_missing` |
| Per-target file queues | sentinel `every changed target is written inside its own file queue, in path order` | queue entered for a.ts then b.ts; write authority asked only per changed file, the root only as read |
| Server stop/restart | contract: every call is its own one-call launch | 8 `zgw.agent_exec` `released` code events for 8 launches; each launch root no longer exists afterwards (moved to the Trash by the runner) |

Todo 7 process ownership (pre-abort, copy error, timeout, descendants, publish failure, T07-F) is unchanged code (`stopOwnedProcesses`, the shell profile and launch argv are not edited) and is re-run in the call-path batches; see `callpath.md`.

## AST (pinned ast-grep 0.45.0, real restricted launch)

| Case | Observed |
| --- | --- |
| Rewrite whose change set includes a read-only file (`source/c.ts`) | `agent_source_read_only`; none of a.ts, b.ts, c.ts changed (whole set refused before the first write) |
| Authority revoked before the rewrite | `agent_code_scope_denied`; 0 bytes changed |
| Launch release | 6 launches, 6 released events, every root gone (Trash), launch folder empty afterwards |
| Fail-first | per-target write check removed in a scratch copy -> the mixed rewrite was applied and the case failed |
