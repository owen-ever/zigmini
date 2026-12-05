# task-29 manual QA matrix (verify attempt 1)

Docs-only task with one Android dictionary change: the surfaces are git objects, the docs as data (product diagram parser, dictionaries, link slugs), the gateway's permission ledger (Store) for the one behavioural claim that failed, and the repository's own test commands. No HTTP or browser surface was changed, so the executor's screenshots were viewed, not re-taken.

## manualQa.surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bytes | doneclaim bytes | files | `shasum -a 256` of the 9 changed files vs doneclaim.json | PASS (9/9 equal) | A-notes |
| S2 merge t28 | 1 | git | `git merge-tree --write-tree 4b0d0c0e d2daa32a` vs `git rev-parse 9674a549^{tree}`; per-file `git diff --quiet d2daa32a 9674a549 -- <f>` | PASS (identical trees, 0 of 263 t28 files differ) | A-merges |
| S3 merge gfix | 1 | git | same for 9674a549 + 7e677267 vs 1d5eadac; hunk diff of test/unit/agent-isolation-t05.guards.ts both ways | PASS (identical trees; both sides' hunks kept) | A-merges |
| S4 tsc | 1, gate | CLI | heavy test slot: `bun run typecheck` (clean env) | PASS (exit 0) | A-tsc |
| S5 touched units | 1 | CLI | heavy test slot: `AGENT_TOOL_ENGINE_SOURCE=<gfix verifier E2 r3> bun test test/unit/agent-isolation-t05.test.ts test/unit/agent-isolation-t11.test.ts test/unit/agent-isolation-t08.test.ts` | PASS (67/0, exit 0) | A-unit-touched |
| S6 doc/i18n units | gate | CLI | heavy test slot: `bun test` manual, manual-layout, doc-links, diagram-web, web-i18n-c, settings-i18n-web, ui-language, misc-text, agent-tool-web, agent-web, agent-model-lanes, agent-tool-application, agent-tool-request, agent-tool-catalog | PASS (392/0, exit 0) | A-unit-docs |
| S7 claims vs code | 2 | source read | 30 claims, file:line in EN and KO vs code/tests | FAIL (29 match, 1 mismatch: revoke-all recovery, F1) | A-claims |
| S8 revoke-all recovery | 2, H-G03 | gateway Store + permission ledger | heavy test slot: `bun test test/unit/zz-t29-verify-blocked-probe.test.ts` (verifier copy only) | FAIL for the doc: agent request refused agent_access_blocked, 0 cards; only owner add re-opens | A-probe, A-probe-src |
| S9 devin-agent | 2 | engine source + ledger | read pi-ai api/devin-agent.js:92-93, devin-agent/request.js:46,72-77,91-92,140-148; ledger 805, 811, 813, 814 | PASS (docs correct; vendor side inferred) | A-notes |
| S10 labels | 3 | dictionaries | `bun labels.ts <copy> docs.diff` (bold labels on added lines vs web/i18n + Android strings) | PASS (83 labels found; 31 misses are bullet headings) | A-labels |
| S11 bilingual parity | 3 | docs read | paragraph-by-paragraph EN vs KO of the diff | PASS with 2 Korean typos (F3) | A-notes |
| S12 anchors | 3 | docs as data | `bun anchors.ts <copy> docs.diff` | PASS (36/36) | A-anchors |
| S13 diagrams | 3 | product diagram parser | `bun diagrams.ts <copy>` (web/diagram.js diagramParts + web/vendor/marked.umd.js, HEAD vs working) | PASS (5/5 render EN and KO; HEAD 3/5 and 4/5) | A-diagrams |
| S14 privacy/dashes | 3 | added lines | grep of the 414 added lines for dashes, home paths, user, email, IPv4, URLs, tokens, honorifics | PASS (all 0) | A-notes |
| S15 CHANGELOG | 4 | docs read vs code | Unreleased entry vs claims.md rows | PASS (info F6) | A-notes |
| S16 numbers | 5 | git refs + worktrees | `sh numbers.sh` (980 refs, 40 worktrees) | PASS (0 uses elsewhere) | A-numbers |
| S17 duplicates/causes | 5 | patch notes + ledger | grep of origin/dev and HEAD patch notes for each new item's subject; ledger 989, 1014 | FAIL (546 duplicates open 266, F2) | A-notes |
| S18 Android | 6, gate | CLI | heavy android slot: `./android/build.sh test` (after removing cloned build outputs) | see A-android | A-android |
| S19 scan | gate | CLI | `GIT_INDEX_FILE=<temp: read-tree HEAD + add -A> ~/.bun/bin/zigmini scan <copy> --scope tracked` | see A-scan | A-scan |

## manualQa.adversarialCases

| Scenario | Criterion | Adversarial class | Expected behaviour | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | 1 | lost side of a merge | every file a side changed equals that side unless both changed it; both-sided file keeps both hunk sets | PASS | A-merges |
| X2 | 1 | stale engine input | touched units run on a named E2 r3 engine, default engine failure is the recorded bug 532 | PASS | A-unit-touched, A-notes |
| X3 | 2 | doc promises an unreachable path | recovery after revoke-all is only what the gateway allows | FAIL (F1) | A-probe |
| X4 | 2 | prompt-only permission claim | no doc line says a permission comes from prompt wording; each grant path cites code | PASS | A-claims |
| X5 | 2 | lane allow-list gap (devin) | docs say not blocked only if its tool calls return to the host | PASS | A-notes |
| X6 | 2 | over-broad memory statement | "unmanaged sessions keep them" must not include legacy agents | PASS with wording note F4 (code is right, sentence ambiguous) | A-notes |
| X7 | 3 | label drift between languages | KO label is the KO dictionary value, not a translation | PASS | A-labels |
| X8 | 3 | malformed fence / cyclic diagram | product parser renders each diagram; a malformed opener stays source | PASS | A-diagrams |
| X9 | 3 | privacy leak in docs | 0 home paths, names, addresses, tokens | PASS | A-notes |
| X10 | 5 | number collision across branches/worktrees | 0 uses of 522-553 elsewhere | PASS | A-numbers |
| X11 | 5 | duplicate item | no new item restates an open one | FAIL (F2) | A-notes |
| X12 | 5 | fixed without commit | no new item claims fixed | PASS | A-notes |
| X13 | 6 | false green from cached build | Android tests actually execute | run 1 rejected (all UP-TO-DATE), run 2 from clean outputs | A-android, A-android-run1 |
| X14 | QA-T29-H | light/dark capture | not_applicable: the web app has no theme switch (0 theme rules in web/style.css) | not_applicable | A-notes |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-notes | md | per-criterion notes | verify-attempt-1/notes.md |
| A-claims | md | 30 sampled claims with file:line | verify-attempt-1/claims.md |
| A-merges | txt | merge tree and hunk checks | verify-attempt-1/merges.txt |
| A-tsc | log/exit | typecheck | verify-attempt-1/gates/tsc.log, tsc.exit |
| A-unit-touched | log/exit | t05/t11/t08 units | verify-attempt-1/gates/unit-touched.log, unit-touched.exit |
| A-unit-docs | log/exit | doc/i18n/agent web units | verify-attempt-1/gates/unit-docs.log, unit-docs.exit |
| A-probe | log/exit | revoke-all recovery probe | verify-attempt-1/probes/blocked-probe.log, blocked-probe.exit |
| A-probe-src | txt | probe source | verify-attempt-1/probes/blocked-probe.test.ts.txt |
| A-labels | txt | label check output | verify-attempt-1/labels.out |
| A-anchors | txt | link/anchor check output | verify-attempt-1/anchors.txt |
| A-diagrams | txt | diagram parser output | verify-attempt-1/diagrams.txt |
| A-numbers | txt | number usage scan | verify-attempt-1/numbers.txt |
| A-android | log/exit | Android test run 2 | verify-attempt-1/gates/android-test.log, android-test.exit |
| A-android-run1 | log/exit | Android run 1 (UP-TO-DATE, not counted) | verify-attempt-1/gates/android-test-run1-uptodate.log |
| A-scan | txt | zigmini scan output | verify-attempt-1/scan.txt |
| A-measure | log | disk and fseventsd before/after each heavy command | verify-attempt-1/gates/measure.log |
