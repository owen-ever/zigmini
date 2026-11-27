# manualQa: todo 16 verify attempt 5 (independent verifier, last attempt: F14 and F15)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16d, HEAD 3eb1391a (merge of origin/dev dea0753c; before it 75667a77,
merge of origin/dev 61a89523; under both fb53d08f) + uncommitted attempts 1-5. Nothing was run or written in the worktree except this folder and
verify-attempt-5.json.

Surfaces:
- Real engine: the engine host started like the production bridge by test/fixtures/agent-terminal-engine.ts (`omo.js --mode rpc --listen` with the
  bridge extensions), on my own APFS clone of the shared stock 5.1.79 built to revision 3 (`5.1.79-zgw.3`, baseline of the isolation tests) in my
  own ZGW_CONTRACT_ENGINE_CACHE, candidate patches applied per world. Managed agent sessions are opened and admitted by the fixture with the
  tree's production `claimAgentSessionIdentity` / `admitAgentSessionIdentity` (src/hub.ts:4608, :4622), or by raw `open_session` frames as the Hub
  sends them (production managed context, optional `durableSessionId`). Local scripted model. No ledger row is seeded (case S: 0 rows before
  the first open).
- Real Hub: the `Hub` class of the tree over a scripted engine connection whose `open_session` follows the real engine (an existing file keeps
  its header id; a new file takes the requested `durableSessionId`, case E1 shows this on the real engine). A gateway restart is a new Hub
  instance over the same store.

Trees (home scratch ~/Developer/zigmini-gateway-wt/.t16z-scratch-*/, deleted after the run):
- POST: byte copy of the worktree (14003/14003 tracked + untracked files equal) + node_modules clone + my probe files; later a scratch-only git
  index of exactly the worktree's 13867 tracked files (for no-real-trash, which runs `git ls-files`).
- A4 (attempt-4 stand-in, mk-a4.ts.txt): POST with attempt 4's logic restored in src/hub.ts and the fixture: creation decided by `existsSync`
  before the open, no `durableSessionId` sent, whatever id the engine reports for a "created" file recorded, one refusal code, rotation opens
  the refused file first. Fail-first tree.

