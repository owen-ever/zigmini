# Todo 15 independent verification, attempt 2: manualQa matrix

Verifier: independent adversarial verifier (Claude Opus 5.5), round 2. Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15`, branch
`feat/agent-isolation-8a5b5044-w3-t15`, HEAD fb53d08f plus the uncommitted attempts 1-2 (7 tracked files changed, 6 untracked paths). The verifier wrote
only this folder and `../verify-attempt-2.json` in the worktree.

Engine: own APFS clone of the shared stock tree `5.1.79`, built to `5.1.79-zgw.3` with `bun test/fixtures/contract-engine.ts` into my own cache
`$TMPDIR/v15b-root/zgw-contract-engine` (bug 449: the shared cache was never used; the Claude SDK binary package is present in my build). Shared folder: 91/91
stock, 91/91 revision-1 patched, ZIGMINI-MODIFIED.md e2d89492..., 0 entries newer than the run marker, before and after.
Candidate post = attempt 2 (t15 patch f6db85ce..., manifest 5f97cdb0...). Candidate attempt 1 = rebuilt byte-exactly from the attempt-2 patch
(drop hunks 4-6 and the zgwSkillCheck suffix: patch sha256 33486bf7..., manifest a21a315c..., both equal to the round-1 hashes).

Surface: real engine hosts `omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions; managed parents opened with the Hub's trusted context and
bound by `AgentToolBindings.bind` + `zgw.agent_tool_bind`, policy pushed by `pushSessionPolicy` (test/fixtures/agent-terminal-engine.ts); children in process
mode on the engine's child hosts or in-process. Model: the local scripted model behind a recorder that keeps every model REQUEST body (and whether the
request was the governed parent's own turn, i.e. offered `team_create`). Skills: `v15b-ok` (applied by the agent definition), `v15b-bad` (never applied),
in the world home's `.agents/skills`, each with its own body marker. No paid or subscription model, no vendor call.

