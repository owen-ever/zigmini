# Todo 15 independent verification, attempt 3: manualQa matrix

Verifier: independent adversarial verifier (Claude Opus 5.5), round 3, resumed after the disk pause (main command_seq 205). Worktree
`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15`, HEAD fb53d08f plus the uncommitted attempts 1-3 (t15 patch ea524596..., 7 hunks; candidate manifest
a141dc09...). The verifier wrote only this folder and `../verify-attempt-3.json` in the worktree.

Engine: own APFS clone of the shared stock `5.1.79`, built to `5.1.79-zgw.3` with `bun test/fixtures/contract-engine.ts` into my own cache (bug 449; the Claude SDK
binary package is present). Shared folder 91/91 stock, 91/91 revision-1 patched, ZIGMINI-MODIFIED.md e2d89492..., 0 entries newer than the marker, before and after.
Fail-first trees rebuilt byte-exact from the attempt-3 patch: attempt 2 (patch f6db85ce..., manifest 5f97cdb0...) and attempt 1 (33486bf7..., a21a315c...).

Surface: real engine hosts `omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions; managed parents opened with the Hub's trusted context, bound by
`AgentToolBindings.bind` + `zgw.agent_tool_bind`, policy pushed by `pushSessionPolicy` (test/fixtures/agent-terminal-engine.ts, whose agent definition can be a
function read at each fetch, so a test changes the applied skills between session starts); children in process mode on the engine's child hosts or in-process.
Model: the local scripted model behind a recorder of every REQUEST body (child vs the governed parent's own turn). Skills `v15b-ok` (applied) and `v15b-bad` (never
applied) in the world home's `.agents/skills`, each with a body marker. "Removed" = the definition's skills list emptied and the parent closed, reopened on its
session file and re-bound. No paid or subscription model, no vendor call.

Invocation prefix (foreground, own heavy slot each): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own build>
ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`. My scenario
files run only in clones: `<root>/wt` (worktree bytes), `<root>/wt-a2`, `<root>/wt-a1` (copies: logs/v15c-skills.contract.test.ts.txt; round 1:
../verify-attempt-1/logs/v15-verify.contract.test.ts.txt).

## surfaceEvidence

| scenario | criterion | surface | exact invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 V3-S5 process | removed skill: retry (stored prompt), dependent after amend; re-apply | real engine, governed parent, process | prefix + `bun test test/contract/v15c-skills.contract.test.ts ...` in `<root>/wt` (post) and `<root>/wt-a2` (`-t 'V3-S5|V3-R|T15'`) | PASS: attempt 2 sends the removed skill to 2+2 child requests; attempt 3: new start refused, retry -> node a start_failed `skill_not_applied: v15b-ok`, b after amend start_failed, 0 child requests, run settled; re-applied: retry loads (2) | R1, R2 |
| S2 V3-S5 in-process | same | in-process | same | PASS (attempt 2: 2+2; attempt 3: 0; re-apply loads 3) | R1, R2 |
| S3 V3-R in-process | removed while node x (which loaded the skill) runs; resume, then retry | in-process | `-t 'V3-R|V3-D'` in both trees | PASS: resume marks x failed (no relaunch); retry: attempt 2 sends the skill to 4 child requests (x and b); attempt 3: x start_failed, b skipped, 0 | R3, R4 |
| S4 V3-D in-process | removed between two dependent nodes (x without the skill runs, b with it waits) | in-process | same | PASS: attempt 2: x completes, b sends the skill (2); attempt 3: x completes, b start_failed, 0 | R3, R4 |
| S5 V3-R process | same as S3, process | process | same | PASS: attempt 3 refuses x at launch (`skill_not_applied`), 0 sent. (Attempt 2: nothing sent either, because of C1) | R3, R4 |
| S6 V3-D process | same as S4, process | process | same, plus `-t 'V3-D process'` in `<root>/wt-a1` | NOT APPLICABLE to the launch check: x (no skill) is refused `agent_child_model_outside_parent` on all three trees before b can launch (finding C1); 0 sent | R3, R4, R5 |
| S7 V3-L legacy | a run stored by the attempt-1 engine with a never-applied skill, engine upgraded in place | real engine, omo-task.js replaced, host restarted | `V15_LEGACY_TASK_JS=attempt2=...,attempt3=...` `-t 'V3-L'` in `<root>/wt-a1` | PASS: upgraded to attempt 2: plain retry sends the skill (2); upgraded to attempt 3: node failed, 0, run settled | R6 |
| S8 round-2 cases (V2-S1/S2/S3/S4/X/U) | start-time check, aliases, nested process child, session scope, ungoverned | real engine | full file in `<root>/wt` | PASS 8/8 | R1 |
| S9 round-1 attacks (20) | ceiling, executor, model, cwd, recipients, injection, grandchildren, revoke, parent end/replace, transfer failure | real engine | `test/contract/v15-verify.contract.test.ts` in `<root>/wt` | PASS 20/20 | R1 |
| S10 executor contract + guards | claimed 18/0 + 10/0, guards before 9/1 | same | `agent-subtask-inheritance` + `agent-isolation-t15.test.ts` | PASS: post 18/0 + 10/0; attempt 2 guards 9/1 (the launch guard) | R1, R2 |
| S11 one check, no bypass | brief 2 | patched omo-task.js | static audit (python scan of every child start) | PASS: zgwSkillCheck only; node children start only via Nte/Rne -> session Proxy -> zgwLaunch | R7 |
| S12 manifest | brief 4 | gateway applier on fresh clones | `bun rederive.ts` | PASS: 12 patches, t15 last, 64/64, 0 mismatches; only omo-task.js differs from attempt 2; shipped manifest rev 3 and compat.json equal to HEAD | R8 |
| S13 regression groups | brief 4 | worktree | executor's lists; `bunx tsc --noEmit`; mutation | PASS: tsc 0; call path 724/0 (engine-boundary incl.); plan QA 65/0; contracts B 53/0; known failures D 11/19 (the 19 names identical to todo 14's set); mutation seed 1394722063 16/16, EQUIVALENT empty; sentinels 36% | R9 |

