# manualQa: reflection/dream gate (gateway work 8a5b5044, wave 5), verifier attempt 1

Surface: the real candidate engine (E2 r3 plus the 16 candidate patches), driven over its RPC by the repo's contract fixtures with the Hub's trusted contexts and a local scripted model (data/CLI-shaped behavior; no browser or GUI surface is involved). "40e4af2f" means the product bytes before the change; "final" means the 7 changed files.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 fail-first | the contract detects agent reflection/dream on the old bytes | engine RPC via contract | `heavy-slot run test -- bun test test/contract/agent-memory-background.contract.test.ts; bun test test/unit/agent-isolation-t11.test.ts` in ffirst | PASS (contract exit 1: agent reflection 2, dream 2, 72 run paths; guard 9/1) | A1 |
| S2 final x3 | no agent reflection/dream; main and work keep theirs; managed kibitzer on its own model | engine RPC via contract | `bun test --rerun-each 3 test/contract/agent-memory-background.contract.test.ts` in finalr | PASS 3/0 (agent 0/0/[]; control reflection 2, dream 1) | A2 |
| S3 guards final | the new engine guard and the t11 guards | engine RPC via guards | `bun test test/unit/agent-isolation-t11.test.ts` in finalr | PASS 10/0 | A3 |
| S4 shutdown origin | closing agent sessions starts no dream (stock does) | engine RPC (`close_session`) via probe v4 | `bun test test/contract/zz-rv1-shutdown-compact.test.ts` in probe-ff and probe-fin | PASS (stock agentDream 1 with 20 run paths under agent-a; final 0 and []; main manual dream sent in both) | A4, A5 |
| S5 manual commands | agent `/dream` and `/reflect` are refused; main `/dream` reserves | engine RPC `prompt` slash command | inside S2 (notices) | PASS (final: refusal messages x3; stock: reserved/queued) | A1, A2 |
| S6 facts | facts contract with the new precondition | engine RPC via contract | `bun test --rerun-each 3 test/contract/agent-memory-facts.contract.test.ts` | PASS 3/0 | A6 |
| S7 stock equality | main/work/unmanaged expressions are equal to stock | candidate engine bytes | probes/clones.ts.txt plus `diff -rq` and a `;`-split diff of omo.js | PASS (1 file, 5 segments, each equals stock without the key) | A7 |
| S8 launch call graph | every `-p` launch goes through `m`; every dream session through `g` | candidate omo.js bytes | `bun probes/callgraph.ts.txt <final omo.js>` | PASS | A8 |
| S9 manifests | both candidate manifests re-derive; deploy manifest untouched | patch applier on an E2 r3 clone | `bun probes/rederive.ts.txt finalr head40 e2r3 scratch` | PASS (0 mismatches) | A9 |
| S10 gates | tsc, todo-9, todo-11, provider x3, ownership x3, known group, unit suite | test runner | chainB.sh.txt commands | PASS (known 19 = pristine; unit 2 pre-existing) | A10 |
| S11 mutation | 2 fresh seeds, 0 survivors on the changed lines | mutation runner | `ZGW_MUTATION_SEED=3840319322` and `=3488015900 bun scripts/mutation-run.ts agent-isolation-t11` | PASS (lines 29/32/38 killed; seed 3488015900 needed 3 runs because of `mutation_control_slow`, finding M-CTRL) | A11 |
| S12 race | the upstream first-commit race is stock and its mechanism | git CLI replay plus code bytes | `sh probes/race-git.sh.txt <fresh dir>` | PASS (both messages reproduced; init bytes equal stock) | A12 |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | old queued agent run | restart / stale state | never relaunched (`reconcile` no-op; only `jee` calls `_ee`) | PASS (code bytes; executor probe re-read: untouched, 0 requests) | A8, A13 |
| X2 | idle dream origin | scheduler trigger | no session for an agent | PASS by code flow only; the runtime trigger is not reachable in the fixture (stock also produced no idle dream in 240 s, probe v2) | A8, A14 |
| X3 | pressure dream origin | scheduler trigger | `no_session` | PASS by code flow only (`T6` needs a UI, so the RPC fixture never calls it, even on stock) | A8 |
| X4 | shutdown dream origin | lifecycle | no agent dream | PASS (runtime, discriminating) | A4, A5 |
| X5 | cross-session resolution through the shared `Vue` sessions map | shared state | main's component cannot launch for an agent | PASS (code: per-component activity tracker; runtime: same-process controls) | A2, A8 |
| X6 | agent without the key but with a memory component | identity spoof / missing root | impossible: `zgwClosed` or key present | PASS (code: hub.ts single agent open, bridge role default, `zgwMemoryEnv`) | A8 |
| X7 | task children / team / workpool / kibitzer of an agent | inheritance | cannot start reflection/dream | PASS by code (no user activity for worker roles); residual R-CHILD noted | A8 |
| X8 | stub breaks memory tool / MEMORY.md / compaction / kibitzer | regression | unchanged | PASS (guards 10/0, todo-11 3/0, compaction outcome equal on stock and final, kibitzer model fixture-memory) | A3, A4, A5, A2 |
| X9 | main/work/unmanaged changed | over-blocking | stock | PASS (byte-equivalent expressions; controls positive) | A7, A2 |
| X10 | test precondition hides a defect | test weakening | legitimate, no wait lengthened | PASS (diff: 4-line precondition; MEMORY_WAIT_MS 60 s unchanged) | A12, A6 |
| X11 | concurrency / timing of the gate itself | flaky gate | mutation control under its ceiling | FAIL-as-finding M-CTRL (2 of 4 runs over the ceiling under load; no survivor) | A11 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | fail-first contract and guards on 40e4af2f | logs/ff-bg.log |
| A2 | log | final contract x3 | logs/g-background-x3.log |
| A3 | log | final t11 guards | logs/fin-guards.log |
| A4 | log | probe v4 on 40e4af2f (shutdown dream present) | logs/probe4-shut-ff.log |
| A5 | log | probe v4 on final (no agent dream) | logs/probe4-shut-fin.log |
| A6 | log | facts contract x3 | logs/g-facts-x3.log |
| A7 | log | candidate engine byte diff | logs/engine-diff.log |
| A8 | log | launch call graph and gate bytes | logs/callgraph.log |
| A9 | log | manifest re-derivation | logs/manifest-rederive.log |
| A10 | logs | tsc, todo-9, todo-11, provider, ownership, known group, unit suite | logs/g-tsc.log, logs/g-todo9-engine.log, logs/g-memory-t11.log, logs/g-provider-x3.log, logs/g-ownership-x3.log, logs/g-known.log, logs/g-known.fails.txt, logs/g-units.log |
| A11 | logs+json | mutation runs and reports | logs/m-t11-seed-1.log, logs/m-t11-seed-1-rerun.log, logs/m-t11-seed-1-rerun2.log, logs/m-t11-seed-2.log, mutation/ |
| A12 | log | git-level replay of the first-commit race | logs/race-git-replay.log |
| A13 | log | executor old-queue probe (re-read) | ../logs/probe-oldq-final.log |
| A14 | log | probe v2 on 40e4af2f (no idle dream even on stock) | logs/probe2-dream-ff.log |
