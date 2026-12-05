# gfix verify attempt 1: manualQa matrix

No ulw-loop plan for this task; the caller's evidence directory is gfix/verify-attempt-1/. Paths below are relative to it. Every heavy command ran through the dev slot launcher (probes/heavy.sh.txt) in a clean `env -i` environment with own engines.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bytes | doneclaim sha256, tests-only diff | git CLI + sha256 | `GIT_MASTER=1 git -C <worktree> diff --stat` / `--numstat`, `shasum -a 256` of the 3 files | PASS (3/3 match, 3 test files only) | A-notes |
| S2 exhaustive gateway | N4: 0 survivors except EQUIVALENT | bun test (mutation probe) | `PROBE_SET=gateway:0:200 bun test test/mutation/zz-gv1-all.test.ts` on final bytes + probe | PASS (122 candidates, survivors = the 2 EQUIVALENT ids, each id matches 1 mutant) | A-mg, A-probe-all |
| S3 exhaustive engine | N4: patch:156 guarded | bun test (mutation probe) | `PROBE_SET=engine:0:200 bun test test/mutation/zz-gv1-all.test.ts` | PASS (39 / 0 survivors) | A-me, A-probe-all |
| S4 line-198 equivalence | EQUIVALENT reason concrete | Bun transpiler | `bun probes/equiv-198.ts host/omo-bridge/agent-control.ts` | PASS (JS byte-identical) | A-eq |
| S5 fresh seeds | N4: spec passes on new seeds | mutation runner | `bun scripts/mutation-run.ts agent-isolation-t05` x2 | PASS (12/12+8/8, 12/12+8/8) | A-s1, A-s2, A-mjson |
| S6 provider-process x10 final | N9 | bun test real engine process | `bun test --rerun-each 10 test/contract/agent-tool-provider-process.contract.test.ts` (finalg) | PASS (10/0) | A-pf |
| S7 provider-process x10 pristine | N9 failure rate before | same, on 474dcca5 | same (headg) | PASS as observation (4 pass / 6 fail, lines 250/255) | A-pp |
| S8 N9 cause by tracing | N9 cause + no hidden turn send | bun test tracing copies | `bun test --rerun-each 6 ...provider-process...` on n9t, n9t2, n9t3 | PASS (18/18; 10 other-session sends hidden, 0 own hidden; v3 identifies both as facts persona) | A-t1, A-t2, A-t3, A-mk |
| S9 facts fence probe | Q3 todo-9 fence on facts session | bun test real engine process | `bun test test/contract/zz-gv1-facts.test.ts` (factsq) | PASS as probe (gap confirmed: control P07 refused with 0 wire; facts request reached Sonar) | A-q3a, A-probe-fa |
| S10 facts agent probe | Q3 facts session of a registered agent; todo-11 root | bun test real engine host (--listen) | `bun test test/contract/zz-gv1-facts-agent.test.ts` (factsq) | PASS as probe (facts runs after 15 turns; files only in agent root) | A-q3b, A-probe-fb |
| S11 gates | tsc, units, t05/t19, todo 9, ownership x3, known group | tsc / bun test | see notes section 4 | PASS (pre-existing failures identical to pristine; todo-9 hook-timeout flake passed on rerun) | A-gates |
| S12 scan | no secret/private string | zigmini CLI | `GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <copy> --scope tracked` | see notes / json `gates.scan` | A-scan |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | N4 | equivalent-mutant laundering (EQUIVALENT key hiding a real mutant) | each EQUIVALENT key matches exactly one mutant whose runtime code is unchanged | PASS | A-mg, A-eq |
| X2 | N4 | guard mirrors implementation | guards assert observable binding/prompt/workspace/bus results; engine guard has a positive control | PASS (read + kills) | A-mg, A-me |
| X3 | N9 | hiding a real turn send as auxiliary | no own/unknown send is ever filtered; only sends naming another session id | PASS (0 of 90 own sends hidden) | A-t1, A-t2, A-t3 |
| X4 | N9 | weakened assertion | every expect line unchanged | PASS (diff) | A-notes |
| X5 | N9 | timing luck (sleep/poll) | waits on exact signals with bounded timeouts | PASS (no sleep added) | A-notes |
| X6 | Q3 | ungoverned background provider send | a governed session's background session meets the todo-9 fence | FAIL as product finding F-Q3 (facts session not fenced); not a gfix defect | A-q3a |
| X7 | Q3 | cross-agent memory leak through facts | facts files only in the agent's own root, no other agent/operator data in the request | PASS | A-q3b |
| X8 | all | production touch / real network | only local 127.0.0.1 endpoints, isolated homes, no ~/.zigmini/data | PASS | A-notes |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-notes | notes | verification notes | notes.md |
| A-mg | log | exhaustive gateway mutation | logs/m-all-gateway.log |
| A-me | log | exhaustive engine mutation | logs/m-all-engine.log |
| A-probe-all | probe | exhaustive probe source | probes/zz-gv1-all.test.ts.txt |
| A-eq | log | line-198 transpile identity | logs/equiv-198.log |
| A-s1 | log | fresh seed run 1 | logs/m-t05-seed-1.log |
| A-s2 | log | fresh seed run 2 | logs/m-t05-seed-2.log |
| A-mjson | evidence | seed evidence JSONs | mutation/ |
| A-pf | log | provider-process x10 final | logs/g-provider-final-x10.log |
| A-pp | log | provider-process x10 pristine | logs/g-provider-pristine-x10.log |
| A-t1 | log | N9 trace v1 x6 | logs/n9-trace-x6.log |
| A-t2 | log | N9 trace v2 x6 | logs/n9-trace-v2-x6.log |
| A-t3 | log | N9 trace v3 x6 | logs/n9-trace-v3-x6.log |
| A-mk | probe | tracing copy generators | probes/make-n9-trace*.ts.txt |
| A-q3a | log | facts fence probe | logs/q3-facts-probe.log |
| A-probe-fa | probe | facts fence probe source | probes/zz-gv1-facts.test.ts.txt |
| A-q3b | log | registered-agent facts probe | logs/q3-facts-agent-probe.log |
| A-probe-fb | probe | registered-agent facts probe source | probes/zz-gv1-facts-agent.test.ts.txt |
| A-gates | logs | gate logs | logs/g-*.log, logs/c-two-fails-*.log |
| A-scan | log | zigmini scan | logs/scan-*.log |
