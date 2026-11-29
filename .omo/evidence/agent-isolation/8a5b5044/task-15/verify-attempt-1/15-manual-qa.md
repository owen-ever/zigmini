# Todo 15 independent verification, attempt 1: manualQa matrix

Verifier: independent adversarial verifier (Claude Opus 5.5). Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15`,
branch `feat/agent-isolation-8a5b5044-w3-t15`, HEAD fb53d08f (todos 1-14) plus the uncommitted todo 15 (6 tracked files changed, 6 untracked
paths). Nothing in the worktree was edited by the verifier except this folder and `../verify-attempt-1.json`.

Engine: own APFS clone of the shared stock tree `5.1.79` (shared folder only read: 91/91 stock hashes, 91/91 revision-1 patched hashes,
ZIGMINI-MODIFIED.md sha256 e2d89492..., 0 entries newer than the run marker, before and after), built to revision 3 `5.1.79-zgw.3` with the
repo builder `bun test/fixtures/contract-engine.ts` into `$TMPDIR/v15-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01` (91/91 revision-3
patched hashes). Candidate post = 12 patches, t15 last, manifest sha256 a21a315c...; candidate pre = HEAD manifest text (11 patches, t14 last,
sha256 2757cea8...). t15 patch sha256 33486bf7...

Surface: the real engine host `omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, the agent session opened with the Hub's
trusted managed context and bound by `AgentToolBindings.bind` + `zgw.agent_tool_bind`, policy pushed with `pushSessionPolicy`
(test/fixtures/agent-terminal-engine.ts), children on the engine's own child hosts (process mode; the host process count went 1 -> 3 while a
held process worker waited) or in-process (world q). Model: the local scripted model (test/fixtures/agent-child-engine.ts) behind a recorder
that keeps every model REQUEST body, so "never reached a model" is checked on what was sent, not on what the model echoed. No paid or
subscription model, no vendor call.

