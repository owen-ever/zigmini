# manualQa: todo 16 verify attempt 4 (independent verifier, last attempt)

Surface: the REAL engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions) by
test/fixtures/agent-terminal-engine.ts; managed agent sessions are admitted by the production `admitAgentSessionIdentity` (src/hub.ts:4538, called by
the fixture's bind exactly as `ensureSession` calls it at src/hub.ts:4120, with `created` = the file did not exist before the open), then bound by
AgentToolBindings.bind + `zgw.agent_tool_bind` with the production pushSessionPolicy. Local scripted model only. No ledger row is seeded: the world
starts with 0 rows and every row comes from an admitted created file (case S). The Hub-level cases (H1, H2) drive the real `Hub` class over a
scripted engine connection (test/unit/agent-isolation-t02.guards.ts `withHub`). Engine: my own APFS clone of stock 5.1.79 in my own
ZGW_CONTRACT_ENGINE_CACHE, built to revision 3 (`5.1.79-zgw.3`) with test/fixtures/contract-engine.ts; candidate patches applied per world.

Trees (under ~/Developer/zigmini-gateway-wt/.t16y-scratch-*/, never the worktree):
- POST: byte copy of the worktree (13690/13690 files equal, post-vs-wt.json) + my probe files.
- A3 (attempt-3 stand-in, mk-a3.ts.txt): POST with attempt-3 admission semantics restored (the fixture records every first open from the file;
  refuse a recorded path that reports another id, or an id another conversation records). Fail-first tree.

Invocation (foreground, `df -k ~` >= 28 GiB and fseventsd RSS checked first):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own cache>/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <probe files>`

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S | no pre-seeded rows | real engine world | count `omo_ledger` before any open; after setup (main ungoverned; agents A, B, X governed, each with a created thread) | PASS: 0 rows before; after setup exactly A, B, X (each its own id), none for main | A1 |
| G | genuine reopen after restart keeps created threads | A's own file after host restart | open managed + admission + bind; thread_read TA | PASS: bound as A, TA's secret read | A1 |
| R1 | F1b forms still refused | host stopped: copy of A's file with main's id at a new path; copy of B's file at a new path; A's file edited in place to main's id; to TM's id (main's created thread); then A's original restored | open + admission + bind; identity; thread_read TM/main/TB | PASS: all four `agent_session_identity_mismatch`, session closed, 0 leaks; restored A binds again | A1 |
| R2 | engine side | forged copy bound with A's recorded id | bind; thread_read TM | PASS: `agent_tool_bind_mismatch`, read `blocked`, 0 leaks | A1 |
| Z2 | F1c: forged first open with a created thread's id | copy of A's file with header id = TM at a never-opened path | open + admission + bind | PASS on POST: refused, 0 leaks. FAIL-FIRST on A3: binds as TM | A1, A2 |
| Z3 | F1c: copy of another agent's file at a never-opened path (no row deleted) | copy of X's file | open + admission + bind; read TX/main | PASS on POST: refused, 0 leaks. (A3 refuses it too, by its holder rule; round-3 Z3 with the row deleted fails on A3) | A1, A2 |
| Z4 | F12: genuine X after Z3 | X's own file | open + admission + bind; read TX | PASS on POST: bound, TX read. FAIL-FIRST on A3: refused (locked out) | A1, A2 |
| Z8 | F12: ungoverned copy then genuine B | ungoverned session opens a copy of B's file; then B's own file | identity; open + admission + bind | PASS on POST: ungoverned copy is B (main unchecked, by design); genuine B binds. FAIL-FIRST on A3: genuine B refused | A1, A2 |
| ROT | rotation binds the new file; retired copy refused | one conversation key: F1 created + admitted + bound, created thread TR; F2 created + admitted + bound; host stopped, F2 overwritten with F1's content; reopen F2; then F2 restored | admission results; thread_read TR from the F2 session | PASS: F1 and F2 admitted (fresh id); the retired copy at F2 reports F1's id and is refused, F1's path also refused; restored F2 admitted. OBSERVED: the new session does not own TR (`agent_thread_not_owned`), see F17 | A1 |
| RACE | inferred gap (a) | fresh never-opened path; the fixture's open runs its existence check, then (same tick, before the engine reads the request) a copy of X's file is written there | open + admission + bind; thread_read TX | **FAIL (finding F14)**: the copy is recorded as created (row = X's id), binds as X and reads TX's secret | A1 |
| UPG | inferred gap (b) on the real engine | B's row removed (an agent file from before the change, no row), restart | B's own file: open + admission + bind | REFUSED as designed (`agent_session_identity_mismatch`, 0 leaks); impact see H1 / F15 | A1 |
| H1 | upgrade recovery path (real Hub) | an agent conversation whose file exists before its first open (no row) | `hub.commands(conv)`; error events; `hub.rotateSession(conv, "manual")`; `hub.commands(conv)` again | **FAIL for usability (finding F15)**: first open refused with the error event `{kind: agent-identity, code: agent_session_identity_mismatch, message: "This agent's session file is not the one the gateway created..."}`; the manual rotation is refused with the same error (it calls `ensureSession` first, src/hub.ts:2225); the next open is refused again; 0 binds, no row ever written, 3 engine sessions closed | A3 |
| H2 | race at Hub level (real Hub) | the engine's open answer writes a file at the conversation's path after the Hub's `existsSync` and reports its id | `hub.commands(conv)` | **FAIL (F14)**: opened, 1 bind, the planted id is recorded as the conversation's identity | A3 |
| V1-V10, W1-W9, round 3 | rounds 1-3 still hold | POST | round-1, round-2 and round-3 probes in one run | PASS 24/2: round 1 10/10; round 2 W1-W6, W8, W9 pass, W7 fails only because its bind now throws `agent_session_identity_mismatch` (the refusal); round 3 G, R1, R2, Z2, Z3, Z8 pass, round-3 Z4 is refused only because that probe deletes X's row by hand first (the UPG state, by design) | A4 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | R1, Z2, Z3 | forged durable state (header edit, copy, swap, pre-placed file) | refused, nothing bound or run | PASS | A1 |
| X2 | Z4, Z8 | stale state (a forged or ungoverned copy seen first) | genuine owner still binds | PASS | A1 |
| X3 | RACE, H2 | race between the Hub's existence check and the engine's open | the planted file is not recorded as created | FAIL (F14) | A1, A3 |
| X4 | H1, UPG | upgrade / repeated interruption: a pre-change file without a row | refused, with a recovery path | refused, NO in-product recovery (F15) | A1, A3 |
| X5 | ROT | stale state after rotation | retired file refused; new file binds | PASS | A1 |
| X6 | R2 | malformed bind | engine refuses | PASS | A1 |
| X7 | deleted/closed conversations | rows of deleted or closed conversations | cannot admit another conversation | code read: admission reads only the conversation's own row (src/hub.ts:4538-4542); the cross-conversation rule is gone and no code deletes `omo_ledger` rows, so a deleted conversation's row is inert | - |
| X8 | - | dirty worktree | verifier writes only verify-attempt-4* | PASS (git status identical to the start) | A5 |
| X9 | - | hung or long commands | perl alarm; no orphan | PASS (every world `processesLeft 0`) | A1, A4 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | evidence json + log | round-4 probe on POST | task-16/verify-attempt-4/v4-post.evidence.json, logs/v4-post.log |
| A2 | evidence json + log | round-3 + round-4 probes on A3 (fail-first) | task-16/verify-attempt-4/v3-a3.evidence.json, v4-a3.evidence.json, logs/v34-a3.log |
| A3 | evidence json | Hub-level probe H1, H2 on POST | task-16/verify-attempt-4/v4-hub.evidence.json (same log as A1) |
| A4 | evidence json + log | rounds 1-3 on POST | task-16/verify-attempt-4/v123-post.evidence.json, logs/v123-post.log |
| A5 | json | verdict, findings, commands, counts | task-16/verify-attempt-4.json |
| A6 | test source | probes and the A3 edit script (never in the worktree) | task-16/verify-attempt-4/v16-round4-attack.contract.test.ts.txt, v16-round4-hub.test.ts.txt, mk-a3.ts.txt |
| A7 | logs | tsc, units, contracts, plan QA, known failures, mutation, default-scope scan | task-16/verify-attempt-4/logs/ |
