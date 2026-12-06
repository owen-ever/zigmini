# Bug 558 mutation runs (local, `bun run heavy mutation --clean-env -- bun run test:mutation <file>`, fresh random seeds)

## Run 1 (tree 2425a20f), 2026-12-06 22:34 KST
```
MUTATION_SEED seed=1331551384 sample=16 candidates=126 excluded=0
MUTATION_RESULT seed=1331551384 killed=16/16 ms=1943
MUTATION_SEED seed=890614106 sample=8 candidates=29
MUTATION_RESULT seed=890614106 killed=7/8 ms=865
39 | 	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
MUTATION_FILE_FAILED file=heavy-slots.test.ts seed=890614106
MUTATION_RUN files=2 passed=1 failed=1 timedOut=0 notRun=0 seconds=3
```
- host/heavy-slot.ts (heavy-slot.test.ts): seed 1331551384, 16/16 killed, 126 candidates. File: mutation/2026-12-06T133402.988Z-heavy-slot-seed1331551384.json
- src/heavy-slots.ts (heavy-slots.test.ts): seed 890614106, 7/8 killed. Survivor: `src/heavy-slots.ts#logical-flip#1` at the readInfo key check,
  `if (keys !== 5 && !(keys === 6 && "root" in value))` -> `... !(keys === 6 || "root" in value)`. Not equivalent: the mutant accepts a record with a valid
  root plus a seventh key, which the original rejects. The guards had no such case (test gap, not a product defect).

## Fix
- test/unit/heavy-slots.guards.ts: a record with a valid root beside a seventh key must read as unreadable (command null, root null).

## Run 2 (same tree + the new guard case)
```
$ bun host/heavy-slot.ts run mutation --clean-env -- perl -e "alarm shift; exec @ARGV" "1800" sh -c "export ZGW_MUTATION_EVIDENCE_DIR=~/Developer/zigmini-gateway-wt/heavy-slot-session-b502cba5/.omo/evidence/heavy-slot-session-b502cba5/mutation; echo \"## replay seed 890614106\"; ZGW_MUTATION_SEED=890614106 bun run test:mutation heavy-slots.test.ts; echo \"REPLAY_EXIT=\$?\"; echo \"## fresh seed\"; bun run test:mutation heavy-slots.test.ts; echo \"FRESH_EXIT=\$?\""
## replay seed 890614106
MUTATION_SEED seed=890614106 sample=8 candidates=29
MUTATION_RESULT seed=890614106 killed=8/8 ms=753
REPLAY_EXIT=0
## fresh seed
MUTATION_SEED seed=189266523 sample=8 candidates=29
MUTATION_RESULT seed=189266523 killed=8/8 ms=727
FRESH_EXIT=0
EXIT=0
```
- Replay of seed 890614106: 8/8 killed (the run 1 survivor is now killed). The replay rewrote mutation/heavy-slots-seed890614106.json; the run 1 result is in the log lines above.
- Fresh seed 189266523: 8/8 killed. File: mutation/heavy-slots-seed189266523.json
- No EQUIVALENT entries were added.
