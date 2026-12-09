# manualQa: todo 25, verifier attempt 2

All paths are relative to `.omo/evidence/agent-isolation/8a5b5044/task-25/verify-attempt-2/`. Every run used my own trees under ~/Developer/zigmini-gateway-wt/t25-verify2-root (finalg = the worktree's 16 files on d0103dc2; headg = pristine d0103dc2; t05p = pristine + the anchor fix only), the slot launcher, a clean env and isolated homes.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bytes | doneclaim sourceSha256 16 files; product = attempt 1 | files | sha256 of the 16 files vs attempt-2/doneclaim.json and task-25/doneclaim.json (bun crypto) | PASS 16/16; 7 product files equal attempt 1, only 2 test files differ | A-notes |
| S2 /runtime states | N1, QA-T25-H/F | HTTP GET /api/agents/:id/runtime on a real gateway process (bun src/main.ts) + wire engine | `bun test test/contract/agent-tool-application.contract.test.ts` (case "QA-T25-H/F: /runtime ...") in finalg | PASS (none -> applied with appliedSha = recordedSha = definitionSha -> not_ready -> unknown) | A-planqa, A-rot5 |
| S3 Hub skill report | N1 | real Hub + OmoClient over the t05 hubFixture wire | `bun test test/unit/agent-isolation-t05.test.ts` (guard "QA-T25 the runtime view ...") | PASS | A-planqa |
| S4 hub.ts t05 mutants exhaustive | N1, seed 1925273775 hub.ts:3348 | mutation runner (runMutant, t05 gateway spec) | `PROBE_SET=hub bun test test/contract/zz-b3.test.ts` in qag | PASS 18/18 killed, the 6 attempt-1 survivors by the new QA-T25 guard | A-hub, A-probe-b3 |
| S5 hand mutants P1/P2/P3 (+X1-X4) | N1 strictness | bun test over mutated src/hub.ts clones | `bun hand-mutants.ts finalg handmut` (`bun test -t QA-T25` contract + t05 unit) | PASS: each fails its new test(s); control 6/0 | A-hand, A-probe-hand |
| S6 rotation | N2, QA-T25-F "rotation 중 조회" | WebSocket conversation.rotate + HTTP list and /runtime on a real gateway; engine holds zgw.continuity_readiness | contract case "QA-T25-F: during a wire-level rotation ..."; `--rerun-each 5` | PASS 10/10 repeated; pending/appliedRevision null/session none during, applied/open after | A-rot5, A-planqa |
| S7 M1/M2 | N2 | same, on mutated src/hub.ts | hand-mutants M1, M2 | PASS: each fails only the rotation contract | A-hand |
| S8 attempt-1 regression | QA-T25-H/F/A via V-ROT, V-INC, V-RT, V-ACK, V-YAML, compat | HTTP (curl-equivalent fetch with status and body recorded) + WebSocket on a real gateway | `PROBE_TREE=final bun test test/contract/zz-t25v2-probe.test.ts` in qag; `-t compat` in headq | PASS 6/6; normalized outputs equal attempt 1's; old-client keys all kept | A-probe, A-probe-out, A-compat |
| S9 t05 survivors pre-existing | item 4 | mutation runner, every candidate | `PROBE_SET=gateway|engine bun test test/contract/zz-v2-all.test.ts` in t05p and qag; `ZGW_MUTATION_SEED=<s> bun scripts/mutation-run.ts agent-isolation-t05` in t05p for 582908817, 765057836, 1925273775 | PASS (claim confirmed and widened): same 14 gateway + 1 engine survivors on pristine and final, 0 in todo-25 regions | A-all, A-seeds, A-probe-all |
| S10 count | 23 cases, 17 guards, 74% | source | count GUARDS/test() in the 4 files | PASS | A-notes |
| S11 gates | tsc, units, plan QA, agent-tool-*, engine, affected, ownership x3, known group, mutation, scan | CLI | see notes.md gate table | PASS except the pre-existing items (N9, t05 survivors, 2 unit failures, 19 known) which are identical on pristine | A-gates, A-scan |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| AD1 not-ready report with entries | N1 | partial / not-ready state presented as done | not_ready, nothing listed, SHA and manifest null | PASS | A-planqa, A-hand (P1, X4) |
| AD2 malformed report (6 shapes) | N1 | malformed input | unknown, nothing listed | PASS | A-planqa, A-hand (X3) |
| AD3 failed skills request | N1, QA-T25-F unknown model state | dependency failure | unknown, never applied or saved list | PASS | A-planqa, A-hand (P3a, P3b) |
| AD4 non-string appliedSha/manifest, extra entry fields | N1 | type confusion / field smuggling | null values, extra field dropped | PASS | A-planqa, A-hand (P2, X1, X2) |
| AD5 rotation in progress | N2 | concurrency / mid-transition read | pending, appliedRevision null, /runtime none | PASS | A-rot5, A-hand (M1, M2) |
| AD6 test nondeterminism | N2 | timing luck | exact signals only; no fixed sleeps; repeated runs green | PASS (5x rerun 10/10; ordering checked in hub.ts:2305-2410) | A-rot5 |
| AD7 forged policy ACK POST (trusted + LAN) | QA-T25-A | forged client value | 404 / 401 and never applied | PASS | A-probe-out (forged-ack-final.json) |
| AD8 YAML web=true, skill and model named like tools | QA-T25-A | name collision | no grant, not applied | PASS | A-probe-out (yaml-final.json) |
| AD9 engine disconnect and other-incarnation ACK | QA-T25-F | stale identity | never applied until the new open's ACK | PASS | A-probe-out (incarnation-final.json) |
| AD10 /runtime from LAN, foreign Host, other agent | QA-T25-A | authorization / cross-agent leak | 403 / 403 / only own values; no session opened | PASS | A-probe-out (runtime-final.json) |
| AD11 old client | Acceptance (구형 클라이언트 호환) | compatibility | every pristine key still present | PASS | A-compat |
| AD12 omo-ready check removed in agentRuntime (X5) | N1 wiring | redundant guard | not claimed by todo 25; survives (info I1) | not_applicable: unreachable on the driven paths because the Hub clears sessionId on disconnect (V-INC) | A-hand |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-notes | notes | verification notes, bytes, counts, findings | notes.md |
| A-planqa | log | plan QA + todo-25 + t05 unit run | logs/a-planqa.log |
| A-rot5 | log | rotation and /runtime contracts, rerun-each 5 | logs/a-rot-rerun5.log |
| A-hand | log | hand mutants M1, M2, P1-P3, X1-X5 | logs/a-hand-mutants.log |
| A-probe-hand | source | hand mutant runner | probes/hand-mutants.ts.txt |
| A-hub | log | exhaustive hub.ts t05 mutants | logs/m-hub-exhaustive.log |
| A-probe-b3 | source | verifier-1 B3 probe reused | probes/zz-b3.test.ts.txt |
| A-probe | log | regression probes on final | logs/a-probe-final.log |
| A-probe-out | data | probe outputs (final + pristine compat) | probe-out/ |
| A-compat | data | old-client key comparison | probe-out/compat-compare.txt |
| A-all | log | exhaustive t05 candidates, pristine and final | logs/m-all-gateway-pristine.log, logs/m-all-gateway-final.log, logs/m-all-engine-pristine.log, logs/m-all-engine-final.log |
| A-probe-all | source | exhaustive t05 probe | probes/zz-v2-all.test.ts.txt |
| A-seeds | log | same seeds on pristine + anchor; fresh seeds on final | logs/m-t05-pristine-seed*.log, logs/m-t05-1.log, logs/m-t05-2.log, logs/mutation-evidence/ |
| A-gates | log | gate logs | logs/g-*.log, logs/c418-*.log, logs/m-app-*.log |
| A-scan | log | zigmini scan | logs/scan-1.log, logs/scan-2.log |
