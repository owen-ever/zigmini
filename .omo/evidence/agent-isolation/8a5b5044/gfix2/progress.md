# gfix2 progress (gateway work 8a5b5044, wave 5: t11 mutation control time, B-t26-2)

Executor: senpi-task child, Claude Opus 5.5. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, HEAD 7e677267. No commit.

## Resume point

- Scratch root: ~/Developer/zigmini-gateway-wt/.gfix2-root (probes copied from reflect/probes; heavy.sh points at .gfix2-root).
- Own engines built offline from the shared read-only stock 5.1.79 (digest c45e90bd... before and after the builds):
  - engines/e2r3/omo/5.1.79-zgw.3 (patches from git archive 5a774c7f), AGENT_TOOL_ENGINE_SOURCE, digest de779b5d...
  - engines/zgw-contract-engine/5.1.79-3be88f96dda4a94a (zgw.10, revision 10), ZGW_CONTRACT_ENGINE_CACHE.
- node_modules in the worktree: APFS clone of the int worktree's (package.json and bun.lock sha256 equal). Remove at the end.

## Steps

- [x] setup; pristine tree trees/pristine = git archive 7e677267 + node_modules clone (before runs)
- [x] t11: per-guard timing (logs time-before-1/2, time-calls-1, trace-1): engine clone `cp -cR` of 35k entries ~4.0 s of 6.2 s build+start; first write of each memory repo 1.0-2.2 s (~90 sequential git spawns inside stock OMO, through the /usr/bin/git xcrun shim, 9 ms vs 3.7 ms per call)
- [x] t11: exhaustive before (pristine): seed 1111 count 99: gateway 1/1, engine 16/16 (file limit hit after all verdicts); slices 1/2+2/2: engine 8/8+8/8 (slice 2 gateway empty-sample artifact)
- [x] t11: changes written (clonefile, git exec wrapper in fixture, SEEDED agent reuse); kill matrix identical per guard (logs/matrix-*.jsonl); control x5 interleaved pairs: before 25826(slow fail)/22251/21981/22392/21726, after 15392/15438/15206/15364/14978 ms (logs/c-t11-pairs.txt). Change 1: t11 buildEngine clones with one directory clonefile(2) (0.28-0.30 s vs 3.9-4.2 s), cp -cR fallback
- [x] gates done (F.md): probes/gates.sh (tsc 0; units shared 6397/2 known pre-existing, alone 5/5 exit 0; then t01/t11 files, facts+background, ownership x3, known) and probes/mgates.sh (exhaustive t11 after, t01 after, fresh seeds)
- [x] B-t26-2: cause = todo 16 moved the relocation rule's guards to t16 only; the t01 spec mutates the region but runs only t01 guards. Guard `T01 relocation: ...` added; fail-first: final 40/0, line 441 flipped 39/1 (only the new guard), logs ff-t01-*.log
- [x] B-t26-2: exhaustive t01 before (pristine, seed 3333, 10 slices): 4 survivors, all relocation region (440 x2, 441 x2); after: in mgates
- [x] evidence files, cleanup (cleanup.md)
- [x] scan (F.md, logs/scan.log): didScan true, total 0

Status: done. Report sent to the orchestrator; nothing committed.
