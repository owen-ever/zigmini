# manualQa: todo 16 verify attempt 2 (independent verifier)

Surface for every scenario: the REAL engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge
extensions) by test/fixtures/agent-terminal-engine.ts. Managed agent sessions are opened with the Hub's trusted context, bound by
AgentToolBindings.bind + `zgw.agent_tool_bind`, and get their policy from the production pushSessionPolicy (Store grants answered by the owner).
The engine's own thread tools run on this host (OMO_RPC_SOCKET). The model is the local scripted model (test/fixtures/agent-child-engine.ts); no
paid or subscription model was called. Engine: my own APFS clone of stock 5.1.79 in my own ZGW_CONTRACT_ENGINE_CACHE, built to revision 3
`5.1.79-zgw.3` with test/fixtures/contract-engine.ts; the candidate patches are applied per world by buildEngineClone. Calls are the engine's
own `executeTool` (out of turn) or the scripted model's tool call inside a real turn (`eval` + `tool.<name>()` in the QuickJS isolate: W3, W4,
V6, V7, V10).

Trees (under ~/Developer/zigmini-gateway-wt/.t16w-scratch-*/, never the worktree):
- POST: byte copy of the worktree (13633/13633 files equal, post-vs-wt.json) + my probe files.
- PRE: `git archive HEAD` + the new fixtures agent-terminal-engine.ts and agent-child-engine.ts + my probe files (HEAD code, HEAD candidate manifest without t16).
- HEADPURE: `git archive HEAD` only (item 7).

