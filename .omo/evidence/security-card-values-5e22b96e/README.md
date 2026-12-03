# Work 5e22b96e: Git security card shows the found text (bug 518), "Allow and proceed" (bug 519)

Values in these files are test values built at run time. No real secret is used.

## Cause (reproduced on origin/dev 0c16686a)

- `repro-before-origin-dev-0c16686a.txt`, `repro-same-script-old-0c16686a.txt`: the same script (`repro-script.ts`) on the old code.
  - The Git card had two options only. "Proceed this time" approves one content key (file path and blob), one session, 10 minutes, once. A second file with the same value was refused again, for all four kinds: baseline term (private-list), secret rule (credential-assignment), email, ipv4.
  - The card held no found value (`cardShowsValue: false`).
  - A message card's remembered value (scope transport only) did not pass the repository check; with scope repo it passed in another file.
  - A secret rule's unit is the value after the keyword: the same value passed, another value was refused.
- `repro-same-script-new-worktree.txt`: the same script on the new code: the card shows and marks the value, offers "Allow and proceed", and file B passes; the agent's refusal text holds no value.

## Tests

- `test/unit/git-guard.test.ts`: four kinds, file A allowed on the card, file B in another repository passes, deleted from the allow list then refused again (real git, scan CLI, store and baseline export).
- `contract-git-guard-4files.txt`: real gateway contract tests (git-guard, git-guard-work, guard-dialog-reopen, git-guard-recommit) 5 pass.
- `test-all-summary.txt`: `bun run test:all` on bf98d956: unit shared=365 alone=5, contract shared=112 alone=3, failed none, tree clean.

## Mutation (local, fresh random seeds)

- `mutation/`: seeds and mutants per run. First run (seed 1721824191, git-guard-allow) left 2 survivors in `src/hub.ts`; the code was simplified (allow carried in the card's resolve callback). The wider git-guard sample (seed 1000405899) and the exhaustive run of the new regions left 3 more; tests were added and one redundant line removed.
- Final: new regions exhaustive 104/104 (`new-regions-exhaustive.json`), git-guard-allow all 14/14 (seed 1574318610) and 10/10 (seed 1270535058), git-guard 10/10 (seed 625395658), security-scan-cli 32/32 (seed 481884282), security-check 16/16 (seed 1202084407), dialog-reopen 10/10 (seed 1900474393). No equivalent mutant added.
- `mutation-anchor-check.txt`: every existing guard file that watches a changed source file still resolves its regions (58 files, 0 failed).
- New test cases: 14 (git-guard guards 7, git-guard-allow guards 5, git-guard.test.ts 2); 12 are mutation guards (86%).

## Isolated gateway (temporary home and ports)

- `isolated-gateway-walkthrough.ts` and `.txt` (run on bf98d956): a work commits a file with a password; the card (API and web) shows the line and marks; "Allow and proceed" keeps the value (transport, repo) and the work's commit runs; another repository and file pass without a card; after deleting the value from the allow list the same value is refused again; the gateway log and the agent's tool results hold no value; gateway, bridge, engine and temporary folders removed.
- `screens/`: Aside CLI (`aside repl`) captures of the web chat card, the inbox card and the allow list. Each capture opened its own tab and closed it.
