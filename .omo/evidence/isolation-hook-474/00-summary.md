# Improvement 474 evidence (work 76206a54)

Base: origin/dev 76bbe48a. Engine: contract engine 5.1.79-zgw.7 (manifest patches applied by test/fixtures/agent-tool-engine.ts).
All runs used a clean environment (env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG) and the heavy slots.

| File | Command | Result |
| --- | --- | --- |
| 01-before-fix.raw.txt | scratch copy of test/contract/agent-authority-guard.contract.inproc.ts without `-e <guard>` (same engine, same input), `bun run heavy test -- bun test <scratch> -t 'never registered'` | fail as expected: tool result "Successfully wrote to turn.txt", turn.txt exists |
| 02-after-fix-contract.raw.txt | `bun run heavy test -- bun test ./test/contract/agent-authority-guard.contract.test.ts` | 4 pass, 0 fail |
| 03-mutation.raw.txt, mutation/*.json | `bun run heavy mutation -- bun run test:mutation agent-authority-guard` | seed 117726182, 20/20 killed, 0 survivors |

The scratch copy was removed after the run; it differed from the committed contract only in the extension argument and one log line.
