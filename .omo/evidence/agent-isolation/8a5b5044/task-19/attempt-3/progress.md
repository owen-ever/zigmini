# Todo 19 attempt 3 progress

Input: verifier st_01a2272b, task-19/verify-attempt-2.json (needs-fix, high): F6 (high), F2-R (low), F1-FO and PP (info). F1, F3, F4, F5 and
most of F2 confirmed; kept. Owned root ~/Developer/zigmini-gateway-wt/.t19c-root (OWNER marker); rev-3 and rev-7 engines rebuilt there from the
read-only shared stock (shared folder digest before: fe02032d9c0e04aa). Model claude-opus-5-5.

## F6 cause (code flow, confirmed before the change; reproduction below)
- The peer's write/edit/read tools (agent-collaboration-files.ts CollaborationSnapshots.install) map `outputs/...` to the request's
  `outputRoot()` (`<agents>/.collaboration/work/<agent>/<epoch>/<request>`). Nothing else did:
- agent-control's restricted executor: `copyIn` copied the whole knowledge folder (public outputs included) and `publish` wrote every
  released file into `<agent>/knowledge/<parts>` through pathDenial; `workspace()` gave the knowledge-side run folder. No peer redirect.
- task-control's peer ban on bash/eval/task covers main sessions only (`collaboration = isMain ? ... : undefined`), so a registered peer runs them.
- A task child is opened with `noExtensions` (omo-task.js $W); its built-in write/edit/read are made in bootstrap.js with only the inherited
  file policy (t14), which allows public outputs; engine file policies only allow or deny, they cannot redirect.
- The code tools (CodeProject.apply) edit knowledge files in place; for a peer that is public too (not in the verifier's list).

## F6 fix (one decision: a peer request's output binding)
`CollaborationSnapshots.peerOutputs()` is the request's binding: its private root and a fenced writer (outputs/ only, the skill workspace
rule, refused once the request closed or is blocked; bound to the request current when taken, so there is no window). Every write path of a
peer request turn uses it:
- write/edit tool: unchanged (already the request outputs).
- restricted executor: `copyIn` of a peer launch copies source/notes/MEMORY.md and the request's own outputs (never public outputs) and returns
  the request's publisher; the release publishes only through it (agent-execution.ts: `copyIn` may return the launch's `Publish`).
- eval: its tool.bash takes the executor path above; its tool.write takes the write tool.
- task children: agent-control installs a provider (`installChildFileOperations`); the engine (t19 patch: dispatch.js
  `agentChildFileOperations`, bootstrap.js) gives a governed in-process child, when it starts, read/write/edit operations from its nearest
  live governed ancestor's provider: `peerFileOperations` maps the knowledge folder's outputs/ to the request's outputs and refuses any
  other write.
- skill workspace: the same logical path inside the request outputs (write tool, launch cwd and release all resolve there).
- code tools: a peer request's code-tool write is refused (`agent_code_peer_write_refused`), no public fallback. Decision point for the
  orchestrator: map the code project onto the request outputs instead (larger change).

## F2-R
The registry contract derives its expectations from vocabularies independent of the requirement module: every `subagent_type` value in any
registered skill's bound texts and every tool of the gateway catalog, and checks each skill's bound texts against the requirement. Named
facts added: visual-qa children include librarian, visualize tools include show_html_page.
Proof on scratch copies: M3 (librarian dropped from CHILD_TYPES) fails `Expected to contain: "librarian"`; M5 (show_html_page dropped from the
tool vocabulary) fails `Expected to contain: "show_html_page"`; the real tree passes.

## F5 correction
qa-index rows QA-T19/files-data:D10 and QA-T19/collaboration:G11 now state the post-fix result and point to attempt-3/F6.md.

## Interim results (before the operator's answer; not the final gates)
| Check | Result |
| --- | --- |
| F6 fail-first (f6-pre-2, current tree before the fix) | shell: public `outputs/.skill-workspaces/<run>/.omo/plans/peer-bash.md` and `outputs/t19-peer-plain.md`, private none; child: public `outputs/t19-peer-child.md`, private none; write tool: private (pass) |
| F6 post-fix (f6-post-2) | 3/3 pass: shell and child write only the request outputs (workspace plan and plain output), public outputs unchanged |
| F2-R | M3 and M5 fail the registry test; real tree passes |
| tsc | exit 0 |
| light units (33 files: t05/t07/t12/t14/t19 guards, agent-control, collaboration and execution units) | 484/0 |
| t19 guards (15, incl. 3 new F6 guards) | 15/0 |
| targeted contracts (workspace 11, registry/QA-S 33, gaps-engine, f3, native/process children, subtask inheritance, tool isolation, terminal handles) | 102/0 |
| mutation | not run yet: the mutation slot is held by another work's run (over 40 minutes); it runs in the final gates |

