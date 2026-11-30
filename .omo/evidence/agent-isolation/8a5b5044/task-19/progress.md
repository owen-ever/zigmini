# Todo 19 progress (real skill workspace, restricted SDK, ULW artifact flow)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t19, branch feat/agent-isolation-8a5b5044-w4-t19 from 39bcd9d2 (wave-3 landing, contains origin/dev 54101fd7).
Model: claude-opus-5-5. Disk at start 85 GiB free. fseventsd RSS about 13 MB at start.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t19-root (OWNER marker inside): rev-3 engine build (omo/5.1.79-zgw.3), candidate read clone (read/), logs, scripts, probes.
Shared engine folder digest (find + stat size, sha256 first 16) before: fe02032d9c0e04aa, 63344 files.

## Design (decided from the code read; engine facts from the rev-3 + t02..t18 read clone)
- Facts: a managed agent's writes are limited to MEMORY.md, notes/ and outputs/ (agent-control writable()); any folder under outputs/
  is writable, so another run's folder is too. The restricted executor (todo 7) runs bash in a launch root holding a knowledge copy,
  cwd = the root, PATH=/usr/bin:/bin, no script runtime and no skill package: the ulw-plan scaffold (node/bun script) cannot run.
  QuickJS cells have no env() and no module loader, so the DAG SDK import of the dag-library/mass-ulw skills fails.
  The native plan gate counts a read/write of a path ending in .omo/plans/<x>.md (omo-task.js Fae) and forces the plan-reviewer prompt
  to that path; a plan-reviewer/plan-consultant child has only read/find/grep/ls/bash/lsp tools (CH allowlist) and runs its bash in its
  live parent's restricted executor (todo 14), whose release publishes outputs: the reviewer can write through bash.
- Gateway: agent-control issues one workspace binding per session application with bound skills: runId (random, persisted as the
  session entry zgw.skill_workspace with the manifest digest), real folders knowledge/outputs/.skill-workspaces/<runId>/.omo/{plans,drafts,
  evidence,ulw-research} made without following links. A resumed session with the same manifest digest gets the same runId; a changed
  digest leaves the session without a workspace. Writes under outputs/.skill-workspaces/ are allowed only inside the current binding's
  .omo areas (plans/drafts: .md only); another run, an unbound or changed session and anything else are refused. The general knowledge
  write boundary is unchanged. A peer's binding is the same logical path in its request-private outputs; no request-private root means
  no workspace (never public outputs).
- Executor: bash/monitor launches of a bound session start in the workspace copy (cwd), get the bound skill packages as read-only copies
  (digest-checked against the manifest; a changed skill is left out) under <root>/.skill-packages, and a script runtime (the engine's
  own bun, profile parameter SCRIPT_RUNTIME). A read-only launch (plan-reviewer/plan-consultant child) publishes nothing.
- Engine t19 (candidate only; design as first drafted, narrowed in the post-fix iteration below): senpi-codemode gives a governed
  QuickJS cell env() for the approved SDK roots only and a module loader that serves only the approved, digest-pinned import-free SDK
  modules (dag sdk.js); any other specifier is refused. The drafted omo-task.js/dispatch.js read-only rule for plan-reviewer/
  plan-consultant was dropped: the engine's own tool contract already keeps them read-only (see post-fix iteration). The final patch
  touches 7 senpi-codemode files only.

## Fail-first on the pre-fix tree (real bridge, Hub and candidate engine t02..t18; logs in the owned root, filtered copies in logs/)
- run 1 and 2 invalid (test defects: a managed agent runs shells only inside eval cells; one conversation per agent; trash stand-in not set).
- run 3 (reference): H plan: no workspace, scaffold "" exit 127, plan-reviewer denied (no plan touched); H research: `env is not defined`;
  A: write into another run's folder accepted (Successfully wrote); F scripts: no runtime (exit 127); F/A: C (no skill) wrote under
  .skill-workspaces; A grant: no requirement record (task "not found").