Invocation (foreground; `df -k ~` >= 28 GiB and fseventsd RSS checked first by heavy.sh):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own cache>/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <N> bun test <files>`

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| S | no pre-seeded rows | real engine | count omo_ledger before any open; after setup (main ungoverned with TM; agents A, B, X governed, each with a created thread) | PASS: 0 rows before; then exactly A, B, X; each row's id is the id recorded before the open, the engine created each file with it (header = row id) | A1 |
| E1 | F14 cause: who decides the identity | real engine, raw `open_session` | new path + durableSessionId Q; copy of X's file + Q2; empty file + Q3; X's file without header + Q4 | PASS: new file reports Q and is written at once with header Q; X's copy keeps X (Q2 ignored); empty file takes Q3; headerless file: open fails `Session file is not a valid OmO session` | A1 |
| RACE | F14 attack | real engine | fixture open of a never-opened path: the Hub's choice is recorded, then (hook, before the open frame) a copy of X's file is written there; second form: the copy written right after `open()` is called (async) | PASS on POST: both `agent_session_identity_mismatch`, session closed, row keeps the Hub's id (not X), thread_read TX refused, 0 leaks. FAIL-FIRST on A4: both bound as X and read TX's secret, row = X | A1, A2 |
| RACEV | F14 variants (observation) | real engine | planted empty file; X's file without its header; X's file carrying the id the Hub recorded (read from the store) | empty: bound with the Hub's id, TX `agent_thread_not_owned`, 0 leaks; headerless: open refused by the engine; known id: bound with the Hub's id, TX `agent_thread_not_owned`, 0 leaks. No identity or thread is gained | A1 |
| H2 | F14 at Hub level | real Hub | scripted engine writes a file with header `durable-x` at the conversation's path inside the open (after the Hub's choice) | PASS on POST: mismatch, 1 close, 0 binds, row = the id the Hub sent, never `durable-x`; after a restart the rotation retires it and the next open binds with a fresh id. FAIL-FIRST on A4: opened, `durable-x` recorded, bound | A3, A4 |
| UPG | F15 lockout on the real engine | real engine | B's row removed (a pre-change file), restart, B's own file | PASS: refused `agent_session_identity_unrecorded` (A4: refused with the one old code `mismatch`), 0 leaks | A1, A2 |
| H1b | F15 recovery as after an upgrade | real Hub | conversation names its pre-change file (threadId set, no row); open; restart (new Hub); manual rotation; open | PASS: refused `unrecorded` with the message "The gateway has no identity record for this agent's session file (for example a file from before this check)... Start a new session file for this conversation (rotate); the old file is kept."; the rotation opens the old file 0 times; next open binds with a Hub-chosen id; old file unchanged; old id never recorded. A4: rotation refused, no recovery. OBSERVED: the handoff names the refused file as "the previous session's full record" and the new session takes the thinking level read from the refused file (`high`), see F19 | A3, A4 |
| H1 | F15 recovery when the refused file is the conversation's first file (threadId never set) | real Hub | file pre-placed at the default path, open, restart, rotation, then a file planted at the new path, open, rotation, open | PASS with note: refused `unrecorded`; after a restart the rotation opens the old file once more (refused, closed, nothing bound) and then retires it (F20); a file planted at the new path is refused `unrecorded` and retired without an open; final open binds with the Hub's id; planted and old ids never recorded | A3 |
| H3 | crash right after create | real Hub + real engine | Hub: open lost before the engine created the file / after it created it, new Hub; engine: identity chosen and never opened, and file created then host killed before admission | PASS: the chosen id is recorded before the open; lost-before reopens sending the same id; lost-after reopens the existing file (no id sent) and is admitted; real engine CRASH: both bind, the never-opened path gets the chosen id | A1, A3 |
| ROT | rotation, retired copy | real engine, raw opens under one conversation | F1 claimed+opened+bound, created TR; F2 claimed+opened+bound; F1 admitted again; F1's content copied over F2 | PASS: engine took both Hub ids; F1 now `unrecorded`; the retired copy at F2 reports F1's id: `mismatch`; restored F2 admitted. F2 does not own TR (F17, carried) | A1 |
| R1/R2/Z | F1, F1b x4, F1c Z2/Z3, F12 Z4/Z8 (no seeded rows, no row deleted) | real engine | see probe source | PASS: copy with main's id, sibling swap, Z2, Z3 `unrecorded`; in-place edits to main's and TM's id `mismatch`; 0 leaks; restored A, Z4 (genuine X) and Z8 (genuine B after an ungoverned copy) bind; engine bind with the recorded id on a forged file `agent_tool_bind_mismatch` | A1 |
| G | genuine reopen and restart keep created threads | real engine | A's own file after a host restart | PASS: bound as A, TA read | A1 |
| V/W/round3 | rounds 1-3 regression (F2 with operator stop, F3, F5, F7, F10, W1-W9) | real engine | earlier probes (real-Trash moves replaced by rm of their own temp) | PASS 23/2: the 2 = round-2 W7 (its bind now throws `agent_session_identity_unrecorded`: the refusal) and round-3 Z4 (that probe deletes X's row by hand first: the pre-change state, refused `unrecorded` by design) | A5 |
| H4 | main/work unchanged | real Hub | main conversation with a pre-existing file | PASS: opened, no durableSessionId sent, no row. Observation: an agent open for which the engine reports no id is opened but never bound (0 binds, no row) | A3 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 | F14 | race between the Hub's choice and the engine's open (hook and async) | planted file keeps its own id and is refused; planted id never recorded | PASS (A4 fails: bound as X, secret read) | A1, A2, A3 |
| X2 | F14 | planter knows the recorded id | no identity or thread gained | PASS (bound under the Hub's id, TX not owned, 0 leaks) | A1 |
| X3 | F15 | upgrade: pre-change file without a row, after a gateway restart | honest message; recovery that never opens the file; no identity for the old id | PASS (H1b); note F20 for a conversation whose first file was refused | A3 |
| X4 | F15 | recovery as a bypass: forged/planted file, planted at the new path | no identity through recovery | PASS (identity); F19: content of the refused file still flows into the new session (handoff pointer, thinking level) | A3 |
| X5 | F15 | crash right after create / before create | same chosen identity on the next gateway | PASS | A1, A3 |
| X6 | F1-F12 | forged durable state, stale state, swapped files | refused, genuine owners keep working | PASS | A1, A5 |
| X7 | merges | real Trash use in tests | 0 in this work's files; T07 guard not weakened | PASS | A6 |
| X8 | - | dirty worktree | verifier writes only verify-attempt-5* | PASS | A7 |
| X9 | - | hung commands, orphans | perl alarm; every world processesLeft 0 | PASS | A1, A5 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A1 | evidence json + log | round-5 real-engine probe and Hub probe on POST, with rounds 1-3 | task-16/verify-attempt-5/post.V5_EVIDENCE.json, logs/r1235-post.log |
| A2 | evidence json + log | round-5 probe and Hub probe on A4 (fail-first) | task-16/verify-attempt-5/a4.V5_EVIDENCE.json, a4.T16Z_HUB_EVIDENCE.json, logs/v5-a4.log |
| A3 | evidence json | Hub probe H1-H4 on POST | task-16/verify-attempt-5/post.T16Z_HUB_EVIDENCE.json |
| A4 | evidence json | Hub probe on A4 | task-16/verify-attempt-5/a4.T16Z_HUB_EVIDENCE.json |
| A5 | evidence json | rounds 1-3 on POST | task-16/verify-attempt-5/post.V16_EVIDENCE.json, post.V2_EVIDENCE.json, post.V3_EVIDENCE.json |
| A6 | logs | no-real-trash 5/0, real-Trash grep, T07 diff | task-16/verify-attempt-5/logs/no-real-trash.log, merge-checks.txt |
| A7 | json | verdict, findings, commands, counts | task-16/verify-attempt-5.json |
| A8 | sources | probes, A4 edit script, engine build and re-derive scripts (never in the worktree) | task-16/verify-attempt-5/*.txt |
| A9 | logs | tsc, units, contracts + plan QA, ownership x3, known failures, mutation, scans | task-16/verify-attempt-5/logs/ |
