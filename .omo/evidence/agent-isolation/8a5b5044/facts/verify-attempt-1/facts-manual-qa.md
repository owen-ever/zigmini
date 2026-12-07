# facts verify attempt 1: manualQa matrix

No ulw-loop plan for this task; the caller's evidence directory is facts/verify-attempt-1/. Paths below are relative to it. Every heavy command ran through the dev slot launcher (probes/heavy.sh.txt) in the foreground under a clean `env -i` environment with own engines; trees: headf = d5d3db10, ffirst = d5d3db10 + new contract and fixture helpers, finalf = d5d3db10 + the 6 changed files (= worktree bytes), probef = finalf + probe files.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bytes | doneclaim sha256; protected areas unchanged | git CLI + sha256 | `shasum -a 256` of the 6 files; `GIT_MASTER=1 git -C <worktree> diff --quiet d5d3db10 -- src host/omo-bridge CHANGELOG.md docs/patch-notes-next.md src/engine/compat.json`; deploy manifest diff | PASS (6/6 equal; 0 diff lines) | A-notes, A-man |
| S2 manifests | judge 3: re-derive; deploy manifest untouched | bun script + repo applier | `bun probes/rederive.ts <finalf> <headf> <e2r3> <scratch>` | PASS (16/83 and 10/62 files, 0 mismatches, only omo.js changed, = derived) | A-man, A-pr |
| S3 engine diff | change limited to the facts gate | bun script over two real clones | `bun probes/engine-diff.ts <finalf> <headf> <e2r3> <scratch>` | PASS (1 of 31685 files, one expression) | A-ed, A-pd |
| S4 fail-first | judge 1: fails on d5d3db10 | bun test, real engine host | `bun test test/contract/agent-memory-facts.contract.test.ts` (ffirst) | PASS as fail-first (exit 1; 10 agent facts requests; agent facts files) | A-ff |
| S5 final x3 | judge 1: passes on final bytes, >= 3 runs | bun test, real engine host | `bun test --rerun-each 3 test/contract/agent-memory-facts.contract.test.ts` (finalf) | PASS (3/0; agent facts 0, main and work facts present, processesLeft 0) | A-fx3 |
| S6 reopen on old queue | judge 2: pre-fix queue not launched at reconcile | bun test probe, real engines (pristine then final, same world) | `bun test test/contract/zz-fv1-probe.test.ts` P3 (probef) | PASS (0 agent facts requests, 0 pending sent, no queue/run/memory change; 2 lock files touched by housekeeping, see notes I-LOCK) | A-p1, A-pp |
| S7 children | judge 2: child sessions of an agent | bun test probe, real engine, real task tool | P4: 6x `exec(agent-b, "task", {category, prompt, run_in_background:false})` | PASS (children ran; marker in no persona request, no memory root) | A-p1, A-pp |
| S8 non-agent unchanged | judge 2: main/work/unmanaged same trigger behaviour | engine byte diff + probes P1/P2 + contract controls | S3; P1 (pristine) and P2 (final) main/work/unmanaged driveUntil | PASS by S3 (stock expression for envs without the key) and positive controls in every run; turn counts are nondeterministic (P2 equality assertion fails on jitter, not a signal) | A-ed, A-p1 |
| S9 persona census | judge 4: reflection/dream/kibitzer for managed agents | bun test probe 2, real engine, quick = fixture-quick | `bun test test/contract/zz-fv1-probe2.test.ts` (probef) | PASS as probe (reflection runs for managed agent-a on fixture-quick with bash+edit; kibitzer for agent-b; 0 agent facts; no dream within 30 s) | A-p2q, A-pp2 |
| S10 persona control | judge 4: kibitzer of a managed agent on its own model | same, PROBE_SET=allowed | `PROBE_SET=allowed bun test test/contract/zz-fv1-probe2.test.ts` | PASS as probe (managed agent-a's kibitzer sent on its own model; with S9 shows the allowed-model limit applies to the kibitzer but not to reflection) | A-p2a, A-pp2 |
| S11 gates | tsc, units, todo 11, todo 9, provider x3, ownership x3, known group | tsc / bun test | see notes section 6 | PASS (pre-existing failures identical to pristine) | A-gates |
| S12 mutation | 0 survivors on the changed line, fresh seeds | mutation runner | `ZGW_MUTATION_SEED=149329189` / `2425343738 bun scripts/mutation-run.ts agent-isolation-t11` | PASS (1/1+10/10 twice; both line-29 mutants killed by the new guard) | A-m1, A-m2, A-mj |
| S13 scan | no secret/private string | zigmini CLI | `GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <copy> --scope tracked` | PASS (scan-1 exit 0, didScan true, total 0; scan-2 on the final evidence: logs/scan-2.log) | A-scan |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | judge 2 | fail-open by missing managed flag | agent role without policy is off too | PASS (agent-b in contract x3 and P4/P5: 0 facts) | A-fx3, A-p2q |
| X2 | judge 2 | agent session without the identity key but with a memory component | none for agent role; children have none-key components but enqueue nothing | PASS (code: zgwMemoryEnv; P4 children) | A-notes, A-p1 |
| X3 | judge 2 | stale queue from older engine / main session launching for an agent | final engine launches nothing for the agent; a main session's queue is its own identity's | PASS (P3) | A-p1 |
| X4 | judge 2 | gate affecting other features | only the facts gate expression differs; all 5 callers are facts wiring | PASS (S3, code) | A-ed |
| X5 | judge 1 | timing luck | exact-signal waits (agent_end, marker-carrying facts request), bounded; no sleep in the contract or fixture | PASS (code read of the contract and fixture) | A-notes |
| X6 | judge 1 | test passes vacuously | positive controls (main, work) must produce facts each run; mutants flipping the gate are killed | PASS (S5, S12) | A-fx3, A-m1, A-m2 |
| X7 | judge 4 | ungoverned background model/provider for a managed agent | none expected under todo 9 | FAIL as product finding O-REFL (reflection on fixture-quick with bash+edit for managed agent-a); outside this fix's decision | A-p2q |
| X8 | judge 4 | agent text into operator memory via another session | none | FAIL as observation O-SUM (summary-shaped worker; reachability from agent replies estimated); not this fix | A-p1 |
| X9 | all | production touch / real network | only local 127.0.0.1 endpoints, isolated homes, no ~/.zigmini/data | PASS | A-notes |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-notes | notes | verification notes | notes.md |
| A-man | log | manifest re-derive + unchanged-area check | logs/manifest-rederive.log |
| A-pr | script | manifest re-derive script | probes/rederive.ts.txt |
| A-ed | log | pristine vs final engine byte diff | logs/engine-diff.log |
| A-pd | script | engine diff script | probes/engine-diff.ts.txt |
| A-ff | log | fail-first run on d5d3db10 | logs/ff-facts-pristine.log |
| A-fx3 | log | new contract x3 on final bytes | logs/g-facts-x3.log |
| A-p1 | log | probe P1-P4 | logs/probe-fv1.log |
| A-pp | script | probe P1-P4 source | probes/zz-fv1-probe.test.ts.txt |
| A-p2q | log | probe 2, quick = fixture-quick | logs/probe2-fv1-quick.log |
| A-p2a | log | probe 2, quick = the agents' model | logs/probe2-fv1-allowed.log |
| A-p2x | log | probe 2 attempt 1 (late models.json edit, failed) | logs/probe2-fv1-attempt1.log |
| A-pp2 | script | probe 2 source and its fixture copy | probes/zz-fv1-probe2.test.ts.txt, probes/zz-fv1-memory-identity.ts.txt |
| A-gates | log | gate logs | logs/g-tsc.log, logs/g-memory-t11.log, logs/g-todo9-engine.log, logs/g-provider-x3.log, logs/g-ownership-x3.log, logs/g-known.log, logs/g-known.fails.txt, logs/g-units.log, logs/c-two-fails-final.log, logs/c-two-fails-pristine.log |
| A-m1 | log | mutation seed 1 | logs/m-t11-seed-1.log |
| A-m2 | log | mutation seed 2 | logs/m-t11-seed-2.log |
| A-mj | json | mutation evidence | mutation/*.json |
| A-scan | log | zigmini scan | logs/scan-1.log, logs/scan-2.log |
| A-heavy | script | slot wrapper and chains | probes/heavy.sh.txt, probes/chainA.sh.txt, probes/chainB.sh.txt, probes/chainC.sh.txt, probes/chainD.sh.txt, probes/chainE.sh.txt, probes/wait.sh.txt |
