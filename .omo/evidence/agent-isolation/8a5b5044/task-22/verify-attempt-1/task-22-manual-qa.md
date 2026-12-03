# Todo 22 verify attempt 1: manual QA matrix

Verifier: omo senpi-task child st_01a23647 (claude-opus-5-5), 2026-12-02. Verdict: needs-fix (finding V22-F1). Summary: ../verify-attempt-1.json.
Trees (scratch, ~/Developer/zigmini-gateway-wt/t22-verify1-root): `final` = git archive 4810fd63 + the 14 doneclaim files (sha256 equal, and
diff -rq against the worktree shows no difference); `pre` = `final` with the 5 product files at 4810fd63 (blob hashes equal); `pred10` =
`final` with only host/omo-bridge/agent-control.ts at 4810fd63; `post` = `final` + my probe files. Engines: own E2 revision 3
(5.1.79-4bd5aba13b689e01) and own revision-7 contract cache (5.1.79-a08207ad32a97e5e), both built from the read-only shared stock.
Every command ran through the dev slot launcher in a clean env (probes/heavy.sh.txt). Paths below are relative to this folder.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | T22 stage wiring, fail-first (unit guards, in-process real bridge tool + ingress + Store + AttachmentService) | bun test | `bun test test/unit/agent-isolation-t22.test.ts` on pre / pred10 / final | PASS: pre 0/17, pred10 14/3 (the 3 D10 guards), final 17/0 | A1, A2, A3 |
| S2 | QA-T22-H/F/A on the real engine, bridge and Hub (plan QA command) | bun test, real engine | `bun test test/contract/agent-collaboration-api.contract.test.ts test/contract/agent-collaboration-results.contract.test.ts` | PASS: pre 2/3 (T22-H/A/F fail; A's stage answers collaboration_http_503), final 5/0 | A4, A5 |
| S3 | D10 executor case "T22-A peer scan" (real engine peer request turn) | bun test, real engine | `bun test test/contract/v22-skill-workspace.probe.test.ts -t 'V22\|T22-A peer scan'` | PASS: pred10 fails (eval tool.grep returns T22_D10_PUBLIC_CONTENT), final passes | A6, A7 |
| S4 | Non-peer turns unchanged | real engine owner turn of B | same file, test "V22 control" | PASS on both trees: B's own eval tool.grep reads its public output (flag P), ls/find list it | A6, A7 |
| S5 | Grant change in beforeAll is needed | real engine | `v22-grantcheck.probe.test.ts` = the contract with B's grant line as at HEAD, `-t 'T22-A peer scan'` | PASS (grant needed): without grep/find/ls grants tool.grep is `permission_pending` and find is inactive, so the case cannot reach startScan | A8, A9 |
| S6 | Exporter byte check, owner answer validation, retry, no exporter, preflight | unit guards + plan QA | S1/S2 rows; guards T22-F/T22-A names in A3 | PASS | A3, A5 |
| S7 | Gates on the final bytes | bun test / tsc | see verify-attempt-1.json `gates` | PASS except known groups (Q-10 x4; the same 19 known names) | A10-A24 |
| S8 | Mutation, fresh seeds | bun test (mutation slot) | `ZGW_MUTATION_COUNT=1000 bun test test/mutation/agent-isolation-t22.test.ts` twice | PASS: seeds 1036163594 and 767820637, 58/58 killed each, 0 survivors, 5 excluded | A25, A26, A27 |
| S9 | Candidate manifest re-derive, engine untouched | bun script | `bun scratch/rederive.ts` (probes/rederive.ts.txt) + `git diff 4810fd63 -- host/omo-check src/engine test/fixtures/*.manifest.json` | PASS: 16 patches, 83/83/83, 0 unlisted, sha256 06dbcc48...; engine-path diff 0 lines | A28 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | D10 | other listing/search tool: eval tool.glob (root, outputs) | no public name or content | PASS final (no P/N); pred10 leaks names (N) | A6, A7 |
| X2 | D10 | path spellings: `OUTPUTS`, `Outputs/<file>`, `notes/../outputs`, `./outputs/./<file>`, NBSP + `/..`, absolute knowledge path | no public content | PASS final: no P in any row; N appears only where the model itself supplied the file name and the tool answered "not found"; pred10 returns public content (P) for 4 of the 6 (dotdot, dotslash, NBSP, absolute path) | A6, A7 |
| X3 | D10 | grep path array, `file:L1-L2` selector, grep `glob` filter on "." | no public content | PASS final; pred10 P | A6, A7 |
| X4 | D10 | top-level ls ".", find `Outputs`, find "**/*" | only PEER_READABLE + own outputs | PASS final (ls: MEMORY.md notes/ outputs/ source/); pred10 also lists .lock | A6, A7 |
| X5 | D10 | symlinks inside the request folder (file and dir to public outputs) | not followed | PASS: folder walk skips them (skipped 2), naming one refuses unsafe_path | A29 |
| X6 | D10 | hardlink in the request folder to a public output; MEMORY.md hardlinked to it; notes/ replaced by a link to outputs | not copied | PASS: skipped / not_single_regular_file / unsafe_path, no public bytes | A29 |
| X7 | D10 | case-insensitive volume: mapped path `Outputs` resolves into the copy | only the request's outputs | PASS: mapped path holds only own output or nothing | A29 |
| X8 | D10 | request closing mid-scan | no public read | PASS by code flow: peerOutputs() taken once before the copy; the copy holds only peer-readable bytes; a closed/retired request makes assertGeneralTool (before startScan) refuse binding_missing / read_only_continuation | notes.md |
| X9 | D10 | other search tools: code tools (lsp_symbols, lsp_diagnostics, lsp_find_references) in a peer request turn | no public symbols or content | FAIL: peer lsp_symbols on outputs/v22pub.ts returns V22PUBLICSYMBOL and V22PUBLICOTHER on final and pre; peer mode proven in the same run (lsp_rename refused agent_code_peer_write_refused) | A30, A31, A32 |
| X10 | QA-T22-A | mixed selectors, model grant/revision/sessionPath/hostPath, another conversation's attachment, staged artifact as attachment, another request's artifact | refused, 0 exports | PASS (plan QA T22-A on final; same contract fails on pre) | A4, A5 |
| X11 | QA-T22-F | deny, revoke at the release barrier, IO failure, replaced recipient, no exporter, changed bytes inside export | 0 sealed, correct barrier | PASS (T22-F contract and unit guards) | A3, A5 |
| X12 | mutation | unregioned todo-22 lines (manual mutants) | killed or equivalent | PARTIAL (finding V22-F2): M3, M4, M6 killed; M2 killed only by the contract; M1 (`call.assertCurrent()` deletion) survives the unit guards; M5 equivalent | A33 |
| X13 | equivalence claims | the 5 EQUIVALENT mutants | no observable input | PASS by code flow (notes.md); #4 low confidence | notes.md |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | t22 units on pre | logs/units-t22-pre.log |
| A2 | log | t22 units on pred10 | logs/units-t22-pred10.log |
| A3 | log | t22 units on final bytes | logs/units-t22-post.log |
| A4 | log | plan QA on pre | logs/g-planqa-pre.log |
| A5 | log | plan QA on final | logs/g-planqa-final.log |
| A6 | log | D10 probes on final (+my bypass rows, control) | logs/d10-probe-post.log |
| A7 | log | D10 probes on pred10 | logs/d10-probe-pred10.log |
| A8 | log | grant-necessity probe | logs/g-grantcheck.log |
| A9 | probe | grant-necessity diff | probes/v22-grantcheck.diff.txt |
| A10 | log | tsc | logs/g-tsc.log |
| A11 | log | call-path units (96 files) | logs/g-units.log, logs/units-run.txt |
| A12 | log | attachment-api (timing file) | logs/g-att-api.log |
| A13 | log | collaboration batch 1 | logs/g-collab-1.log |
| A14 | log | collaboration batch 2 (copy) | logs/g-collab-2.log |
| A15 | log | git-dependent fixture contract in the worktree | logs/g-fixture-wt.log |
| A16 | log | todo 17-19 contracts | logs/g-t17-19.log |
| A17 | log | attachment-engine | logs/g-att-engine.log |
| A18 | log | rev-7 policy-gate + registry | logs/g-rev7.log |
| A19 | log | ownership x3 | logs/g-ownership-x3.log |
| A20 | log | todo-16 probes | logs/g-t16.log |
| A21 | log | known-failure group + name comparison | logs/g-known.log, logs/known-mine.txt, logs/known-exec.txt |
| A22 | log | todo 19/20/21 regressions | logs/g-t19-21-qa.log |
| A23 | log | gate chain exits | logs/chain3.out, logs/chain4.out |
| A24 | log | engine digests before/after | logs/engine-digest-before.txt, logs/engine-digest-after.txt |
| A25 | json | mutation run 1 | mutation-runs/2026-12-02T114237.288Z-agent-isolation-t22-seed1036163594.json |
| A26 | json | mutation run 2 | mutation-runs/2026-12-02T114322.993Z-agent-isolation-t22-seed767820637.json |
| A27 | log | mutation logs | logs/g-mutation-1.log, logs/g-mutation-2.log |
| A28 | log | re-derive | logs/g-rederive.log |
| A29 | probe+log | peerScanCopy bypass probe (unit) | probes/v22-d10-copy.probe.test.ts.txt, logs/d10-probe-post.log (V22_D10_COPY_ROWS) |
| A30 | probe | peer code-tool probe source | probes/v22-code.probe.test.ts.txt |
| A31 | log | peer code-tool probe, final (with peer-mode proof) | logs/code-probe-post-2.log, logs/code-probe-post.log |
| A32 | log | peer code-tool probe, pre | logs/code-probe-pre.log |
| A33 | probe+log | manual mutants | probes/manual-mutants.ts.txt, logs/manual-mutants.log |
