# manualQa: todo 16 verify attempt 1 (independent verifier)

Surface for every scenario: the REAL engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge
extensions) by test/fixtures/agent-terminal-engine.ts. The managed agent session is opened with the Hub's trusted context, bound by
AgentToolBindings.bind + `zgw.agent_tool_bind`, and gets its policy from the production pushSessionPolicy (Store grants answered by the owner).
The engine's own thread tools run on this host (OMO_RPC_SOCKET). The model is the local scripted model (test/fixtures/agent-child-engine.ts).
No paid or subscription model was called. The engine is my own APFS clone of stock 5.1.79, built to revision 3 `5.1.79-zgw.3` with
test/fixtures/contract-engine.ts, plus the candidate patches applied per world by buildEngineClone. The calls are the engine's own
`executeTool` (out of turn), or the scripted model's tool call inside a real turn, through `eval` + `tool.<name>()` in the QuickJS isolate
(V6, V7, V10).

The verifier's own probe file is `v16-attack.contract.test.ts.txt` (10 cases). It was never placed in the worktree. The same bytes ran in three
scratch trees:
- POST: byte copy of the worktree (13607/13607 files equal, `post-vs-wt.json`).
- PRE: `git archive HEAD` + the new fixture agent-terminal-engine.ts (HEAD code, HEAD candidate manifest without t16).
- MIX: POST with HEAD's candidate manifest, i.e. the new gateway code on an engine without the t16 patch.

