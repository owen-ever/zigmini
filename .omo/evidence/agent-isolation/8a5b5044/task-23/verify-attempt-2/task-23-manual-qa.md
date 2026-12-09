# manualQa - todo 23, verify attempt 2

Surfaces: Store/Hub through the real modules in a unit world (bun test, data-shaped); real engine + bridge + Hub + DecisionService + 294 provider + fake
model (gaps rig / t22 world, bun test, data-shaped rows `V23B_ROW`, `T22_ROW`, `GAPS_OBSERVATIONS`). No HTTP server of production, no browser (not
needed: the behaviour is Store/engine-shaped). Trees: a1 = attempt-1 bytes, final = worktree bytes, head = 39973947 (notes.md). All invocations run
through probes/heavy.sh.txt (slot launcher, clean env) from the tree root.

## surfaceEvidence

| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S-F9 | F9 / QA-T23-F / T22-A | real engine, t22 world | `bun test test/contract/agent-collaboration-api.contract.test.ts -t 'T22 collaboration stage on the real engine'` x3 final, x2 a1, x1 mutB | PASS (final 3/3; a1 2/2 FAIL binding_missing; mutB FAIL 403) | L-t22f1, L-t22f2, L-t22f3, L-t22a1, L-t22a2, L-mutB-t22 |
| S-F1 | F1 / Q1 revoke | unit world + real engine | `bun test test/unit/zz-v23b-probe.test.ts` (U4, U4c); `bun test test/contract/zz-v23b-engine.probe.test.ts` (E7) | PASS for "R ends only, one final reply" (a1 FAIL); requester's reply turn refused by the access gate (F12, pre-existing) | L-ufinal, L-ua1, L-efinal, L-ea1, L-dfinal |
| S-F7 | F7 | unit + real engine | U4b; E8 | PASS (a1 and head FAIL) | L-ufinal, L-ua1, L-uhead, L-efinal, L-ea1, L-ehead |
| S-F2 | F2 | real engine, t22 world with MessageGuard | E5 on final, a1, mutA | PASS (a1 FAIL; mutA FAIL) | L-efinal, L-ea1, L-mutA |
| S-F3 | F3 | unit world | U1 | PASS (a1 FAIL) | L-ufinal, L-ua1 |
| S-F4 | F4 / Q1 Stop | unit (Hub.interrupt) + real engine | N1; E3 | PASS for "R ends once, nothing resumes" (a1 FAIL); requester's reply held (F10) | L-ufinal, L-ua1, L-efinal, L-ea1 |
| S-F10 | Q1 "C is told" after Stop | real engine | `V23B_ONLY=D-stop,D-revoke,D-deny,E7b ...engine probe` (final, head); `V23B_ONLY=D-stop-card` (final) | FAIL (reply queued after Stop, after a second wake and after the card is answered) | L-dfinal, L-dhead, L-dcard |
| S-F5 | F5 / QA-T23-A | unit store world | U6 with/without | PASS (a1 FAIL) | L-ufinal, L-ua1 |
| S-F6 | F6 / Q2 replay | real engine, t22 world | E4 | PASS | L-efinal |
| S-E1 | Q1 allow during owner turn | real engine | E1 | PASS | L-efinal |
| S-E2 | Q1 deny parked | real engine | E2 | PASS | L-efinal |
| S-U235 | ACK loss, rotation, duplicate deny, cancel | unit world | U2, U3, U5, U7 | PASS | L-ufinal |
| S-H | QA-T23-H/F/A plan QA | real engine | `bun test test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-collaboration-read-engine.contract.test.ts test/contract/agent-collaboration-stop.contract.test.ts` on a fresh git copy | PASS 10/0 | L-planqa |
| S-T18 | todo-18 Stop unchanged | unit + contract | todo-18 QA command; N8 | PASS 169/0; N8 ends 0 | L-t18, L-ufinal |

## adversarialCases

