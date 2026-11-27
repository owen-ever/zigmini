# Improvement 474 evidence (work 76206a54)

Base: origin/dev 76bbe48a. Engine: contract engine 5.1.79-zgw.7 (manifest patches applied by test/fixtures/agent-tool-engine.ts).
All runs used a clean environment (env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG) and the heavy slots.

| File | Command | Result |
| --- | --- | --- |
| 01-before-fix.raw.txt | scratch copy of test/contract/agent-authority-guard.contract.inproc.ts without `-e <guard>` (same engine, same input), `bun run heavy test -- bun test <scratch> -t 'never registered'` | fail as expected: tool result "Successfully wrote to turn.txt", turn.txt exists |
| 02-after-fix-contract.raw.txt | `bun run heavy test -- bun test ./test/contract/agent-authority-guard.contract.test.ts` | 4 pass, 0 fail |
| 03-mutation.raw.txt, mutation/*.json | `bun run heavy mutation -- bun run test:mutation agent-authority-guard` | seed 117726182, 20/20 killed, 0 survivors |
| 04a-test-all-fail-engine-boundary.raw.txt, 05a-fseventsd.txt | first `bun run heavy test -- bun run test:all` on ecd7794f | failed: test/unit/engine-boundary.test.ts flagged the guard (engine name outside src/engine/); also TREE_CHECK changed=2 because this run wrote its own output into the worktree. Fixed by moving the registry key to src/engine/omo-ai.ts AGENT_AUTHORITY_REGISTRY; later runs write outside the worktree. fseventsd stayed at 9-10 MB, CPU at most 14.7% |
| 02b-after-boundary-fix-contract.raw.txt | same contract after the boundary fix | 4 pass, 0 fail |
| 03b-after-boundary-fix-mutation.raw.txt, mutation/*seed1956543495.json | same mutation command after the boundary fix | seed 1956543495, 20/20 killed, 0 survivors |
| 06-bridge-before-fix-dev-f0fe8fbc.raw.txt | test/contract/agent-authority-guard-bridge.contract.test.ts copied into a detached origin/dev f0fe8fbc worktree (no guard; real bridge, real engine) | test 1 fails as expected: the managed agent's write ran ("Successfully wrote to .../outputs/missing.txt"), no guard line |
| 07-bridge-after-fix.raw.txt | same bridge contract on this branch after the placement fix | 3 pass |
| 08-guard-log-lines.txt | bridge process.log lines of the guard | Q06 before the placement fix: agent_authority_guard_failed on governed agents' own attachment reads; bridge contract after: one agent_authority_missing line |
| 09-test-all-61fc6311.summary.txt, 09-fseventsd.txt | second test:all (output outside the worktree) | unit pass; contract fails Q06, J01-ux, J01-isolation, J01-traversal, J01-revoke; TREE_CHECK clean; fseventsd 7-11 MB |
| 10-attachment-flow-after-placement-fix.raw.txt | attachment-flow after the placement fix, old attachment engine | 4 pass 5 fail; the guard log then read detail="agent_authority_registry_unavailable" and the gateway log "zgw.agent_tool_policy: Unknown command" (the test engine had no authority) |
| 11-mutation-after-placement-fix.raw.txt, mutation/*seed187279377.json | mutation after the placement fix | seed 187279377, 20/20 killed |
| 14-attachment-candidate-build.raw.txt | bun test/fixtures/attachments/engine/candidate.ts with the authority patch added (operator decision) | built, manifest sha 4be00e82... |
| 12-attachment-flow-with-authority.raw.txt | attachment-flow on the new candidate, J01 helper grants read through the owner route | 9 pass |
| 13-inproc-contract-after-placement-fix.raw.txt | in-process guard contract after the placement fix | 4 pass |
| 15-test-all-1aee8e74.summary.txt | final test:all on 1aee8e74 (3f97b732 + origin/dev db2c7d6a), output outside the worktree | unit pass; privacy checks pass; TREE_CHECK clean; contract 1 fail = known bug 456 ECONNRESET (diagrams "separate live gateway") |
| 16-diagrams-contract-alone-1aee8e74.summary.txt | that diagrams file alone with the contract engine as ZGW_OMO_BIN, on f98cdea8 (docs-only merge of origin/dev 3941939d) | 18 pass |

The scratch copy was removed after the run; it differed from the committed contract only in the extension argument and one log line.
