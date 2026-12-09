gfix2 scratch probes (copies; the scratch root ~/Developer/zigmini-gateway-wt/.gfix2-root was removed at the end).
- heavy.sh: reflect/probes/heavy.sh.txt with R=$HOME/Developer/zigmini-gateway-wt/.gfix2-root (slot launcher, clean env, disk/fseventsd checks, engine digests).
- build-e2r3.ts, build-engine.ts, engine-digest.sh, list-mutants.ts: unchanged copies of reflect/probes/*.txt.
- time-guards.ts: per-guard timing. time-calls.ts: the same with every host call timed (host methods wrapped in place; restart timed).
- time-build.ts: build phases (verifyHashes, cp -cR, apply, start, first open, stop), twice.
- trace-1: time-calls.ts on a scratch tree whose fixture added GIT_TRACE2_PERF to the engine env (first two guards).
- clone-time.ts: directory clonefile(2) vs cp -cR, 3 rounds.
- matrix.ts: the kill matrix (every guard against every engine mutant), run as: for i in -1 0..15; do bun matrix.ts <tree> $i; done.
- gates.sh / mgates.sh: the gate chains: heavy.sh <worktree> test|mutation <alarm> <log> '<command>' for each gate in F.md, in order.
- control pairs: one mutation-slot command alternating (cd pristine && ZGW_MUTATION_SEED=210i ZGW_MUTATION_COUNT=1 bun scripts/mutation-run.ts agent-isolation-t11) and the same in the worktree, i = 1..5.
