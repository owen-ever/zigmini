# Final-fix merge on the integration branch (work 8a5b5044)

Branch `feat/agent-isolation-8a5b5044` in the INT worktree. Run records: `records.jsonl` (one line per run: command, HEAD, full
working-tree hash, uncommitted-diff hash, exit, log). Logs are in `logs/` and the screenshots in `qa/`. Both are git-ignored and stay in
the worktree only. Every test ran in a heavy slot (`host/heavy-slot.ts run <kind> --clean-env -- env -i HOME PATH USER LOGNAME SHELL TMPDIR
LANG=en_US.UTF-8 PI_SESSION_FILE ...`) with this run's own engine cache (`ZGW_CONTRACT_ENGINE_CACHE`, `ZGW_OMO_BIN` = its `5.1.79-zgw.15`).

## Commits

| Commit | What |
| --- | --- |
| 5fbe1db0 | the final-wave reviewer outputs `final/F1*`, `final/F2*`, `final/F3*` (they were uncommitted on a9efac34) |
| b0d6a6de | merge `--no-ff` of ffix-adapters (e34f5ccc) |
| 24a800ed | merge `--no-ff` of ffix-f3 (4a50113d) |
| 5d01c775 | merge `--no-ff` of ffix-skills (ac3bdb5a) |
| 3a9804fe | merge `--no-ff` of ffix-links (72c4414e, c6ad14a4) |

No merge had a conflict. The three shared files (`test/unit/agent-tool-catalog.test.ts`, `test/unit/agent-tool-permissions.test.ts`,
`test/contract/agent-tool-network.contract.inproc.ts`) were changed only by ffix-adapters. After the merges no file under `src`, `host`,
`web`, `test`, `scripts` or `android` names `AgentToolAdapters`, the removed adapter tests, `toolStatus`, `PROVIDER_CAPABILITIES`,
`machineHostNames`, `intersectGrants`, `childGrants`, `protectedHost`, `execOwnerKey` or `ledgerGrants`.

## Crosswalk and qa-index on the merged tree

The links lane's generators were run again in INT (`build_qa_index.py 72c4414e...`, the commit that lane passed, then `crosswalk_gen.py`
without `--also-ref`):

- `qa-index.json`: byte-identical to the lane's (710 entries: 536 kept, 88 owner records, 37 rows, 49 skills, 165 superseded).
- `crosswalk.json`: identical. Counts: audit 135/0/1, added 10/2/0, tools 86/9/1, skills 19/12/0 (the same as the lane reported).
- `crosswalk.md`: only the `--also-ref` line changed, from "2 files" read from the other lanes' branches to "0 files". The F1-B1 and
  F2-B1 README links now resolve to files in this tree.

## Engine

No revision-15 cache was left from the lanes. `seed-engine` built this tree's contract engine with the repository's own builder
(`ensureContractEngine` + `buildContractTree` of `test/fixtures/contract-engine.ts`). It took the stock 5.1.79 tree as an APFS clone from
an existing cache instead of the registry. Result: cache key `5.1.79-e4dc7aef8e73e767`, deploy engine `5.1.79-zgw.15`, isolation base
`5.1.79-zgw.14`. The builder checks the stock file hashes against the manifest.

## Todo 26 (F3-N8): the skills line names its state

