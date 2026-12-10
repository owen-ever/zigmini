# Task 6 - mutation sentinels

## New cases and sentinels
New test cases N = 21: 13 contract cases in test/contract/agent-tool-engine.contract.inproc.ts (T06-H; T06-F initial authority, resume admission, provider send, release, baseline hash, missing patch, capability with the same-process refusal, copy; T06-A provider redirect, production gateway, abort, cleanup crash) plus the 8 guards of test/unit/agent-isolation-t06.guards.ts (run by the contract case "T06 guards" and by the mutation file). Sentinels = 8 (the guards) >= ceil(21 x 0.20) = 5.

## Mutated source
test/fixtures/agent-tool-engine.ts (the changed source of this todo): the missing-patch refusal line, the copy failure line of buildEngineClone, requireEngineCapabilities, guardedFetch, assertReleased. Operators: equality flip, logical flip, negation removal, boolean flip, statement deletion, relational flip. Candidates 15, excluded 0 (no equivalent mutant). Not mutated (covered by the contract cases only, they need a full engine per mutant): the barrier wiring in startAgentToolEngine, the fixture gateway, the teardown order.

## Runs (local only, not in CI; logs git-ignored under logs/)
| Run | Command | Seed | Mutants | Killed | Survivors | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| final tree | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_EVIDENCE_DIR=<task-6/mutation-runs> bun run heavy mutation -- bun run test:mutation agent-isolation-t06` -> exit 0 | 685456995 | 12 (of 15) | 12 | 0 | mutation-runs/2026-11-20T115752.916Z-agent-isolation-t06-seed685456995.json, logs/mutation-final.log |
| first run | same | 766501540 | 12 | 12 | 0 | mutation-runs/2026-11-20T115010.661Z-agent-isolation-t06-seed766501540.json |
| all candidates | same with ZGW_MUTATION_COUNT=1000 | 1547672829 | 15 | 15 | 0 | mutation-runs (seed1547672829), logs/mutation-all.log |

Control (unmutated) 471-676 ms against a 60 000 ms mutant limit. Replay: ZGW_MUTATION_SEED=<seed>. The region code did not change between the first runs and the final tree (only lines outside the regions moved).
