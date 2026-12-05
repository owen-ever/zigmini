# task-29 manual QA matrix (verify attempt 2)

Surfaces:
- **Gateway and web.** An isolated gateway (`bun src/main.ts`) with its own home under the scratch root and a free loopback port, wired to a wire-level engine double (from the todo-26 verifier).
- **Owner API.** The real owner API through `curl -i`; the address is shown as `<base>`, and the cookie and nonce are redacted.
- **Web UI.** The real web UI through the Aside CLI: one persistent `aside repl`, one own tab that is closed at the end, with viewport and colour scheme restored.
- **Tests and data.** Repository tests, the product diagram parser, and git refs and worktrees.

Paths are relative to `verify-attempt-2/`.

## manualQa.surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S0 bytes | doneclaim | files | sha256 of the 12 changed files vs attempt-2/doneclaim.json | PASS (12/12) | A-notes, A-gates-log |
| S1 single revoke | F1 (single revoke keeps the inbox line) | web UI (Aside) + owner API | `heavy.sh qa-final test 900 <clone> "bun qa.ts <clone> <clone>/web qa/final … final"`; switch click on the read row, list reload held | PASS: access open; revoked row shows EN `agents.tool.reallow`, `aria-describedby` set; desktop and mobile | A-qa-final, A-qa-final-log, A-png-s1 |
| S2 agent request after single revoke | F1 | isolated Store `createAgentToolRequest` + `curl -i /api/decisions`, `/tool-permissions` | same run | PASS: pending `agent_tool_grant` card listed; editor shows "Requests waiting in the inbox: 1" | A-qa-final, A-curl-s2 |
| S3 revoke all | F1, H-G03 | web UI confirm + `curl -i` | same run | PASS: EN confirmation = dictionary, search only; card closed (`agent_access_revoked`); access blocked; EN blocked help = dictionary, search only; no row, no inbox line | A-qa-final, A-curl-s3, A-png-s3 |
| S4 agent request while blocked | F1 | isolated Store + `curl -i` | same run | PASS: `agent_access_blocked`, pending count unchanged, tool pending 0 | A-qa-final, A-curl-s4 |
| S5 Korean | F1 KO | web UI after `PUT /api/settings/language` ko | same run | PASS: KO blocked help and KO confirmation = dictionary, no 확인함 path; desktop and mobile | A-qa-final, A-png-s5 |
| S6 recovery | F1 (the real way back) | web UI search add + Store + `curl -i` | same run | PASS: help button focuses `#pe-tool-search`; add re-opens access; next agent request creates a card | A-qa-final, A-curl-s6, A-png-s6 |
| S7 fail-first, real surface | F1 | same, attempt-1 web bytes (= HEAD web/) | `heavy.sh qa-a1web … "bun qa.ts <clone> a1web qa/a1web … a1web"` | PASS as fail-first: 4 copy checks FAIL on attempt-1 bytes (EN/KO help, EN/KO confirm) | A-qa-a1web |
| S8 fail-first, unit | F1 tests | CLI | `heavy.sh failfirst test 600 <clone> "sh failfirst.sh"` | PASS: V1 61/2, V2 62/1, final 63/0; M1-M4 killed; M5 (EN only) survives | A-failfirst |
| S9 test weakening | "no test was weakened" | CLI | `heavy.sh m6 …`, `heavy.sh m6b …` | FAIL (N1): M6 (empty-list inbox hint shown while blocked) survives 230 tests in 6 files on the final bytes; attempt-1 test killed it at line 801 | A-m6, A-m6b |
| S10 mutation | 20% rule, web specs | CLI | `heavy.sh mut mutation 3000 <clone> "sh mut.sh"` (13 specs, fresh seeds) | PASS: 12 specs 0 survivors + notice spec all killed; f3 spec pre-existing anchor error (N5); changed lines in no region | A-mut, A-mut-json, A-regions |
| S11 tsc + units | gates | CLI | `heavy.sh gates test 1200 <clone> "sh gates.sh"` | PASS: tsc 0; 479/0 in 19 files | A-gates-log, A-tsc, A-units |
| S12 F2 | F2 | patch notes, CHANGELOG | read + grep (546 heading/row, 266 observation, evidence lines) | PASS | A-notes |
| S13 F3/F4/F6/parity/labels | 3 | docs + dictionaries | grep and read | PASS | A-notes |
| S14 links, diagrams, privacy | 3 | product `parseDiagram`, slugs, added lines | `bun docs.ts <clone>` | PASS: 35 links 0 bad; 6/6 diagrams EN and KO; all privacy counts 0 | A-docs |
| S15 numbers | 4 | git refs + worktrees | `git fetch`; `git grep` over 980 refs; grep over 39 worktrees with a positive control | PASS: 0 hits; control 62 | A-notes |
| S16 attempt-1 confirmations | 5 | git + docs | merge-tree recompute; 30 claims at their lines | PASS | A-notes |
| S17 scan | gate | CLI | `GIT_INDEX_FILE=<temp: read-tree HEAD + add -A> ~/.bun/bin/zigmini scan <clone> --scope tracked` | see A-scan | A-scan |

