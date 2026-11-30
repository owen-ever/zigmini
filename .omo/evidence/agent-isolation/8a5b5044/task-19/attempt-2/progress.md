# Todo 19 attempt 2 progress

Input: verifier st_01a2272b, task-19/verify-attempt-1.json (needs-fix, high) and verify-attempt-1/task-19-manual-qa.md.
Scope: F1 (high) reviewer/consultant broker outside the parent's restricted executor; F2 (medium) 31-skill map checked against the real
5.1.79 registry plus QA-S-<skill>-H/F/A cases; F3 (low) prompt fingerprint after the first-turn rebind; F4 (info) DAG SDK for cells
without a skill that needs it; F5 qa-index.json rows. Everything the verifier confirmed must keep holding.
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t19 (HEAD 39bcd9d2, todo 19 uncommitted). Model claude-opus-5-5.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t19b-root (OWNER marker). Engines built there from the read-only shared stock
(…/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79): rev-3 (patch folder of 5a774c7f) 5.1.79-4bd5aba13b689e01,
rev-7 (worktree patches) 5.1.79-a08207ad32a97e5e. Disk 78 GiB free at start; fseventsd RSS about 15 MB.

## F1 cause (code flow, candidate engine rev-3 + t02..t19)
- omo-ai/plugin/extensions/omo-task.js `CH` builds a child's tools. For a curated agent type (`ha`: plan-reviewer, plan-consultant and the
  other read-only types) it drops the session's `bash` and adds `WW(t.cwd)`: a tool also named `bash`, "Read-only research".
- `WW.execute(toolCallId, params, signal)` validates the argv (`BW`: program curl or gh, read-only flags) and calls `ZW`, which runs
  `execFile(program, args, { cwd, env: { ...process.env, GH_PAGER, ... } })` directly in the engine process. It never asks the session's
  restricted executor, so it runs on the host with the bridge's environment (in production the operator's HOME, so gh would find the
  operator's credentials; by code, not exercised).
- The real bash (core/tools/bash.js, t07) asks `restrictedExecutor(ctx.sessionManager)`; a governed child without its own executor gets
  its live parent's (t14). The t14 inherited authority admits the child's call by its name `bash` against the parent's bash grant, so the
  broker is allowed by the grant of a shell whose limits it does not have.
- Reproduction (fail-first, below): new contract case "T19-A reviewer broker" on the tree before this attempt's product changes.

## F1 fix and results
- Engine (t19 patch, candidate only): dispatch.js lineage `restrictedLaunch(session, request)` (the session's restricted executor: its own, its live
  parent's, or the refusing one; undefined for an ordinary session) and omo-task.js `WW.execute` running the validated argv in that launch
  (`zgwLaunchedBroker`) and releasing it. omo-task.js is written as an `@@ replace @@` block (the repository's format for minified files); the
  first version repeated the whole minified line and the private-string check flagged the engine's own strings in it, fixed before the gates.
- Fail-first f1-pre: 1 connection, host gh 2.86.0 ran; parent 0. Post-fix (final bytes, C3-final): 0 connections, `gh: command not found`,
  curl denied like the parent's shell; parent 0; the reviewer still reads the plan. Details F1.md.

## F2, F3, F4, F5
- F2: requirement derived from the bound texts (src/agent/skill-requirements.ts), checked against the real registry, QA-S rows for all 32 entries
  (30 registered pass H/F/A; x-search and memory-discipline F/A only, not registrable in the harness). Real defect found and fixed on the way:
  bound scripts' extensionless and folder imports were not bound (moduleFile). Details F2.md, logs/table-diff.json.
- F3: `refreshFingerprint` after every binding. Details F3.md.
- F4: plan text says only the approved SDK of the selected skills: sdkRoots through the binding event, lineage and codemode gate. Details F4.md.
- F5: 47 todo-19 rows added to qa-index.json (crosswalk ids, QA-S per skill, verify-19:F1-F4).

## Fail-first on attempt-1 bytes (prefix copy; agent-control.ts and skill-requirements.ts rebuilt and sha256-equal to the attempt-1 DoneClaim)
workspace contract 7 pass / 2 fail (the SDK and reviewer-broker cases), registry contract fails to load (no registry-checked map), t19 guards 8/4
(requirements, imports, SDK roots, fingerprint).

## Final gates (code final at the patch-format fix; every run after it)
tsc 0; units 371 files 6093/0 plus 3 unhandled errors that are identical on HEAD 39bcd9d2 (StaleExtensionContextError from the shipped engine's
handoff-hint timer during attachment-pdf-budget; the file passes alone on both trees and reaches no changed file); timing files 5/5 pass; C1
70/1 (agent-tool-provider-process: an extra duplicate plain send in this batch; the same batch fails the same test on the attempt-1 bytes; the
file passes alone on both trees); C2 104/0; C3 (workspace + registry/QA-S) 42/0; rev-7 policy-gate + registry 2/0; ownership x3 48/0;
task-16 probes 16/0; known failures 11/19, same 19 names; plan QA on the fresh copy 46/0; mutation final seed 2024461350 73/73; re-derive
83/83 (manifest 73f58da2...); shipped manifest and compat.json unchanged. Scan: doneclaim.json and the final report.
