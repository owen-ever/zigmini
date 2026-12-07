# Task 30: crosswalk rows linked to evidence (attempt 2)

Source: `.omo/drafts/agent-isolation-review-20261114/plan-crosswalk.md` and `qa-index.json`. Generator: `.t30-root/crosswalk_gen.py`. Method:

    Todo 30 crosswalk (attempt 2): joins plan-crosswalk.md rows to qa-index.json entries and task evidence; writes crosswalk.json/md.
    
    Per (row, assigned task), todo 30 included:
      evidence  - a qa-index entry for the row (id, or its named scenario) whose status is not negative and whose evidence file exists
      negative  - only qa-index entries whose status says the task does not cover the row (status text kept as the gap reason)
      mention   - no qa-index entry; the row id or its named scenario appears in that task's evidence folder (unverified link)
      none      - nothing names the row
    Todo 30 links only through task-30/crosswalk-t30.json: `evidence` when the named file exists and contains the proof text, else `none`
    (its own crosswalk.md names every row, so a text mention never counts for todo 30).
    A row is covered only when every assigned task is `evidence`; every other row goes to the gap table.

Attempt 3: todo 30 is included like any other task (attempt 2 skipped it, so its 6 rows were mapped to nothing; verifier W1). Its rows are mapped in `task-30/crosswalk-t30.json`, each to the record that proves todo 30's part.

Attempt 1 counted any qa-index entry as a link whatever its status, and counted a plain tool or skill name anywhere in a task folder as a text link. Both over-counted (verifier V2: T024-T029 and T084-T086 linked to todo 4 through entries that say "not covered by todo 4"). This version counts only the evidence state above; a mention is reported, never counted as covered.

## Totals computed from the data

- Audit rows 136 + added rows 12 = 148.
- Tool rows 96: declared (T001-T093) 93, original 83 kinds (`원래83` = YES) 83, new in 5.1.79 3 (T094, T095, T096).
- Skills 31.

| Section | Rows | Covered | Partial | Not covered |
| --- | --- | --- | --- | --- |
| audit | 136 | 54 | 34 | 48 |
| added | 12 | 7 | 4 | 1 |
| tools | 96 | 69 | 16 | 11 |
| skills | 31 | 1 | 30 | 0 |

## Todo 30's own rows

| Row | Todo 30 state | Evidence | Todo 30's part | Row verdict |
| --- | --- | --- | --- | --- |
| roles-runtime:RR-09 | evidence | `task-30/H.md` | on the rev-11 deploy engine and the real API: saved SHA (with defaults), SHA recorded at open, engine-applied SHA and persisted grants stay distinct after a save with the session open; the reopen applies the saved SHA (chain step 7). The pending model display is todo 25's part. | partial |
| roles-runtime:RR-15 | evidence | `task-30/H.md` | the execution engine is pinned: deploy manifest revision 11 with recomputed hashes and the compat.json capabilities the probe requires. Requester UI reconnect and redelivery after ownership recovery are todos 2 and 6. | covered |
| runtime-browser:B07 | evidence | `task-30/A.md` | the engine's native browser/desktop tools (computer, omo_browser_bridge, omo_desktop_toolkit) are never grantable to a registered agent (no card, no engine policy entry); main/work keep their native tools. The agent's narrow zgw_aside is todo 20's part; browser data isolation is not claimed. | partial |
| collaboration:G20 | evidence | `task-30/F.md` | a continuation under a changed definition is refused (version_conflict) on the final product bytes with the rev-11 engine: gate 8 passes of the two real-engine Q-13 tests. Immutable model/skill/body provenance is outside the row's claim. | partial |
| operator-contracts:H-R03 | evidence | `task-30/H.md` | a save alone does not mark the open session current: /runtime keeps the started SHA and the agent shows stale until the reopen applies the saved SHA (chain step 7). | partial |
| operator-contracts:H-R08 | evidence | `task-30/F.md` | an engine without the required capability is refused by the install probe (rev 10: engine_capability_missing; rev 11: SMOKE_OK). Pending-question refusal at update time is todo 6's part. | covered |

