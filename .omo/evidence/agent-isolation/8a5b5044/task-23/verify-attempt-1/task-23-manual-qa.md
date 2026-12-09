# Todo 23 verify attempt 1: manualQa matrix

Trees (see notes.md): `final` = 39973947 + the executor's 15 files (byte-equal to the worktree); `pre`/`prepost` = HEAD product bytes + the
final tests (+ verifier probes); `post` = final + verifier probes. All runs: dev slot launcher, clean env, own engine caches (probes/heavy.sh.txt).
Surfaces: "real engine" = pinned engine clone (agent-tool-authority patch) + real bridge + Hub + DecisionService + 294 provider + HTTP answer
route (`POST /api/decisions/:id/answer`, `POST /api/agent-collaboration/transfers/:id`) with scripted inference (gaps rig). "Store/Hub" = real
Store, Hub (no engine), AgentCollaboration and DecisionService (the Q07 world) or the collaboration store world.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | QA-T23-H stage (Q2) | real engine | `bun test test/contract/agent-collaboration-read-engine.contract.test.ts -t "T23-"` on pre, then plan QA on final | PASS (fails on pre: resumed false, stage invalidated by the next input; final: resumed, 1 stage input, artifact committed) | L-ff-pre, L-planqa |
| S2 | QA-T23-H read (F3) | real engine | plan QA command on final | PASS (F3 resumed read delivered once) | L-planqa |
| S3 | Q1 T23-P owner message then allow | real engine | plan QA on final; `-t "T23-"` on pre | PASS on final; pre: R interrupted at the owner input, allow -> permission_outcome_conflict | L-ff-pre, L-planqa |
| S4 | Q1 allow while the owner turn runs (+ second owner message) | real engine | `bun test test/contract/zz-v23-engine.probe.test.ts -t V23-E1` on post / prepost | PASS on post (order Q23V_ONE, Q23V_TWO, permission; 1 resume; main told once); prepost: R interrupted | L-eng-post, L-eng-pre, P-engine |
| S5 | Q1 deny while parked; B queue free | real engine | `-t V23-E2` | PASS on post (R interrupted, 1 reply, later request consumed) | L-eng-post, L-eng-pre, P-engine |
| S6 | Q1 Stop while parked | real engine | `-t V23-E3` | FAIL vs decision text (R stays parked through Stop; resumes after the next owner message): finding F4 | L-eng-post, L-eng-pre, P-engine |
| S7 | Q2 late identical replay | real engine | `-t V23-E4` on post | PASS (200 same artifact; 1 intent, 1 stage input, 1 stage turn; other submission 409) | L-eng-post, P-engine |
| S8 | Q2 guarded stage continuation vs peer queue | real engine (MessageGuard fixture rule) | `-t V23-E5` on post | FAIL (continuation refused twice, stays head; main's later request to A queued for 90 s): finding F2 | L-eng-e5, P-engine, P-t22guard |
| S9 | D1/D3/Q1/Q2 unit guards | Store/Hub | `bun test test/unit/agent-isolation-t23.test.ts test/unit/agent-collaboration-tool-permission.test.ts test/unit/security-check.test.ts` on final / pre | PASS on final 66/0; pre 28/38 (36 of 42 T23 guards fail on HEAD; the executor's 23 of 26 confirmed) | L-u-final, L-u-pre, L-ffcmp |
| S10 | tsc | CLI | `./node_modules/.bin/tsc --noEmit -p .` (TypeScript 7.0.2, 1925 files) on final and head | PASS exit 0 (negative control: a type error exits non-zero) | L-tsc-final, L-tsc-head, L-tsc-diag |

## adversarialCases

| id | criterion | class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A1 | QA-T23-F | ACK loss of the resumed parked continuation (U2) | unknown, never re-queued, replay adds nothing | PASS | L-unit-post, P-unit |
| A2 | QA-T23-F | duplicate answer (replayed submission; new submission, U5) | one continuation / one end | PASS | L-unit-post, L-planqa |
| A3 | QA-T23-F / Q1 | allow before the owner message | R resumes once after the owner turn | PASS (guard T23-Q1 "allow before"; E1 variant) | L-u-final |
| A4 | QA-T23-F / Q1 | rotation while parked (U3) | R ends once, nothing queued | PASS | L-unit-post |
| A5 | QA-T23-F / Q1 | revoke-all while parked, before the allow (U4, U4c) | R ends once, requester told once | FAIL: R waiting_owner forever, 0 replies (pre: ended with a reply): finding F1 | L-unit-post, L-unit-post2, L-unit-pre2 |
| A6 | QA-T23-F / Q1 | epoch change after the allow (queued) | definite refusal, R ends, head free | PASS (guard) | L-u-final |
| A7 | QA-T23-F / Q1 | cancel while parked (U7) | R ends once | PASS | L-unit-post2 |
| A8 | QA-T23-F / Q1 | deny answered before the owner message (U1) | deny ends R (decision) | FAIL: R resumes after the owner's newer input with the denied outcome: finding F3 | L-unit-post, L-unit-pre |
| A9 | QA-T23-F | Stop while parked (E3) | decision lists Stop as ending R | FAIL / needs ruling: finding F4 | L-eng-post |
| A10 | QA-T23-F | replayed identical stage allow | no double resume / export | PASS (E4) | L-eng-post |
| A11 | QA-T23-A | stage continuation bind abuse by another request (U6) | refused | FAIL at the Store boundary (X commits R's sealed file); Hub never builds such a binding: finding F5 | L-unit-post |
| A12 | QA-T23-A | stage continuation bind by a non-peer / stale / read input (bridge) | refused | PASS (executor guard: reservation required, never with readContinuationId; stale continuation skipped once its binding is replaced, guard "never queued again") | L-u-final |
| A13 | QA-T23-A | sender grant copied to recipient | recipient admits under its own binding/authority | PASS (guards T23-Q2 admission tables; D3 epoch) | L-u-final |
| A14 | QA-T23-F | user question / steer not bypassed | ordinary owner question still ends R; steer before the stage allow invalidates it | PASS (guards T23-Q1 "ordinary owner question", T23-Q2 "owner input before the allow") | L-u-final |
| A15 | QA-T23-F | already released read; digest/epoch swap at release | refused | PASS (existing F3/J04 guards unchanged, in the unit gate) | L-units |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| L-ff-pre | log | T23-H/T23-P on HEAD product bytes | logs/ff-contract-pre.log |
| L-planqa | log | plan QA command on final, 9/0 | logs/g-planqa-23.log |
| L-eng-post | log | engine probes E1-E4 on post | logs/v23-engine-post.log |
| L-eng-pre | log | engine probes E1-E3 on prepost | logs/v23-engine-pre.log |
| L-eng-e5 | log | engine probe E5 on post | logs/v23-engine-e5.log |
| L-unit-post / L-unit-pre | log | unit probes U1-U6 on post / prepost | logs/v23-unit-post.log, logs/v23-unit-pre.log |
| L-unit-post2 / L-unit-pre2 | log | unit probes U4b, U4c, U7 | logs/v23-unit-post2.log, logs/v23-unit-pre2.log |
| L-u-final / L-u-pre | log | t23 + Q07 + security-check units | logs/u-t23-final.log, logs/u-t23-pre.log |
| L-ffcmp | text | executor fail-first list vs this run | logs/ff-units-compare.txt |
| L-tsc-final / L-tsc-head / L-tsc-diag | log | tsc | logs/g-tsc-final.log, logs/g-tsc-head.log, logs/g-tsc-final-diag.log |
| L-units | log | whole unit suite (final, head) | logs/g-units-final.log, logs/g-units-head.log |
| P-unit / P-engine / P-t22guard | probe source | verifier probes | probes/zz-v23-probe.test.ts.txt, probes/zz-v23-engine.probe.test.ts.txt, probes/zz-v23-t22-guard.ts.txt |

## Added during the gates
| id | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S11 | regression (todo 22) / Q2 race | real engine | `bun test test/contract/agent-collaboration-api.contract.test.ts -t 'T22 collaboration stage on the real engine'` on final (twice) and pre | FAIL on final 2 of 2 (T22-A binding_missing after A:stage#0); PASS on pre: finding F9 | logs/g-t17-19-22.log, logs/g-t22a-rerun-final-1.log, logs/g-t22a-rerun-pre.log |
