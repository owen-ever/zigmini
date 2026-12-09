# Todo 27 verify attempt 1: manualQa matrix

Verifier: independent adversarial verifier (Claude Opus 5.5), gateway work 8a5b5044. Target: worktree
~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t27, HEAD d9c36fbc, change uncommitted. The worktree bytes equal
doneclaim.json (8/8 sha256), and fail-first/bytes/ equals d9c36fbc (5/5 sha256). All runs used my own copies under
~/Developer/zigmini-gateway-wt/t27-verify1-root (git archive trees, APFS clones of the int node_modules, own engines), through the shared
heavy-slot launcher in `env -i` (probes/heavy.sh.txt). Paths are written as ~.

Engines:
- Contract engine 5.1.79-zgw.10 (manifest revision 10): APFS clone of the built cache (no download). Revision 7 for 2371e164: built offline
  from the read-only shared stock 5.1.79 with that tree's own patches (probes/build-engine.ts.txt, bisect/2371e164/engine-build.log).
- Agent-isolation candidate engine: E2 revision 3 (stock 5.1.79 + revision-3 patches of 5a774c7f, probes/build-e2r3.ts.txt) plus the 16
  candidate patches through the final tree's own buildEngineClone (probes/build-candidate.ts.txt, probes/candidate-engine-build.log).