## Gap table (every row that is not covered by evidence from all its assigned tasks)

| Section | Row | Verdict | Per assigned task |
| --- | --- | --- | --- |
| audit | roles-runtime:RR-01 | not covered | T3: NOT COVERED (evidence file missing) |
| audit | roles-runtime:RR-02 | partial | T14: evidence `task-14/A.md`; T18: no record |
| audit | roles-runtime:RR-03 | partial | T1: evidence `task-1/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | roles-runtime:RR-05 | not covered | T22: no record; T23: no record |
| audit | roles-runtime:RR-06 | partial | T2: evidence `task-2/A.md`; T3: NOT COVERED (evidence file missing) |
| audit | roles-runtime:RR-07 | partial | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: no record |
| audit | roles-runtime:RR-08 | partial | T2: evidence `task-2/A.md`; T14: evidence `task-14/F.md`; T18: no record |
| audit | roles-runtime:RR-09 | partial | T25: mentioned only `task-25/H.md` (unverified); T30: evidence `task-30/H.md` (its part only) |
| audit | roles-runtime:RR-10 | not covered | T18: no record |
| audit | roles-runtime:RR-11 | partial | T17: evidence `task-17/H.md`; T18: no record |
| audit | tools-permissions:B-A07 | not covered | T20: no record |
| audit | tools-permissions:B-A13 | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| audit | tools-permissions:B-A16 | not covered | T21: no record |
| audit | tools-permissions:B-F01 | partial | T1: evidence `task-1/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | tools-permissions:B-F03 | not covered | T3: NOT COVERED (evidence file missing) |
| audit | tools-permissions:B-F04 | partial | T2: evidence `task-2/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | tools-permissions:B-F05 | not covered | T3: NOT COVERED (evidence file missing); T23: no record |
| audit | tools-permissions:B-F06 | partial | T2: evidence `task-2/F.md`; T18: no record; T21: no record |
| audit | tools-permissions:B-F08 | partial | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: no record |
| audit | tools-permissions:B-F09 | not covered | T23: no record |
| audit | tools-permissions:B-F10 | partial | T2: evidence `task-2/F.md`; T25: mentioned only `task-25/H.md` (unverified); T29: no record |
| audit | skills-engine:C04 | partial | T5: evidence `task-5/attempt-2/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | skills-engine:F01 | not covered | T17: no record |
| audit | skills-engine:F02 | not covered | T17: no record |
| audit | skills-engine:F03 | not covered | T17: no record; T18: no record |
| audit | skills-engine:F04 | not covered | T17: no record |
| audit | skills-engine:F05 | not covered | T17: no record |
| audit | skills-engine:F06 | partial | T2: evidence `task-2/A.md`; T7: evidence `task-7/H.md`; T17: no record |
| audit | files-data:D05 | partial | T4: evidence `task-4/A.md`; T24: mentioned only `task-24/H.md` (unverified) |
| audit | files-data:D07 | partial | T4: evidence `task-4/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | files-data:D10 | partial | T19: evidence `task-19/attempt-3/F6.md`; T22: mentioned only `task-22/verify-attempt-1.json` (unverified); T23: no record |
| audit | files-data:D11 | not covered | T22: no record |
| audit | files-data:D12 | not covered | T21: no record; T22: no record |
| audit | files-data:D13 | not covered | T22: no record; T23: no record |
| audit | files-data:D14 | not covered | T23: no record |
| audit | files-data:D15 | not covered | T21: no record |
| audit | files-data:D16 | not covered | T21: no record |
| audit | files-data:D17 | not covered | T21: no record |
| audit | files-data:D18 | not covered | T21: no record |
| audit | files-data:D21 | not covered | T24: mentioned only `task-24/H.md` (unverified) |
| audit | runtime-browser:E07 | partial | T7: evidence `task-7/F.md`; T18: no record |
| audit | runtime-browser:E11 | partial | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: no record |
| audit | runtime-browser:B01 | not covered | T20: no record |
| audit | runtime-browser:B02 | not covered | T20: no record |
| audit | runtime-browser:B03 | not covered | T20: mentioned only `task-20/verify-attempt-1.json` (unverified) |
| audit | runtime-browser:B04 | partial | T8: evidence `task-8/A.md`; T20: no record |
| audit | runtime-browser:B05 | not covered | T20: no record |
| audit | runtime-browser:B06 | not covered | T18: no record; T20: no record |
| audit | runtime-browser:B07 | partial | T20: no record; T30: evidence `task-30/A.md` (its part only) |
| audit | collaboration:G01 | partial | T1: evidence `task-1/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | collaboration:G02 | not covered | T22: no record; T23: no record |
| audit | collaboration:G03 | not covered | T22: no record; T23: no record |
| audit | collaboration:G04 | partial | T2: evidence `task-2/A.md`; T22: no record |
| audit | collaboration:G05 | not covered | T3: NOT COVERED (evidence file missing); T23: no record |
| audit | collaboration:G06 | not covered | T3: NOT COVERED (evidence file missing); T23: no record |
| audit | collaboration:G07 | not covered | T3: NOT COVERED (evidence file missing); T23: no record |
| audit | collaboration:G08 | partial | T5: evidence `task-5/attempt-2/A.md`; T14: evidence `task-14/A.md`; T23: no record |
| audit | collaboration:G09 | not covered | T22: no record |
| audit | collaboration:G10 | not covered | T22: no record |
| audit | collaboration:G11 | partial | T19: evidence `task-19/attempt-3/F6.md`; T22: no record; T23: no record |
| audit | collaboration:G12 | not covered | T21: no record; T23: no record |
| audit | collaboration:G13 | not covered | T3: NOT COVERED (evidence file missing); T23: no record |
| audit | collaboration:G14 | not covered | T23: no record |
| audit | collaboration:G15 | not covered | T18: no record; T23: no record |
| audit | collaboration:G16 | partial | T4: evidence `task-4/H.md`; T23: no record |
| audit | collaboration:G17 | not covered | T27: no record |
| audit | collaboration:G18 | not covered | T24: mentioned only `task-24/H.md` (unverified) |
| audit | collaboration:G19 | not covered | T22: no record; T23: no record; T29: no record |
| audit | collaboration:G20 | partial | T5: evidence `task-5/attempt-2/H.md`; T25: mentioned only `task-25/H.md` (unverified); T30: evidence `task-30/F.md` (its part only) |
| audit | operator-contracts:H-G01 | not covered | T25: no record; T26: mentioned only `task-26/H.md` (unverified) |
| audit | operator-contracts:H-G02 | partial | T5: evidence `task-5/attempt-2/H.md`; T25: mentioned only `task-25/H.md` (unverified); T26: mentioned only `task-26/verify-attempt-1.json` (unverified) |
| audit | operator-contracts:H-G03 | not covered | T26: no record; T29: mentioned only `task-29/verify-attempt-1.json` (unverified) |
| audit | operator-contracts:H-G04 | partial | T2: evidence `task-2/F.md`; T25: mentioned only `task-25/H.md` (unverified); T26: no record |
| audit | operator-contracts:H-G05 | not covered | T26: no record |
| audit | operator-contracts:H-G06 | not covered | T26: no record |
| audit | operator-contracts:H-G07 | not covered | T29: no record |
| audit | operator-contracts:H-R01 | partial | T4: evidence `task-4/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| audit | operator-contracts:H-R02 | not covered | T3: NOT COVERED (evidence file missing); T25: mentioned only `task-25/H.md` (unverified) |
| audit | operator-contracts:H-R03 | partial | T25: mentioned only `task-25/H.md` (unverified); T30: evidence `task-30/H.md` (its part only) |
| audit | operator-contracts:H-R04 | not covered | T3: NOT COVERED (evidence file missing); T26: no record |
| audit | operator-contracts:H-R05 | partial | T2: evidence `task-2/F.md`; T25: mentioned only `task-25/H.md` (unverified); T26: no record |
| audit | operator-contracts:H-R06 | partial | T1: evidence `task-1/H.md`; T4: evidence `task-4/H.md`; T25: mentioned only `task-25/H.md` (unverified) |
| added | P08 | partial | T9: evidence `task-9/H.md`; T12: no record |
| added | P09 | partial | T7: no record; T9: evidence `task-9/H.md` |
| added | P10 | partial | T1: mentioned only `task-1/H.md` (unverified); T8: no record; T9: evidence `task-9/A.md` |
| added | X01 | partial | T1: mentioned only `task-1/H.md` (unverified); T5: evidence `task-5/attempt-2/A.md`; T8: no record |
| added | H-P01 | not covered | T28: mentioned only `task-28/verify-attempt-1.json` (unverified) |
| tools | T024 lsp_diagnostics | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T025 lsp_goto_definition | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T026 lsp_find_references | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T027 lsp_symbols | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T028 lsp_prepare_rename | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T029 lsp_rename | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T030 computer | not covered | T20: mentioned only `task-20/doneclaim.json` (unverified) |
| tools | T031 omo_browser_bridge | not covered | T20: no record |
| tools | T032 omo_desktop_toolkit | not covered | T20: mentioned only `task-20/doneclaim.json` (unverified) |
| tools | T062 todo | not covered | T17: mentioned only `task-17/H.md` (unverified) |
| tools | T063 create_goal | not covered | T17: mentioned only `task-17/H.md` (unverified) |
| tools | T064 update_goal | not covered | T17: mentioned only `task-17/H.md` (unverified) |
| tools | T065 get_goal | not covered | T17: mentioned only `task-17/H.md` (unverified) |
| tools | T066 schedule_wakeup | not covered | T17: no record |
| tools | T067 schedule_prompt | not covered | T17: mentioned only `task-17/H.md` (unverified) |
| tools | T074 request_user_input | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| tools | T075 tool_search | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| tools | T078 ask_user_question | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| tools | T084 mcp__ast_grep_scan | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T085 mcp__ast_grep_search | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T086 mcp__ast_grep_rewrite | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T089 zgw_attachment_read | not covered | T21: no record |
| tools | T090 zgw_aside | not covered | T20: no record |
| tools | T091 zgw_tool_catalog | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| tools | T092 zgw_tool_request | partial | T1: evidence `task-1/H.md`; T3: NOT COVERED (evidence file missing) |
| tools | T094 thread_close | partial | T1: evidence `task-1/e2/F.md`; T16: evidence `task-16/H.md`; T26: no record; T29: no record |
| tools | T095 thread_archive | partial | T1: evidence `task-1/e2/F.md`; T16: evidence `task-16/H.md`; T26: no record; T29: no record |
| skills | S01 ulw-research | partial | T5: evidence `task-5/attempt-2/F.md`; T8: no record; T12: no record; T14: no record; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S02 ast-grep | partial | T4: no record; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S03 frontend | partial | T4: no record; T12: no record; T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S04 dag-library | partial | T5: evidence `task-5/attempt-2/F.md`; T15: evidence `task-15/A.md`; T17: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S05 init-deep | partial | T4: no record; T5: evidence `task-5/attempt-2/F.md`; T14: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S06 mass-ulw | partial | T5: evidence `task-5/attempt-2/F.md`; T14: no record; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S07 coding-agent-sessions | partial | T11: no record; T16: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S08 ultrawork | partial | T5: evidence `task-5/attempt-2/F.md`; T7: no record; T14: no record; T15: evidence `task-15/A.md`; T17: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S09 ulw-loop | partial | T5: evidence `task-5/attempt-2/F.md`; T13: no record; T17: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S10 debugging | partial | T4: no record; T7: no record; T13: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S11 ultimate-browsing | partial | T8: no record; T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S12 visualize | partial | T12: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S13 data-scientist | partial | T7: no record; T12: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S14 browser | partial | T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S15 visual-qa | partial | T12: no record; T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S16 git-master | partial | T4: no record; T7: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S17 lsp-setup | partial | T7: no record; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S18 programming | partial | T4: no record; T7: no record; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S19 remove-ai-slops | partial | T4: no record; T7: no record; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S20 ulw-execute | partial | T5: evidence `task-5/attempt-2/F.md`; T7: no record; T14: no record; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S21 hyperplan | partial | T5: evidence `task-5/attempt-2/F.md`; T14: no record; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S23 ulw-plan | partial | T5: evidence `task-5/attempt-2/F.md`; T14: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S24 onboarding | partial | T5: evidence `task-5/attempt-2/F.md`; T11: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S25 review-work | partial | T5: evidence `task-5/attempt-2/F.md`; T14: no record; T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S26 refactor | partial | T4: no record; T7: no record; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S27 x-search | partial | T1: no record; T5: evidence `task-5/attempt-2/F.md`; T8: no record |
| skills | S28 gpt-image-gen | partial | T9: evidence `task-9/H.md`; T12: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S29 bun-1-4 | partial | T7: no record; T12: no record; T15: evidence `task-15/A.md`; T19: mentioned only `task-19/verify-attempt-2/out/f2-compare.json` (unverified) |
| skills | S30 computer-use | partial | T19: evidence `task-19/attempt-2/F2.md`; T20: mentioned only `task-20/verify-attempt-4/out/cb1.json` (unverified) |
| skills | S31 memory-discipline | partial | T5: evidence `task-5/attempt-2/F.md`; T11: no record; T19: evidence `task-19/attempt-3/QA-S.md` |

## Covered rows

| Section | Row | Evidence |
| --- | --- | --- |
| audit | roles-runtime:RR-04 | T2: evidence `task-2/A.md`; T5: evidence `task-5/attempt-2/A.md`; T11: evidence `task-11/H.md` |
| audit | roles-runtime:RR-12 | T14: evidence `task-14/F.md`; T15: evidence `task-15/H.md` |
| audit | roles-runtime:RR-13 | T2: evidence `task-2/A.md`; T8: evidence `task-8/F.md` |
| audit | roles-runtime:RR-14 | T3: evidence `task-3/attempt-2/A.md` |
| audit | roles-runtime:RR-15 | T2: evidence `task-2/H.md`; T6: evidence `task-6/H.md`; T30: evidence `task-30/H.md` (its part only) |
| audit | tools-permissions:B-A01 | T4: evidence `task-4/A.md`; T10: evidence `task-10/attempt-2/A.md` |
| audit | tools-permissions:B-A02 | T7: evidence `task-7/H.md` |
| audit | tools-permissions:B-A03 | T13: evidence `task-13/F.md` |
| audit | tools-permissions:B-A04 | T8: evidence `task-8/H.md`; T9: evidence `task-9/A.md` |
| audit | tools-permissions:B-A05 | T12: evidence `task-12/H.md` |
| audit | tools-permissions:B-A06 | T12: evidence `task-12/A.md` |
| audit | tools-permissions:B-A08 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| audit | tools-permissions:B-A09 | T16: evidence `task-16/A.md` |
| audit | tools-permissions:B-A10 | T17: evidence `task-17/A.md` |
| audit | tools-permissions:B-A11 | T11: evidence `task-11/H.md` |
| audit | tools-permissions:B-A12 | T16: evidence `task-16/H.md` |
| audit | tools-permissions:B-A14 | T1: evidence `task-1/A.md`; T2: evidence `task-2/A.md` |
| audit | tools-permissions:B-A15 | T11: evidence `task-11/A.md` |
| audit | tools-permissions:B-A17 | T8: evidence `task-8/H.md` |
| audit | tools-permissions:B-A18 | T8: evidence `task-8/A.md` |
| audit | tools-permissions:B-A19 | T1: evidence `task-1/F.md`; T9: evidence `task-9/A.md` |
| audit | tools-permissions:B-A20 | T1: evidence `task-1/F.md`; T7: evidence `task-7/H.md`; T8: evidence `task-8/A.md` |
| audit | tools-permissions:B-F02 | T2: evidence `task-2/H.md`; T3: evidence `task-3/attempt-2/H.md` |
| audit | tools-permissions:B-F07 | T3: evidence `task-3/attempt-2/F.md` |
| audit | tools-permissions:B-F11 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | skills-engine:C01 | T5: evidence `task-5/attempt-2/H.md`; T19: evidence `task-19/A.md` |
| audit | skills-engine:C02 | T5: evidence `task-5/attempt-2/A.md` |
| audit | skills-engine:C03 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | skills-engine:C05 | T19: evidence `task-19/H.md` |
| audit | skills-engine:C06 | T7: evidence `task-7/A.md`; T19: evidence `task-19/F.md` |
| audit | skills-engine:C07 | T14: evidence `task-14/H.md`; T15: evidence `task-15/H.md`; T19: evidence `task-19/attempt-2/F1.md` |
| audit | skills-engine:C08 | T5: evidence `task-5/attempt-2/A.md`; T8: evidence `task-8/A.md`; T19: evidence `task-19/attempt-2/F4.md` |
| audit | files-data:D01 | T4: evidence `task-4/H.md` |
| audit | files-data:D02 | T4: evidence `task-4/F.md` |
| audit | files-data:D03 | T4: evidence `task-4/F.md`; T11: evidence `task-11/H.md` |
| audit | files-data:D04 | T4: evidence `task-4/A.md`; T11: evidence `task-11/F.md` |
| audit | files-data:D06 | T4: evidence `task-4/F.md` |
| audit | files-data:D08 | T4: evidence `task-4/attempt-2/H.md` |
| audit | files-data:D09 | T4: evidence `task-4/attempt-2/F.md` |
| audit | files-data:D19 | T7: evidence `task-7/F.md`; T10: evidence `task-10/attempt-2/A.md`; T11: evidence `task-11/F.md`; T12: evidence `task-12/F.md` |
| audit | files-data:D20 | T5: evidence `task-5/attempt-2/A.md`; T11: evidence `task-11/H.md`; T19: evidence `task-19/A.md` |
| audit | runtime-browser:E01 | T2: evidence `task-2/A.md`; T7: evidence `task-7/H.md` |
| audit | runtime-browser:E02 | T2: evidence `task-2/attempt-2/H.md`; T6: evidence `task-6/A.md`; T7: evidence `task-7/A.md` |
| audit | runtime-browser:E03 | T7: evidence `task-7/H.md` |
| audit | runtime-browser:E04 | T7: evidence `task-7/A.md` |
| audit | runtime-browser:E05 | T7: evidence `task-7/A.md` |
| audit | runtime-browser:E06 | T8: evidence `task-8/F.md` |
| audit | runtime-browser:E08 | T7: evidence `task-7/H.md`; T11: evidence `task-11/H.md`; T13: evidence `task-13/H.md` |
| audit | runtime-browser:E09 | T13: evidence `task-13/A.md` |
| audit | runtime-browser:E10 | T13: evidence `task-13/F.md` |
| audit | runtime-browser:E12 | T2: evidence `task-2/A.md`; T6: evidence `task-6/F.md`; T14: evidence `task-14/F.md` |
| audit | collaboration:G21 | T14: evidence `task-14/F.md`; T15: evidence `task-15/H.md` |
| audit | operator-contracts:H-R07 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | operator-contracts:H-R08 | T6: evidence `task-6/F.md`; T30: evidence `task-30/F.md` (its part only) |
| added | P01 | T9: evidence `task-9/H.md` |
| added | P02 | T9: evidence `task-9/H.md` |
| added | P03 | T9: evidence `task-9/H.md` |
| added | P04 | T9: evidence `task-9/H.md` |
| added | P05 | T9: evidence `task-9/A.md` |
| added | P06 | T9: evidence `task-9/H.md` |
| added | P07 | T9: evidence `task-9/F.md` |
| tools | T001 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T002 | T4: evidence `task-4/attempt-2/F.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T003 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T004 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T005 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/H.md` |
| tools | T006 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T007 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T008 | T4: evidence `task-4/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T009 | T7: evidence `task-7/H.md`; T13: evidence `task-13/F.md` |
| tools | T010 | T7: evidence `task-7/F.md`; T13: evidence `task-13/H.md` |
| tools | T011 | T7: evidence `task-7/H.md`; T13: evidence `task-13/H.md` |
| tools | T012 | T7: evidence `task-7/H.md`; T13: evidence `task-13/A.md` |
| tools | T013 | T13: evidence `task-13/F.md` |
| tools | T014 | T13: evidence `task-13/F.md` |
| tools | T015 | T13: evidence `task-13/F.md` |
| tools | T016 | T13: evidence `task-13/F.md` |
| tools | T017 | T8: evidence `task-8/H.md`; T9: evidence `task-9/A.md` |
| tools | T018 | T8: evidence `task-8/H.md`; T9: evidence `task-9/A.md` |
| tools | T019 | T8: evidence `task-8/H.md`; T9: evidence `task-9/A.md` |
| tools | T020 | T12: evidence `task-12/H.md` |
| tools | T021 | T12: evidence `task-12/H.md` |
| tools | T022 | T12: evidence `task-12/H.md` |
| tools | T023 | T12: evidence `task-12/H.md` |
| tools | T033 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T034 | T14: evidence `task-14/H.md`; T15: evidence `task-15/H.md` |
| tools | T035 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T036 | T14: evidence `task-14/H.md`; T15: evidence `task-15/H.md` |
| tools | T037 | T14: evidence `task-14/F.md`; T15: evidence `task-15/H.md` |
| tools | T038 | T14: evidence `task-14/F.md`; T15: evidence `task-15/H.md` |
| tools | T039 | T14: evidence `task-14/F.md`; T15: evidence `task-15/H.md` |
| tools | T040 | T14: evidence `task-14/A.md`; T15: evidence `task-15/H.md` |
| tools | T041 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T042 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T043 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T044 | T14: evidence `task-14/A.md`; T15: evidence `task-15/A.md` |
| tools | T045 | T16: evidence `task-16/H.md` |
| tools | T046 | T16: evidence `task-16/A.md` |
| tools | T047 | T16: evidence `task-16/A.md` |
| tools | T048 | T16: evidence `task-16/F.md` |
| tools | T049 | T16: evidence `task-16/H.md` |
| tools | T050 | T16: evidence `task-16/A.md` |
| tools | T051 | T16: evidence `task-16/A.md` |
| tools | T052 | T16: evidence `task-16/A.md` |
| tools | T053 | T16: evidence `task-16/A.md` |
| tools | T054 | T16: evidence `task-16/A.md` |
| tools | T055 | T16: evidence `task-16/A.md` |
| tools | T056 | T16: evidence `task-16/A.md` |
| tools | T057 | T16: evidence `task-16/A.md` |
| tools | T058 | T16: evidence `task-16/A.md` |
| tools | T059 | T16: evidence `task-16/A.md` |
| tools | T060 | T16: evidence `task-16/A.md` |
| tools | T061 | T16: evidence `task-16/A.md` |
| tools | T068 | T11: evidence `task-11/A.md` |
| tools | T069 | T11: evidence `task-11/A.md` |
| tools | T070 | T11: evidence `task-11/A.md` |
| tools | T071 | T11: evidence `task-11/H.md` |
| tools | T072 | T16: evidence `task-16/H.md` |
| tools | T073 | T16: evidence `task-16/H.md` |
| tools | T076 | T8: evidence `task-8/H.md` |
| tools | T077 | T8: evidence `task-8/F.md` |
| tools | T079 | T1: evidence `task-1/F.md`; T9: evidence `task-9/A.md` |
| tools | T080 | T8: evidence `task-8/A.md` |
| tools | T081 | T8: evidence `task-8/H.md`; T9: evidence `task-9/A.md` |
| tools | T082 | T8: evidence `task-8/A.md`; T9: evidence `task-9/A.md` |
| tools | T083 | T8: evidence `task-8/A.md`; T9: evidence `task-9/A.md` |
| tools | T087 | T1: evidence `task-1/A.md`; T2: evidence `task-2/A.md` |
| tools | T088 | T11: evidence `task-11/A.md` |
| tools | T093 | T1: evidence `task-1/H.md`; T3: evidence `task-3/attempt-2/H.md` (part deferred) |
| tools | T096 | T1: evidence `task-1/e2/A.md` |
| skills | S22 | T5: evidence `task-5/attempt-2/F.md`; T19: evidence `task-19/attempt-2/F2.md` |
