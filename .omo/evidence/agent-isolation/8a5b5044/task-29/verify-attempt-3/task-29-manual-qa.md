# manualQa: task-29 verify attempt 3

Tree: worktree agent-isolation-8a5b5044-w5-t29 at HEAD 1d5eadac with 13 uncommitted files; the sha256 values match attempt-3/doneclaim.json. Runs used a git clone of that tree under ~/Developer/zigmini-gateway-wt/t29-verify3-root (removed at the end).

## surfaceEvidence

| scenario | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S0 bytes | done claim and snapshot | file bytes | python sha256 of the 13 doneclaim paths; snapshot files vs fail-first/bytes/sha256.json vs attempt-2/doneclaim.json | PASS (13/13; snapshot = attempt 2, tool-permissions.ts snapshot = HEAD) | A1 |
| S1 N1 restored case | N1, T29 F1 (operator-contracts:H-G03) | test source | `git diff HEAD -- test/unit/agent-tool-web.test.ts`; awk extract of the T26 H case from HEAD and final, `cmp` | PASS (byte-identical, no hunk in the case; 0 attempt-2 expects lost) | A2 |
| S2 M-A | N1 | DOM render via product `renderToolPermissions` (unit harness) | perl edit of web/app.js:7172 guard to `if (true)`, `bun test ./test/unit/agent-tool-web.test.ts`, restore and hash | PASS (63/1; only T26 H fails at :801 `.pe-empty` toBeNull) | A3 |
| S3 M-B | N1 | same | perl edit of web/app.js:7235 guard to `if (true)`, same test, restore and hash | PASS (63/1; only T29 F1 fails at :814 `.pe-tool-reallow` toBeNull) | A3 |
| S4 control | N1 | same | unchanged final, same test | PASS (64/0; both cases pass) | A3, A4 |
| S5 N2 | N2 | source diff | `diff` of attempt-2 snapshot vs final for web/app.js and src/agent/tool-permissions.ts; grep of the comment text in test/ host/ scripts/ src/ web/; access_state writers | PASS (2 comment lines, 0 code lines, no references; "only way" matches the code) | A5 |
| S6 bug 554 cause | bug 554 | code and mutation anchor resolution | sed of src/hub.ts:705-707, guards :294-295, mutation spec :14-19; `git diff d7b96066~1 d7b96066 -- src/hub.ts`; `bun probe-f3.ts <clone>` | PASS (15 entries, 1 MISSING hook-not-registered; cause proven) | A6, A7, A15 |
| S7 bug 554 number | bug 554 | git refs and worktrees | `git fetch origin`; `git grep -E` over 744 unique ref objects of patch notes/CHANGELOG/open-issues; grep in 40 worktrees; positive controls | PASS (0 hits; max heading on any ref 521) | A8 |
| S8 confirmations | F1-F6, merges, 30 claims, compat notes, EN/KO | docs and code | confirmations script (anchors, copies, counts); `git merge-tree --write-tree` | PASS (0 MISS; merges equal) | A9, A10 |
| S9 links, diagrams, privacy | QA-T29-H/A | docs via product `parseDiagram` | `bun docs.ts <clone>` over the 445 added lines | PASS (36 links, 0 bad; 6/6 EN and 6/6 KO diagrams; 0 dashes or private values) | A11 |
| S10 Android | no Android change | file bytes | `git diff --stat HEAD -- android`; sha256 ScreensStrings.kt vs attempt-1 doneclaim | PASS (one file, hash equal to attempt 1, 0 untracked) | A12 |
| S11 gates | gates | CLI | heavy-slot `test`: `bun run typecheck`; `bun test` 19 doc, i18n and agent web unit files | PASS (tsc 0; 480/0) | A4, A13 |
| S12 scan | QA-T29-A | CLI | `GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <clone> --scope tracked` (index = HEAD + `git add -A`, which covers the changed files and all non-ignored task-29 evidence including verify-attempt-3) | see A14 | A14 |
| S13 browser real surface | F1 rendering | web (Aside) | not rerun: the attempt-3 runtime delta is one comment line in web/app.js; the attempt-2 verifier's 20/20 run covered functionally identical bytes | not_applicable (comment-only runtime delta; DOM behavior covered by S2-S4) | A5 |

## adversarialCases

| scenario | criterion | adversarial class | expected behavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | N1 | weakened test (assertion holds trivially) | the empty-list blocked render must catch an inbox hint while blocked | PASS (M-A killed by the restored case only) | A3 |
| X2 | N1 | relocated assertion lost or diluted | every attempt-2 expect still present; the new case kills the reallow regression | PASS (0 lost; M-B killed by T29 F1 only) | A2, A3 |
| X3 | N2 | "comment" edit hides a code change | 0 code bytes changed; line counts equal | PASS | A5 |
| X4 | N2 | comment claims something the code contradicts | the claim that the owner add is the only re-open path holds for every access_state writer | PASS (651 branch is unreachable while blocked; info V3-2) | A5 |
| X5 | bug 554 | cause marked confirmed without proof | the anchor resolution fails exactly on hook-not-registered, and the commit shows the line change | PASS | A6, A7 |
| X6 | bug 554 | number collision after fetch | 554 unused on every ref and in every other worktree | PASS | A8 |
| X7 | F1 | stale inbox way back in another copy | no revoke-all recovery text offers the inbox | PASS | A9 |
| X8 | mutation rule 44 | new case without a randomized sentinel | at least 20% of new cases watched by a fresh-seed spec | FAIL, non-blocking (V3-1: 1 new case, no spec region over web/app.js; deterministic M-B only; follow-up for todo 30) | A3, A16 |
| X9 | privacy | home path, user name or secrets in tracked output | scan total 0; added lines clean | PASS (S9; S12 see A14) | A11, A14 |
| X10 | Android | a hidden Android byte change | none beyond attempt 1 | PASS | A12 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | text | byte checks | verify-attempt-3/notes.md section 0 |
| A2 | text | test diff, T26 H identity, expect sets | verify-attempt-3/n1-test-diff.txt |
| A3 | log | hand mutants M-A and M-B plus control | verify-attempt-3/mutants.txt |
| A4 | log | full control run | verify-attempt-3/control-full.log (gitignored) |
| A5 | text | N2 diff, references, access_state writers | verify-attempt-3/n2-comments.txt |
| A6 | text | bug 554 entry and cited code | verify-attempt-3/bug554.txt |
| A7 | text | anchor lookup rerun | verify-attempt-3/f3-anchors.txt |
| A8 | text | number search | verify-attempt-3/numbers.txt |
| A9 | text | attempt-1 and attempt-2 confirmations | verify-attempt-3/confirmations.txt |
| A10 | text | merge trees | verify-attempt-3/merges.txt |
| A11 | text | links, diagrams, privacy | verify-attempt-3/docs-checks.txt |
| A12 | text | Android bytes | verify-attempt-3/android.txt |
| A13 | text | tsc and units summary with hashes | verify-attempt-3/gates.txt, verify-attempt-3/units-full.log (gitignored) |
| A14 | text | security scan | verify-attempt-3/scan.txt |
| A15 | text | probe scripts | verify-attempt-3/probes/ |
| A16 | text | executor's own note on the mutation rule | attempt-3/F.md |
| A17 | text | heavy measurements | verify-attempt-3/measure.txt |
