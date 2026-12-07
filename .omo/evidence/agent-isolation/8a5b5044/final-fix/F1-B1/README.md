# F1-B1 fix: per-skill H flow (QA-S-<skill>-H flow)

Finding F1-B1 (final/F1.md): 28 skill rows were partial. Todo 19's QA-S-<skill>-H only bound the package, checked digests and
read-only copies, and wrote one artifact with read/write/bash/eval granted. No skill's required tools or children ran.

Scope: the 28 rows of the finding minus S27 x-search and S31 memory-discipline (they need F/A only, operator decision, ledger
command_seq 318) = 26 skills. S14 browser, S22 give-me-tips and S24 onboarding were already joined; S32 eval-integrity is not an
inventory row of the finding.

## What the H flow does now

Contract: `test/contract/agent-skill-registry.contract.test.ts` (the existing todo-19 harness; one rig, one real 5.1.79 engine
clone of revision 15, real bridge and Hub, scripted inference only). For each in-scope skill a second registered agent `<id>F`
allows exactly that skill. The case:

1. Derives the requirement with the gateway's own binder on the registry's bytes (`bindSkills`, the same requirement the session
   reports in `zgw.agent_skills`; the case asserts they are equal).
2. Grants exactly the derived tools through the Store's real owner card and answer. Added on top, each for a stated reason:
   read, write, eval, bash (the case's own artifact and shell steps), `task` when the skill names children, `update_goal` when it
   opens a goal (so the goal is closed, not continued), `team_create` when it needs a team for its team task tools. LSP and
   `_ast_grep` grants are scoped to the agent's knowledge folder; MCP grants carry the live registration key from the engine.
3. Runs one scripted turn that calls every derived tool on the real registration path, inside the skill workspace
   (`outputs/.skill-workspaces/<run>/`): top-level tools as tool calls, eval-only tools (`tool.grep`, `tool.monitor`,
   `tool.bash_output`, `tool.kill_bash`, `tool.workflow`, the approved DAG SDK) inside one eval cell.
4. Starts every child type the skill names: category, explore, librarian, oracle, omo-native-gate-reviewer, plan-consultant and
   plan-reviewer (the plan gate opens after the session touched the workspace plan; the owner message asks for the plan workflow),
   a team member through `team_create`, and DAG nodes through the workflow tool or SDK.
5. Checks each tool's result, that each child ran (its own scripted model request was observed), and that every new file under
   `agents/` is this agent's and lies in an allowed place: its run's workspace `.omo/` areas, `outputs/html-pages/` (show_html_page)
   or the one `outputs/qa-s-flow-<skill>.ts` source the code tools work on. Nothing appears in another agent's folder.

Harness changes (test-only): `test/fixtures/agent-collaboration-gaps-rig.ts` passes `extensions`, `mcpServers` and `modelInput`
to the harness and exposes the tools the engine offered (`rig.tools()`); `test/fixtures/agent-collaboration-gaps-model.ts`
records those tools and fills `$teamRunId` / `$teamTaskId` from the conversation's own tool results. The rig loads the todo-10 code
probe (`test/fixtures/agent-code-probe.ts`, the fixed test-owned TypeScript server), provisions the pinned `sg` where the engine's
bundled skill puts it, shadows the bundled network MCP servers (context7, grep_app) with a command that exits, and gives the
scripted model image input for look_at. No product file changed.

## Unmet needs (not faked)

| Need | Skills | Reason | Owner |
| --- | --- | --- | --- |
| webfetch | S01 ulw-research | needs a real network origin (no real networking in tests); a loopback origin is a protected target (`agent_network_protected_target`, observed in the probe) | todo 8 |
| generate_image | S03 frontend, S28 gpt-image-gen | needs an image provider credential and its network service; the fixture engine registers no image provider, so the tool is not offered | todos 9 and 12 (P08) |
| web_search_exa | S11 ultimate-browsing | catalog: not grantable (availability internal_provider, adapter not_grantable) | todo 8 |
| computer | S30 computer-use | catalog: not grantable (no enforcing adapter, bug 549, operator decision D) | todo 26 |
| OMO_AGENT_TOOLKIT_SDK_ROOT | S01 ulw-research, S09 ulw-loop | QuickJS SDK root not approved for governed cells (APPROVED_SDK_ROOTS); the flow asserts env() gives no root | todo 19 |

## Per-skill result

Every listed tool ran on the real registration path and its result was checked by the case; every listed child type started
(its own scripted model request was observed; plan-reviewer x2 is its read step and its answer). For all 26 the new files under
`agents/` were only this agent's run workspace `.omo/` files, `outputs/html-pages/` pages and `outputs/qa-s-flow-<skill>.ts`.

| Row | Skill | Granted (derived + stated additions) | Top-level tools run | In the eval cell | Children started | Unmet: need (owner) | Test | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S01 | ulw-research | ask_user_question, bash, create_goal, eval, read, show_html_page, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, team_delete, tool_search, update_goal, write | ask_user_question, create_goal, read, show_html_page, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, team_delete, tool_search, update_goal, write | bash, env() of unapproved SDK root = undefined | category x1, explore x1, librarian x1, plan-consultant x1, plan-reviewer x2, team x1 | webfetch (todo 8); OMO_AGENT_TOOLKIT_SDK_ROOT (todo 19) | `QA-S-ulw-research-H flow` | pass |
| S02 | ast-grep | bash, eval, grep, mcp__ast_grep_rewrite, mcp__ast_grep_scan, mcp__ast_grep_search, read, tool_search, write | mcp__ast_grep_rewrite, mcp__ast_grep_scan, mcp__ast_grep_search, read, tool_search, write | bash, grep | - | - | `QA-S-ast-grep-H flow` | pass |
| S03 | frontend | bash, eval, read, show_html_page, write | read, show_html_page, write | bash | - | generate_image (todos 9 and 12, P08) | `QA-S-frontend-H flow` | pass |
| S04 | dag-library | bash, eval, read, workflow, write | read, write | bash, workflow, approved DAG SDK run | DAG node x1 | - | `QA-S-dag-library-H flow` | pass |
| S05 | init-deep | bash, eval, lsp_find_references, lsp_symbols, read, task, todo, write | lsp_find_references, lsp_symbols, read, todo, write | bash | category x1, explore x1 | - | `QA-S-init-deep-H flow` | pass |
| S06 | mass-ulw | bash, create_goal, eval, monitor, read, task, team_create, update_goal, workflow, write | create_goal, read, team_create, update_goal, write | bash, monitor, workflow, approved DAG SDK run | category x1, team x1, DAG node x1 | - | `QA-S-mass-ulw-H flow` | pass |
| S07 | coding-agent-sessions | bash, eval, find, read, task, write | find, read, write | bash | explore x1, librarian x1 | - | `QA-S-coding-agent-sessions-H flow` | pass |
| S08 | ultrawork | bash, bash_output, create_goal, eval, monitor, read, request_user_input, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, team_delete, todo, update_goal, write | create_goal, read, request_user_input, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, team_delete, todo, update_goal, write | bash, monitor, bash_output | explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-ultrawork-H flow` | pass |
| S09 | ulw-loop | bash, create_goal, eval, get_goal, read, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, todo, update_goal, workflow, write | create_goal, get_goal, read, task, task_cancel, task_create, task_get, task_list, task_output, task_send, task_update, team_create, todo, update_goal, write | bash, workflow, env() of unapproved SDK root = undefined | category x1, explore x1, librarian x1, team x1, DAG node x1 | OMO_AGENT_TOOLKIT_SDK_ROOT (todo 19) | `QA-S-ulw-loop-H flow` | pass |
| S10 | debugging | bash, eval, kill_bash, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, monitor, kill_bash | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-debugging-H flow` | pass |
| S11 | ultimate-browsing | bash, eval, read, write | read, write | bash | - | web_search_exa (todo 8) | `QA-S-ultimate-browsing-H flow` | pass (base flow only; its one tool is unmet) |
| S12 | visualize | bash, eval, read, show_html_page, write | read, show_html_page, write | bash | - | - | `QA-S-visualize-H flow` | pass |
| S13 | data-scientist | bash, eval, read, show_html_page, write | read, show_html_page, write | bash | - | - | `QA-S-data-scientist-H flow` | pass |
| S15 | visual-qa | bash, eval, kill_bash, look_at, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | look_at, read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, monitor, kill_bash, png via bash | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-visual-qa-H flow` | pass |
| S16 | git-master | bash, eval, read, write | read, write | bash | - | - | `QA-S-git-master-H flow` | pass (no derived tool or child) |
| S17 | lsp-setup | bash, eval, read, write | read, write | bash | - | - | `QA-S-lsp-setup-H flow` | pass |
| S18 | programming | bash, eval, find, kill_bash, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | find, read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, monitor, kill_bash | explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-programming-H flow` | pass |
| S19 | remove-ai-slops | bash, edit, eval, kill_bash, lsp_diagnostics, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | edit, lsp_diagnostics, read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, monitor, kill_bash | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-remove-ai-slops-H flow` | pass |
| S20 | ulw-execute | bash, create_goal, eval, kill_bash, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, update_goal, workflow, write | create_goal, read, task, task_create, task_output, task_send, team_create, team_delete, update_goal, write | bash, monitor, kill_bash, workflow | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1, DAG node x1 | - | `QA-S-ulw-execute-H flow` | pass |
| S21 | hyperplan | bash, eval, read, task, task_send, team_create, team_delete, write | read, task, task_send, team_create, team_delete, write | bash | category x1, team x1 | - | `QA-S-hyperplan-H flow` | pass |
| S23 | ulw-plan | ask_user_question, bash, eval, read, request_user_input, task, task_create, task_output, task_send, team_create, write | ask_user_question, read, request_user_input, task, task_create, task_output, task_send, team_create, write | bash | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-ulw-plan-H flow` | pass |
| S25 | review-work | bash, eval, kill_bash, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, monitor, kill_bash | explore x1, librarian x1, omo-native-gate-reviewer x1, oracle x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-review-work-H flow` | pass |
| S26 | refactor | bash, eval, grep, kill_bash, monitor, read, task, task_create, task_output, task_send, team_create, team_delete, write | read, task, task_create, task_output, task_send, team_create, team_delete, write | bash, grep, monitor, kill_bash | category x1, explore x1, librarian x1, omo-native-gate-reviewer x1, plan-consultant x1, plan-reviewer x2, team x1 | - | `QA-S-refactor-H flow` | pass |
| S28 | gpt-image-gen | bash, eval, read, write | read, write | bash | - | generate_image (todos 9 and 12, P08) | `QA-S-gpt-image-gen-H flow` | pass (base flow only; its tool is unmet) |
| S29 | bun | bash, eval, ls, monitor, read, write | ls, read, write | bash, monitor | - | - | `QA-S-bun-H flow` | pass |
| S30 | computer-use | bash, eval, find, read, tool_search, write | find, read, tool_search, write | bash | - | computer (todo 26, bug 549, operator decision D) | `QA-S-computer-use-H flow` | pass |

## Run record

- Tree: branch feat/agent-isolation-8a5b5044-ffix-skills, HEAD a9efac34 (tree 2fbe139e) plus the uncommitted test-only diff of
  this fix, committed afterwards with exactly the hashed bytes below. Engine: the contract cache of this tree's manifest
  (`omo-5.1.79-gateway-port.manifest.json` sha256 e4dc7aef..., revision 15); the harness clones its isolation base (zgw.14) and applies
  the candidate patches t02..t19, as every todo-19 contract does.
- Command (heavy slot `test`, clean env): `bun test test/unit/agent-isolation-t19.test.ts test/contract/agent-skill-registry.contract.test.ts`
  with an owned ZGW_CONTRACT_ENGINE_CACHE. Result: 82 pass, 0 fail (23 unit guards, the 33 existing QA-S registry cases, 26 H flows),
  163.85 s, exit 0. `tsc --noEmit` on the same tree: exit 0.
- Loaded bytes (sha256): agent-skill-registry.contract.test.ts 36aef28f..., agent-collaboration-gaps-model.ts cc18af4a...,
  agent-collaboration-gaps-rig.ts 55b47e33..., agent-isolation-t19.guards.ts 924ca840..., agent-isolation-t19.test.ts e8b3fa9f...,
  agent-code-probe.ts 6121511f... (unchanged).
- An earlier run on the same rig failed all 26 flows on an off-by-one in the test's own step-to-result mapping (fixed in the test;
  the existing 33 cases passed there too). It also showed three test-plan errors fixed before the passing run: the plan agents
  need the plan touched first, `task_update` cannot move a pending task straight to completed, and `team_delete` is only called
  where the skill names it. No product defect was found.

## Mutation (new tests: 26 flows + 7 guards = 33; guards 7/33 = 21 %)

Seven new guards in `test/unit/agent-isolation-t19.guards.ts` (`F1-B1 ...`) watch the facts the flows derive grants and steps
from; two new regions of `src/agent/tool-catalog.ts` (entry defaults; the CATALOG block) join the todo-19 mutation spec.
Local run, fresh random seed 881320176: 102 candidates, 102 sampled, 102 killed, 0 survivors, 0 excluded, 26.7 s, exit 0
(`mutation/2026-12-07T164812.017Z-agent-isolation-t19-seed881320176.json`, replay with ZGW_MUTATION_SEED=881320176). The 10
catalog mutants were killed by the new guards (grant classes 3, never granted 3, asking without a grant 4). The two
skill-requirements mutants were first killed by the existing T19 requirements guard, so the four new requirement guards
(children, runtime, eval tools, inventory) ran on every mutant but carry no first-kill credit in this sample.

## Crosswalk rows to link (owned by the crosswalk lane)

For each row S01-S13, S15-S21, S23, S25, S26, S28-S30: test `test/contract/agent-skill-registry.contract.test.ts` case
`QA-S-<skill>-H flow`, evidence `.omo/evidence/agent-isolation/8a5b5044/final-fix/F1-B1/README.md` (row in "Per-skill result"),
covering the missing owner todos listed in final/F1-coverage.json rows[].missingOwnerTodos for that row. Unmet parts link to the
"Unmet needs" table with their owner todo (8, 9/12, 19, 26). S27 and S31 keep their existing F/A links (command_seq 318).

Package scripts beyond the two already run by `agent-skill-workspace.contract.test.ts` (ulw-plan scaffold, ulw-research report
tool) are not launched here: the H flow covers the derived tools and children; the package copy and its read-only launch stay
covered by the existing QA-S-<skill>-H/F/A case of each skill.
