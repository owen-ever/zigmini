# Final-fix merge, round 4, on the integration branch (work 8a5b5044)

Branch `feat/agent-isolation-8a5b5044` in the INT worktree, from aa372c2e. Run records: `records.jsonl`, one line per run with HEAD,
`HEAD^{tree}`, the uncommitted files and the hash of their diff (`e3b0c44298fc` is the empty diff), command (home as `~`, this step's
scratch folder as `<scratch>`), exit, times, log, free disk (GiB) and fseventsd memory (MB) before and after the slot. Logs are outside the
worktree in `~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/merge4-logs/`. Mutation evidence: `mutation/`.

## Commits

| Commit | What |
| --- | --- |
| d44ea60d | the stopped final gate's run records `final-gate/records.jsonl` |
| dad35b99 | merge `--no-ff` of ffix-mut (dcae5690): files.ts `restoreAs` redundant check removed, agent-api and tool-catalog guards |
| 0cf85e5e | merge `--no-ff` of ffix-p09 (e4db06a5): codemode agents get no native bash schema, engine revision 17 |
| 70deca43 | merge `--no-ff` of ffix-g19 (a93bcd42): result files copied once as Collaboration copy |
| 62c2bf71 | web archive refusal `unsafe_path` in plain words; patch notes 582-586, bug 275 seed; CHANGELOG |
| df1495fe | qa-index and crosswalk with the G19 and P09 lane rows |

No merge had a conflict: the three lanes change disjoint files. ffix-mut and ffix-g19 both touch src/agent, but `restoreAs` (files.ts) moves
archive folders through `AgentFileStore`, and the G19 copy (artifacts.ts `importSource`, `materializeReply`) writes knowledge files through
the content files (`files.publish`); neither calls the other, so there is no semantic overlap.

## The `unsafe_path` refusal on screen

After ffix-mut, restoring an archive entry that is not a folder under a new id answers `400 {"error":"unsafe_path"}` instead of `path`.
Web: `restoreOutcome` -> `errorLine` (web/agents.js) showed the raw code ("요청이 거절됐습니다 (unsafe_path)") because `ERROR_LINES` had no
entry. Fixed by mapping `unsafe_path` to the existing `agents.error.invalid_path` line ("This path is not allowed" / "이 경로는 쓸 수
없습니다"), the same pattern `agent_model_lane_unsupported` uses. Guard "error-lines-name-the-field-and-fall-back-to-the-code-or-the-status"
in test/unit/agent-web.guards.ts gained the assertion: `fail-before-agent-web` fails on it (exit 1, 100/1), `unit` passes it. Android: the
app has no agent archive or restore screen (no trash or restore call under android/), so nothing shows the code there; no Android change.

## qa-index and crosswalk

The committed generators were first rerun unchanged on an export of aa372c2e's evidence (`build_qa_index.py 72c4414e... 795241a5...`, then
`crosswalk_gen.py`) and reproduced `qa-index.json`, `crosswalk.json` and `crosswalk.md` byte for byte. Then `build_qa_index.py` reads two
more lane tables, "Rows from the G19 lane" and "Rows from the P09 lane", through `LANES`; `lane_records` reads each lane's own record format.
The F1-links sections of G19 T22/T23/T29 and P09 T7 are kept as "History: ..." sections (no entry). P09's todo-9 row supersedes todo 9's two
`P09` records (they asserted the native schema under the grant in every session; it now holds only without codemode). X01 stays unmet with
the operator decision (가) as improvement 585.

Counts: qa-index 725 entries (536 kept, 90 owner records, 34 rows, 54 skill rows, lane rows F4-B3 4, F2-r3 2, G19 3, P09 2; 165 superseded by
F2-B1, 3 by F4-B3, 2 by P09). Crosswalk (covered / partial / not covered): audit 136/0/0 (was 135/0/1), added 11/1/0 (was 10/2/0; X01 is the
partial), tools 87/9/0, skills 24/7/0.

## Patch notes and CHANGELOG

Numbers checked against origin/dev 38ad0564 (local ref, highest 581) and all 952 local and origin refs and every worktree right before the
commit: 582-586 were free. 582 P09 fixed (revision 17), 583 stock main and work sessions with `PI_ANTHROPIC_BASH=1` (not started), 584 G19
fixed (the manual described the copy since 1.1.0-beta.1), 585 x_search fixture (X01), 586 request-attached files (candidate). The
formal-verification survivor is already bugs 275 and 332; bug 275 got the seed 577395203 observation instead of a new number. Bug 537
already names the t08, t09 and t12 temp folders; unchanged.

## Engine

`build-engine-rev17` (omo-check slot) built revision 17 with the repository's own builder (`ensureContractEngine` + `buildContractTree`,
called by a scratch script) into `$(getconf DARWIN_USER_CACHE_DIR)merge4/zgw-contract-engine`. The stock 5.1.79 tree was an APFS clone of
a local stock copy, checked against every `originalSha256` of the manifest before patching; no registry. Cache key
`5.1.79-e552e78c1429dc5d` (the same as the P09 lane), deploy engine `5.1.79-zgw.17`, isolation base `5.1.79-zgw.14`.

## Runs on df1495fe (tree 71ea38d8, no uncommitted file)

| Run | Slot | Exit | Result |
| --- | --- | --- | --- |
| engine-check | test | 0 | cache ready, hashes verified, no rebuild |
| tsc | test | 0 | `tsc --noEmit -p .` (7.0.2), no output |
| unit | test | 0 | 259 pass, 0 fail, 8 files |
| contracts | test | 0 | 55 pass, 0 fail, 17 files: 13 collaboration contracts, copy, chain, agent-tool-isolation, agent-tool-provider inproc |
| smoke | test | 0 | `5.1.79-zgw.17` SMOKE_OK with both pin capabilities; `5.1.79-zgw.14` refused `engine_capability_missing:agent_tool_authority_binding` (expected) |
| mutation | mutation | 0 | `MUTATION_RUN files=5 passed=5`, 0 survivors |

Mutation (fresh random seeds; replay with `ZGW_MUTATION_SEED=<seed>`). No file was changed by conflict resolution, so no further spec.
agent-api and agent-collaboration-copy print their result only to the log; their JSON lines are saved in `mutation/` as written.

| Spec | Seed | Killed |
| --- | --- | --- |
| agent-collaboration-copy | 945973123 | 6/6 |
| agent-isolation-t09 (engine) | 355548610 | 14/14 |
| agent-isolation-t09 (lanes) | 738435766 | 10/10 |
| agent-api | 628353035 | 16/16 |
| agent-tool-catalog | 874430362 | 20/20 |
| agent-web | 601223060 | 24/24 |
| agent-web (model-select) | 817993540 | 12/12 |

Android: no lane and no step-2 change touched Android, so `./android/build.sh test` was not run. Free disk stayed about 89 GiB; fseventsd
stayed under 20 MB.

## Temp folders

The unit run left `zgw-t09-engine-*` and `zgw-t09-runtime-*` in `$TMPDIR` (made at 03:12:37Z and 03:12:40Z, inside the unit step; bug 537).
Both were removed with `rm` after checking each is a `zgw-*` folder directly in `$TMPDIR`. The engine cache folder and the scratch folder
were removed at the end.