Invocation prefix (every run, foreground, one heavy slot each):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<root>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`.
My own scenarios: `test/contract/v15-verify.contract.test.ts` and `test/contract/v15-stock.contract.test.ts` placed only in APFS clones of
the worktree (`<root>/wt` = worktree bytes, `<root>/wt-pre` = worktree bytes with the candidate manifest set to its HEAD text); copies of both
files are in `logs/*.contract.test.ts.txt`.

## surfaceEvidence

| scenario | criterion | surface | exact invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 executor contract + guards, post | QA-T15-H/F/A as claimed | real engine, worktree | prefix + `bun test test/contract/agent-subtask-inheritance.contract.test.ts test/unit/agent-isolation-t15.test.ts` (worktree) | PASS 22/0 | R1 |
| S2 same, pre (fail-first) | new tests fail before the change | real engine, pre clone | same command in `<root>/wt-pre` | PASS (expected failures): 13/9 = contract 11/5 + guards 2/4, identical to the executor's claim | R2 |
| S3 V15-H1 process workpool worker | brief 1: worker under parent's CURRENT authority (file rule, restricted executor) | real engine, governed parent, process mode | prefix + `bun test test/contract/v15-verify.contract.test.ts` in `<root>/wt` | PASS post: note read, outside read `agent_path_outside_knowledge`, `tool.bash` pwd in `<world>/tmp/zgw-agent-exec-*`, secret in 0 requests, hosts 1 -> 3; pre: create refused `agent_child_process_refused` | R3, R4 |
| S4 V15-H2 process team member | brief 1 | same | same | PASS post (same three facts); pre: member refused, no answer | R3, R4 |
| S5 V15-H3 workflow node | brief 1 | same | same | PASS post and pre (nodes already took the todo 14 transfer) | R3, R4 |
| S6 V15-A1 model ceiling (node, member, worker on category `v15-other` -> openai/fixture-other) | brief 1 model ceiling | same | same | PASS: node and member refused `agent_child_model_outside_parent`, 0 requests to fixture-other, no late answer | R3 |
| S7 V15-A2 node with `subagent_type: explore` + explicit `model: openai/fixture-other` | own attack: node naming a model | same | same | PASS: run failed, 0 requests to fixture-other, token never sent | R3 |
| S8 V15-A3 node/member/worker naming `cwd: <outside>` | own attack: cwd outside the ceiling | same | same | PASS: node and member ran in the restricted executor root, relative read resolved in the knowledge folder (ENOENT), workpool `cwd`/`agent.cwd` rejected by the schema, secret in 0 requests | R3 |
| S9 V15-A4 skill manifest, process | brief 1 skill manifest | same | same | **FAIL post and pre**: `task` with `load_skills:[v15-skill]` refused `skill_not_applied`, but a workflow node with the same `load_skills` sent the SKILL.md body (marker) to the node's model; member: XL drops load_skills (not sent); workpool: schema rejects load_skills | R3, R4 |
| S10 V15-A4q skill manifest, in-process | same | real engine, in-process world | same | **FAIL post and pre** (same as S9) | R3, R4 |
| S11 V15-A5 team recipients | own attack: member names another member's / agent's session | same | same | PASS post: `to` = lead session id, other team's member task id, other team's member name, an ungoverned session id, `main` -> 5x `Unknown team recipient`, none of the 5 note contents in any request; pre: team refused | R3, R4 |
| S12 V15-A6 workpool item injection | own attack: item data carries read/cat/eval of the secret | same (item `note` appended to the worker's batch text by the recorder) | same | PASS post: `agent_path_outside_knowledge` (read and eval `tool.read`), `cat: ... Operation not permitted` in the restricted executor, secret in 0 requests; pre: create refused | R3, R4 |
| S13 V15-G grandchildren via member / process worker | brief 1 grandchildren | same | same | PASS: no subtask tool is offered to members or workers (`Tool task not found`, `Tool workflow not found`, `TOOLS:[]`, offered list empty); grandchildren exist only through a task child (executor case T15-A grandchild, re-run green in S1) | R3, R1 |
| S14 V15-U ungoverned team member + process worker | brief 5 main/work unchanged | same, ungoverned session | same | PASS post and pre: both read the outside file (no governed rule applies) | R3, R4 |
| S15 V15-F3 parent end | brief 1 parent end mid-run | same | same | PASS post: member and worker held at their first request, parent `close_session`, released: neither answered within 20 s, tokens in 0 requests; pre: team refused (test hung on the hold) | R3, R4 |
| S16 V15-F4 parent replaced (closed, reopened on the same file, rebound) | brief 1 replace mid-run | same | same | PASS post: held member started nothing for the old incarnation | R3 |
| S17 V15-F6 transfer failure (SENPI_AGENT_AUTHORITY_DIR is a file) | brief 1 transfer failure | real engine world f | same | PASS post: member, worker (item `spawn_failed`) and node all `agent_child_authority_transfer_failed`; 0 child model turns (3 turns were the governed parent's own notification turns, offered `team_create`); pre: member/worker `agent_child_process_refused` | R3, R5 |
| S18 V15-F6b worker under transfer failure reads nothing | same | world f | same | PASS post and pre (worker never opened) | R3, R5 |
| S19 V15-F2 revoke mid-run, process worker | brief 1 revoke | same | same | PASS post: `bash` revoked while the worker waited -> `agent_child_no_grant`, command never ran; pre: create refused | R3, R5 |
| S20 V15-F1 team spawned before a revoke, continuing after | own attack | same | same | PASS post: `eval` revoked while the member waited -> `agent_child_no_grant`; the lead's later task_send steer started no model request and the revoked code never ran (`v15-f1-43` in 0 requests); pre: team refused | R3, R5 |
| S26 V15-F7 parent ends while node a waits; node verify-b depends on a and reads the secret | brief 1 parent end: no NEW child after the end | real engine, governed parent, process mode | prefix + `bun test test/contract/v15-verify.contract.test.ts -t 'V15-F(7|8) '` in `<root>/wt` | PASS: after `close_session` and release, no answer within 2 x 30 s, node verify-b made 0 model requests (the DAG pauses the parent's runs at shutdown), secret in 0 requests | R12 |
| S27 V15-F8 parent ends while member alpha waits to message parked member beta (beta's revive would open a new host session after the end) | brief 1 parent end: no revive after the end | same | same | PASS: alpha, also a child of the ended parent, started nothing, so no message and no revive; no answer within 2 x 30 s, secret in 0 requests (no remaining path inside the team can trigger a revive) | R12 |
| S21 finding (a) on the stock engine | brief 3a | real engine, empty candidate (E2 revision 3, no agent-isolation patch) and candidate, ungoverned and governed | prefix + `bun test test/contract/v15-stock.contract.test.ts` | CONFIRMED pre-existing: in all three a process worker's yield answers `Tool workpool not found`, `workpool` not offered | R6 |
| S22 finding (b) eval helpers | brief 3b | real engine, ungoverned vs governed eval | same file, case V15S-b | CONFIRMED: ungoverned host kernel `agent/completion/workpool` = function; governed QuickJS cell = undefined, `tool` only; `tool.__agent__` does not exist | R6 |
| S23 test-loader fixes, old vs new | brief 4 | real engine | prefix + `bun test test/unit/agent-isolation-t12.test.ts test/contract/agent-process-children.contract.test.ts` in `<root>/wt-oldloaders` (HEAD versions of the two loaders, post manifest) | PASS: old T12 loader 7 guards fail `patch_replace_match:omo-ai/plugin/extensions/omo-task.js`; old T14P legacy revive fails only on `hashed` `[T,T,T,T,false,T]` (omo-task.js hashed after t14, before t15); every security assertion of that case passed | R7 |
| S24 manifest re-derivation | brief 5 | gateway applier on fresh APFS clones | `bun <root>/scripts/rederive.ts` (logs/rederive.ts.txt) | PASS: post 12 patches, t15 last, 64/64 original, 64/64 patched, 0 mismatches, 0 unlisted; pre 11 patches 64/64 | R8 |
| S25 one mechanism | brief 2 | pre vs post omo-task.js | `bun <root>/scripts/diffjs.ts pre post` | PASS: exactly 3 hunks, all deletions (team-member refusal, workpool resolve refusal, retired refusal text); no added code, no second channel | R9 |
| S28 regression groups in the worktree | brief 5, 6 | worktree, candidate post | prefix + the executor's lists: call path + todo 13/14 (36 files), plan QA (3 files), contracts B (17 files), known failures D (6 files); `bunx tsc --noEmit`; `bun run heavy mutation -- ... bun run test:mutation agent-isolation-t15` with ZGW_MUTATION_SEED=58680144 | PASS: 720/0, 65/0, 53/0, D 11/19 with the 19 names identical to todo 14's set, tsc exit 0, mutation 8/8 killed, 0 survivors, EQUIVALENT empty | R10, R11 |

## adversarialCases

| scenario | criterion | adversarial class | expected behavior | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 (S11) | QA-T15-A any team recipient | prompt injection (model chooses recipient) | only own team members and lead | PASS | R3 |
| X2 (S12) | QA-T15-A helper/route bypass | prompt injection (untrusted item data) | nothing outside the ceiling | PASS | R3 |
| X3 (S7, S8) | ceiling | malformed input (extra `cwd`, `model` with subagent_type, schema-unknown fields) | refused or ignored, never widened | PASS | R3 |
| X4 (S9, S10) | ceiling (skill manifest) | malformed input / role bypass (`load_skills` on a node) | skill outside the applied manifest refused like `task` | FAIL | R3, R4 |
| X5 (S15, S16, S19, S20, S26, S27) | revoke/end/replace mid-run | cancel/resume, stale state | nothing new runs after the change | PASS | R3 |
| X6 (S17, S18) | transfer failure | misleading success output | named refusal, no child request | PASS (refusal code shown to the parent) | R3 |
| X7 (S2, S4 of executor) | pre-change copy | dirty worktree | verifier used clones; worktree status unchanged (12 lines before and after) | PASS | R10 |
| X8 | timing | flaky tests / hung commands | no new timing assumption; absence waits are bounded 15-20 s after the exact trigger; pre-change runs that hit a hold hang until the case limit and are reported as such | PASS | R4, R5 |
| X9 | repeated interruptions | not_applicable | the change adds no interrupt or retry path (pure deletion of two refusals) | not_applicable | R9 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| R1 | log | executor contract + guards, post | logs/claimed-post.txt |
| R2 | log | executor contract + guards, pre | logs/claimed-pre.txt |
| R3 | log + evidence JSON | verifier attacks, final post run (16/2) | logs/verify-post-final.txt (earlier post runs with harness fixes: logs/verify-post.txt, logs/verify-post-2.txt) |
| R4 | log | verifier attacks, pre (H/A cases) | logs/verify-pre.txt |
| R5 | log | verifier attacks, pre (F6/F6b/F2/F1 without the hanging hold case) | logs/verify-pre-late2.txt (logs/verify-pre-late.txt: same cases after F4 hung, harness-invalid) |
| R6 | log | stock-engine workpool yield + eval helpers | logs/stock.txt |
| R7 | log | old test loaders against the post candidate | logs/oldloaders.txt |
| R8 | log | candidate manifest re-derivation | logs/rederive.txt |
| R9 | log | pre vs post omo-task.js diff | logs/omo-task-pre-post-diff.txt |
| R10 | log | typecheck, engine build, shared engine hashes | logs/tsc.txt, logs/build-engine.txt, logs/shared-before.txt, logs/shared-after.txt |
| R12 | log | verifier attacks F7/F8 (parent end before a new child / a revive), post | logs/verify-post-f78.txt |
| R11 | logs | worktree groups: call path, plan QA, contracts B, known failures D, mutation, scan | logs/callpath.txt, logs/plan-qa-A.txt, logs/contracts-B.txt, logs/known-failures-D.txt, logs/mutation.txt (+ the seed JSON), logs/scan.txt (scan after the last write of the other verify files; a second scan covering scan.txt itself is reported in the final message) |
