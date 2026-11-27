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

The scratch copy was removed after the run; it differed from the committed contract only in the extension argument and one log line.