## manualQa.adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | F1 | promise of an unreachable path | no blocked copy offers the inbox | PASS | A-qa-final, A-qa-a1web |
| X2 | F1 | request racing the block | an agent request while blocked creates no card | PASS (`agent_access_blocked`, 0 new pending) | A-curl-s4 |
| X3 | F1 | stale card across revoke-all | a card made before revoke-all is closed, not answerable into a re-open | PASS (closed, `agent_access_revoked`) | A-curl-s3 |
| X4 | F1 app.js | intermediate frame | between the revoke-all answer and the list reload no blocked view with revoked rows is drawn | PASS (reload held; rows [] under blocked) | A-qa-final-log |
| X5 | F1 app.js | dead/unreachable branch | the guarded state is reachable on the real surface | not reached on the real surface (N3, info): server lists no revoked grant | A-qa-final, A-qa-a1web |
| X6 | tests | weakened test | the edited test keeps every behaviour the old one guarded | FAIL (N1) | A-m6, A-m6b |
| X7 | tests | language-only regression | EN copy revert is caught | survives (M5); KO pin is the repo pattern, info | A-failfirst |
| X8 | 3 | label drift EN/KO | labels are dictionary values in their language | PASS | A-notes |
| X9 | 3 | privacy leak | 0 home paths, names, addresses, tokens on added lines and in this evidence | PASS | A-docs |
| X10 | 4 | number collision | 522-553 unused elsewhere after fetch | PASS | A-notes |
| X11 | QA-T29-H | dark theme | not_applicable: the web app has no colour-scheme rules (0 `prefers-color-scheme` in web/style.css) | not_applicable | A-notes |
| X12 | gates | false green from a misconfigured run | a run that could not test is not counted | first mutation run (TMPDIR refused) discarded and re-run | A-mut-bad, A-mut |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-notes | md | per-criterion notes | notes.md |
| A-qa-final | json | final real-surface run, checks and log | qa/final/qa.json |
| A-qa-final-log | log | final run heavy log (20/20) | logs/qa-final.log |
| A-qa-a1web | log+json | attempt-1 web run | logs/qa-a1web.log, qa/a1web/qa.json |
| A-png-s1 | png | single revoke frame, desktop/mobile | qa/final/s1-single-revoke-before-reload-en-desktop.png, qa/final/s1-single-revoke-before-reload-en-mobile.png |
| A-png-s3 | png | blocked EN, confirm EN | qa/final/s3-blocked-en-desktop.png, qa/final/s3-blocked-en-mobile.png, qa/final/s3-confirm-en-desktop.png |
| A-png-s5 | png | blocked KO, confirm KO | qa/final/s5-blocked-ko-desktop.png, qa/final/s5-blocked-ko-mobile.png, qa/final/s5-confirm-ko-desktop.png |
| A-png-s6 | png | reopened KO | qa/final/s6-reopened-ko-desktop.png, qa/final/s6-reopened-ko-mobile.png |
| A-curl-s2 | txt | curl -i after the open request | qa/final/curl-s2-*.txt |
| A-curl-s3 | txt | curl -i after revoke all | qa/final/curl-s3-*.txt |
| A-curl-s4 | txt | curl -i around the blocked request | qa/final/curl-s4-*.txt |
| A-curl-s6 | txt | curl -i after the reopen request | qa/final/curl-s6-*.txt |
| A-failfirst | log | fail-first variants and hand mutants | logs/failfirst.log |
| A-m6 | log | M6 vs final tests (6 files) and vs attempt-1 test | logs/m6.log |
| A-m6b | log | M6 control and assertion detail | logs/m6b.log |
| A-mut | log | 13 web mutation specs, fresh seeds | logs/mut.log, mutation-runs/mut-*.txt |
| A-mut-json | json | per-spec mutation evidence | mutation-runs/*.json |
| A-mut-bad | log | discarded first mutation run (TMPDIR refused) | logs/mut-run1-badtmp.log |
| A-regions | txt | app.js mutation regions vs changed lines | mutation-regions.txt |
| A-gates-log | log | tsc and units heavy log with final hashes | logs/gates.log |
| A-tsc | txt | tsc output | gates/tsc.txt |
| A-units | txt | 19 unit files output | gates/units.txt |
| A-docs | txt | links, diagrams, privacy on added lines | docs-checks.txt |
| A-scan | txt | zigmini scan result | scan.txt |
| A-measure | txt | disk and fseventsd before/after each heavy command | gates/measure-heavy.txt, gates/measure.log |
| A-probes | txt | every scratch script used | probes/*.txt |
| A-qa-runs-superseded | log | three earlier final runs whose own check conditions I corrected (S1 wait, S2/S3/S6 conditions); kept for transparency, not counted | logs/qa-final-run1.log, logs/qa-final-run2.log, logs/qa-final-run3.log |
