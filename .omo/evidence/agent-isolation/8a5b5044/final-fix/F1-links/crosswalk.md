# F1-links: crosswalk rows linked to evidence (final fix, work 8a5b5044)

Source: `.omo/drafts/agent-isolation-review-20261114/plan-crosswalk.md` and `qa-index.json`. Generator: `final-fix/F1-links/crosswalk_gen.py` (todo 30's generator with the `#anchor` fix). Method:

    F1-links crosswalk (final fix of work 8a5b5044; copy of todo 30's .t30-root/crosswalk_gen.py with the #anchor fix): joins plan-crosswalk.md rows to qa-index.json entries and task evidence; writes crosswalk.json/md.
    
    Per (row, assigned task), todo 30 included:
      evidence  - a qa-index entry for the row (id, or its named scenario) whose status is not negative and whose evidence file exists
      negative  - only qa-index entries whose status says the task does not cover the row (status text kept as the gap reason)
      mention   - no qa-index entry; the row id or its named scenario appears in that task's evidence folder (unverified link)
      none      - nothing names the row
      no need   - (F1-r2, R2-N1) only qa-index entries whose status says the skill's derived requirement names no tool of the task
    A qa-index entry marked `superseded` (F2-B1: it ran the deleted adapter suite) is not evidence by its own record: its link names the
    superseding production-path record (`supersededBy` evidence) and is shown as such (F1-r2, R2-N2).
    Todo 30 links only through task-30/crosswalk-t30.json: `evidence` when the named file exists and contains the proof text, else `none`
    (its own crosswalk.md names every row, so a text mention never counts for todo 30).
    A row is covered only when every assigned task is `evidence` or `no need`; every other row goes to the gap table.

Attempt 3: todo 30 is included like any other task (attempt 2 skipped it, so its 6 rows were mapped to nothing; verifier W1). Its rows are mapped in `task-30/crosswalk-t30.json`, each to the record that proves todo 30's part.

Attempt 1 counted any qa-index entry as a link whatever its status, and counted a plain tool or skill name anywhere in a task folder as a text link. Both over-counted (verifier V2: T024-T029 and T084-T086 linked to todo 4 through entries that say "not covered by todo 4"). This version counts only the evidence state above; a mention is reported, never counted as covered.

## Totals computed from the data

- Audit rows 136 + added rows 12 = 148.
- Tool rows 96: declared (T001-T093) 93, original 83 kinds (`원래83` = YES) 83, new in 5.1.79 3 (T094, T095, T096).
- Skills 31.
- Evidence read from other lanes' branches (--also-ref none): 0 files (none); these links hold only once those branches are integrated.

| Section | Rows | Covered | Partial | Not covered | Links via a superseding record | Links with no derived need |
| --- | --- | --- | --- | --- | --- | --- |
| audit | 136 | 135 | 0 | 1 | 30 | 0 |
| added | 12 | 10 | 2 | 0 | 0 | 0 |
| tools | 96 | 86 | 9 | 1 | 61 | 0 |
| skills | 31 | 20 | 11 | 0 | 0 | 10 |

## Todo 30's own rows

| Row | Todo 30 state | Evidence | Todo 30's part | Row verdict |
| --- | --- | --- | --- | --- |
| roles-runtime:RR-09 | evidence | `task-30/H.md` | on the rev-11 deploy engine and the real API: saved SHA (with defaults), SHA recorded at open, engine-applied SHA and persisted grants stay distinct after a save with the session open; the reopen applies the saved SHA (chain step 7). The pending model display is todo 25's part. | covered |
| roles-runtime:RR-15 | evidence | `task-30/H.md` | the execution engine is pinned: deploy manifest revision 11 with recomputed hashes and the compat.json capabilities the probe requires. Requester UI reconnect and redelivery after ownership recovery are todos 2 and 6. | covered |
| runtime-browser:B07 | evidence | `task-30/A.md` | the engine's native browser/desktop tools (computer, omo_browser_bridge, omo_desktop_toolkit) are never grantable to a registered agent (no card, no engine policy entry); main/work keep their native tools. The agent's narrow zgw_aside is todo 20's part; browser data isolation is not claimed. | covered |
| collaboration:G20 | evidence | `task-30/F.md` | a continuation under a changed definition is refused (version_conflict) on the final product bytes with the rev-11 engine: gate 8 passes of the two real-engine Q-13 tests. Immutable model/skill/body provenance is outside the row's claim. | covered |
| operator-contracts:H-R03 | evidence | `task-30/H.md` | a save alone does not mark the open session current: /runtime keeps the started SHA and the agent shows stale until the reopen applies the saved SHA (chain step 7). | covered |
| operator-contracts:H-R08 | evidence | `task-30/F.md` | an engine without the required capability is refused by the install probe (rev 10: engine_capability_missing; rev 11: SMOKE_OK). Pending-question refusal at update time is todo 6's part. | covered |

## Gap table (every row that is not covered by evidence from all its assigned tasks)

| Section | Row | Verdict | Per assigned task |
| --- | --- | --- | --- |
| audit | collaboration:G19 | not covered | T22: NOT COVERED (not covered: the source_copy-to-knowledge entry has no production caller (scoped half linked)); T23: NOT COVERED (not covered: the source_copy-to-knowledge entry has no production caller (scoped half linked)); T29: NOT COVERED (not covered: the docs describe a Collaboration copy that no product path creates) |
| added | P09 | partial | T7: NOT COVERED (not covered: a native bash call does not reach the restricted executor in a codemode session (nothing runs)); T9: evidence `task-9/H.md` |
| added | X01 | partial | T1: evidence `task-1/H.md#L27`; T5: evidence `task-5/attempt-2/A.md`; T8: NOT COVERED (not covered: no x_search-specific run; x_search cannot be registered in the agent-tool harness) |
| tools | T024 lsp_diagnostics | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T025 lsp_goto_definition | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T026 lsp_find_references | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T027 lsp_symbols | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T028 lsp_prepare_rename | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T029 lsp_rename | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T066 schedule_wakeup | not covered | T17: NOT COVERED (not covered: the loop's wake is not admitted against the agent's current grant or the Hub's bind (reproduced, final-fix/F1-r2/README.md); registration, grant, c) |
| tools | T084 mcp__ast_grep_scan | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T085 mcp__ast_grep_search | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| tools | T086 mcp__ast_grep_rewrite | partial | T4: NOT COVERED (not covered by todo 4: still on the native canonical policy only; per-file descriptor identity left to todo 10 (risk)); T10: evidence `task-10/attempt-2/H.md` |
| skills | S01 ulw-research | partial | T5: evidence `task-5/attempt-2/F.md`; T8: NOT COVERED (not covered: webfetch needs a real network origin (unmet need, owner todo 8)); T12: evidence `final-fix/F1-B1/README.md#per-skill-result`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S02 ast-grep | partial | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T10: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S03 frontend | partial | T4: no derived need; T12: NOT COVERED (not covered: generate_image needs an image provider (unmet need, owner todos 9 and 12, P08)); T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S05 init-deep | partial | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T5: evidence `task-5/attempt-2/F.md`; T14: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S11 ultimate-browsing | partial | T8: NOT COVERED (not covered: web_search_exa is not grantable (unmet need, owner todo 8)); T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S24 onboarding | partial | T5: evidence `task-5/attempt-2/F.md`; T11: no record; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S27 x-search | partial | T1: no record; T5: evidence `task-5/attempt-2/F.md`; T8: no record |
| skills | S28 gpt-image-gen | partial | T9: evidence `task-9/H.md`; T12: NOT COVERED (not covered: generate_image needs an image provider (unmet need, owner todos 9 and 12, P08)); T19: evidence `task-19/attempt-2/F2.md` |
| skills | S29 bun-1-4 | partial | T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T12: no derived need; T15: evidence `task-15/A.md`; T19: mentioned only `task-19/verify-attempt-2/out/f2-compare.json` (unverified) |
| skills | S30 computer-use | partial | T19: evidence `task-19/attempt-2/F2.md`; T20: NOT COVERED (not covered: computer is an unmet need (catalog: not grantable (availability registered, adapter browser_target); owner todo 26 (bug 549, operator decision D))) |
| skills | S31 memory-discipline | partial | T5: evidence `task-5/attempt-2/F.md`; T11: no record; T19: evidence `task-19/attempt-3/QA-S.md` |

## Covered rows

| Section | Row | Evidence |
| --- | --- | --- |
| audit | roles-runtime:RR-01 | T3: evidence `task-3/attempt-2/A.md#new-durable-session` |
| audit | roles-runtime:RR-02 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T18: evidence `final-fix/F1-links/rows.md#rr-02-t18` |
| audit | roles-runtime:RR-03 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T25: evidence `task-25/H.md#L30` |
| audit | roles-runtime:RR-04 | T2: evidence `task-2/A.md`; T5: evidence `task-5/attempt-2/A.md`; T11: evidence `task-11/H.md` |
| audit | roles-runtime:RR-05 | T22: evidence `final-fix/F1-links/rows.md#rr-05-t22`; T23: evidence `final-fix/F1-links/rows.md#rr-05-t23` |
| audit | roles-runtime:RR-06 | T2: evidence `task-2/A.md`; T3: evidence `task-3/attempt-2/A.md#bridge` (part deferred) |
| audit | roles-runtime:RR-07 | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: evidence `task-18/H.md#L21` |
| audit | roles-runtime:RR-08 | T2: evidence `task-2/A.md`; T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T18: evidence `task-18/H.md#L20` |
| audit | roles-runtime:RR-09 | T25: evidence `task-25/H.md#L27`; T30: evidence `task-30/H.md` (its part only) |
| audit | roles-runtime:RR-10 | T18: evidence `task-18/H.md#L19` |
| audit | roles-runtime:RR-11 | T17: evidence `task-17/H.md`; T18: evidence `task-18/H.md#L21` |
| audit | roles-runtime:RR-12 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| audit | roles-runtime:RR-13 | T2: evidence `task-2/A.md`; T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | roles-runtime:RR-14 | T3: evidence `task-3/attempt-2/A.md` |
| audit | roles-runtime:RR-15 | T2: evidence `task-2/H.md`; T6: evidence `task-6/H.md`; T30: evidence `task-30/H.md` (its part only) |
| audit | tools-permissions:B-A01 | T4: evidence `task-4/A.md`; T10: evidence `task-10/attempt-2/A.md` |
| audit | tools-permissions:B-A02 | T7: evidence `task-7/H.md` |
| audit | tools-permissions:B-A03 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-A04 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| audit | tools-permissions:B-A05 | T12: evidence `task-12/H.md` |
| audit | tools-permissions:B-A06 | T12: evidence `task-12/A.md` |
| audit | tools-permissions:B-A07 | T20: evidence `task-20/H.md` |
| audit | tools-permissions:B-A08 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| audit | tools-permissions:B-A09 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-A10 | T17: evidence `task-17/A.md` |
| audit | tools-permissions:B-A11 | T11: evidence `task-11/H.md` |
| audit | tools-permissions:B-A12 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-A13 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/H.md#tool-rows` (part deferred) |
| audit | tools-permissions:B-A14 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T2: evidence `task-2/A.md` |
| audit | tools-permissions:B-A15 | T11: evidence `task-11/A.md` |
| audit | tools-permissions:B-A16 | T21: evidence `task-21/F.md#L5` |
| audit | tools-permissions:B-A17 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-A18 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-A19 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| audit | tools-permissions:B-A20 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T7: evidence `task-7/H.md`; T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | tools-permissions:B-F01 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T25: evidence `task-25/H.md#L28` |
| audit | tools-permissions:B-F02 | T2: evidence `task-2/H.md`; T3: evidence `task-3/attempt-2/H.md` |
| audit | tools-permissions:B-F03 | T3: evidence `task-3/attempt-2/A.md#same-call-other-args` |
| audit | tools-permissions:B-F04 | T2: evidence `task-2/H.md`; T25: evidence `task-25/H.md#L25` |
| audit | tools-permissions:B-F05 | T3: evidence `task-3/attempt-2/A.md#deny-cancel` (part deferred); T23: evidence `final-fix/F1-links/rows.md#b-f05-t23` |
| audit | tools-permissions:B-F06 | T2: evidence `task-2/F.md`; T18: evidence `task-18/H.md#L19`; T21: evidence `task-21/F.md#L39` |
| audit | tools-permissions:B-F07 | T3: evidence `task-3/attempt-2/F.md` |
| audit | tools-permissions:B-F08 | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: evidence `task-18/F.md` |
| audit | tools-permissions:B-F09 | T23: evidence `final-fix/F1-links/rows.md#b-f09-t23` |
| audit | tools-permissions:B-F10 | T2: evidence `task-2/F.md`; T25: evidence `task-25/H.md#L29`; T29: evidence `final-fix/F1-links/rows.md#b-f10-t29` |
| audit | tools-permissions:B-F11 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | skills-engine:C01 | T5: evidence `task-5/attempt-2/H.md`; T19: evidence `task-19/A.md` |
| audit | skills-engine:C02 | T5: evidence `task-5/attempt-2/A.md` |
| audit | skills-engine:C03 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | skills-engine:C04 | T5: evidence `task-5/attempt-2/H.md`; T25: evidence `task-25/H.md#L27` |
| audit | skills-engine:C05 | T19: evidence `task-19/H.md` |
| audit | skills-engine:C06 | T7: evidence `task-7/A.md`; T19: evidence `task-19/F.md` |
| audit | skills-engine:C07 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md`; T19: evidence `task-19/attempt-2/F1.md` |
| audit | skills-engine:C08 | T5: evidence `task-5/attempt-2/A.md`; T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T19: evidence `task-19/attempt-2/F4.md` |
| audit | skills-engine:F01 | T17: evidence `task-17/H.md#L16` |
| audit | skills-engine:F02 | T17: evidence `task-17/H.md#L16` |
| audit | skills-engine:F03 | T17: evidence `task-17/H.md#L16`; T18: evidence `final-fix/F1-links/rows.md#f03-t18` |
| audit | skills-engine:F04 | T17: evidence `task-17/H.md#L17` |
| audit | skills-engine:F05 | T17: evidence `task-17/F.md` |
| audit | skills-engine:F06 | T2: evidence `task-2/A.md`; T7: evidence `task-7/H.md`; T17: evidence `final-fix/F1-links/rows.md#f06-t17` |
| audit | files-data:D01 | T4: evidence `task-4/H.md` |
| audit | files-data:D02 | T4: evidence `task-4/F.md` |
| audit | files-data:D03 | T4: evidence `task-4/F.md`; T11: evidence `task-11/H.md` |
| audit | files-data:D04 | T4: evidence `task-4/A.md`; T11: evidence `task-11/F.md` |
| audit | files-data:D05 | T4: evidence `task-4/A.md`; T24: evidence `task-24/H.md#L1` |
| audit | files-data:D06 | T4: evidence `task-4/F.md` |
| audit | files-data:D07 | T4: evidence `task-4/H.md`; T25: evidence `task-25/H.md#L30` |
| audit | files-data:D08 | T4: evidence `task-4/attempt-2/H.md` |
| audit | files-data:D09 | T4: evidence `task-4/attempt-2/F.md` |
| audit | files-data:D10 | T19: evidence `task-19/attempt-3/F6.md`; T22: evidence `task-22/A.md#L15`; T23: evidence `final-fix/F1-links/rows.md#d10-t23` |
| audit | files-data:D11 | T22: evidence `final-fix/F1-links/rows.md#d11-t22` |
| audit | files-data:D12 | T21: evidence `task-21/F.md#L37`; T22: evidence `final-fix/F1-links/rows.md#d12-t22` |
| audit | files-data:D13 | T22: evidence `final-fix/F1-links/rows.md#d13-t22`; T23: evidence `final-fix/F1-links/rows.md#d13-t23` |
| audit | files-data:D14 | T23: evidence `final-fix/F1-links/rows.md#d14-t23` |
| audit | files-data:D15 | T21: evidence `task-21/A.md#L14` |
| audit | files-data:D16 | T21: evidence `task-21/A.md#L14` |
| audit | files-data:D17 | T21: evidence `task-21/A.md#L14` |
| audit | files-data:D18 | T21: evidence `task-21/F.md#L5` |
| audit | files-data:D19 | T7: evidence `task-7/F.md`; T10: evidence `task-10/attempt-2/A.md`; T11: evidence `task-11/F.md`; T12: evidence `task-12/F.md` |
| audit | files-data:D20 | T5: evidence `task-5/attempt-2/A.md`; T11: evidence `task-11/H.md`; T19: evidence `task-19/A.md` |
| audit | files-data:D21 | T24: evidence `task-24/H.md#L1` |
| audit | runtime-browser:E01 | T2: evidence `task-2/A.md`; T7: evidence `task-7/H.md` |
| audit | runtime-browser:E02 | T2: evidence `task-2/attempt-2/H.md`; T6: evidence `task-6/A.md`; T7: evidence `task-7/A.md` |
| audit | runtime-browser:E03 | T7: evidence `task-7/H.md` |
| audit | runtime-browser:E04 | T7: evidence `task-7/A.md` |
| audit | runtime-browser:E05 | T7: evidence `task-7/A.md` |
| audit | runtime-browser:E06 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | runtime-browser:E07 | T7: evidence `task-7/F.md`; T18: evidence `final-fix/F1-links/rows.md#e07-t18` |
| audit | runtime-browser:E08 | T7: evidence `task-7/H.md`; T11: evidence `task-11/H.md`; T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | runtime-browser:E09 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | runtime-browser:E10 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | runtime-browser:E11 | T3: evidence `task-3/attempt-2/F.md` (part deferred); T18: evidence `task-18/H.md#L19` |
| audit | runtime-browser:E12 | T2: evidence `task-2/A.md`; T6: evidence `task-6/F.md`; T14: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| audit | runtime-browser:B01 | T20: evidence `task-20/H.md` |
| audit | runtime-browser:B02 | T20: evidence `task-20/A.md` |
| audit | runtime-browser:B03 | T20: evidence `task-20/verify-attempt-3/task-20-manual-qa.md` |
| audit | runtime-browser:B04 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T20: evidence `task-20/verify-attempt-3/task-20-manual-qa.md` |
| audit | runtime-browser:B05 | T20: evidence `task-20/verify-attempt-3/task-20-manual-qa.md` |
| audit | runtime-browser:B06 | T18: evidence `task-18/A.md`; T20: evidence `task-20/F.md` |
| audit | runtime-browser:B07 | T20: evidence `task-20/verify-attempt-1/task-20-manual-qa.md#L75`; T30: evidence `task-30/A.md` (its part only) |
| audit | collaboration:G01 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T25: evidence `task-25/H.md#L30` |
| audit | collaboration:G02 | T22: evidence `final-fix/F1-links/rows.md#g02-t22`; T23: evidence `final-fix/F1-links/rows.md#g02-t23` |
| audit | collaboration:G03 | T22: evidence `final-fix/F1-links/rows.md#g03-t22`; T23: evidence `final-fix/F1-links/rows.md#g03-t23` |
| audit | collaboration:G04 | T2: evidence `task-2/A.md`; T22: evidence `final-fix/F1-links/rows.md#g04-t22` |
| audit | collaboration:G05 | T3: evidence `task-3/attempt-2/F.md#g05` (part deferred); T23: evidence `task-23/F.md` |
| audit | collaboration:G06 | T3: evidence `task-3/attempt-2/A.md#g06` (part deferred); T23: evidence `task-23/fail-first.md#L7` |
| audit | collaboration:G07 | T3: evidence `task-3/attempt-2/H.md#g07`; T23: evidence `final-fix/F1-links/rows.md#g07-t23` |
| audit | collaboration:G08 | T5: evidence `task-5/attempt-2/A.md`; T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T23: evidence `final-fix/F1-links/rows.md#g08-t23` |
| audit | collaboration:G09 | T22: evidence `final-fix/F1-links/rows.md#g09-t22` |
| audit | collaboration:G10 | T22: evidence `task-22/F.md` |
| audit | collaboration:G11 | T19: evidence `task-19/attempt-3/F6.md`; T22: evidence `final-fix/F1-links/rows.md#g11-t22`; T23: evidence `final-fix/F1-links/rows.md#g11-t23` |
| audit | collaboration:G12 | T21: evidence `task-21/A.md#L14`; T23: evidence `final-fix/F1-links/rows.md#g12-t23` |
| audit | collaboration:G13 | T3: evidence `task-3/attempt-2/F.md#g13` (part deferred); T23: evidence `final-fix/F1-links/rows.md#g13-t23` |
| audit | collaboration:G14 | T23: evidence `final-fix/F1-links/rows.md#g14-t23` |
| audit | collaboration:G15 | T18: evidence `task-18/H.md#L19`; T23: evidence `final-fix/F1-links/rows.md#g15-t23` |
| audit | collaboration:G16 | T4: evidence `task-4/H.md`; T23: evidence `final-fix/F1-links/rows.md#g16-t23` |
| audit | collaboration:G17 | T27: evidence `task-27/F.md` |
| audit | collaboration:G18 | T24: evidence `task-24/H.md#L1` |
| audit | collaboration:G20 | T5: evidence `task-5/attempt-2/H.md`; T25: evidence `task-25/H.md#L27`; T30: evidence `task-30/F.md` (its part only) |
| audit | collaboration:G21 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| audit | operator-contracts:H-G01 | T25: evidence `task-25/H.md`; T26: evidence `task-26/H.md#L37` |
| audit | operator-contracts:H-G02 | T5: evidence `task-5/attempt-2/H.md`; T25: evidence `task-25/H.md#L27`; T26: evidence `task-26/H.md#L38` |
| audit | operator-contracts:H-G03 | T26: evidence `task-26/H.md#L39`; T29: evidence `task-29/verify-attempt-2/task-29-manual-qa.md` |
| audit | operator-contracts:H-G04 | T2: evidence `task-2/F.md`; T25: evidence `task-25/H.md#L26`; T26: evidence `task-26/H.md#L40` |
| audit | operator-contracts:H-G05 | T26: evidence `task-26/H.md#L41` |
| audit | operator-contracts:H-G06 | T26: evidence `task-26/H.md#L42` |
| audit | operator-contracts:H-G07 | T29: evidence `task-29/F.md` |
| audit | operator-contracts:H-R01 | T4: evidence `task-4/H.md`; T25: evidence `task-25/H.md#L30` |
| audit | operator-contracts:H-R02 | T3: evidence `task-3/attempt-2/A.md#deny-cancel` (part deferred); T25: evidence `task-25/H.md#L30` |
| audit | operator-contracts:H-R03 | T25: evidence `task-25/H.md#L27`; T30: evidence `task-30/H.md` (its part only) |
| audit | operator-contracts:H-R04 | T3: evidence `task-3/attempt-2/A.md#deny-cancel` (part deferred); T26: evidence `task-26/H.md#L43` |
| audit | operator-contracts:H-R05 | T2: evidence `task-2/F.md`; T25: evidence `task-25/H.md#L29`; T26: evidence `task-26/H.md#L44` |
| audit | operator-contracts:H-R06 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T4: evidence `task-4/H.md`; T25: evidence `task-25/H.md#L30` |
| audit | operator-contracts:H-R07 | T5: evidence `task-5/attempt-2/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| audit | operator-contracts:H-R08 | T6: evidence `task-6/F.md`; T30: evidence `task-30/F.md` (its part only) |
| added | P01 | T9: evidence `task-9/H.md` |
| added | P02 | T9: evidence `task-9/H.md` |
| added | P03 | T9: evidence `task-9/H.md` |
| added | P04 | T9: evidence `task-9/H.md` |
| added | P05 | T9: evidence `task-9/A.md` |
| added | P06 | T9: evidence `task-9/H.md` |
| added | P07 | T9: evidence `task-9/F.md` |
| added | P08 | T9: evidence `task-9/H.md`; T12: evidence `final-fix/F1-links/rows.md#p08-t12` |
| added | P10 | T1: evidence `task-1/H.md#L27`; T8: evidence `final-fix/F1-links/rows.md#p10-t8`; T9: evidence `task-9/A.md` |
| added | H-P01 | T28: evidence `task-28/verify-attempt-2/manual-qa.md` |
| tools | T001 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T002 | T4: evidence `task-4/attempt-2/F.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T003 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T004 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T005 | T4: evidence `task-4/attempt-2/A.md`; T10: evidence `task-10/attempt-2/H.md` |
| tools | T006 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T007 | T4: evidence `task-4/H.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T008 | T4: evidence `task-4/A.md`; T10: evidence `task-10/attempt-2/callpath.md` |
| tools | T009 | T7: evidence `task-7/H.md`; T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T010 | T7: evidence `task-7/F.md`; T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T011 | T7: evidence `task-7/H.md`; T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T012 | T7: evidence `task-7/H.md`; T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T013 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T014 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T015 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T016 | T13: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T017 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T018 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T019 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T020 | T12: evidence `task-12/H.md` |
| tools | T021 | T12: evidence `task-12/H.md` |
| tools | T022 | T12: evidence `task-12/H.md` |
| tools | T023 | T12: evidence `task-12/H.md` |
| tools | T030 | T20: evidence `task-20/verify-attempt-1/task-20-manual-qa.md#L75` |
| tools | T031 | T20: evidence `task-20/verify-attempt-1/task-20-manual-qa.md#L75` |
| tools | T032 | T20: evidence `task-20/verify-attempt-1/task-20-manual-qa.md#L75` |
| tools | T033 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T034 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T035 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T036 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T037 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T038 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T039 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T040 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/H.md` |
| tools | T041 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T042 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T043 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T044 | T14: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T15: evidence `task-15/A.md` |
| tools | T045 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T046 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T047 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T048 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T049 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T050 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T051 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T052 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T053 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T054 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T055 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T056 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T057 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T058 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T059 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T060 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T061 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T062 | T17: evidence `task-17/H.md#L16` |
| tools | T063 | T17: evidence `task-17/H.md#L16` |
| tools | T064 | T17: evidence `task-17/H.md#L16` |
| tools | T065 | T17: evidence `task-17/H.md#L16` |
| tools | T067 | T17: evidence `task-17/H.md#L16` |
| tools | T068 | T11: evidence `task-11/A.md` |
| tools | T069 | T11: evidence `task-11/A.md` |
| tools | T070 | T11: evidence `task-11/A.md` |
| tools | T071 | T11: evidence `task-11/H.md` |
| tools | T072 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T073 | T16: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T074 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/H.md#tool-rows` (part deferred) |
| tools | T075 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/H.md#tool-rows` (part deferred) |
| tools | T076 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T077 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T078 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/H.md#tool-rows` (part deferred) |
| tools | T079 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T080 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| tools | T081 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T082 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T083 | T8: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T9: evidence `task-9/A.md` |
| tools | T087 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T2: evidence `task-2/A.md` |
| tools | T088 | T11: evidence `task-11/A.md` |
| tools | T089 | T21: evidence `task-21/A.md#L7` |
| tools | T090 | T20: evidence `task-20/H.md#L14` |
| tools | T091 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/A.md#bridge` (part deferred) |
| tools | T092 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/A.md#bridge` |
| tools | T093 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T3: evidence `task-3/attempt-2/H.md` (part deferred) |
| tools | T094 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T16: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T26: evidence `task-26/A.md#L16`; T29: evidence `task-29/H.md#L16` |
| tools | T095 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T16: superseded record, production-path evidence `final-fix/F2-B1/README.md`; T26: evidence `task-26/A.md#L16`; T29: evidence `task-29/H.md#L16` |
| tools | T096 | T1: superseded record, production-path evidence `final-fix/F2-B1/README.md` |
| skills | S04 | T5: evidence `task-5/attempt-2/F.md`; T15: evidence `task-15/A.md`; T17: no derived need; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S06 | T5: evidence `task-5/attempt-2/F.md`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S07 | T11: no derived need; T16: no derived need; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S08 | T5: evidence `task-5/attempt-2/F.md`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T15: evidence `task-15/A.md`; T17: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S09 | T5: evidence `task-5/attempt-2/F.md`; T13: no derived need; T17: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S10 | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T13: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S12 | T12: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S13 | T7: no derived need; T12: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S14 | T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S15 | T12: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S16 | T4: no derived need; T7: no derived need; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S17 | T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T10: no derived need; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S18 | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T10: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S19 | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T10: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S20 | T5: evidence `task-5/attempt-2/F.md`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S21 | T5: evidence `task-5/attempt-2/F.md`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T15: evidence `task-15/A.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S22 | T5: evidence `task-5/attempt-2/F.md`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S23 | T5: evidence `task-5/attempt-2/F.md`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
| skills | S25 | T5: evidence `task-5/attempt-2/F.md`; T14: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md`; T20: evidence `final-fix/F1-B1/README.md#per-skill-result` |
| skills | S26 | T4: evidence `final-fix/F1-B1/README.md#per-skill-result`; T7: evidence `final-fix/F1-B1/README.md#per-skill-result`; T10: evidence `final-fix/F1-B1/README.md#per-skill-result`; T19: evidence `task-19/attempt-2/F2.md` |
