# Todo 19 QA-T19-F (failures without a fallback outside the boundary)

Same contract, rig and command as H.md. Agent E binds the user-scope fixture skill `t19-skill` (body links `scripts/emit.mjs`, present,
and `scripts/missing.mjs`, absent); agent C binds no skill.

| Case | Pre-fix (fail-first run 3) | Post-fix (final run) |
| --- | --- | --- |
| missing resource (`missing.mjs`) | no runtime: exit 127 | skill state `missing_resource` (missing: scripts/missing.mjs); the launch has no such file: `Module not found`, exit 1; nothing published |
| script failure (`emit.mjs <outside path> 3`) | exit 127 | the sandbox refuses `$HOME/../t19-escape.txt` (kernel: deny file-write-create), exit 1; no file outside; the same script writing `.omo/evidence/t19-emit.txt` exits 0 and that file is published into the workspace |
| changed digest (emit.mjs edited on disk after binding) | exit 127 | skill state changed: the package is left out of the launch (warning `skill_changed:t19-skill`), `Module not found`, exit 1; `t19-changed.txt` absent |
| unbound session (C writes under `.skill-workspaces`) | written (`Successfully wrote ...`) | `agent_skill_workspace_unbound`; nothing under `.skill-workspaces` |
| rotation (Hub `rotateSession`; write into the old run) | n/a (pre-fix had no runs) | new runId for the new session file; the old run refused `agent_skill_workspace_foreign`; `r.md` absent |
| restart with a changed manifest (SKILL.md edited, session closed and reopened from its file) | n/a | state `changed` (same recorded runId, manifest differs); write refused `agent_skill_workspace_changed`; no `s.md` anywhere |
| workspace not bindable (a link planted at D's `outputs/.skill-workspaces`) | n/a | binding refused (`skill_workspace_unsafe`, state unbound); write refused `agent_skill_workspace_unbound`; the link's target folder stays empty |

Unit guards (`test/unit/agent-isolation-t19.test.ts`, 9 cases) cover the same rules on the gateway modules: the write-rule matrix,
resolveWorkspace (fresh, resume, changed, malformed record), real folders and a planted link, the launch (read-only 0400 package copies,
digest mismatch refused `skill_changed`, bad skill name and path refused), the executor (skill profile only for bound shell launches,
media and unbound launches unchanged), the script import graph, agent-control wiring and the unbound session.
