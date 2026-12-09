# Todo 15 attempt 2: progress (paused at main's safe-point request, command_seq 168)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (verified).
Attempt 1 is uncommitted and unchanged; in attempt 2 no product or test file was edited yet (only this file).

## Done (attempt 2)
- Read verify-attempt-1.json and verify-attempt-1/15-manual-qa.md. Target V1: a workflow node's load_skills bypasses the applied skill
  manifest. Inputs: verify-attempt-1/logs/v15-verify.contract.test.ts.txt cases V15-A4 (process) and V15-A4q (in-process): skill `v15-skill`
  in the world home's `.agents/skills`, marker `V15-SKILL-BODY-MARKER`, every model request body recorded.
- Disk before the clone: 35.6e6 KB free (>= 18 GiB). Shared E2 folder before: 91/91 stock, 91/91 revision-1, ZIGMINI-MODIFIED.md e2d89492...
- Kept engine-clone temp root for resume: `$TMPDIR/t15b-root` (stock APFS clone + revision-3 build
  `zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3`, 91/91; read tree `read` = revision 3 + candidate t02..t15, 64/64;
  `scratch/apply.ts`, `scratch/*.txt`; run marker `marker`).
- Root cause (confirmed by code path; E2 + candidate omo-task.js, one line, 0-based offsets): the DAG skill materializer `zre` (1142335)
  calls `Fre` (1141993) -> `Lre`, which loads each `load_skills` entry with the engine loader; `w6` prepends the SKILL.md bodies to the
  node's effectivePrompt with no check. The only governed check is the task tool's `P6` (952000, t14 hunk
  `zgwSkillRefusal=(...)(governed(n) ? agentLineage.skillRefusal(n, a.skills) : undefined)`). Every DAG path uses the one materializer the
  session wiring builds at 1167002 (`h=t=>zre({store:m,cwd:e.engine.runtime.cwd(),loadSkills:e.engine.loadSkills})(t)`): start
  (~1069233), amend (~1073071), retry-with-prompt `pne` (~1113132 -> amend).

## Resumed (main command_seq 169) and finished

All owed steps done on the final bytes; no test was cut off by the update (none was running at the safe point). See H.md, F.md, A.md, mutation.md,
cleanup.md, doneclaim.json. Status: done; uncommitted.
