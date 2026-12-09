# Todo 19 QA-T19-H (happy paths)

Contract: `test/contract/agent-skill-workspace.contract.test.ts` through the real bridge (`test/contract/harness.ts`, production extension
placement), the real Hub (`gapsRig`, `agentTools: true`) and the candidate engine (rev-3 E2 + t02..t19, `buildEngineClone`). Scripted
inference only (`agent-collaboration-gaps-model.ts`). Runs below: command
`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-skill-workspace.contract.test.ts` under a clean
`env -i` environment, `AGENT_TOOL_ENGINE_SOURCE` = the owned rev-3 build, owned `ZGW_CONTRACT_ENGINE_CACHE`.

## H1 ulw-plan: scaffold, native plan gate, read-only reviewer, resume

| Step | Pre-fix (fail-first run 3) | Post-fix (final run) |
| --- | --- | --- |
| workspace issued | none (`zgw.agent_skills` has no workspace) | `outputs/.skill-workspaces/<runId>`, state bound, recorded once as `zgw.skill_workspace` |
| scaffold `"$ZGW_SKILL_RUNTIME" "$ZGW_SKILL_PACKAGES/ulw-plan/scripts/scaffold-plan.mjs" t19-demo` in an eval cell (`tool.bash`) | `/bin/bash: : command not found`, exit 127 | `created: .omo/drafts/t19-demo.md`, `created: .omo/plans/t19-demo.md`, exit 0; published only `outputs/.skill-workspaces/<runId>/.omo/{drafts,plans}/t19-demo.md` |
| read `$workspace/.omo/plans/t19-demo.md` (plan touch) | ENOENT | the skeleton (`## TL;DR (For humans)`) |
| `task` plan-reviewer | denied: "no plan artifact (.omo/plans/*.md) was touched" | the gate forces the touched workspace path; the reviewer reads the plan (same bytes); its bash broker refuses a shell (`Validation failed for tool "bash"`, gh/curl only) and it has no write tool (`Tool write not found`); nothing published; B gets `T19_REVIEW_OK` |
| resume (engine `close_session`, the next owner message reopens the file) | n/a | same runId, state bound, read shows the plan, file sha256 unchanged |

Engine facts behind it (read clone of the candidate): the plan gate counts a read/write whose path ends in `.omo/plans/<x>.md`
(omo-task.js `Fae`) and forces the reviewer prompt to that path; the plan-reviewer child's tools are its definition's allow list
(read, find, grep, ls, the gh/curl `bash` broker, lsp_*), so it cannot write; its shell launches would use the parent's restricted executor.

## H2 ulw-research: approved DAG SDK in QuickJS, DAG node, report script

| Step | Pre-fix | Post-fix |
| --- | --- | --- |
| `await import(\`${env("OMO_DAG_SDK_ROOT")}/sdk.js\`)` in a governed cell | `env is not defined` | `env("OMO_DAG_SDK_ROOT")` = `zgw-sdk:dag`; the module loader serves the pinned `sdk.js` (sha256 1d3109a2..., exports define/start/attach/snapshot/wait/cancel/retry/send/amend) |
| `sdk.define(...).node({ category: "t19-worker" }).start()` + `run.done()` | n/a | the node child (in-process, parent ceiling) answered `T19_FACT_ALPHA`; `tool.workflow` went through the agent authority (granted) |
| `tool.bash`: report.md + `report-tools.mjs outcome init` | n/a | `T19_REPORT_EXIT=0`; published `.omo/ulw-research/20261129-000000/report.md` ("DAG result: T19_FACT_ALPHA") and `outcome.json` in the workspace |

Root causes fixed on the way (each shown by a run, see progress.md): package scripts were not bound (only markdown links); the package
folder came from the command's discovery root; bundled skills were bound before their discovery; Bun aborted on the denied ICU time zone
data. In-process probe of the patched QuickJS cell (owned read clone): approved import works, `node:fs` and `/etc/hosts` refused.