- peer (pre-fix copy of HEAD + new tests): no workspace issued, the peer wrote into another run's folder (attack succeeded).

## Post-fix iteration (root causes, each confirmed by a run)
- post-fix 1: launch package copies empty: (a) bindSkill bound only markdown-declared files, not package scripts named by
  "<skill-root>/scripts/x.mjs" / "$SKILL_DIR/scripts/x.mjs" nor their imports; (b) commandSkills took the command's sourceInfo.baseDir,
  which is the discovery root (agentDir/skills), as the package folder. Fixed: skill-root references and the relative import graph of bound
  scripts are bound; the package folder is the skill file's folder.
- post-fix 3: bundled plugin skills (ulw-plan, ulw-research, dag-library) were "unavailable": at session_start the command list holds
  the user and builtin skills but not yet the plugin's (resources_discover runs later; diag get_commands at the first turn lists them).
  todo 5's bindFrom bound once from that partial list. Fixed: bind from the command list only when it names every allowed skill, else
  at the first turn's final skill list.
- post-fix 4: report-tools.mjs killed (signal 9): Bun aborts when the sandbox denies the system ICU time zone data
  (/private/var/db/timezone/.../icutz44l.dat; reproduced outside the engine under the same profile). The skill profile also reads that folder.
- the plan-reviewer child is read-only by the engine's own contract: its bash is the gh/curl request broker (`program` enum, no shell)
  and it has no write tool (observed: "Validation failed for tool bash", "Tool write not found"); no engine rule added for it.
- post-fix 6: all 7 contract cases pass (logs/post-fix-contract-6).
- Unit sweep 1 (161 files): 3215/2; the 2 were todo 5 cases: deferring the whole binding reported `pending` instead of `unavailable`/
  `untrusted`, and dropping baseDir lost the "body outside its declared root" check. Fixed: bind at session_start as todo 5 did; the first
  turn's final list rebinds once when an allowed skill that was unavailable has registered since; the workspace is issued from a complete or
  final binding; baseDir is the containment check, the skill file's folder is the package. Units t05/t19/control/execution 108/0.
- Contract run 7 (after that change): 7/7 pass. Mutation runs 1-4 each left survivors that named real gaps; guards and code shapes fixed
  (mutation.md). Mutation run 5 (every candidate): 68/68, 0 survivors, 0 equivalent.

## Final gates (after the last code edit, about 10:48Z; filtered copies in logs/)
- tsc --noEmit: exit 0. Unit sweep (161 files): 3217 pass, 0 fail. Re-derive: 16 patches, 83 files, 83/83 original and patched match.
- Mutation run 5, seed 576945027: 68/68 killed, 0 survivors, 0 equivalent.
- Contracts A (15 files, T10 inputs set): 53 pass, 0 fail (run contracts-final-A2; the first A run's log was found empty with exit=0
  in its meta, cause not established, so that run is not counted). agent-code-tools alone with T10 inputs: 3/0.
- Contracts B (15 files): 116 pass, 2 fail: agent-research web on/off, `SyntaxError: Export named 'BatchStoreMissingError' not
  found in module '@earendil-works/pi-agent-core'`. Reproduced with only attachment-engine + agent-research in one process on the
  final tree (25/2) and on the pre-fix copy of 39bcd9d2 (25/2, same error): pre-existing and order-dependent, not from todo 19.
  agent-research passes in the plan QA command.
- rev-7 policy-gate + registry: first run 0/2 (harness input: run.sh pinned AGENT_TOOL_ENGINE_SOURCE to the rev-3 build, so the
  shipped-manifest hash check failed); re-run with the rev-7 cache engine: 2/0.
- Ownership contract x3: 48 pass, 0 fail. Known-failure group: 11 pass, 19 fail; the 19 names equal the reference (new 0, gone 0).
- Plan QA command on a fresh scratch copy of the final tree: 46 pass, 0 fail.
- Shared engine folder after: fe02032d9c0e04aa, 63344 files (unchanged).
- Temp-index scan: see doneclaim.json and the final report.
- Cleanup: cleanup.md.
