# Final-fix merge, round 3, on the integration branch (work 8a5b5044)

Branch `feat/agent-isolation-8a5b5044` in the INT worktree, from f63282ff. Run records: `records.jsonl`, one line per run with HEAD,
`HEAD^{tree}`, the uncommitted files (this folder excluded) and the hash of their diff (`e3b0c44298fc` is the empty diff), command (home
as `~`, this step's scratch folder as `<scratch>`), exit, seconds, log, free disk (GiB) and fseventsd memory (MB) before and after. Logs
are in `logs/` (git-ignored, in the worktree only). Mutation evidence: `mutation/`.

## Commits

| Commit | What |
| --- | --- |
| 8000b7a3 | the reviewer outputs `final/F1-r3*`, `final/F2-r3*`, `final/F4-r2*` (none git-ignored) |
| a5c67844 | merge `--no-ff` of ffix-r5 (dcf7b02e; fix c1300917): B1-r3 and R4-r3 |
| f39ae209 | qa-index and crosswalk (F2-r3 rows, F1-r3's four joins), the `computer` limit named by bug 549, patch notes 578-580, CHANGELOG |

The merge had no conflict: ffix-r5 changed `host/omo-bridge/agent-control.ts`, the t05, t17 and agent-compaction guards and the
agent-skill-sdk-readiness mutation spec, and nothing on INT had changed them since f63282ff.

## qa-index and crosswalk

The generators in `final-fix/F1-links` were first rerun unchanged on the merged tree (`build_qa_index.py 72c4414e... 795241a5...`, then
`crosswalk_gen.py`) and reproduced the committed files byte for byte. Then:

- `build_qa_index.py` reads the fix-lane tables of rows.md through one table of lanes (`LANES`): "Readiness rows from the F4-B3 lane" as
  before, and the new "Rows from the F2-r3 lane" with its own source commit (c1300917), evidence folder and `runs.jsonl`. A cited run that
  did not pass is still refused, so the expected fail-before run of B1-r3 is cited through the F2-r3 README only.
- New rows: `B1-r3/F2-r3` (todo 25; runs `mutation-1`, `tsc-2`) and `R4-r3/F2-r3` (todo 17; runs `unit-t17-2`, `m2-hand`, `mutation-1`,
  `mutation-t17-all`, `contract-t066-revoked`).
- F1 round 3 (R3-N1) joins, each linked only to what proves it:
  - S02/T10 and S05/T14 are skill rows: their status comes from the recorded H flow (`final-fix/F1-r2/skill-flow-rows.json`):
    "pass (grep, mcp__ast_grep_rewrite, mcp__ast_grep_scan, mcp__ast_grep_search ran in the H flow)" and "pass (task ran in the H flow)".
  - S24/T11 (`task-11/H.md#L21`, the onboarding line of todo 11's H record) and S29/T19 (`task-19/attempt-2/F2.md#L68`, row S29 `bun` of
    todo 19's registry record) are owner records.
- R3-N2: the `computer` limit was called "operator decision D". Its basis is bug 549 (`NO_ADAPTER_TOOLS`). Fixed in the contract test's two
  owner labels, the `src/agent/tool-catalog.ts` comment, F1-B1 and F1-r2 READMEs, rows.md, and the two S30 labels of
  `skill-flow-rows.json` (that file is a recorded run output; the F1-r2 README notes the wording fix). The contract run below printed the
  new label (`NO_ADAPTER_TOOLS` 1 hit, "operator decision D" 0 hits in its log).

Counts: qa-index 724 entries (536 kept, 90 owner records, 38 rows, 54 skill rows, lane rows F4-B3 4 and F2-r3 2; 165 superseded by F2-B1,
3 by F4-B3). Skill statuses: 39 pass, 10 no derived need, 5 not covered. Crosswalk (covered / partial / not covered): audit 135/0/1,
added 10/2/0, tools 87/9/0, skills 24/7/0 (was 20/11/0); links via a superseding record audit 30, tools 61; no derived need: skills 10.

## Engine

No revision-16 contract engine cache was left. `build-engine-rev16` (omo-check slot) built `<scratch>/zgw-contract-engine` with the
repository's own builder (`ensureContractEngine` + `buildContractTree`, called by a scratch script). The stock 5.1.79 tree was an APFS
clone of the local revision-15 cache (`5.1.79-e4dc7aef8e73e767` in the user cache folder), checked against the manifest's
`originalSha256` before patching; no registry. Cache key `5.1.79-fb16ea40801f06a2`, deploy engine `5.1.79-zgw.16`, isolation base
`5.1.79-zgw.14`. The first run's log came out empty (exit file 0; cause not established, no rerun of the build itself was needed), so `build-engine-rev16-check`
reran the same idempotent command: `ENGINE_READY true key 5.1.79-fb16ea40801f06a2 revision 16`.

## Runs (all on f39ae209, tree 8951caa2, no uncommitted file)

| Run | Slot | Exit | Result |
| --- | --- | --- | --- |
| build-engine-rev16 | omo-check | 0 | revision 16 built (see above) |
| build-engine-rev16-check | omo-check | 0 | cache ready, hashes verified |
| tsc | test | 0 | `node_modules/.bin/tsc --noEmit -p .`, no output |
| unit | test | 0 | 120 pass, 0 fail, 5 files: agent-control, agent-compaction, agent-isolation t05 (the Hub agent-warning and B1-r3 guards), t17 (R4-r3 guard), t19 |
| contracts | test | 0 | 92 pass, 0 fail, 3 files: agent-skill-registry, agent-skill-workspace, agent-goal-wake (revision 16, T066 cases included) |
| mutation | mutation | 0 | `MUTATION_RUN files=2 passed=2`, 0 survivors |

Mutation (fresh random seeds; replay with `ZGW_MUTATION_SEED=<seed>`):

| Spec | Seed | Killed |
| --- | --- | --- |
| agent-isolation-t17 (engine) | 2114912498 | 40/40 |
| agent-skill-sdk-readiness | 1104670155 | 40/40 |

Free disk stayed about 94 GiB; fseventsd stayed under 20 MB.

## Temp folders

One `zgw-t05-engine-*` folder appeared in the shared temp folder in the same second the unit run started (the t05 run leaves it, as
bug 537 records). It was removed with `rm` after checking it is a `zgw-*` folder directly in `$TMPDIR`. The scratch folder (engine cache,
seed script) was removed at the end.