| id | criterion | adversarial class | expected behaviour | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A-01 | F9 | race: owner input bound while a stage continuation run settles | owner's calls keep their binding | PASS (T22 3/3 + gate; a1 2/2 FAIL) | L-t22f1, L-t22a1 |
| A-02 | F9 attack | late client binding after settle | still revoked (existing guard "settle rejects late client binding and execute") | PASS (whole unit run incl. agent-collaboration-api guards; t23 F9 guard row "owner-ran") | L-units |
| A-03 | F9 attack | stale binding into a later turn | a kept client binding is usable only by a run whose latest user entry carries its inputId (observeClientInput / clientInvocation); any other run gets native_input_mismatch; a later bind replaces it | PASS by code flow (agent-collaboration.ts:166-285) + T23-B and E6 rows | L-efinal, L-planqa |
| A-04 | F9 attack | owner input joins the stage turn (parked model call) | owner turn's stage call answered, no blocked event | PASS (E6 on final, a1, mutB) | L-efinal, L-mutB-e6 |
| A-05 | F9 mutant | Hub settle retire unfiltered | committed T22-A fails | PASS (mutB T22-A FAIL 403) | L-mutB-t22 |
| A-06 | F2 mutant | Hub F2 catch removed | a committed test fails | FAIL: only my scratch E5 fails; no committed test covers the line (F11) | L-mutA |
| A-07 | F1/F4 | double notification: Stop+Stop, Stop+deny, revoke+Stop, Stop+revoke, revoke x2 | exactly one reply | PASS (N2, N5, N6) | L-ufinal |
| A-08 | F4 | queued allow then Stop | allow rejected, never admitted, one reply | PASS (N7) | L-ufinal |
| A-09 | F4 | Stop on a held, not parked request | todo-18 unchanged elsewhere | PASS with note F13 (final ends R; HEAD ended it later) | L-ufinal, L-uhead, L-efinal, L-ehead |
| A-10 | F4 | Stop on an executing request | new step touches nothing | PASS (N8; t18 169/0) | L-ufinal, L-t18 |
| A-11 | F1 | revoke-all during the asking run (before its settle) | R ends once, no resume | PASS (E10; a1 FAIL) | L-efinal, L-ea1 |
| A-12 | F1 | revoke-all with no card | R untouched | PASS (N9) | L-ufinal |
| A-13 | F1 route | revoke-all without the route wake | (control) | requester not told in 30 s -> wake is load-bearing and untested (F11) | L-dfinal |
| A-14 | F3 | deny queued, agent idle, then Stop | one end, deny never admitted | PASS (N4; a1 and head FAIL) | L-ufinal, L-ua1, L-uhead |
| A-15 | F5 | foreign stage continuation id on another request's input | input_source_mismatch, nothing sent | PASS (U6-with; a1 FAIL) | L-ufinal, L-ua1 |
| A-16 | QA-T23-A | sender grant copy / grandchild or other-request result | refused | PASS (U6 control, t23 guards in unit run, plan QA) | L-ufinal, L-units, L-planqa |
| A-17 | collaboration not terminal | one request ended | independent request and child keep state | PASS (U1, U4, N1, N8 rows) | L-ufinal |
| A-18 | input randomization / prose | not_applicable: no prose or random input is under test; all inputs are fixed fixtures | - | not_applicable | - |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| L-ufinal | log | unit probes on final, 19/0 | verify-attempt-2/logs/u-probe-final.log |
| L-ua1 | log | unit probes on attempt-1 bytes, 8/11 | verify-attempt-2/logs/u-probe-a1.log |
| L-uhead | log | unit probes on HEAD product + final tests, 13/6 | verify-attempt-2/logs/u-probe-head.log |
| L-efinal | log | engine probes E1-E10 on final | verify-attempt-2/logs/e-probe-final.log |
| L-ea1 | log | engine probes E3,E5-E8,E10 on attempt-1 bytes | verify-attempt-2/logs/e-probe-a1.log |
| L-ehead | log | engine probes E3,E7-E10 on HEAD | verify-attempt-2/logs/e-probe-head.log |
| L-dfinal | log | delivery diagnostics D-stop/D-revoke/D-deny + E7b, final | verify-attempt-2/logs/e-diag-final.log |
| L-dhead | log | delivery diagnostics, HEAD | verify-attempt-2/logs/e-diag-head.log |
| L-dcard | log | D-stop-card: reply held after Stop, second wake, deny | verify-attempt-2/logs/e-diag-stop-card.log |
| L-t22f1 | log | T22 block final run 1 | verify-attempt-2/logs/t22-final-1.log |
| L-t22f2 | log | T22 block final run 2 | verify-attempt-2/logs/t22-final-2.log |
| L-t22f3 | log | T22 block final run 3 | verify-attempt-2/logs/t22-final-3.log |
| L-t22a1 | log | T22 block attempt-1 run 1 (binding_missing) | verify-attempt-2/logs/t22-a1-1.log |
| L-t22a2 | log | T22 block attempt-1 run 2 (binding_missing) | verify-attempt-2/logs/t22-a1-2.log |
| L-mutA | log | E5 on the Hub-catch mutant | verify-attempt-2/logs/m-hub-stage-catch-E5.log |
| L-mutB-e6 | log | E6 on the settle-retire mutant | verify-attempt-2/logs/m-hub-retire-E6.log |
| L-mutB-t22 | log | T22 block on the settle-retire mutant (T22-A 403) | verify-attempt-2/logs/m-hub-retire-t22.log |
| L-planqa | log | plan QA command on a fresh git copy, 10/0 | verify-attempt-2/logs/g-planqa-23.log |
| L-t18 | log | todo-18 QA command, 169/0 | verify-attempt-2/logs/g-t18-stop.log |
| L-units | log | whole unit suite on finalg, 6214/1 (T12) | verify-attempt-2/logs/g-units-finalg.log |
| P-unit | source | unit probe source | verify-attempt-2/probes/zz-v23b-probe.test.ts.txt |
| P-engine | source | engine probe source | verify-attempt-2/probes/zz-v23b-engine.probe.test.ts.txt |
| P-heavy | source | slot/clean-env wrapper | verify-attempt-2/probes/heavy.sh.txt |