Browser: Aside CLI (`aside repl`, persistent stdin session; `aside guide repl` read first; `aside help` never run). Own tabs only.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bisection (a) d9c36fbc | delivery regression question | real gateway (inbox-server) + real bridge + contract engine zgw.10 + scripted fake model, browser via Aside | `run-bisect.sh d9c36fbc` = `heavy.sh <tree> test 1500 <log> bun .omo/evidence/agent-collaboration-292/f3fix-56c69b17/driver/f3fix-live.ts <out>` with ZGW_TEST_EVIDENCE_DIR | FAIL reproduced (card never completes); gateway log `collaboration dispatch failed (<agent conv>): agent_authority_unsupported` | B-a1, B-a2 |
| S2 bisection (b) 474dcca5 | same | same | `run-bisect.sh 474dcca5` | FAIL, same log line | B-b1, B-b2 |
| S3 bisection (c) d0103dc2 | same | same | `run-bisect.sh d0103dc2` | FAIL, same log line | B-c1, B-c2 |
| S4 bisection (d) 2371e164 | same | same, contract engine zgw.7 (its own manifest revision 7) | `run-bisect.sh 2371e164` | FAIL, same log line | B-d1, B-d2, B-d3 |
| S5 bisection (e) origin/dev 0c277c16 | same | same, zgw.10 | `run-bisect.sh 0c277c16` | PASS: card completed with the result while the listing was blocked | B-e1, B-e2 |
| S6 bisection (e') current origin/dev 693ebcbe | same | same, zgw.10 | `run-bisect.sh 693ebcbe` | PASS | B-f1, B-f2 |
| S7 control d9c36fbc + candidate engine | cause confirmation | same driver, ZGW_OMO_BIN = candidate engine (agent_tool_authority_binding) | `V_EXTRA="... ZGW_OMO_BIN=<cand>/engine/node_modules/.bin/omo" heavy.sh <d9c36fbc> test 1500 ... f3fix-live.ts` | PASS: completed with result | B-g1, B-g2 |
| S8 QA-T27-H/F/A on final bytes | QA-T27-H, -F, -A; acceptance | real gateway + real bridge + candidate engine + scripted fake model; real web app DOM in Aside; real agent D completes, real agent E is cancelled | `heavy.sh <final> test 1500 qa-run-4.log bun probes/t27-qa.ts <final> <out>` with ZGW_OMO_BIN=<cand> | PASS 26/26 | Q-1, Q-2, Q-3..Q-9 |
| S9 same QA on pristine d9c36fbc (real-surface fail-first) | the QA detects the defect | same driver, pristine web files | `heavy.sh <d9c36fbc> test 1500 qa-run-pristine-d9c36fbc.log bun probes/t27-qa.ts <d9c36fbc> <out>` | 12 checks FAIL as expected (V-F1 card back to queued with cancel; listing rows and injected frames move the completed card; another request's receipt cancels the card) | Q-10, Q-11 |

S8 check list (qa/qa.json): V-H live (real agent result, live frames, listing held), V-F1 setup (held real listing older than the completed
revision; the only listing started), V-F1 (stays completed, result kept, no cancel, history never goes back), V-H recheck, V-A newer setup /
newer / stale frames after (a genuinely newer listing revision while every state and result frame of the request was buffered; the card
completed without the result, which only a live frame carries; the flushed stale frames never move it back), V-A reconnect replay (the app's own
reconnect after its socket was closed), four injected live frames (revision-less running, same revision failed, newer revision running, older
revision queued) cloned from a captured real stored frame, four rewritten listing rows (same revision running, same revision other resultId,
older revision queued, newer revision failed), V-F2c (stale cancel receipt on a completed card), V-A another request (refusal
request_mismatch), V-A per request (other cards unchanged), server never moved E on the refused answer, V-F2 setup / V-F2 (real cancel, real
receipt cancel_requested rev 3 held until the real live cancelled rev 4), injection control (the same injected shape moves a running card), V-H
reload (server state, result, cancel presence, one card each). Screens: desktop 1440x900 dark and light, mobile 390x844 dark and light.

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A1 | QA-T27-F | stale listing after live terminal (completed) | real listing rev 1 held, released after live completed rev 4: card stays completed with result, no cancel | PASS | Q-1 (V-F1), Q-3 |
| A2 | QA-T27-F | stale cancel receipt after live terminal (cancelled, all real) | real receipt cancel_requested rev 3 released after live cancelled rev 4: card stays cancelled | PASS | Q-1 (V-F2), Q-7 |
| A3 | QA-T27-F | stale cancel receipt after live terminal (completed) | receipt rev 3 (page-answered, labelled) on completed rev 4: stays completed | PASS (the line under the card then reads the receipt sentence; finding N3) | Q-1 (V-F2c) |
| A4 | QA-T27-A | another request's receipt | refusal line request_mismatch on this card; no state change here or on the named request | PASS | Q-1 |
| A5 | QA-T27-A | same revision, conflicting content | listing row / live frame at the card's revision with another state or result changes nothing | PASS | Q-1 |
| A6 | QA-T27-A | reconnect / reload replay | app's own reconnect and a reload keep terminal states, one card each | PASS | Q-1, Q-5, Q-6 |
| A7 | acceptance | per-request state and error mixing | refusal on one card leaves every other card's state, line and error flag unchanged | PASS | Q-1 |
| A8 | QA-T27-A | revision-less event after terminal | injected revision-less running frame does not move completed (injection path proven by a positive control) | PASS | Q-1 |
| A9 | QA-T27-A | genuinely newer revision via listing while live is stale | listing completed rev 4 moves the card while all live frames are buffered; flushed stale frames never move it back | PASS | Q-1 |
| A10 | acceptance | newer revision with another state after terminal | injected frame / listing row with a higher revision and another state does not move completed | PASS | Q-1 |
| A11 | fail-first | the same attacks on the pristine tree | the QA must fail on d9c36fbc | PASS (12 checks fail) | Q-10 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| B-a1 | log | F3 driver run on d9c36fbc | bisect/d9c36fbc/run.log |
| B-a2 | log | isolated gateway log (agent_authority_unsupported) | bisect/d9c36fbc/gateway.log |
| B-b1 | log | driver run 474dcca5 | bisect/474dcca5/run.log |
| B-b2 | log | gateway log 474dcca5 | bisect/474dcca5/gateway.log |
| B-c1 | log | driver run d0103dc2 | bisect/d0103dc2/run.log |
| B-c2 | log | gateway log d0103dc2 | bisect/d0103dc2/gateway.log |
| B-d1 | log | driver run 2371e164 | bisect/2371e164/run.log |
| B-d2 | log | gateway log 2371e164 | bisect/2371e164/gateway.log |
| B-d3 | log | offline revision-7 engine build | bisect/2371e164/engine-build.log |
| B-e1 | log | driver run origin/dev 0c277c16 (pass) | bisect/0c277c16/run.log |
| B-e2 | json+png | driver checks and screenshots 0c277c16 | bisect/0c277c16/checks.json, bisect/0c277c16/*.png |
| B-f1 | log | driver run origin/dev 693ebcbe (pass) | bisect/693ebcbe/run.log |
| B-f2 | json | driver checks 693ebcbe | bisect/693ebcbe/checks.json |
| B-g1 | log | control run d9c36fbc + candidate engine (pass) | bisect/d9c36fbc-cand/run.log |
| B-g2 | json+png | control checks and screenshots | bisect/d9c36fbc-cand/checks.json, bisect/d9c36fbc-cand/*.png |
| Q-1 | json | final-bytes QA result 26/26 with every check detail | qa/qa.json |
| Q-2 | log | final-bytes QA run log (exit 0) | qa/qa-run-4.log |
| Q-3 | png | completed card desktop dark | qa/vh-completed-desktop-dark.png |
| Q-4 | png | completed card desktop light / mobile dark / mobile light | qa/vh-completed-desktop-light.png, qa/vh-completed-mobile-dark.png, qa/vh-completed-mobile-light.png |
| Q-5 | png | after reload desktop | qa/vh-reloaded-desktop-dark.png |
| Q-6 | png | after reload mobile | qa/vh-reloaded-mobile-dark.png |
| Q-7 | png | cancelled card after the late real receipt | qa/vf2-terminal-desktop-dark.png |
| Q-8 | txt | the QA driver | probes/t27-qa.ts.txt |
| Q-9 | log | earlier driver attempts (driver bugs, kept: concurrent REPL calls; frame of the agent conversation) | qa/qa-run-1-attempt.log .. qa/qa-run-3-attempt.log, qa/attempt-*-qa.json |
| Q-10 | json | the same QA on pristine d9c36fbc (12 failures) | qa-pristine/qa.json |
| Q-11 | log | pristine QA run log | qa-pristine/qa-run-pristine-d9c36fbc.log |
