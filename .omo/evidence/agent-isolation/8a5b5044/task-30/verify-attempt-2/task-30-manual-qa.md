# manualQa: todo 30 verify, attempt 2 (scope: what attempt 2 changed)

Paths are relative to this folder unless they start with `~` or `runs/` (= `~/Developer/zigmini-gateway-wt/.t30-root/runs/`, read only).

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
|---|---|---|---|---|---|
| S1 bytes | item 1 | files | sha256 of the 79 doneclaim paths; mtime scan against gate 8 start | PASS (79/79; only the chain driver is new) | A-json |
| S2 chain record | item 2 (rule B) | contract test log | `runs/t30h-chain-4.log` | PASS (1 pass, rows 1-6) | A-rec |
| S3 chain baseline | item 2 | contract test through the test slot, on my clone | `heavy-slot.ts run test --clean-env -- sh scripts/chain-ab.sh` (baseline part) | PASS (1 pass, 18:21:15-18:21:30) | A1 |
| S4 crosswalk regeneration | item 3 | data | `python3 -I gen.py` (crosswalk_gen.py with OUT moved to scratch) | PASS (byte-identical json + md) | A2 |
| S5 crosswalk spot-check | item 3 | data | 21 rows incl. T024-T029, T084-T086 | PASS (no link contradicted; T024-T029/T084-T086 partial with todo 4 negative) | A3 |
| S6 scan coverage | item 4 | CLI record | `runs/scan-a2b.log` + `find -newer` over task-30 | PASS (didScan true total 0; nothing newer) | A-scan |
| S7 todo-30 own rows | item 5 | data | `crosswalk-t30-rows.txt` | FAIL (6 rows unmapped) | A4 |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behaviour | Verdict | artifactRefs |
|---|---|---|---|---|---|
| X1 broken owner Stop | item 2 | product link removed (hub.ts interrupt no longer stops the session) | the chain fails | PASS (fails at `expect(aborted).toBe(true)`) | A1, A5 |
| X2 negative-status link | item 3 | "not covered" qa-index entry | not counted as covered | PASS (state `negative`) | A3, A6 |
| X3 missing evidence file | item 3 | qa-index entry whose file is absent | not counted | PASS (T074/T3 shows `negative: evidence file missing`) | A3 |
| X4 prefix collision | item 3 | scenario key is a prefix of a longer tool name | no false link | PASS (9 collisions, none decides a link) | A7 |
| X5 boundary leak in chain | item 2 | peer output published publicly | chain fails | FAIL by reading: `bPublicOutputs` is recorded, not asserted (W2) | A-driver |
| X6 prose-only completion | item 5 / QA-T30-A | rows declared covered by H/F/A without naming them | must be mapped | FAIL (W1) | A4 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| A-json | data | verdict | `../verify-attempt-2.json` |
| A-rec | log | executor chain run 4 | `runs/t30h-chain-4.log` |
| A1 | log | baseline pass + Stop mutant fail | `chain-baseline-and-stop-mutant.log` |
| A2 | log | regeneration identical | `crosswalk-regenerated.txt`, `crosswalk-stdout.json` |
| A3 | log | spot-check | `crosswalk-spotcheck.txt` |
| A4 | log | rows assigned to todo 30 | `crosswalk-t30-rows.txt` |
| A5 | diff | the mutant | `scripts/hub-stop-mutant.diff`, `scripts/chain-ab.sh` |
| A6 | log | gap-table completeness and soft-negative scan | `crosswalk-adversarial.txt` |
| A7 | log | exact-match recheck | `crosswalk-exact-match.txt` |
| A-scan | log | last scan | `runs/scan-a2b.log` |
| A-driver | source | chain driver | `test/contract/agent-isolation-chain.contract.test.ts` |
