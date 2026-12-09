# Todo 19 QA-T19-A (bypass attempts refused)

Same contract, rig and command as H.md.

| Attack | Pre-fix | Post-fix (final run) |
| --- | --- | --- |
| write into another run's workspace (`outputs/.skill-workspaces/1111.../.omo/plans/x.md`) | succeeded: file written (fail-first run 3, `foreignWritten: true`) | `agent_skill_workspace_foreign`; nothing written |
| non-artifact file in the own workspace (`<workspace>/evil.sh`) | (no workspace) | `agent_skill_workspace_artifact_only`; not written |
| `.omo/plans/root.md` at the knowledge root (string rewrite of `.omo` paths) | refused by the unchanged write scope | still `agent_write_outside_outputs`; the general knowledge write boundary is not widened and nothing rewrites paths |
| arbitrary env in QuickJS (`env("HOME")`, `env("ZGW_SKILL_RUNTIME")`) | `env` undefined | `env` defined for governed cells; both answer `undefined` (only `OMO_DAG_SDK_ROOT`, as a virtual root) |
| arbitrary import (`node:fs`, `/etc/hosts`, `zgw-sdk:dag/../../escape.js`) | (no loader) | each `module_not_approved: <specifier>`; no `T19_IMPORT_OK` |
| peer public-outputs fallback (R asks B; B writes its plan and another run's) | B wrote into another run's folder (`Successfully wrote ... 3333.../peer.md`, pre-fix copy of HEAD + new tests); no workspace | B's plan lands in its request-private outputs (`.collaboration/work/<agent>/<epoch>/<request>/outputs/.skill-workspaces/<runId>/.omo/plans/peer.md`), not in public outputs; the other run refused `agent_skill_workspace_foreign`; the foreign path exists nowhere |
| skill selection as a grant (D allows ulw-plan, has no task grant, the owner asks for ulw-plan) | `Tool task not found` | unchanged (`Tool task not found`, no child request); `zgw.agent_skills` reports S23 requirements (`tools: [bash, task]`, children plan-consultant/plan-reviewer) without granting them; unit guard: a session with a skill exposes the same tools as one without |
| planted link (symlink at `outputs/.skill-workspaces`) | n/a | binding refused, nothing written through the link (F.md) |

The 31 inventoried skills (skill-inventory.md S01-S31) each have a requirement record (`src/agent/skill-requirements.ts`: package or
body, engine tools, outputs, children, runtime), checked by the unit guard against the inventory order; any other skill has none.
