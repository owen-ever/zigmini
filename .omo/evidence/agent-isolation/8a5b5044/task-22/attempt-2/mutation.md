# Mutation (todo 22 attempt 2, work 8a5b5044)

Command: `bun test test/mutation/agent-isolation-t22.test.ts`, ZGW_MUTATION_COUNT=1000 (every candidate), fresh random seeds, dev slot launcher (kind mutation). Results: mutation-runs/*.json.
Regions added for V22-F2/F1: the whole stageScoped body (27 lines, incl. call.assertCurrent()), the startScan peer branch (2 lines), runCode's CodeProject construction with the peer fill (2 lines), CodeProject.copy's fill branch (5 lines), on top of attempt 1's regions.

| Run | Seed | Result | Note |
| --- | --- | --- | --- |
| 1 | 714434676 | 60/62 | survivors: deleting check(knowledge) in the fill branch (redundant: runCode's prepare checks the root right before copy; the line was removed), bytes:false in runCode's fill (the runCode guard now compares bytes) |
| 2 | - | not executed | refused at the pre-check (fseventsd cpu 98-178% right after run 1) |
| 3 | 159517212 | 60/60 | final product and guard bytes, 0 survivors |
| 4 | 245806094 | 60/60 | final product and guard bytes, 0 survivors |

EQUIVALENT: the same 5 entries as attempt 1, unchanged (the verifier accepted all 5). Not in CI.
New tests in todo 22 after attempt 2: 21 unit guards (all mutation sentinels: the SPEC runs every guard against every mutant) + 5 contract cases (T22-H/F/A, T22-A peer scan, T22-A peer code read) = 26; sentinels 21/26 = 81%.
