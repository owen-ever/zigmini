# Todo 23 verify attempt 3 - manualQa matrix

Surfaces: U = real Store + Hub + DecisionService + 294 ledger in one process (`bun test test/unit/zz-v23c-probe.test.ts`, scratch probe);
E = real engine clone (rev-3 E2 source 5.1.79-4bd5aba13b689e01), real bridge, Hub and decision HTTP route (gapsRig, scripted inference)
(`bun test test/contract/zz-v23c-engine.probe.test.ts`, scratch probe); C = committed tests (`bun test <file> -t <case>`). Every command ran
through the dev slot launcher (probes/heavy.sh.txt, probes/chain.sh.txt). Trees: final = finalg/finp/qag; a2 = attempt-2 bytes (a2p, a2t =
a2 src + final tests); head = HEAD; mutA/mutW/mutC = final with one line removed by hand.

## surfaceEvidence
| id | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| SE-1 | F10 Stop parked: card closes, reply is requester's head, later allow 409, nothing resumes | U | final `bun test test/unit/zz-v23c-probe.test.ts` (F10-1) | PASS | L-u-fin |
| SE-2 | F10 fail-first | U | same on a2 and head | PASS (fails as expected: pending, head null) | L-u-a2, L-u-head |
| SE-3 | F10 D-stop: one reply turn for the requester's model | E | final probe D-stop | PASS (card closed, reply consumed, 1 turn, 0 permission) | L-e-fin, T-e-fin |
| SE-4 | F10 D-stop / D-stop-card fail-first | E | a2 `V23C_ONLY=D-stop,D-stop-card,...` | PASS (fails as expected) | L-e-a2, T-e-a2 |
| SE-5 | F10 committed tests fail-first | C | a2t `bun test test/unit/agent-isolation-t23.test.ts`; `-t 'T23-S|T23-R'` | PASS (50/4; T23-S, T23-R fail) | L-a2t-unit, L-a2t-tp |
| SE-6 | F10 removal proof (Store close line) | C | mutC t23 guards; `-t T23-S` | PASS (3 guards fail; T23-S fails) | L-mutC-unit, L-mutC-S |
| SE-7 | F11a removal proof (hub.ts F2 catch) | C | mutA `-t T23-G` | PASS (T23-G fails, later request queued) | L-mutA |
| SE-8 | F11b removal proof (Hub hook) | C | mutW `-t T23-R`; t23 guards | PASS (T23-R fails; unit guards 54/0, real engine only) | L-mutW-R, L-mutW-unit |
| SE-9 | F11b revoke-all with no manual wake tells requester once | E | final RV-parked/RV-held/RV-asking; a2 RV-parked/RV-held | PASS (final: 1 final reply + 1 end notice; a2: reply queued, no end notice) | T-e-fin, T-e-a2 |
| SE-10 | One end notice per final reply (no storm) | E | final `V23C_ONLY=N-stop,N-revoke,N-deny` | PASS | L-e-diag |
| SE-11 | Q1 allow during owner turn, deny parked, Stop parked (E1-E3) | E | final probe E1, E2, E3 | PASS | L-e-fin |
| SE-12 | F9 T22 block on exact signals x3 | C | final `-t 'T22 collaboration stage on the real engine'` x3 | PASS 3/0 x3 | L-t22 |
| SE-13 | Gates | C | tsc (+negative control), units, t23, collab 1/2, 17-19/22, todo-18, attachment, rev-7, ownership x3, todo-16, known 19, affected, tool-engine vs HEAD, plan QA, re-derive, mutation x2 | PASS (see verify-attempt-3.json gates) | L-gates |

## adversarialCases
| id | criterion | class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| AC-1 | card-close scope | another request's card on the same agent (S1) | stays pending | PASS | L-u-fin |
| AC-2 | card-close scope | owner-turn card on the same agent (S1, S2) | stays pending | PASS | L-u-fin |
| AC-3 | idempotence | close twice: Stop, then revoke-all x2 with reopen (S3) | card unchanged, 1 reply | PASS | L-u-fin |
| AC-4 | order/race | allow already answered then Stop (F10-3/4, O-allow-in-turn-stop) | R ends, continuation rejected, 0 permission turns, 1 reply | PASS | L-u-fin, T-e-fin |
| AC-5 | alternative end path | owner cancel of held R (F10-6) | card closed, reply dispatchable (HEAD: held) | PASS | L-u-fin, L-u-head |
| AC-6 | alternative end paths | deny / rotation / card cancel (F10-5, 8, 9) | 1 reply, dispatchable | PASS | L-u-fin |
| AC-7 | duplicate / order | deny-Stop, Stop twice + allow, Stop-revoke | 1 final reply, 1 reply turn, allow after Stop 409 | PASS | T-e-fin |
| AC-8 | wake storm | second wake after Stop, sync wake + Store hook | one end notice per final reply | PASS | L-e-diag, T-e-fin |
| AC-9 | other linked decision kind | pending owner QUESTION of an ended request | record | FINDING F14 (reply held; identical on HEAD) | L-u-fin, L-u-head |
| AC-10 | network/browser/real tailscale | not_applicable | the change touches no network or browser surface | not_applicable | - |

## artifactRefs (paths under task-23/verify-attempt-3/)
| id | kind | description | path |
| --- | --- | --- | --- |
| L-u-fin | log | unit probes on final, 16/0 | logs/u-probe-finp.log |
| L-u-a2 | log | unit probes on attempt-2 bytes, 10/6 | logs/u-probe-a2p.log |
| L-u-head | log | unit probes on HEAD, 10/6 | logs/u-probe-headp.log |
| L-e-fin | log | engine probes on final | logs/e-probe-finp.log |
| T-e-fin | table | per-row extract of L-e-fin | logs/e-probe-finp-table.txt |
| L-e-a2 | log | engine probes on attempt-2 bytes | logs/e-probe-a2p.log |
| T-e-a2 | table | per-row extract of L-e-a2 | logs/e-probe-a2p-table.txt |
| L-e-diag | log | notice diagnostics N-stop/N-revoke/N-deny | logs/e-diag-finp.log |
| L-a2t-unit | log | committed t23 guards on attempt-2 source, 50/4 | logs/a2t-unit.log |
| L-a2t-tp | log | committed T23-S/T23-R on attempt-2 source, 0/2 | logs/a2t-tp.log |
| L-mutA | log | T23-G with the F2 catch removed, 0/1 | logs/mutA-G.log |
| L-mutW-R | log | T23-R with the Hub hook reverted, 0/1 | logs/mutW-R.log |
| L-mutW-unit | log | t23 guards with the hook reverted, 54/0 | logs/mutW-unit.log |
| L-mutC-unit | log | t23 guards with the close line removed, 51/3 | logs/mutC-unit.log |
| L-mutC-S | log | T23-S with the close line removed, 0/1 | logs/mutC-S.log |
| L-t22 | log | T22 block x3 on final, 3/0 each | logs/t22-final-1.log, -2.log, -3.log |
| L-gates | log | gate logs | logs/g-*.log, chainB-part1.out, chainC.out |
| P-u | probe | unit probe source | probes/zz-v23c-probe.test.ts.txt |
| P-e | probe | engine probe source | probes/zz-v23c-engine.probe.test.ts.txt |
| N-notes | notes | notes, run history | notes.md |