- Cause (confirmed, code): `web/agents.js` `capabilities()` drew the skills line with `agents.cap.skills` ("{count} allowed skills:
  {names}") for the no-session, new-agent, not-ready, unknown and fully-applied states. Only the tooltip differed, and a touch screen
  does not show it.
- Fix: each state has its own label beside the existing `menu` and `waiting` labels: `agents.cap.skills.saved`, `.next`, `.notready`,
  `.unknown` (English and Korean in `web/i18n/agents.js`). A fully applied list uses the existing `agents.cap.skills.menu` ("In the /
  menu now"). The now-unused `agents.cap.skills` key was removed. `docs/manual.md` and `docs/manual.ko.md` list the new labels.
- Fail before: `t26-unit-before`. New guard "the visible skills line itself says whether ... (F3-N8)" in
  `test/unit/agent-isolation-t26-web.guards.ts`: 19 pass, 1 fail. In English all five states read "1 allowed skills: ulw-plan".
- Pass after: `t26-unit-after2`, 121 pass, 0 fail (t26 and agent-web). `t26-unit-after` first showed three older pins of the old label
  and guard count (`test/unit/agent-web.test.ts:447`, `test/unit/agent-web.guards.ts:53` and `:552`). They now expect the new label. The
  count rose from 3 to 4 because the new guard also runs in the agent-web suite.
- Mutation watch: the new guard is in `GUARDS`, so it runs on every mutant of the t26 and agent-web suites. The `skillItems` region now
  has 12 lines. t26 seed 960440020: 20 of 161 sampled, 0 survivors. The two sampled mutants of the changed lines (700 equality-flip, 703
  statement deletion) were killed. New tests: 1 guard, 1 watched (100 %).
- Screen (Aside CLI, own tab `30213C53...`, isolated gateway on a random port, fake engine RPC): the editor of an agent with `ulw-plan`
  saved and no session shows "In the / menu when the next session opens (1): ulw-plan" at 1280x900 and at 390x844
  (`qa/f3n8-skills-desktop.png`, `qa/f3n8-skills-mobile.png`). The driver hung in its own reader (no deadline on `read()` after an
  Aside-level timeout), so the captures were taken with one-shot `aside repl` calls on the same recorded tab. The viewport was restored
  to the 1440x900 measured when the tab opened. Aside detaches an attached tab on `closeTab` and `page.close()`. `window.close()` in the
  tab closed it, and the tab list then had 0 tabs with the recorded id. The isolated gateway was stopped.

## Runs (all on HEAD 3a9804fe, tree 31484636, uncommitted diff 3b58d498 unless noted in `records.jsonl`)

| Step | Command | Exit | Result |
| --- | --- | --- | --- |
| tsc | `node_modules/.bin/tsc --noEmit -p .` | 0 | |
| unit-lanes | `bun test` 45 unit files: the four lanes' files plus t19, t26, agent-web | 0 | 1071 pass, 0 fail |
| contract-skill-registry | `test/contract/agent-skill-registry.contract.test.ts` | 0 | 59 pass (33 QA-S cases, 26 H flows) |
| contract-collab | the 13 collaboration contracts of the links lane | 0 | 38 pass |
| contract-stop-goal | work/agent stop evidence, goal wake, goal wake hub | 0 | 26 pass |
| contract-network | `agent-tool-network.contract.inproc.ts` | 0 | 8 pass |
| contract-policy-gate | `agent-tool-policy-gate.contract.test.ts` | 0 | 1 pass |
| cc10-contracts | agent-tool-engine, agent-terminal-handles, agent-native-children, agent-code-tools, agent-thread-ownership, agent-process-children | 0 | 52 pass, 6 files |
| mut-t08-engine | `bun test test/mutation/agent-isolation-t08.test.ts -t engine` | 0 | seed 2090078540, 10 of 126, 0 survivors |
| mut-t13-whole | `bun test test/mutation/agent-isolation-t13.test.ts` (engine suite only) | 0 | seed 434023785, 14 of 35, 0 survivors |
| mut-t14-whole | `bun test test/mutation/agent-isolation-t14.test.ts` (engine suite only) | 0 | seed 402611079, 24 of 158, 0 survivors |
| mut-t16-whole | `bun test test/mutation/agent-isolation-t16.test.ts` (catalog, hub and engine in one test) | 0 | seed 1376337841: catalog 5, hub 8, engine 20 of 103, 0 survivors |
| mut-web | `bun scripts/mutation-run.ts` agent-collaboration-f3, agent-draft-reopen, agent-editor-update, agent-isolation-t26, agent-tool-web-names, agent-tool-web, agent-web (the specs that load `web/agents.js` or its dictionaries) | 0 | seeds 1003046377, 331007382, 1164936681, 960440020, 1593864256, 1674065457, 1135204960 + 2006033601; 0 survivors |
| android-test-2 | `./android/build.sh test` | 0 | BUILD SUCCESSFUL in 5m 1s |

Failed attempts kept in `records.jsonl` (each ran no test):

- `android-test` (exit 143): this runner put `env -i` after `--`, which drops `ZGW_HEAVY_SLOT`. `android/build.sh` then waited for the
  android slot its own parent held (bug 273). The nested waiter was stopped.
- `mut-t13-engine`, `mut-t14-engine`, `mut-t16-engine` (exit 1): `-t engine` matched no test name.

Mutation JSON files: `mutation/`. Disk stayed 76.6-77.5 GiB free and fseventsd 12-14 MB. `~/.zigmini/heavy-slots` was empty before and
after. Docker was on (29.2.0) and was not started or stopped. The only call to the production gateway was the read-only baseline revision check of `zigmini scan`.