Invocation (each run foreground, `df -k ~` and fseventsd RSS checked first; disk gate 15 GiB before the hold, 25 GiB after the resume):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own cache>/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test test/contract/<probe>.contract.test.ts`

Not run (owed to the next round, exact commands in verify-attempt-2.json `not_run`): plan QA, known-failure group, item 7 drain HEAD vs tree.

Results: round-2 probe (W1-W9) POST 9/0, PRE W1-W7 fail (W8/W9 observation cases); round-1 probe (V1-V10) POST 10/0; executor ownership
contract `--rerun-each 3` POST 39/0.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| W1 | F1 ownership per session (store, keyed by the caller) | real engine; main, governed A and B (same agent), each with a created thread (TM, TA, TB) | A: thread_list all_scope; thread_read/close/archive/rename of TB, TM, main, B; B: read/close of TA; A: read own TA | PASS: A lists only {A, TA}; all 18 foreign calls `agent_thread_not_owned`, 0 secret leaks, names unchanged; own read ok. PRE: A lists all 6, reads TB/TM/main/B secrets | A1, A2 |
| W2 | F2 self close/archive refused in every address form (decision 3755c9bf) | real engine, A out of turn | close and archive with `{}`, `self`, own id, own id upper-case, padded, `SELF`, `thread_id: own`, `force`, `self+force`; self-rename; create TA2 then archive and close it | PASS: every self form refused (`agent_thread_self_refused`; non-matching spellings `agent_thread_not_owned`; archive without `thread` `invalid_params`); none ran; self-rename ran; TA2 archive and close ran (closed true); A stays `live`. PRE: close/archive `blocked` (held), nothing refused | A1, A2 |
| W3 | F2 in-turn refusal keeps the turn; operator stop still works | real engine, governed C, eval cell in its own turn, then a held turn | cell: `tool.thread_close({force:true})` + `tool.thread_archive({thread:<own id>})`; then a prompt held at the model, operator `abort`, release | PASS: cell output `agent_thread_self_refused|agent_thread_self_refused`, the turn answered; the held turn arrived; abort `ok`; thread_list after ran; C `live`. PRE: no answer within 30 s (close/archive held for consent) | A1, A2 |
| W4 | created thread is fenced itself | real engine, TC created by A, eval in TC's own turn | TC: close A, archive A, close self, read main | PASS: `not_owned|not_owned|self_refused|not_owned`; A stays live. PRE: no answer (calls held or ran) | A1, A2 |
| W5 | F7 bindings and own handoff on the real engine | engine CLI `omo thread bind` for A, B and TA | A: report/outbox/ack its own binding; outbox/ack/report of B's and TA's bindings; handoff to TA (settled read); handoff to main | PASS: own report cursor 1, outbox, ack acked_cursor 1; 6 foreign calls `agent_thread_binding_not_owned`; own handoff delivered once (wait settled); handoff to main `agent_thread_not_owned` | A1 |
| W6 | F1 appended forge after restart; created threads stay owned | host stopped, two `zgw-agent-thread` lines (main, TB) appended to A's file, restart, managed reopen + Hub bind | list, read TA, read main, read TB | PASS: same id after reopen; TA still owned and readable; main and TB not listed, `agent_thread_not_owned`, 0 leaks. PRE: main and TB secrets read | A1, A2 |
| W7 | F1 file swap | host stopped, copy of B's file opened managed + Hub-bound in A's place | list, read TB, read TA, close TB | OBSERVED (finding F1b): the session is B (`sId` B), lists {B, TB}, reads TB's secret and closes TB; TA refused | A1 |
| W8 | F1 header edit | A's file copied with its header `id` set to main's durable id, opened managed + Hub-bound | identity, list, read TM, read TA | **FAIL** (finding F1b): the governed session's durable id is main's; it lists {MAIN, TM} and reads TM's secret (main's created thread); TA refused | A1 |
| W9 | trust anchor | host stopped, `thread_creations` row rewritten (`<world>/agent/gateway/gateway.sqlite`) to name A as TM's creator | A reads TM | OBSERVED: TM's secret read; the store is the anchor (expected; not the session file) | A1 |
| V1-V10 | round-1 attacks still hold | real engine (round-1 probe, POST) | foreign list/read/send/rename/set_model/close/archive (main, sibling, other agent), model ceiling, answers/outboxes, ungoverned main, named relocation, self close/archive in-turn, revoke after create, forge (V8), unnamed relocation + hand-over failure, created-thread reach | PASS 10/0: V8 forge now `agent_thread_not_owned` with no secret; V6 in-turn self archive and close refused (`scope_denied` with the self reason), session kept, operator abort ok, out-of-turn close `agent_thread_self_refused` | A3 |
| C3 | F3 executor ownership contract stable | executor test file, POST, `bun test --rerun-each 3` | 13 cases x 3 | PASS 39/0; every run: sentInTranscript 1, F-same delivered 1, handoffIn 1, F2 self_refused + abort ok | A4 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | W2 | malformed input (upper-case, padded, `SELF`, `thread_id`) | no self close/archive runs | PASS | A1 |
| X2 | W6 | stale state across restart / reopen | owned set kept, forged lines grant nothing | PASS | A1 |
| X3 | W8 | forged durable state (session header id) | a governed session never takes another session's identity | FAIL (F1b) | A1 |
| X4 | W7 | forged durable state (file swap) | the swapped file acts only as its own session | OBSERVED: acts as B (same agent); identity follows the file (F1b) | A1 |
| X5 | W3 | cancel/resume, repeated interruptions | refusal keeps the turn; abort of a later held turn works | PASS | A1 |
| X6 | W4 | prompt injection via a created thread's own turn | the created thread cannot close or read beyond itself | PASS | A1 |
| X7 | C3 | flaky tests | 3 repeated runs green, waits are event based | PASS | A4 |
| X8 | doneclaim | misleading success output | claimed numbers reproduce | PASS for what ran: tsc exit 0, units 729/0 (36 files), contracts 66/0 (18 files), mutation 30/30 and 145/145; plan QA, known failures and the item 7 drain comparison NOT RUN (disk gate, then deferred by the orchestrator) | A5 |
| X9 | - | dirty worktree | verifier writes only verify-attempt-2* | PASS (git status identical to the start) | A6 |
| X10 | - | hung or long commands | perl alarm on every run; no orphan | PASS (every world `processesLeft 0`) | A1, A3, A4 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | evidence json + log | round-2 probe on POST | task-16/verify-attempt-2/v16-round2-post.evidence.json, logs/v2-post.log |
| A2 | evidence json + log | round-2 probe on PRE (fail-first) | task-16/verify-attempt-2/v16-round2-pre.evidence.json, logs/v2-pre.log |
| A3 | evidence json + log | round-1 probe on POST | task-16/verify-attempt-2/v16-round1-post.evidence.json, logs/v1-post.log |
| A4 | log | executor ownership contract x3 | task-16/verify-attempt-2/logs/ownership-x3.log |
| A5 | logs | tsc, 36 units, 18 contracts, mutation fresh seed and sweep | task-16/verify-attempt-2/logs/tsc.log, units36.log, contracts18.log, mutation.log, mutation-sweep.log |
| A6 | json | verdict, findings, commands, counts | task-16/verify-attempt-2.json |
| A7 | test source | verifier probes (never in the worktree) | task-16/verify-attempt-2/v16-round2-attack.contract.test.ts.txt, v16-round1-attack.contract.test.ts.txt |
