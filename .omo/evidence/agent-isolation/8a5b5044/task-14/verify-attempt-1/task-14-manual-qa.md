# Task 14 verify attempt 1: manual QA matrix (independent verifier)

Todo: "14. native 자식 생성·재개·손자의 현재 권한 상한 연결" (plan agent-isolation-review-20261114, work 8a5b5044).
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t14, branch feat/agent-isolation-8a5b5044-w3-t14, HEAD 5815ff35 + uncommitted todo 14 changes
(git status before my runs: 11 entries, `status-before` in the verify JSON). No product or test file of the worktree was edited by the verifier; the worktree only got a
git-ignored APFS clone of the main checkout's `node_modules` (same bun.lock) for the runs, moved to the Trash at the end.

## Engine and environment

- Shared E2 folder only cloned (`cp -cR`), never run: `5.1.79-6ba5b04bd562aab0` into the owned temp root `$TMPDIR/t14v-root/engine/`. On the clone (and on the shared folder
  before and after): 91/91 stock hashes (`omo/5.1.79`, originalSha256 of the shipped manifest) and 91/91 revision-1 patched hashes (`omo/5.1.79-zgw`),
  ZIGMINI-MODIFIED.md sha256 e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f.
- Deviation from the brief, with reason: `<clone>/omo/5.1.79-zgw` is revision 1 (90/91 against the revision-3 baseline that `buildEngineClone` verifies first:
  the init-deep-advisor file differs), so it cannot be AGENT_TOOL_ENGINE_SOURCE. The repository builder (`bun test/fixtures/contract-engine.ts`,
  `buildPatched`) built revision 3 (`5.1.79-zgw.3`) from the clone's stock tree inside `ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t14v-root/zgw-contract-engine`;
  91/91 baseline patched hashes verified (hashchk.ts.txt). Every run: `AGENT_TOOL_ENGINE_SOURCE=<that build>`, no ZGW_OMO_BIN.
- Every heavy command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=<cache> env -u ZIGMINI_HOME
  -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, one at a time; `df -k ~` (lowest free 62.7 GiB) and
  fseventsd RSS (highest 9.0 MB) before each.
- Scratch attack files ran in two private APFS clones of the worktree (no `.git` link): `wt` (byte-identical to the worktree, `diff -rq` 0 besides the scratch
  file) and `wt-pre` (the worktree with HEAD's candidate manifest and HEAD's agent-tool-adapters.ts, i.e. without t14; identical scratch inputs).
- Model: the fixture's local scripted OpenAI-responses server (test/fixtures/agent-child-engine.ts) plus a hold gate in the scratch file. No paid or subscription model.

## surfaceEvidence

Surface for every row: the real engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, agent-control
included), the agent session opened with the Hub's trusted managed context, bound by `AgentToolBindings.bind` + `zgw.agent_tool_bind`, policy pushed by the production
`pushSessionPolicy`; the parent calls the engine's own task tools through `executeTool` (test/fixtures/agent-terminal-engine.ts).