## adversarialCases

| scenario | criterion | adversarial class | expected behavior | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 (S1-S5) | current manifest at launch | stale state (definition changed after materialization) | removed skill never sent | PASS | R1, R3 |
| X2 (S3, S4) | resume | cancel/resume (parent ends mid-run, run resumed) | nothing removed is sent on resume or retry | PASS | R3 |
| X3 (S7) | legacy run | stale state (run stored before the check) | never-applied skill not sent after upgrade | PASS | R6 |
| X4 (S1) | O4 | misleading success output | refusal visible | PASS with note: the tool first answers `Retried a ... it is now running.`; the node then fails `start_failed: skill_not_applied` and the run settles failed | R1 |
| X5 (S11, C2) | launch check | malformed state (node missing in checkpoint, no session id) | fail closed | NOT RUN: fail-open by construction, no input reaches it (every launch in every run found its node) | R7 |
| X6 (S8 X, S3) | session scope | stale state (another session last active) | the starting session's manifest decides | PASS | R1, R3 |
| X7 (S9) | round-1 classes | prompt injection, cancel/resume, transfer failure | unchanged | PASS | R1 |
| X8 | flaky tests | flaky tests | the known todo 9 flake judged, not hidden | PASS: it passed in this round's contracts B (53/0) | R9 |
| X9 | dirty worktree | dirty worktree | clones only; status unchanged | PASS (13 lines before and after) | R10 |
| X10 | repeated interruptions | repeated interruptions (two reopens in one run, V3-R/V3-D) | nothing sent, run settles | PASS | R3 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| R1 | log + evidence JSON | post: round-2/3 file + round-1 file + executor contract + guards (62/0) | logs/post.txt, logs/post-evidence.json |
| R2 | log + evidence JSON | attempt-2 fail-first (V3-S5, executor, guards) | logs/a2-failfirst.txt, logs/a2-evidence.json |
| R3 | log + evidence JSON | V3-R / V3-D after the change | logs/post-rd.txt, logs/post-rd-evidence.json |
| R4 | log + evidence JSON | V3-R / V3-D on attempt 2 (final form; first form logs/a2-rd-1.txt) | logs/a2-rd.txt, logs/a2-rd-evidence.json |
| R5 | log | C1 on the attempt-1 tree | logs/a1-resume-model.txt |
| R6 | log + evidence JSON | legacy upgrade to attempt 2 and to attempt 3 | logs/legacy.txt, logs/legacy-evidence.json |
| R7 | log | static audit | logs/child-start-audit.txt, logs/omo-task-derivation.txt |
| R8 | log | re-derivation, engine build, shared hashes | logs/rederive.txt, logs/build-engine.txt, logs/shared-before.txt, logs/shared-after.txt |
| R9 | logs | tsc, call path, plan QA, contracts B, known failures D, mutation | logs/tsc.txt, logs/callpath.txt, logs/plan-qa-A.txt, logs/contracts-B.txt, logs/known-failures-D.txt, logs/mutation.txt (+ seed JSON) |
| R10 | log | scan | logs/scan.txt |
