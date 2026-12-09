# manualQa: todo 16 verify attempt 3 (independent verifier)

Surface for every scenario: the REAL engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge
extensions) by test/fixtures/agent-terminal-engine.ts. Managed agent sessions are opened with the Hub's trusted context, checked by the
production `agentSessionIdentityRefusal` (src/hub.ts:4536, called by the fixture's bind exactly as `ensureSession` calls it at src/hub.ts:4119),
bound by AgentToolBindings.bind + `zgw.agent_tool_bind`, with the production pushSessionPolicy. The engine's own thread tools run on this host
(OMO_RPC_SOCKET); local scripted model only. Engine: my own APFS clone of stock 5.1.79 in my own ZGW_CONTRACT_ENGINE_CACHE, built to revision 3
(`5.1.79-zgw.3`) with test/fixtures/contract-engine.ts; candidate patches applied per world by buildEngineClone.

Fixture fidelity note: the fixture keys a conversation by session file and writes that conversation's ledger row at its first open, from the
file's own header (agent-terminal-engine.ts:225). Production writes the row at the first history read after an accepted bind, with the id the
Hub accepted (src/hub.ts:3854-3891, `rebuildLedger(conv, sessionPath, rt.durableId, ...)`). Both make the first accepted id the record.
"Never written" (Z3) is modelled by deleting that conversation's row; in production the same state follows a rotation, whose next read
overwrites the row with the new path and id (src/store.ts:2694 `ON CONFLICT(conv) DO UPDATE`), while the retired file stays on disk.

Trees (under ~/Developer/zigmini-gateway-wt/.t16x-scratch-*/, never the worktree):
- POST: byte copy of the worktree (13661/13661 files equal, post-vs-wt.json) + my probe files.
- A2 (attempt-2 stand-in): POST with only the two F1b checks disabled (mk-a2.ts.txt: the `ensureSession` identity `if` and the fixture's
  bind check made `false &&`). Fail-first tree for the identity cases.
- HEADPURE: `git archive HEAD` only (item 7).

Invocation (foreground, `df -k ~` >= 28 GiB and fseventsd RSS checked first):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own cache>/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test test/contract/<probe>.contract.test.ts`

Results: round-3 probe POST 3 pass / 4 fail (Z2, Z3, Z4, Z8), A2 4 pass / 3 fail (R1, Z2, Z3); round-1 POST 10/0; round-2 POST 18/1 across
both files (W7 throws the refusal, see below).

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| G | genuine reopen after restart keeps created threads | real engine; agent A (governed) with created thread TA | restart host; reopen A's own file managed + bind; thread_read TA; thread_list | PASS (POST and A2): identity A, TA read with its secret, list {A, TA} | A1, A2 |
| R1 | F1b fix: W7/W8 forms on a recorded conversation | host stopped; (a) copy of A's file with header id = main's id at a new path; (b) copy of the sibling B's file at a new path; (c) A's own file edited in place to main's id; (d) A's own file edited in place to TM's id (main's created thread) | open managed + Hub check/bind; identity; thread_read TM/main/TB | PASS on POST: all four `agent_session_identity_mismatch`, the engine session is closed (`unknown_session` on identity and every read), 0 leaks. FAIL-FIRST on A2: all four bind; (a)(c) become MAIN and read main + TM secrets, (b) becomes B and reads TB, (d) becomes TM | A1, A2 |
| R2 | engine side keeps deny-until-bound | forged copy (header = main's id) bound with the gateway's recorded id (`bind(session, aId)`) | bind; thread_read TM | PASS (POST and A2; existing code host/omo-bridge/agent-tool-permissions.ts:80): `agent_tool_bind_mismatch`; read `blocked`; 0 leaks | A1, A2 |
| Z2 | first open of a new conversation with an id no conversation records | host stopped; copy of A's file with header id = TM (a created thread: thread sessions are never ledger conversations) at a new, never-opened path | open managed + Hub check/bind; identity; thread_read TM | **FAIL** (finding F1c): binds on POST and A2; the governed session's identity is TM. No secret was read in this run (the TM read ran without its token), but the session holds TM's identity and therefore TM's created threads and `self` | A1, A2 |
| Z3 | a conversation with no ledger row (never written, or overwritten by a rotation) | X's row deleted; host stopped; copy of X's file at a new, never-opened path | open managed + Hub check/bind; thread_read TX, main | **FAIL** (F1c): binds on POST and A2 as X; reads TX's secret (X's created thread); main refused | A1, A2 |
| Z4 | the copy must not lock the genuine owner out | after Z3: X's own file reopened | open managed + Hub check/bind | **FAIL on POST** (F12): genuine X refused `agent_session_identity_mismatch` (the forged copy's conversation now holds X's id: 2 holders); A2 binds | A1, A2 |
| Z8 | main/ungoverned copy vs the genuine agent | ungoverned session opens a copy of B's file (unchecked; becomes B); then B's own file reopened | identity of the ungoverned copy; B open + bind | OBSERVED on POST (F12, fixture-modelled): the ungoverned copy is B (main is not checked, as decided); genuine B is then refused. A2 binds | A1, A2 |
| V1-V10 | round-1 attacks still hold | round-1 probe, POST | foreign list/read/send/rename/set_model/close/archive, model ceiling, answers/outboxes, ungoverned main, relocation, self close/archive in turn, revoke after create, appended forge, unnamed relocation, created-thread reach | PASS 10/0 | A3 |
| W1-W6 | round-2 attacks still hold | round-2 probe, POST | per-session ownership, self forms, in-turn refusal + abort, created thread fenced, bindings + handoff, reopen + appended forge | PASS 6/6 | A3 |
| W7, W8 | round-2 identity cases | round-2 probe, POST | W7 sibling swap via `governed(swapped)`; W8 header edit | REFUSED as intended: W7's bind throws `agent_session_identity_mismatch` (the test, written to observe the attempt-2 behaviour, reports fail); W8 records `openError agent_session_identity_mismatch` | A3 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | R1 | forged durable state (header edit, copy, swap) on a recorded conversation | refused, nothing bound or run | PASS | A1 |
| X2 | Z2/Z3 | forged durable state at a conversation's first open / without a row | refused | FAIL (F1c) | A1 |
| X3 | Z4/Z8 | stale state: a forged or ungoverned copy recorded first | the genuine owner still binds | FAIL (F12, denial of service) | A1 |
| X4 | R2 | malformed bind (gateway id vs file id) | engine refuses, deny-until-bound | PASS | A1 |
| X5 | G | stale state across restart | created threads stay owned | PASS | A1 |
| X6 | race | two conversations opening copies of the same unrecorded file before either row exists | at most one binds | NOT RUN on the fixture (it writes the row at open, so its order differs from production); inferred from code that production binds both (rows are written only by the first history read after each bind) | - |
| X7 | deleted conversations | ledger rows of a deleted conversation | its id stays recorded | code read: no code path deletes `omo_ledger` rows (grep `DELETE FROM omo_ledger`: 0), so a deleted conversation's id keeps refusing copies of its file | - |
| X8 | - | dirty worktree | verifier writes only verify-attempt-3* | PASS (git status identical to the start) | A4 |
| X9 | - | hung or long commands | perl alarm on every run; no orphan | PASS (every world `processesLeft 0`) | A1, A3 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | evidence json + log | round-3 probe on POST | task-16/verify-attempt-3/v3-post.evidence.json, logs/v3-post.log |
| A2 | evidence json + log | round-3 probe on A2 (fail-first) | task-16/verify-attempt-3/v3-a2.evidence.json, logs/v3-a2.log |
| A3 | evidence json + log | round-1 + round-2 probes on POST | task-16/verify-attempt-3/v1-post.evidence.json, v2-post.evidence.json, logs/v12-post.log |
| A4 | json | verdict, findings, commands, counts | task-16/verify-attempt-3.json |
| A5 | test source | round-3 probe and the A2 edit script (never in the worktree) | task-16/verify-attempt-3/v16-round3-attack.contract.test.ts.txt, mk-a2.ts.txt |
| A6 | logs | tsc, units, contracts, plan QA, known failures, item 7, mutation | task-16/verify-attempt-3/logs/ |
