# manualQa: todo 30 verify, attempt 3 (scope: what attempt 3 changed)

Paths are relative to this folder unless they start with `~` or `runs/` (= `~/Developer/zigmini-gateway-wt/.t30-root/runs/`, read only).

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 bytes | item 1 | files | sha256 of the 79 doneclaim paths + mtime scan | PASS (only the chain driver changed) | A-json |
| S2 chain final bytes | item 2/3 (rule B) | contract test log | `runs/t30h-chain-a3b.log` `real` block | PASS (1 pass, 48 expects) | A-rec |
| S3 crosswalk regeneration | item 2 | data | `python3 -I gen.py` (OUT moved to scratch, crosswalk-t30.json copied) | PASS (byte-identical json + md) | A2, A3 |
| S4 todo-30 rows | item 2 | data | `crosswalk-t30-check.txt` | PASS (6/6 evidence with proof text; no gap row lacks todo-30 evidence) | A4 |
| S5 G20 reuse | item 2 (rule B) | gate log | `runs/testall-gate8.log:8796,8804` | PASS (both Q-13 real-engine tests pass; product bytes unchanged) | A-g8 |
| S6 scan | item 4 | CLI record | `runs/scan-a3b.log` + `find -newer` | PASS (didScan true total 0; nothing newer) | A-scan |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behaviour | Verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 save marks the open session current | item 2 (H-R03/RR-09) | product link broken: `const stale = false` in src/agent/api.ts:109 | chain fails | PASS (fails at `expect(openDetail.stale).toBe(true)`) | A1, A5 |
| X2 peer output leaks into public outputs | item 3 (W2) | write-path root changed (agent-collaboration-files.ts:249) | chain fails at the boundary assertion | PASS (record: received ["t30h-answer.md"]) | A-leak |
| X3 prose-only link | item 2 | todo 30 linked by mention | must not count | PASS (todo 30 links only through crosswalk-t30.json with file + proof text) | A4 |
| X4 claimed part narrower than plan | item 2 | split vs plan assignment | todo 30 keeps its integrated-path part | PASS (each other part belongs to a task the row assigns; todo 25's plan text owns the separate API values) | A-json |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A-json | data | verdict | `../verify-attempt-3.json` |
| A-rec | log | executor chain on final driver | `runs/t30h-chain-a3b.log` |
| A-leak | log | leak copy fails | `runs/t30h-chain-leak2.log` |
| A-g8 | log | gate 8 | `runs/testall-gate8.log` |
| A-scan | log | last scan | `runs/scan-a3b.log` |
| A1 | log | stale mutant run (test slot) | `chain-stale-mutant.log` |
| A2 | log | regeneration identical | `crosswalk-regenerated.txt` |
| A3 | data | generator totals | `crosswalk-stdout.json` |
| A4 | log | todo-30 row check | `crosswalk-t30-check.txt` |
| A5 | diff | the mutant and the run script | `scripts/api-stale-mutant.diff`, `scripts/chain-stale.sh` |