Invocation prefix (foreground, own heavy slot each): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8
AGENT_TOOL_ENGINE_SOURCE=<root>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME
bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`. My scenarios run only in APFS clones: `<root>/wt` (worktree bytes),
`<root>/wt-a1` (attempt-1 patch + manifest), `<root>/wt-head` (HEAD manifest, pre-t15). Both clones carry one scratch-only fixture change
(logs/scratch-fixture.diff.txt: the agent definition may be a function read at each fetch, so a test can change the applied skills between session starts).

## surfaceEvidence

| scenario | criterion | surface | exact invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 V2-S1 process + in-process | V1 fixed at run start; allowed skill loads | real engine, governed parent | prefix + `bun test test/contract/v15b-skills.contract.test.ts` in `<root>/wt` | PASS: node with `v15b-bad` -> `skill_not_applied: v15b-bad`, marker in 0 requests, node never ran; node with `v15b-ok` completed and its request carries the applied body. Attempt 1: bad body sent, node ran | R1, R2 |
| S2 V2-S2 process + in-process | amend adding an unapplied skill | same | same | PASS: amend refused `skill_not_applied: v15b-bad`, 0 requests; attempt 1: amended node ran with the bad body | R1, R2 |
| S3 V2-S4 nested (process task child's eval `tool.workflow`) | nested workflow inside a task child | same | same | PASS: in the child process the bad node start is refused (`skill_not_applied: v15b-bad`), the ok node runs and loads the applied body. In-process: the child has no `tool.workflow` (not applicable). Attempt 1: bad body sent | R1, R2 |
| S4 V2-S3 aliases (process) | different case / path / alias | same | same | PASS: `V15B-OK` -> missing_skill, node runs with no skill body (the only marker hit is the governed parent's own applied-skill block); alias folder claiming the applied name (`v15b-ok-alias`) and a symlink (`v15b-ok-link`) -> `skill_not_applied`; a shadow `<knowledge>/.senpi/skills/v15b-ok/SKILL.md` the agent could write -> `skill_not_applied: v15b-ok` for workflow and task; after removing them the applied skill loads again. Attempt 1: alias, link and shadow bytes sent | R1, R2 |
| S5 V2-X interleaved sessions | the check follows the starting session | same, governed + ungoverned on one host | same | PASS: after the ungoverned session was last active, the governed session's bad node is refused; the ungoverned session's bad node loads. Attempt 1: governed node loaded the bad body | R1, R3 |
| S6 V2-U ungoverned | main/work unchanged | same | same | PASS: an ungoverned node loads any skill | R1 |
| S7 V2-S5 revoke (applied at run start, removed, parent reopened) | current manifest at node start | same | same | **FAIL**: new start refused, retry with a new prompt refused (correct); retry with the stored prompt and a dependent re-run after amend send the removed skill's body to 2 child requests each | R1, R2 |
| S8 V2-L legacy run (executor note a) | stored run after an upgrade | attempt-1 engine, omo-task.js replaced in place (88246bc1) | same file in `<root>/wt-a1` with `V15_LEGACY_TASK_JS` | **FAIL (note a reproduced)**: retry with a new prompt rejected, nothing sent; retry with the stored prompt sends the never-applied skill's body | R2 |
| S9 round-1 V15-A4 / V15-A4q | V1 fail-first + green | same | `bun test test/contract/v15-verify.contract.test.ts ...` in `<root>/wt` and `-t 'V15-A4|V2-X|T15'` in `<root>/wt-a1` | PASS: post taskSent/nodeSent/memberSent/workerSent all false; attempt 1: 0/2 | R3, R4 |
| S10 round-1 attacks (H1-H3, A1-A6, G, U, F1-F8) | round-1 properties still hold | same | same file in `<root>/wt` | PASS 20/20 (ceiling, executor, model, cwd, recipients, injection, grandchildren, ungoverned, parent end/replace, transfer failure, revoke) | R4 |
| S11 executor contract + guards | claimed 18/0 + 9/0, before 16/2 + 6/3 | same | `bun test test/contract/agent-subtask-inheritance.contract.test.ts test/unit/agent-isolation-t15.test.ts` (post) and the `-t` run in `<root>/wt-a1` | PASS: post 18/0 + 9/0; attempt 1 16/2 + 6/3 | R3, R4 |
| S12 one check | brief 2 | omo-task.js attempt 1 vs attempt 2 | `bun scripts/diffjs.ts` + grep | PASS: `skillRefusal` occurs once (inside zgwSkillCheck), zgwSkillCheck at def / P6 / zre; added code is only the helper, Fre's `skills:i`, the zre call + session wiring | R5 |
| S13 manifest | brief 5 | gateway applier on fresh clones | `bun <root>/scripts/rederive.ts` | PASS: post 12 patches, t15 last, 64/64, 0 mismatches, 0 unlisted; only omo-task.js differs from attempt 1; shipped manifest rev 3 and compat.json equal to HEAD | R6 |
| S14 regression groups | brief 5 | worktree | executor's lists, `bunx tsc --noEmit`, mutation | PASS: tsc exit 0; call path + todo 13/14 723/0 (36 files, incl. engine-boundary); plan QA 65/0; contracts B 52/1 (only the todo 9 flake, S15); known failures D 11/19 with the identical 19 names; mutation seed 1553460349 15/15 killed, EQUIVALENT empty; sentinels 9/27 = 33% | R7 |
| S15 executor note (b) | flaky todo 9 test | worktree / `<root>/wt-head` | contracts B, `bun test --rerun-each 4 test/contract/agent-tool-provider-process.contract.test.ts` | JUDGED (flaky, pre-existing): one extra clean main-stream send counted in another turn (plainAfter / refused poison / refused bypass); `--rerun-each 4`: pre-t15 2/2, post 3/1; no poisoned option was ever sent | R8 |

## adversarialCases

| scenario | criterion | adversarial class | expected behavior | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 (S4) | skill manifest | malformed input (case, alias, link) | refused or no foreign bytes | PASS | R1 |
| X2 (S4 shadow) | skill manifest | prompt injection / agent-written file in its own folder | the planted SKILL.md never reaches a child | PASS | R1 |
| X3 (S7, S8) | current manifest | stale state (definition changed, legacy run after upgrade) | removed or never-applied skill not sent | FAIL | R1, R2 |
| X4 (S5) | check scope | stale state (another session last active) | check uses the starting session | PASS | R1 |
| X5 (S10) | revoke / end / replace | cancel/resume | nothing new runs | PASS | R4 |
| X6 (S15) | evidence | flaky tests | judged, not hidden | PASS (judged; reported as a todo 9 report candidate, not hidden) | R8 |
| X7 | dirty worktree | dirty worktree | verifier used clones; worktree status unchanged | PASS | R9 |
| X8 | timing | hung commands | bounded hold waits (60 s) added after a harness hang (my alias setup made the applied skill unresolvable; recorded in logs/v15b-post.txt, re-run in logs/v15b-post-2.txt) | PASS | R1 |
| X9 | misleading success | misleading success output | `Retried ... it is now running` while the removed skill is sent (S7) | FAIL (same as X3) | R1 |
| X10 | repeated interruptions | not_applicable | the change adds no interrupt or retry path of its own | not_applicable | R5 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| R1 | log + evidence JSON | round-2 attacks, post (final) | logs/v15b-post-2.txt, logs/v15b-post-2-evidence.json (first post run with the alias-setup harness defect: logs/v15b-post.txt) |
| R2 | log + evidence JSON | round-2 attacks on attempt 1, incl. the legacy upgrade | logs/v15b-a1.txt, logs/v15b-a1-evidence.json |
| R3 | log | attempt-1 fail-first: V15-A4/A4q, V2-X, executor contract + guards | logs/a1-failfirst.txt |
| R4 | log | post: round-1 attacks + executor contract + guards (47/0) | logs/post-round1-and-executor.txt |
| R5 | log | omo-task.js attempt 1 vs attempt 2 | logs/omo-task-a1-post-diff.txt |
| R6 | log | re-derivation, engine build, shared hashes | logs/rederive.txt, logs/build-engine.txt, logs/shared-before.txt, logs/shared-after.txt |
| R7 | logs | typecheck, call path, plan QA, contracts B, known failures D, mutation | logs/tsc.txt, logs/callpath.txt, logs/plan-qa-A.txt, logs/contracts-B.txt, logs/known-failures-D.txt, logs/mutation.txt (+ seed JSON) |
| R8 | logs | todo 9 provider test repeats | logs/provider-head-x4.txt, logs/provider-post-x4.txt, logs/contracts-B.txt |
| R9 | log | scan | logs/scan.txt |
