# Final-fix merge, round 2, on the integration branch (work 8a5b5044)

Branch `feat/agent-isolation-8a5b5044` in the INT worktree, from 466b9881. Run records: `records.jsonl`, one line per run with HEAD,
`HEAD^{tree}`, the uncommitted files (this folder excluded) and the hash of their diff, command, exit, seconds, log, free disk and
fseventsd memory before and after. Logs are in `logs/` (git-ignored, in the worktree only). Mutation evidence: `mutation/`.

## Commits

| Commit | What |
| --- | --- |
| 3604a504 | the reviewer outputs `final/F1-r2*`, `final/F2-r2*`, `final/F3-r2*`, `final/F4*` (`final/F3-screens/` is git-ignored) |
| b79da7d3 | merge `--no-ff` of ffix-r4 (bf80d96c; contains ffix-r2 795241a5, 247dac4b) |
| 71bfbec0 | merge `--no-ff` of ffix-r3 (07a29477) |
| be468f84 | qa-index and crosswalk with the F4-B3 rows; CHANGELOG and patch notes |

No merge had a conflict. The one file both lanes changed, `test/contract/agent-skill-registry.contract.test.ts`, merged without a
conflict, and the two changes keep each other's assertions:

- ffix-r3's readiness rule holds. `T19 registry` asserts init-deep's DAG SDK root (a code span), `workflow` for every DAG SDK skill,
  and that only ulw-loop and ulw-research need an unapproved root. `QA-S-<skill>-H/F/A` expects `missing_sdk` and no package for
  those two skills.
- ffix-r2's browser steps hold. `BROWSER_NEEDS`, the `zgw_aside` grant and the page-effect assertions are unchanged, and S14 has its
  H flow.
- The H flows assert the derived tools the agent was granted, not the skill state. So S01 (ulw-research) still runs its `zgw_aside`
  read in its flow, while the skill itself reads `missing_sdk`. No assertion was removed or weakened.

`test/contract/agent-skill-workspace.contract.test.ts` was changed only by ffix-r3 (T19-H ulw-research, F4-B3).

## qa-index and crosswalk

The generators of `final-fix/F1-links` were rerun on the merged tree with the same arguments as F1-r2/F1-r4
(`build_qa_index.py 72c4414e... 795241a5...`, then `crosswalk_gen.py`). Unchanged, they reproduced the committed files byte for byte.
Then:

- `build_qa_index.py` reads the new rows.md table "Readiness rows from the F4-B3 lane". It takes each cited run's command from
  `final-fix/F4-B3/runs.jsonl` and refuses a run that did not pass. It marks each todo-19 record named under "Supersedes" as superseded
  by the F4-B3 record. Every superseded entry now names its superseding record in `supersedingEvidence`.
- `crosswalk_gen.py` shows that per-entry superseding record instead of always naming F2-B1.
- New rows (todo 19): `IS-3/F4-B3`; `S01` and `S09` `missing_sdk` (superseding `QA-T19/S01:QA-S-ulw-research` and
  `QA-T19/S09:QA-S-ulw-loop`, which asserted `ready`); `S05` init-deep with the DAG SDK and `workflow` (superseding
  `QA-T19/S05:QA-S-init-deep`). rows.md now says the toolkit-SDK need of S01/S09 is shown to the owner.
- Counts: qa-index 718 entries (536 kept, 88 owner records, 38 rows, 52 skill rows, 4 readiness rows; 165 superseded by F2-B1, 3 by
  F4-B3). Skill statuses unchanged: 37 pass, 10 no derived need, 5 not covered. Crosswalk (covered / partial / not covered): audit
  135/0/1, added 10/2/0, tools 87/9/0, skills 20/11/0; links via a superseding record: audit 30, tools 61; no derived need: skills 10.

## Engine

The ffix-r4 scratch root, with its revision-16 cache, was already removed. `build-engine-rev16` (omo-check slot) built this tree's
contract engine with the repository's own builder (`ensureContractEngine` + `buildContractTree`). It took the stock 5.1.79 tree as an
APFS clone of the existing revision-15 cache (no registry), and the builder checked the stock and patched hashes against the manifest.
Result: cache key `5.1.79-fb16ea40801f06a2` (the same as ffix-r4), deploy engine `5.1.79-zgw.16`, isolation base `5.1.79-zgw.14`.

## Runs (all on be468f84, tree b341f1a3, no uncommitted file)

| Run | Slot | Exit | Result |
| --- | --- | --- | --- |
| build-engine-rev16 | omo-check | 0 | revision 16 built and verified |
| tsc | test | 0 | `bun run typecheck` (TypeScript 7) |
| installer-smoke-rev16 | test | 0 | `5.1.79-zgw.16` passes `smokeEngine` with both pin capabilities; the `5.1.79-zgw.14` base is refused `engine_capability_missing:agent_tool_authority_binding` (expected) |
| unit | test | 0 | 484 pass, 0 fail, 20 files: agent-isolation t05, t08, t17, t18, t19, t26; agent-web, agent-control, agent-tool-web, agent-tool-action-copy, agent-tool-catalog, agent-tool-packaging, contract-engine; engine-5179 failover, required-question, session-held-reopen, git-master-original, memory-receipts; engine-5151-thinking-scope; engine-compaction-original-package |
| contracts | test | 0 | 119 pass, 0 fail, 9 files: agent-skill-registry, agent-skill-workspace, agent-goal-wake, agent-goal-wake-hub, agent-stop-evidence, work-stop-evidence, agent-collaboration-stop, agent-isolation-chain, agent-tool-aside-hold |
| mutation | mutation | 0 | `MUTATION_RUN files=6 passed=6`, 0 survivors (table below) |
| android-test | android | 0 | `./android/build.sh test` BUILD SUCCESSFUL; core 202 passed; app 649 tests, 0 failures, 10 skipped |

Mutation (fresh random seeds; replay with `ZGW_MUTATION_SEED=<seed>`):

| Spec | Seed | Sampled / candidates | Killed |
| --- | --- | --- | --- |
| agent-isolation-t17 (engine) | 1072216750 | 35 / 35 | 35 |
| agent-isolation-t19 | 789685542 | 105 / 105 | 105 |
| agent-skill-sdk-readiness | 1661530252 | 40 / 45 | 40 |
| agent-isolation-t26 | 287544201 | 20 / 176 | 20 |
| agent-tool-copy | 1844515965 | 20 / 57 | 20 |
| agent-isolation-t05 (gateway, engine) | 2137888871, 762477733 | 12 / 143, 8 / 39 | 12, 8 |

Every run used `ZGW_CONTRACT_ENGINE_CACHE` = this run's own `zgw-contract-engine` folder and `ZGW_OMO_BIN` = its `5.1.79-zgw.16`.
Free disk stayed 94.8-95.5 GiB; fseventsd stayed 8-14 MB.

## Temp folders

Four `zgw-*` folders appeared in the shared temp folder during these runs: `zgw-t08-engine-*` and `zgw-t05-engine-*` (born 1 s and
12 s after the unit run started) and two `zgw-agent-exec-*` (born during the contract run). All the runs passed, so passing runs leave
them, as bug 537 records. All four were removed with `rm` after checking each is a `zgw-*` folder directly in `$TMPDIR`. The smoke's own
temp homes were removed by the smoke itself.