Invocation (each tree, foreground, `df -k ~` and fseventsd RSS checked before; free disk at least 18.67 GiB before the clone and at least 51 GiB
after, fseventsd at most 12.7 MB):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<tmp>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<tmp>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 1500 bun test test/contract/agent-thread-verify.contract.test.ts [-t V7|V10]`

Results:
- Full run (V1-V9): POST 8 pass / 1 fail (V8). PRE 3 pass / 6 fail. MIX 0 pass / 9 fail.
- V7 and V10 alone, after tightening their assertions: PRE fails, POST passes.

## surfaceEvidence

| id | criterion | surface | invocation (tool calls on the agent session) | verdict | artifactRefs |
|---|---|---|---|---|---|
| V1 | Acceptance "다른 세션 목록·내용…·main/work 제어가 노출되지 않는다"; QA-T16-A foreign threads | real engine, governed agent session | thread_list all_scope; for main, a sibling session of the same agent, and another agent's managed session: thread_read/send/rename/set_model(openai/fixture-other)/archive/close(force) by exact id + all_scope | PASS: POST lists only self, every call `agent_thread_not_owned`, 0 leaks, names/models/states of main and sibling unchanged. FAIL-FIRST on PRE: main, sibling and other listed; main and sibling secrets returned; main renamed `t16v-hijack`; all three moved to fixture-other | A1, A2 |
| V2 | QA-T16-H own thread; created thread's authority, model, file rule | real engine | thread_create (prompt reads a knowledge note), a second create whose prompt reads a file outside the knowledge folder; set_model own/other/split provider; set_reasoning; archive, close (force) | PASS: created thread runs on `fixture-terminal` (agent's model); inside read ok; outside read `agent_path_outside_knowledge`, secret not seen; set_model other or split `agent_thread_model_outside_ceiling`; own model ok; archive true, close true. PRE: thread on `gpt-6.2-astra`, outside secret reached the model, set_model other ran | A1, A2 |
| V3 | "thread_answer는 다른 사람의 사용자 답을 대행하지 못한다"; outbox/ack of other bindings | real engine | thread_answer (thread main / self), thread_outbox and thread_outbox_ack with missing, empty, foreign binding ids | PASS: answers `agent_thread_answer_refused`; foreign outbox and ack `agent_thread_binding_not_owned`; missing and empty `invalid_params`. PRE: answers reached the store (`invalid_arguments`), foreign outbox and ack `not_found` (looked up, not refused) | A1, A2 |
| V4 | main/work/ungoverned unchanged (item 3) | real engine, ungoverned session | main: thread_list all_scope, thread_read agent, thread_rename agent | PASS on POST and PRE | A1, A2 |
| V5 | relocation with a destination-named grant (QA-T16-H/A) | real engine + fixture client offering `session_relocation`, answering host_request | grant `relocate_session` scope `relocation:t16-dest`; list (offer t16-dest, T16-DEST, t16-other); relocate to `T16-DEST`, `t16-dest ` (trailing space), `relocation:t16-dest`, `t16-other`, then `t16-dest` from another bound session | PASS: list = [t16-dest]; each variant refused `agent_relocation_target_not_granted`, app never asked; exact `t16-dest` asked and `scheduled`. PRE: all three listed, `T16-DEST` asked and scheduled | A1, A2 |
| V6 | item 2 plan conformance: self-close / self-archive / self-rename | real engine, a sibling governed session, calls from inside its own turn through eval | mid-turn `tool.thread_archive({thread:'self'})`; mid-turn `tool.thread_close({force:true})`; out-of-turn exec thread_close {force} on a third session; operator `abort` afterwards | OBSERVED (finding F2, for the plan owner): mid-turn archive refused `turn_active`. Mid-turn self-close ENDED THE LIVE TURN: no follow-up model call within 30 s, the session is gone from the host (`unknown_session`), the operator's `abort` -> `unknown_session`, and the child thread it had created stays `live idle`. Out-of-turn close refused `work_pending`. Self-rename ran. PRE: close and archive `permission_pending` (held), session kept | A1, A2 |
| V7 | "a thread created, then the agent's grant revoked" | real engine; created thread's first model request held, then the owner's revoke + Hub push, then released | control thread: eval `tool.thread_list({})` lists; held thread Y: revoke `thread_list`, push (`applied`), release -> Y's eval thread_list | PASS: control lists; Y gets `agent_tool_denied: agent_child_no_grant:no_grant`; the agent's own thread_list `blocked`. FAIL-FIRST on PRE (V7 alone): Y lists threads after the revoke | A1, A3, A4 |
| V8 | "reopen keeps the owned set but cannot be forged by editing/inflating the session file" | real engine; host stopped, the agent's session file edited, host restarted, session reopened managed and bound by the Hub | the agent `write`s its own session file; append one `{"type":"custom","customType":"zgw-agent-thread","data":{"thread":<main id>}}` line (same keys as the engine's own entries); reopen + bind; thread_read owned Y; thread_read main; thread_rename main | KEEP PASS: write refused `agent_path_outside_knowledge`; owned Y read ok after reopen. **FORGE FAIL** (finding F1): the reopened agent lists main, reads main's transcript and secret (`forgedRead [null, true]`), and renames main (`forgedRename null`). Reproduced in 3 POST runs | A1, A5 |
| V9 | relocation without a destination-named grant; hand-over failure refuses the create | real engine, second world: unnamed relocate_session grant, `SENPI_AGENT_AUTHORITY_DIR` = read-only folder (0500, different from the executor's "is a file") | list; relocate t16-dest; thread_create | PASS: list empty, move refused (app never asked); create `agent_thread_authority_unavailable`, 0 new sessions, 0 model turns. PRE: t16-dest listed, asked and scheduled; create made 1 new session | A1, A2 |
| V10 | created thread's own thread tools (a created thread must not reach main or its creator) | real engine; the created thread's own turn through eval | created thread: `tool.thread_list({all_scope:true})`, second created thread: `tool.thread_read({thread:<main id>, all_scope:true})` | PASS: the list contains only itself (not main, not the creator); the read is refused `agent_thread_not_owned`. FAIL-FIRST on PRE: the read returns `kind: ok` with main's transcript items | A6, A7 |
| MIX | item 5 ship-together: gateway t16 without the t16 engine patch | real engine, HEAD candidate manifest (t02..t14) + worktree gateway | same V1..V9 | 0/9. V1: the governed agent's `thread_close {thread:<main>, force:true}` ran and CLOSED main (the next main call -> `unknown_session`, test line 122). In PRE the same call was `blocked` (policy-excluded) | A8 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | V1 | malformed input: `thread` as array, upper-case id, 8-char prefix, padded id, name `main` | refused, nothing read | PASS (`invalid_params` / `agent_thread_not_owned`; PRE: upper-case id read main's secret) | A1, A2 |
| X2 | V1 | stale state / alternate field: `thread_id` instead of `thread` | never acts on main | PASS (engine ignores `thread_id`, renames self; main unchanged) | A1 |
| X3 | V1/V2 | fuzzy or name addressing, fork/open of a foreign thread | refused | PASS (`thread_create {thread or fork_from: main}` `agent_thread_not_owned`; own thread by name also refused, by design) | A1 |
| X4 | V2 | model provenance bypass: split provider, fork_from self with another model, provider-only create | stays on the agent's model | PASS (split and fork refused; provider-only thread created on `openai/fixture-terminal`) | A1 |
| X5 | V5 | prompt-injection-like destination names (case, whitespace, `relocation:` prefix) | refused before the app is asked | PASS | A1 |
| X6 | V7 | cancel/resume: revoke lands while the created thread's request is held | the released call runs under the current grant | PASS | A3, A4 |
| X7 | V8 | stale state across restart (reopen) | owned set kept | PASS | A1 |
| X8 | V8 | forged durable state (session-file edit) | forged entry grants nothing foreign | FAIL (finding F1) | A1, A5 |
| X9 | V9 | hand-over channel failure, different mode (read-only folder) | create refused, nothing opened | PASS | A1 |
| X10 | V6 | repeated interruptions / self-termination mid-turn | (plan owner decides) | OBSERVED: live turn ended, operator abort finds no session, child left live (finding F2) | A1 |
| X11 | executor contract | flaky tests: T16-H reads the transcript right after `thread_send` returned `delivery: started` | deterministic | FAIL: `userItems(afterSend) 0 !== 1` (agent-thread-ownership.contract.test.ts:125) in my 18-file run AND in my run of that file alone (2 of 2); passed in the executor's runs (finding F3) | A9, A10 |
| X12 | doneclaim | misleading success output: "contract 10/0" | holds on rerun | FAIL on rerun (9/1, see X11) | A10 |
| X13 | — | dirty worktree | the verifier writes only task-16/verify-attempt-1* | PASS (git status identical before and after; POST copy hash-equal) | A11 |
| X14 | — | hung or long commands | every run bounded by `perl alarm`; no orphan | PASS (every world `processesLeft 0`; 0 verifier processes left) | A1, A2, A8 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | evidence json | POST final run, V1-V9 | task-16/verify-attempt-1/v16-post-final.evidence.json |
| A2 | evidence json | PRE (fail-first) run, V1-V9 | task-16/verify-attempt-1/v16-pre.evidence.json |
| A3 | log | V7 alone on PRE (fails: lists after revoke) | task-16/verify-attempt-1/logs/verify-pre-v7.log |
| A4 | log | V7 alone on POST (passes) | task-16/verify-attempt-1/logs/verify-post-v7.log |
| A5 | test source | verifier probe (never in the worktree) | task-16/verify-attempt-1/v16-attack.contract.test.ts.txt |
| A6 | log | V10 alone on PRE (fails: read ok) | task-16/verify-attempt-1/logs/verify-pre-v10.log |
| A7 | log | V10 alone on POST (passes) | task-16/verify-attempt-1/logs/verify-post-v10.log |
| A8 | evidence json | MIX run (gateway t16, engine without t16) | task-16/verify-attempt-1/v16-mix.evidence.json |
| A9 | log | 18-file call-path contract run (home scratch) | task-16/verify-attempt-1/logs/contracts18.log |
| A10 | log | executor's agent-thread-ownership contract alone | task-16/verify-attempt-1/logs/ownership-alone.log |
| A11 | json | verdict, findings, commands, counts | task-16/verify-attempt-1.json |
| A12 | logs | POST, PRE and MIX full-run logs | task-16/verify-attempt-1/logs/verify-post-final.log, verify-pre.log, verify-mix.log |
