# E1 vs E2 agent tool registry diff (todo 1 fixture vs E2 recording)

- E1: test/unit/agent-isolation-t01.registry.json (5.1.51-zgw.8, manifest revision 8), 82 tools + cli probe.
- E2: OMO 5.1.79-zgw engine clone, manifest 5.1.79 revision 1, all 91 patchedSha256 hashes verified before the run.
- Recorded on 2026-11-21 with the same mechanism as the contract test (APFS clone, isolated home, no auth, -e dump extension on session_start and MCP inventory change, local stdio fixtures for context7 and grep_app) through a scratch copy of test/contract/agent-tool-registry.contract.test.ts with the assertions replaced by a JSON write. Run: `bun run heavy test -- bun test test/contract/zz-scratch-e2-registry-record.contract.test.ts`, 1 pass, processesLeft 0. The scratch file and its output were moved to the Trash after this diff.
- Dumps: session_start 76, mcp_inventory 82 (counts include the cli probe). E2 registered tools: 81 (E1: 82).
- Routes: computed with the worktree catalog (src/agent/tool-catalog.ts) via registrationOf + describeTool against toolContract(); E2 live routes come from the real parameters and dispatch identities, and recomputing them from the recorded rows gives the same result for every tool.

## Summary

| difference | count |
|---|---|
| removed (in E1, not in E2) | 4 |
| added (in E2, not in E1) | 3 |
| renamed | 0 (no removed/added pair shares label or source path+label) |
| exposure changed | 26 |
| label changed | 0 |
| sourceInfo changed | 0 |
| dispatch identity changed | 0 |
| catalog route changed (common tools) | 0 of 78 |
| E2 tools with no catalog route (opaque, 0 contract rows) | 3 |
| ToolInfo key sets | E1 1, E2 5 (new keys renderCall, renderResult, evalOnly; none missing) |
| cli probe source | unchanged |
| MCP fixture descriptions | unchanged |

## Removed tools (all four are in the audited 93 and have catalog rows)

| name | label | exposure | source | E1 route |
|---|---|---|---|---|
| thread_bind | Bind session to chat thread | search | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | builtin/engine/thread_bind:adapter |
| thread_unbind | Unbind chat thread | search | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | builtin/engine/thread_unbind:adapter |
| thread_rebind | Rebind chat thread | search | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | builtin/engine/thread_rebind:adapter |
| thread_bindings | List chat bindings | search | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | builtin/engine/thread_bindings:adapter |

## Added tools (none is in the audited 93 or in src/agent/tool-catalog.ts)

| name | label | exposure | source | identity | E2 route |
|---|---|---|---|---|---|
| js_kernel_guard | JS kernel guard | eval | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | - | builtin/engine/js_kernel_guard:NONE (opaque true, rows 0) |
| thread_close | Close session | eval | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | - | builtin/engine/thread_close:NONE (opaque true, rows 0) |
| thread_archive | Archive session | eval | cli/system <engine>/node_modules/omo-ai/plugin/extensions/omo.js | - | builtin/engine/thread_archive:NONE (opaque true, rows 0) |

## Exposure changes (label, source, identity and route unchanged for each)

| name | E1 | E2 |
|---|---|---|
| generate_image | search | eval |
| bash_input | direct | search |
| bash_resize | direct | search |
| get_goal | direct | search |
| show_html_page | direct | search |
| lsp_diagnostics | direct | search |
| lsp_goto_definition | direct | search |
| lsp_find_references | direct | search |
| lsp_symbols | direct | search |
| lsp_prepare_rename | direct | search |
| lsp_rename | direct | search |
| task_cancel | direct | search |
| workpool | direct | search |
| thread_create | search | eval |
| thread_list | search | eval |
| thread_read | search | eval |
| thread_send | search | eval |
| thread_interrupt | search | eval |
| thread_handoff | search | eval |
| thread_rename | search | eval |
| thread_set_model | search | eval |
| thread_set_reasoning | search | eval |
| thread_report | search | eval |
| thread_outbox | search | eval |
| thread_outbox_ack | search | eval |
| thread_answer | search | eval |

## ToolInfo keys

E1 fixture keys (every tool): name, label, description, parameters, promptGuidelines, kernelPrelude, permissionParser, sourceInfo, exposure, searchText, searchKeywords, searchGroup, allowLazyActivation.

| keys beyond the E1 set | tools |
|---|---|
| renderCall+renderResult | 41: read, edit, write, find, ls, apply_patch, request_user_input, ask_user_question, todo, bash_output, web_search, webfetch, look_at, create_goal, update_goal, get_goal, tool_search, mcp_grep_app_searchGitHub, mcp_context7_query-docs, mcp_context7_resolve-library-id, mcp__ast_grep_rewrite, mcp__ast_grep_scan, mcp__ast_grep_search, eval, lsp_diagnostics, lsp_goto_definition, lsp_find_references, lsp_symbols, lsp_prepare_rename, lsp_rename, task, task_send, task_cancel, task_output, team_create, team_delete, task_create, task_get, task_list, task_update, memory |
| evalOnly | 6: bash, generate_image, js_kernel_guard, omo_browser_bridge, omo_desktop_toolkit, workflow |
| renderCall+renderResult+evalOnly | 18: powershell, grep, glob, thread_create, thread_list, thread_read, thread_send, thread_interrupt, thread_close, thread_handoff, thread_rename, thread_set_model, thread_set_reasoning, thread_archive, thread_report, thread_outbox, thread_outbox_ack, thread_answer |
| - | 15: bash_input, bash_resize, kill_bash, $web_search, read_video, schedule_wakeup, schedule_prompt, list_relocation_targets, relocate_session, show_html_page, onboarding_session_history, onboarding_understand, onboarding_memory_apply, computer, workpool |
| renderCall+evalOnly | 1: monitor |

`git grep -n -E "renderCall|renderResult|evalOnly" -- src host ":!host/omo-check/patches"` exits 1 (no reader in the gateway). The key difference alone would be display-only; the other differences above are not.

## Unchanged common tools

52 of 78 common tools are identical in name, label, exposure, sourceInfo, dispatch identity and catalog route. All 78 common tools keep their E1 route.

## Audited 93

test/unit/agent-tool-catalog.test.ts T01-H derives the 93 from the registry fixture plus NOT_IN_E1 (11 names). Against E2, thread_bind, thread_unbind, thread_rebind and thread_bindings are no longer registered, so 15 audited names would be absent from the real registry, and js_kernel_guard, thread_close and thread_archive are registered by the engine but are not declared in the 93 and route nowhere (opaque).

## Decision

STOP branch of the brief: tools were removed and added and 26 exposures changed, so the fixture, catalog and tests were not changed. The 93-tool contract is a plan item; main decides.