## Operator decision: conditional skills: F/A only, operator decision 2026-11-30 (card 648013d8)
Answer "(나) F/A만으로 인정". x-search and memory-discipline keep their F/A cases only; no H case is added. Reason: x-search registers only
when an xAI credential exists, and memory-discipline only from the memory extension's identity repository; neither registers in a registered
agent's session in the harness, and tests use no real credentials. QA-S note: attempt-3/QA-S.md. qa-index rows QA-T19/S27 and QA-T19/S31 updated.

## Recorded only (not changed)
- PP: provider-process flake rate differs between trees (verifier: final trees 14/25, PRE 2/15); the test loads no changed code into its engine.
- handoff-hint StaleExtensionContextError timing errors in the unit batch (also on HEAD 39bcd9d2).
- F1-FO: the broker falls back to the host only when it cannot name its session (ctx is always passed today).

## Final gates (attempt 3, on the final bytes; last code edit: the peerOutputs guard, then tsc and the t19 units)
Two late fixes before these gates, each verified: (1) engine-boundary unit failed on my own code (the engine registry key in
agent-collaboration-files.ts); installChildFileOperations moved to src/engine/restricted-execution.ts beside installRestrictedExecution
(re-exported through agent-execution.ts like it). (2) The code-tool peer refusal had no test; added agent-code-tools.contract case
"T19-A peer code write" (fail-first on a clone without the check: rename applied to 2 public files; post-fix refused, 0 changed) and a
peerOutputs unit guard + mutation region.

| Gate | Result | Log (logs/) |
| --- | --- | --- |
| tsc (env -i) | exit 0 | tsc-final |
| units, 371 files (all except timing-sensitive) | 6093 pass / 3 fail; the 3 are the pre-existing handoff-hint StaleExtensionContextError from the shipped rev-7 engine's timer, charged by bun to the bug-402 tests running at that moment (attempt 2: same 3 errors at attachment-pdf-budget, also on HEAD); merge-check.test.ts alone 17/0 | units-final2, b402-alone2 |
| units after the later guard edits | engine-boundary + t19 + agent-control 58/0; t19 16/0 | units-fix2, units-t19-final |
| timing-sensitive units alone (5) | 8/0, 9/0, 28/0, 35/0, 21/0 | timing-* |
| contracts C1 (15 files, T10 inputs) | 71/0 | C1-final |
| agent-code-tools alone (final bytes, T10 inputs: sg 0.45.0 sha256 92b5c91b..., TypeScript 6.0.3) | 4/0 (incl. peer code write) | code-tools-final |
| contracts C2 (14 files) | 104/0 | C2-final |
| contracts C3 (14 files: other call-path + collaboration-292 contracts, incl. skill workspace 11 and registry/QA-S 33) | 78/0 | C3-final |
| timing-sensitive contracts alone (3) | 2/0, 2/0, 13/0 | timingc-* |
| rev-7 policy-gate + registry | 2/0 | rev7-final |
| ownership x3 | 48/0 | own-final |
| known failures (6 files) | 11/19, same 19 names as attempt 2 (0 new, 0 gone) | known-final |
| plan QA on a fresh scratch copy | 46/0 | planqa-final |
| task-16 probes (verify5 + t16z-hub, on the scratch copy) | 16/0 | t16-probes |
| todo-17/18 contracts (goal-wake, goal-wake-hub, agent-stop-evidence, work-stop-evidence) | pass in C1/C2 | C1-final, C2-final |
| mutation, fresh seed 1480652442 | 92/92, 0 survivors, 0 excluded | mut-final, mutation.md |
| candidate manifest re-derive | 83/83, 0 unlisted, sha256 06dbcc48...; shipped manifest and compat.json unchanged | - |
| shared engine folder | fe02032d9c0e04aa / 63344 files, same as before | - |
| temp-index scan | doneclaim.json | - |
