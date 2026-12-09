# Todo 22 verify attempt 2: manual QA matrix

Verifier: omo senpi-task child st_01a23647 (claude-opus-5-5), 2026-12-02/03. Verdict: confirmed. Summary: ../verify-attempt-2.json. Code-path
notes: notes.md. Trees (scratch, ~/Developer/zigmini-gateway-wt/t22-verify1-root):
- `final2`: git archive 4810fd63 + the 16 attempt-2 doneclaim files. Their sha256 match, and diff -rq against the worktree shows no difference.
- `post`: the attempt-1 bytes (14 files equal to attempt-1 doneclaim sha256) plus my probes.
- `post2`: `final2` plus my probes.
- `pre2`: `final2` with agent-control.ts and agent-tool-adapters.ts from attempt 1.

Engines: own E2 revision 3 and own revision-7 contract cache, digests unchanged since attempt 1. TypeScript 6.0.3: my own copy of the local
bun-cache package. Every run went through the dev slot launcher in a clean env (probes/heavy.sh.txt). Before each run the launcher waited up
to 180 s for an fseventsd sample under 50%, then took a 5-sample median check. No run was refused.

## surfaceEvidence

| id | criterion | surface | invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | V22-F1 fail-first, same input as attempt 1 (peer lsp_symbols on outputs/v22pub.ts) plus every LSP reader, real engine | bun test, real engine + bridge | `bun test test/contract/v22-code2.probe.test.ts -t 'V22 peer code 2'` on `post` (attempt-1 bytes) and `post2` (final) | PASS. Attempt 1 leaks: peer document symbols return V22PUBLICSYMBOL/V22PUBLICOTHER (plain, `./`, `source/../` spellings) and go-to-definition resolves into outputs/v22pub.ts. Final: no public symbol, text or resolved public location in any row; own output visible; own-output rename refused | A1, A2, A3 |
| S2 | Executor's new contract "T22-A peer code read" and existing T19-A, attempt-1 product bytes | real engine | `bun test test/contract/agent-code-tools.contract.test.ts -t 'T22-A peer code read\|T19-A peer code write'` on `pre2` | PASS (fail-first): T22-A fails (V22PUBLICSYMBOL), T19-A passes | A4 |
| S3 | Executor's 21 unit guards, fail-first | bun test | `bun test test/unit/agent-isolation-t22.test.ts` on `pre2` / `final2` | PASS: pre2 19/2 (the runCode launch-copy guard and the code-copy rule guard), final2 21/0 | A5, A6 |
| S4 | Code-tools contract on the final bytes (LSP cases; the _ast_grep case needs sg) | real engine | `bun test test/contract/agent-code-tools.contract.test.ts -t '^(?!.*_ast_grep)'` | PASS 4/0 (T10 LSP, T19-A, T10 MCP re-register, T22-A peer code read) | A7 |
| S5 | T19-A fixture move keeps intent | real engine | `v22-t19old.probe.test.ts` = final contract with the two fixture lines back in outputs/, `-t 'T19-A peer code write'` | PASS (the move is needed): on the final bytes the old fixture gives ENOENT on outputs/a.ts and never reaches agent_code_peer_write_refused; with source/ the refusal is reached and the assertions are unchanged | A8, A9 |
| S6 | V22-F2 and attempt-2 regions, killed by unit guards | bun script (each mutant alone, t22 unit file) | `bun probes/manual-mutants-a2.ts <copy>` | PASS: M1 assertCurrent deletion, M2 startScan ignores peer, M7 runCode no fill, M8 copy ignores fill, M9 baseline from knowledge, M11 fill without bytes all killed. M10 (todo-19 peer write refusal removed) survives the todo-22 units; see X9 | A10 |
| S7 | Gates on the final bytes | bun test / tsc | verify-attempt-2.json `gates` | PASS except the known groups (Q-10 x4; the same 19 known names) | A11-A24 |
| S8 | Mutation, fresh seeds | mutation slot | `ZGW_MUTATION_COUNT=1000 bun test test/mutation/agent-isolation-t22.test.ts` twice | PASS: seeds 1711480191 and 998198563, 60/60 killed each, 0 survivors, 5 excluded (unchanged list) | A25 |
| S9 | Manifest re-derive, engine untouched | bun script | `bun scratch/rederive.ts` + git diff 4810fd63 of engine paths | PASS: 16 patches, 83/83/83, 0 unlisted, sha256 06dbcc48...; 0 diff lines | A26 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | D10 code tools | document symbols of a public output: plain, `OUTPUTS/`, `source/../outputs/`, `./outputs/` | no public symbol or text | PASS final (ENOENT, the file is not in the peer copy); attempt-1 leaks on plain, `./` and `source/../` | A1, A2 |
| X2 | D10 code tools | go-to-definition from source/ through `import * as P from "../outputs/v22pub"` | does not resolve to the public file | PASS final (no v22pub.ts location; diagnostics report "Cannot find module"); attempt-1 resolves to outputs/v22pub.ts; the owner control resolves on both | A1, A2 |
| X3 | D10 code tools | references and diagnostics on the public file | no public content | PASS final (ENOENT); attempt 1 answers from the public file | A1, A2 |
| X4 | D10 code tools | workspace symbols (query V22PUBLIC / V22OWN) | no public symbol | PASS on both trees but not discriminating: the TypeScript server answers "No Project" for workspace queries even in the owner's own turn | A1, A2 |
| X5 | D10 code tools | owner-planted symlink and hardlink in source/ pointing at the public output | not read | PASS final (peer copy leaves both out: ENOENT). On attempt 1 the whole-folder copy refuses every call once a link exists (agent_code_not_regular) | A1, A2 |
| X6 | positive control | the request's own output (outputs/v22own.ts in the request folder) | visible to the peer | PASS final (V22OWNSYMBOL); attempt 1 ENOENT | A1, A2 |
| X7 | peer writes | lsp_rename of the request's own output | refused; no file in the public outputs, request file unchanged | PASS final: agent_code_peer_write_refused; public outputs/v22own.ts absent; bytes unchanged | A2 |
| X8 | closed request / race | request closing between peerOutputs() and the copy | refused, never redirected | PASS by code flow: peerOutputs() throws for a retired/closed/read-only binding; capture, check(root) and fill run in one synchronous stretch (runRestrictedCode has no await before prepare) | notes.md |
| X9 | mutation robustness | peer code write refusal removed (M10) | caught somewhere | PARTIAL, info: survives the todo-22 unit guards (todo-19 line, outside the regions). The T19-A contract catches it by code flow (the refusal message would change to agent_source_read_only); not run. With M10 a peer rename of its own output is still stopped by apply's identity check against the knowledge path (not found or a different file), so no public write | A10, notes.md |
| X10 | ast_grep | mcp__ast_grep_* in a peer turn | same peer copy | not run (no pinned sg binary). Code flow: same runCode -> CodeProject(fill) copy; codeCallArgs maps workdir/paths/ruleFile into the copy; executor unit guard covers the AST mapping | notes.md, A6 |
| X11 | attempt-1 D10 scan cases | grep/find/glob/ls bypasses | still confined | PASS: the T22-A peer scan contract passes in the todo 17-19 gate; startScan bytes unchanged apart from the region list | A14 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | code probe on the attempt-1 bytes | logs/code2-a1.log |
| A2 | log | code probe on the final bytes | logs/code2-final.log |
| A3 | probe | code probe source | probes/v22-code2.probe.test.ts.txt |
| A4 | log | executor's code-tools cases on pre2 | logs/codetools-pre2.log |
| A5 | log | t22 units on pre2 | logs/units-t22-pre2.log |
| A6 | log | t22 units on final2 | logs/units-t22-final2.log |
| A7 | log | code-tools contract on final2 | logs/g-code-tools.log |
| A8 | log | T19-A with the old fixture on the final bytes | logs/t19old-final.log |
| A9 | diff | old-fixture probe diff | probes/v22-t19old.diff.txt |
| A10 | probe+log | manual mutants | probes/manual-mutants-a2.ts.txt, logs/manual-mutants-a2.log |
| A11 | log | tsc | logs/g-tsc.log |
| A12 | log | call-path units (101 files) | logs/g-units.log, logs/units-run.txt |
| A13 | log | attachment-api | logs/g-att-api.log |
| A14 | log | todo 17-19 contracts | logs/g-t17-19.log |
| A15 | log | plan QA | logs/g-planqa-final.log |
| A16 | log | collaboration batch 1 | logs/g-collab-1.log |
| A17 | log | collaboration batch 2 + fixture contract in the worktree | logs/g-collab-2.log, logs/g-fixture-wt.log |
| A18 | log | attachment-engine | logs/g-att-engine.log |
| A19 | log | rev-7 policy-gate + registry | logs/g-rev7.log |
| A20 | log | ownership x3 | logs/g-ownership-x3.log |
| A21 | log | todo-16 probes | logs/g-t16.log |
| A22 | log | known-failure group + names | logs/g-known.log, logs/known-mine.txt, logs/known-exec.txt |
| A23 | log | todo 19/20/21 regressions | logs/g-t19-21-qa.log |
| A24 | log | chain exits, engine digests | logs/chain-a2-*.out, logs/engine-digest-a2.txt |
| A25 | json+log | mutation runs | mutation-runs/*.json, logs/g-mutation-1.log, logs/g-mutation-2.log |
| A26 | log | re-derive | logs/g-rederive.log |
| A27 | log | scan | logs/scan.log |
