# Task 14 progress (native child, resume and grandchild under the parent's current ceiling)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t14, branch feat/agent-isolation-8a5b5044-w3-t14, HEAD 5815ff35 (verified before the first edit). Uncommitted.

## Engine used

- Shared E2 root ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 only read: 91/91 revision-1 patched hashes on omo/5.1.79-zgw, 91/91 original hashes on omo/5.1.79, ZIGMINI-MODIFIED.md sha256 e2d894921e308d76... (before; after: see cleanup.md).
- Owned temp root `$TMPDIR/t14-1px9gymt`: the stock omo/5.1.79 APFS-cloned (`cp -cR`) into `zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79`, then `bun test/fixtures/contract-engine.ts` (the repository's builder, `buildPatched`) built the shipped revision 3 `5.1.79-zgw.3` there.
- Every run: `AGENT_TOOL_ENGINE_SOURCE=<temp>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3`, `ZGW_CONTRACT_ENGINE_CACHE=<temp>/zgw-contract-engine`, no ZGW_OMO_BIN; `buildEngineClone` verifies the revision-3 hashes and applies the candidate patches per world.

## 5.1.51 -> 5.1.79-zgw (E2) mapping of the plan's engine references

| Plan (5.1.51-zgw.6) | E2 5.1.79 (revision 3 + candidate t02-t13), omo-ai/plugin/extensions/omo-task.js (one line, 0-based offsets) |
| --- | --- |
| `FW` (session create, offset 562519) | `DH` at 578251: `createAgentSession(e)` for an in-process child, `bindExtensions` print mode |
| `UW.startStaged` (564778) | class `LH` `startStaged` at 579914: `SessionManager.create(cwd, dir, { spawnedBy: { parentSessionId, rootSessionId, taskId } })` |
| `UW.resume` | `LH.resume` at 582389: `SessionManager.open(file)` (the header keeps spawnedBy), `CH` spec, `DH` |
| `zW` (564622, spec build) | `CH`/`MH` spec helpers before 578251; `yV`/`wV` (674700, 676100) build the start and resume specs from the task record |
| process path | `JJ` host-session open at 653600 (`client.open` with spawnedBy) and the child-process runner `buildSpawn` (`--spawned-by`) at 617622; mode decided by `ZY` in the manager start (800536) and the workpool request (726116) |
| load_skills | `P6` at 950118 (`loadSkills(names, cwd)` prepends skill bodies to the child prompt) |
| core | `core/agent-session.js` constructor (sessionManager at line 849 of the candidate source), `_expandSkillTokens` (5668), dispose (3885); `core/runtime/bootstrap.js` `bootstrapRuntime` (filesystem policy); `permission-system/dispatch.js` registries |

## Status

- Done: root cause (confirmed, F.md), patch t14, adapter fix, contract (9/0), unit guards (7/0), mutation (0 survivors), plan QA, call-path, todo 10 and
  known-failure groups, tsc, engine-boundary, cleanup (cleanup.md), DoneClaim (doneclaim.json). Not paused (disk and fseventsd fine throughout).
- One interruption: the first call-path run was killed by the 300 s eval-cell budget at agent-media-tools (exit 143, all earlier files passed); it was run again
  in full with a longer cell budget (contracts-B.log, 44/0). The interrupted run's leftover `zgw-contract-*` folder is in the Trash.
- Last step: the security scan through a temporary index, then the owned temp root to the Trash (reported in the final message).