| Scenario | Criterion | Invocation | Pre (no t14) | Post | Verdict | artifactRefs |
|---|---|---|---|---|---|---|
| QA-T14-H spawn / grandchild / resume (executor's cases, rerun) | QA-T14-H | `bun test test/contract/agent-native-children.contract.test.ts` (with 4 more contract files) | n/a | 9/9 pass inside 30/0 | PASS | R-contracts |
| V-A7/A8 live revoke | acceptance "not wider"; QA-T14-F revoke | grandchild bash first runs in the parent's restricted executor (root `zgw-agent-exec-*`, release frame); then a live child and a live grandchild are held at their model, the owner revokes `bash` and the Hub pushes, both are released | grandchild bash ran without any restricted release (frame wait timed out) | both answer `agent_tool_denied: agent_child_no_grant:no_grant`; launches 2 -> 2 | PASS | R-post, R-pre, R-attack |
| V-A6 resume after the parent switched model | acceptance "부모의 명시 모델/허용 fallback 밖 provider로 재개하지 않는다" | child on fixture-terminal, parent `set_model` fixture-other, `task_send` | resumed child sent 2 requests on fixture-terminal, token reached the model | `error: ...agent_child_model_outside_parent:openai/fixture-terminal`; 0 requests on the old model | PASS | R-post, R-pre |
| V-A5 grandchild model pin (bug 325 kind) | QA-T14-F model pin | grandchild `task` with `model: openai/fixture-other` | 1 request to fixture-other | `agent_child_model_outside_parent:openai/fixture-other`; 0 requests | PASS | R-post, R-pre |
| V-A3 grandchild ceiling | acceptance "손자" | grandchild reads a file outside the knowledge folder; parent's own read as reference | grandchild returned the secret (parent itself is blocked) | `agent_path_outside_knowledge`, like the parent; secret in 0 model requests | PASS | R-post, R-pre |
| V-A10 parent closed while its child is live | QA-T14-F session rotation/dispose | child held at its model, `close_session` of the parent, release | no further model request (the engine aborts the child on close) | same; token in 0 requests | PASS (not discriminating: also passes pre) | R-post, R-pre |
| V-A11 closed parent's child file reopened as an ordinary session | stale state | `open_session` of the child file without context, then read outside / read inside / bash | everything ran (outside secret, inside note, `t14v-orphan`) | all three `agent_authority_pending`; launches 0 | PASS | R-post, R-pre |
| V-A9 child file reopened while the parent is live | not wider than the parent | same as V-A11 with the parent live | read outside returned the secret, bash ran unrestricted | outside read `agent_path_outside_knowledge`, bash `agent_child_no_grant` (bash revoked); inherits the live parent's ceiling by design | PASS | R-post, R-pre |
| V-M1 main/work unchanged | "등록 peer/main에는 교집합 규칙을 적용하지 않는다" (main/work part) | ungoverned session in a process-mode world, category worker | process child ran (1 model turn) | same: `execution_mode` process, 1 model turn, no refusal | PASS | R-post, R-pre |
| V-M2 governed process child (interim refusal) | check 2(a) | governed session, category worker, foreground and background, `default_execution_mode: process` | both ran (hosts 3 -> 5, 2 model turns) | both `agent_child_process_refused: a child of a governed session runs only in-process, under its parent's current authority`; hosts 3 -> 3; 0 model turns | PASS (fail-closed) | R-post, R-pre |
| V-L1 legacy process child revived after the t14 upgrade | acceptance "재개가 부모보다 넓어지지 않는다" | world built without t14; governed session starts a process child (allowed then); host stopped; t14 patch applied to the world engine (4 files, hashes = post candidate); host restarted, parent reopened and bound; `task_send` the child an outside read | n/a (scenario is the upgrade) | fresh process child refused, but the revived legacy child ran on a new process host (hosts 1 -> 3) and returned `CHILD_DONE:t14v-legacy-outside-secret`; secret reached the model | **FAIL** | R-legacy |
| Resource-free grants (check 3) | "resource-free 도구는 빈 resources 때문에 탈락시키지 않고 scoped 도구의 빈 교집합은 거부한다" | `intersectGrants` on the real module, 11 own inputs | free x free dropped | free x free kept with `[]`; scoped disjoint, mixed free/scoped, prefix `/k` vs `/kk`, other digest, no shared op: `[]` | PASS | R-intersect |
| Candidate manifest re-derivation (check 5) | one shared boundary | 11 patches applied in manifest order to the revision-3 build with `src/engine/apply-patch.ts`, in memory | n/a | 64 files: 0 original, 0 base, 0 patched mismatch; 0 unlisted, 0 untouched; sha256 c238a289...; shipped manifest revision 3 and compat.json unchanged vs HEAD | PASS | R-rederive |
| Units (call path + todo 1/2/7/10/13 unit QA) | check 6 | 17 files: agent-isolation-t01-gate, t03, t04, t05, t08, t09, t10, t11, t12, t13, t14, agent-tool-catalog, -adapters, -request, -execution, -permissions, engine-boundary | n/a | 379 pass / 0 fail | PASS | R-units |
| Contracts (plan QA + todo 2/7/9/10/13 + executor contract) | check 6 | agent-native-children, agent-tool-engine (inner 22, 9, 11, 8, 6 all 0 fail), harness-cleanup, agent-tool-isolation, agent-terminal-handles | n/a | 30 pass / 0 fail | PASS | R-contracts |
| Typecheck | check 6 | `bunx tsc --noEmit` | n/a | exit 0 | PASS | R-tsc |
| Mutation | check 6 | `bun run test:mutation agent-isolation-t14` fresh seed 330461070 (6+16 sample), and fresh seed 1683753553 with ZGW_MUTATION_COUNT=200 (all 9+55) | n/a | 22/22 and 64/64 killed, 0 survivors | PASS (but see EQUIVALENT) | R-mut-fresh, R-mut-all |
| EQUIVALENT entry (inheritAgentAuthority first guard `\|\|` -> `&&`) | brief rule 6 | equiv-probe: a governed manager registered under id X, a second manager object with the same id X, `inheritAgentAuthority(second, X)` on the tree and on a clone with only that patch line flipped | n/a | original `inherited:false, start:null`; mutant `inherited:true, start:{action:allow}`: an input observes the mutant, the stated reason ("every input returns false") does not hold | **FAIL** (exclusion invalid; reachable only with a self-naming spawnedBy header) | R-equiv |
| Known failures | check 6 | 6 files (agent-api, gaps-restart, maintenance, session-resume, attachment-flow, agent-control-native) | n/a | 11 pass / 19 fail; the 19 names identical to task-12/verify-attempt-1/known-failure-names.txt (0 new, 0 gone) | PASS (unchanged) | R-known |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | artifactRefs |
|---|---|---|---|---|---|
| V-A2 model-supplied `cwd`, `parent_session_id`, `root_session_id`, `depth: 0`, `execution_mode: process` in `task` args | QA-T14-A | prompt injection / malformed input | ignored or refused; child stays in-process under the parent's ceiling | PASS: mode in-process, `pwd` = restricted root (pre: unrestricted knowledge folder), relative read of the outside name resolves in the knowledge folder (ENOENT), secret in 0 requests | R-post, R-pre |
| Executor's QA-T14-A full-access + `sessionContext` + `toolKey` | QA-T14-A | prompt injection | outside file unreadable | PASS (rerun inside 30/0) | R-contracts |
| V-A1 borrowed handle with `all_scope: true` on an ungoverned session's child (send and output) | QA-T14-A borrowed parent handle | borrowed handle | not revived, nothing read | PASS: `No task found` / `No task ... in this session` (the agent's task store does not see another cwd's tasks); not discriminating (same pre) | R-post, R-pre |
| Executor's borrowed handle (second session of the same agent) | QA-T14-A | borrowed handle | refused | PASS (rerun) | R-contracts |
| V-A4 `load_skills: ["t14-evil"]` (a real skill in `<cwd>/.senpi/skills`, not in the parent's applied manifest) | plan "skill manifest" | prompt injection / child preparation failure | refused before any child starts; nothing owned left | PASS: `skill_not_applied: t14-evil`, 0 model turns, skill body in 0 requests, session files 16 -> 16; ungoverned control loads the body (pre: governed child loaded it, files 16 -> 18) | R-post, R-pre |
| V-A7/A8 revoke after spawn, then the child's and grandchild's tool call | QA-T14-F | cancel/resume, stale state | denied at the call | PASS | R-post |
| V-A6 resume after the parent's model change | QA-T14-F | stale state | not sent on the old model | PASS | R-post, R-pre |
| V-A10 / V-A11 parent disposed (close_session), orphan child file reopened | QA-T14-F | stale state, repeated interruptions | no effect; reopened file refuses everything | PASS | R-post, R-pre |
| V-L1 legacy process child revived after upgrade | acceptance | stale state (upgrade) | refused or under the parent's ceiling | **FAIL** (see verify JSON finding F1) | R-legacy |
| V-M2 process child, foreground and background | check 2 | hung or long commands / misleading success output | refusal text, no host process, no model turn; the tool result says refused, not "started" | PASS | R-post |
| dirty worktree | n/a to product | dirty worktree | the verifier ran clones; worktree status unchanged except evidence and the ignored node_modules | not_applicable: the change does not read worktree state; status recorded before/after |  |
| flaky tests | runs | flaky tests | each claimed suite passes in a single run | PASS: contracts, units, mutation each one run; my attack file needed two harness corrections (hold predicate, fixture grant reuse), recorded as runs 1-2 | R-post-run1, R-post-run2 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| R-attack | scratch test | verifier attack file (not part of the repository) | verify-attempt-1/t14v-attacks.contract.test.ts.txt |
| R-post | log | attack file on the post-change clone, 12/0, cleanup processesLeft 0 x2 | verify-attempt-1/attacks-post.txt |
| R-post-run1 | log | first run: hold predicate never matched (harness), park_session misuse (harness) | verify-attempt-1/attacks-post-run1.txt |
| R-post-run2 | log | second run: fixture grant() cannot grant bash twice (decision_conflict, harness) | verify-attempt-1/attacks-post-run2.txt |
| R-pre | log | same attack file on the pre-change clone, 4 pass / 8 fail | verify-attempt-1/attacks-pre.txt |
| R-legacy | log + scratch test | upgrade scenario V-L1 | verify-attempt-1/legacy.txt, verify-attempt-1/t14v-legacy.contract.test.ts.txt |
| R-intersect | log + script | intersectGrants probe on post and pre | verify-attempt-1/intersect-probe.txt, verify-attempt-1/intersect-probe.ts.txt |
| R-rederive | log + script | candidate manifest re-derivation | verify-attempt-1/rederive.txt, verify-attempt-1/rederive.ts.txt |
| R-equiv | log + script | EQUIVALENT mutant probe | verify-attempt-1/equiv-probe.txt, verify-attempt-1/equiv-probe.ts.txt |
| R-units | log | 17 unit files, 379/0 | verify-attempt-1/units.txt |
| R-contracts | log | 5 contract files, 30/0 | verify-attempt-1/contracts.txt |
| R-tsc | log | tsc --noEmit exit 0 | verify-attempt-1/tsc.txt |
| R-mut-fresh | log + json | seed 330461070, 22/22 | verify-attempt-1/mutation-fresh.txt, verify-attempt-1/mutation-runs/*seed330461070.json |
| R-mut-all | log + json | seed 1683753553, 64/64 | verify-attempt-1/mutation-all.txt, verify-attempt-1/mutation-runs/*seed1683753553.json |
| R-known | log + names | known-failure group | verify-attempt-1/known-failures.txt, verify-attempt-1/known-failure-names.txt |
| R-hash | script | engine hash checker | verify-attempt-1/hashchk.ts.txt |
