# Todo 22 attempt 2 progress (work 8a5b5044)

Start 2026-12-02. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t22, HEAD 4810fd63, attempt-1 bytes = task-22/doneclaim.json sourceSha256 (all 14 equal at start).
Verifier attempt 1 (needs-fix 0.85): V22-F1 peer code tools read public outputs (runCode copies the whole knowledge folder); V22-F2 assertCurrent deletion and the startScan peer branch are not killed by unit guards.

## Plan
- F1: CodeProject gets an optional copy rule (fill); runCode passes peerScanCopy for a peer (fileBoundary.peerOutputs() once per call; closed request refuses). Peer writes stay refused by check (todo 19). ast_grep goes through the same runCode -> CodeProject copy (no sg on this Mac: code flow + guard).
- F1 contract: agent-code-tools.contract "T22-A peer code read (D10)" (the verifier's V22 probe input), fail-first on the attempt-1 copy .t22-root/pre-a2.
- F2: unit guards in agent-isolation-t22.guards.ts: binding replaced during the export preflight (assertCurrent), startScan peer branch through the extension (withAgent fixture, real peer bind).

## Resume point
- Pre-fix copy being created: .t22-root/pre-a2 (attempt-1 bytes). Next: product edit, tests, fail-first.

## Status 11:59Z
- F1 fixed: CodeProject optional fill (agent-tool-adapters.ts), runCode passes peerScanCopy for a peer (agent-control.ts). The duplicate check(knowledge) in the fill branch was removed (runCode prepare checks the root right before copy; the mutant proved it redundant).
- Fail-first: f1-failfirst.json (contract 0/1 -> 1/0; runCode and code-copy guards fail on attempt-1 bytes, pass after).
- Mutation: run 1 (seed 714434676) 60/62 -> 2 survivors fixed (redundant check removed; runCode guard compares bytes); run 3 (seed 159517212) 60/60.
- fseventsd cycles 80-88% CPU for about a minute then 0, RSS about 20 MB, not caused by this session (no heavy process); one 178% sample after a mutation run. Gates run on one lane; heavy2.sh refuses at > 90% and the chain stops and reports.
- Resume point: mutation run 4, then the gate lane (logs .t22-root/logs2/a2-g-*.log), then scan, doneclaim.

## STOP 12:00Z (fseventsd rule)
- Mutation on the final bytes done: run 3 seed 159517212 60/60, run 4 seed 245806094 60/60, 0 survivors, 5 equivalent (mutation-runs/).
- The gate lane stopped at its first command (a2-g-units): pre-check fseventsd cpu=104.9% (rss about 20 MB). Before it: 80-88% for about a minute at a time with no heavy process of this session or another in ps; 178% once right after a mutation run. Nothing of this session is running.
- Not run yet on the final bytes: call-path units (82 files, .t22-root/logs2/units-a2.txt), attachment-api, collaboration batches 1 and 2, todo 17-19 contracts, attachment-engine, rev-7 pair (AGENT_SRC = own rev-7), ownership x3, todo 19-21 regressions (agent-control-native, agent-research, aside-hold, gateway-host, agent-tool-engine), agent-code-tools LSP cases (T10_TYPESCRIPT_PACKAGE = .t22-root/typescript6), known-failure group, plan QA + todo-16 probes + re-derive on the fresh copy .t22-root/qa-a2, scan, doneclaim.
- Resume point: when fseventsd is back to normal, rerun the lane exactly as listed (same commands, one at a time) on the unchanged bytes; final-byte hashes at the stop: {"host/omo-bridge/agent-control.ts":"cf17a9921e62fa8fd1c0ccc8ae5d1604d14aed7e7f861f3d47600a0f80e8d820","host/omo-bridge/agent-tool-adapters.ts":"225c42543c745a66cee997b95d2d3f60e8019f4013fa05f1d15aa2f824096951","src/agent/collaboration-admission.ts":"0eb7da7bdc099863c6abe4d0a8e18510f9c355166a8d8d4817100665fd4cd325","src/agent/collaboration.ts":"5a1cfa4d7d90097668bc8c9b097f32cbf11dde702fb3e9d492cc2cb9ad291ba0","src/attachments/service.ts":"0f02bbafc94802d047156b2755d96070785eb141e6d8cd3c44f21ec65acd52fb","src/main.ts":"a0552604071a306da2f5bbfb7e7ff2ddd0feeba9fd4d19bac28a408c0297143d","test/contract/agent-code-tools.contract.test.ts":"243efaed06731a9373939d4292d96a5a759a317a681557142e59bb6a524a1d3e","test/contract/agent-collaboration-api.contract.test.ts":"f13437f37266257cc0c29a3d5e207b388d8deba1c01c38793537f89450006e4e","test/contract/agent-skill-workspace.contract.test.ts":"a53863e40b40511522732428d014c7162941b3eeec00594daf4df8698f2c8b05","test/fixtures/agent-collaboration-api.ts":"3d246d9dafb2949d7d2167522eb7822b7969c4ffef3724e2bb20c6e4e01df297","test/fixtures/agent-collaboration-gaps-rig.ts":"6854e4d7b2b93d843dd685a25d6f653c6abb91b7cbe041cbf53c2bbaef193336","test/fixtures/attachments/api/world.ts":"c9793cbbcc21669cfa5ebf471674acb7e174d3bde74ac4e402db927cfc3a7ab4","test/fixtures/agent-isolation-t22-contract.ts":"7328b0dbedb95508d1b5f2129d3d927fd9571e20e5b9f23c0134401777b7004f","test/mutation/agent-isolation-t22.test.ts":"0a9f4b54d55ec5599cb6f9aa732d2a9f662559c9081d5a1a3edb5655d175e0b6","test/unit/agent-isolation-t22.guards.ts":"7fead753d84d5a6d9867299b83dc7c3c2b32c0bc4ec6c5a544d411f4a3bdb8d6","test/unit/agent-isolation-t22.test.ts":"6cf1c5ad999dc360792ebc1f53ce7406b9a577b696ffe46255dbbd80160d9b6c"}; changed since the lane started: [].

## Resumed 12:01Z, STOP again 12:16Z (fseventsd rule)
- Final bytes unchanged since the lane started (hash check). Done on them: call-path units 82 files 1292/0 (a2-g-units.log); attachment-api 35/0; collaboration batch 1 14/4 (the 4 known Q-10 SIGKILL restart cases).
- collaboration batch 2 refused at its pre-check: fseventsd cpu=121.5% right after batch 1 (rss about 21 MB). Nothing of this session is running.
- Resume point: from a2-g-collab-2 onward, same commands and order as the lane in this file (collab-2, t17-19, att-engine, rev7, ownership-x3, t19-21, code-tools, known-19, planqa, t16, rederive), then scan and doneclaim.
- 12:19Z: collaboration batch 2 20/0. fseventsd spikes right after each real-engine contract run of this session (111-121% at the post-check) and is back near 0% within about 30 s; from here each command waits (bounded 5 min, 10 s samples) for fseventsd < 50% before its pre-check, and the chain stops if it does not settle.

## Final 13:0xZ (attempt 2 done, not committed)
- All gates green on the final bytes except the known groups (collab batch 1 Q-10 x4; known-failure group the same 19 names). agent-code-tools first run 3/1: the todo-19 case T19-A renamed public outputs/a.ts, which a peer no longer sees under D10 (ENOENT, no write); its fixture moved to source/ (assertions unchanged), rerun 4/0.
- Mutation 60/60 x2 (159517212, 245806094). Scan exit 0. Evidence: f1-failfirst.json, mutation.md, cleanup.md, doneclaim.json, mutation-runs/.
- Resume point: none. The orchestrator verifies and commits.
