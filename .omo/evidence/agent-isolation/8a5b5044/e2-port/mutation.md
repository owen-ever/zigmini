# E2 port: fresh-seed mutation (step 4)

Final tree (after the three test-harness fixes in verify.md), E2 engine, local only (not CI). Command per filter, one heavy slot each:

`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> ZGW_CONTRACT_ENGINE_CACHE=<E2 engine folder> ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/agent-isolation/8a5b5044/e2-port/mutation-runs env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation <filter>`

Seeds were drawn at random by each sentinel (no ZGW_MUTATION_SEED set); `ZGW_MUTATION_SEED=<seed>` with the same command replays a run.

| Filter | Suite | Seed | Candidates | Sample | Killed | Survivors | JSON / log |
|---|---|---|---|---|---|---|---|
| agent-isolation-t02 | hub + gateway + engine (t02 patch) | 600027919 | hub 11, engine 79 (+ gateway) | 32 | 32/32 | 0 | mutation-runs/2026-11-21T103945.793Z-agent-isolation-t02-seed600027919.json, logs/mutation-t02.log |
| agent-isolation-t03 | gateway | 601535088 | 139 | 16 | 16/16 | 0 | mutation-runs/2026-11-21T104018.111Z-agent-isolation-t03-seed601535088.json, logs/mutation-t03.log |
| agent-isolation-t05 | gateway | 1509845358 | 93 | 12 | 12/12 | 0 | mutation-runs/2026-11-21T104020.714Z-agent-isolation-t05-gateway-seed1509845358.json |
| agent-isolation-t05 | engine (t05 patch) | 214261136 | 39 | 8 | 8/8 | 0 | mutation-runs/2026-11-21T104104.298Z-agent-isolation-t05-engine-seed214261136.json, logs/mutation-t05.log |

Every run: `MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0`, exit 0. Total 68/68 killed, 0 survivors.

- The engine mutants of t02 and t05 mutate the '+' lines of the new omo-5.1.79-agent-isolation-t02/t05 patches and run the guards against a clone of E2 with the mutated candidate patch (so the ported patch regions are covered on E2, including QA-T05-A's bound MCP discovery: lines 70 and 134 of the t05 patch were killed by it).
- One t03 mutant (agent-tool-request.ts:79 `&&` -> `||` in the parent walk) was killed by the runner's 30 s per-mutant limit: the flip makes the loop never end when the parent id is missing, an infinite loop the runner counts as killed (timeout verdict). This is the existing runner rule, not an equivalence exclusion.
- EQUIVALENT exclusions: none new. The only exclusion in these runs is the existing t05 entry `host/omo-bridge/agent-control.ts#statement-deletion#0#return undefined;` with its recorded reason ("The last statement of skillResource; a block-bodied arrow function that ends without a return statement also returns undefined.").
