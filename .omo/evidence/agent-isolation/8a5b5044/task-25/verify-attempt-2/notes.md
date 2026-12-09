# Todo 25 independent verification, attempt 2 (gateway work 8a5b5044)

Verifier: senpi-task st_01a23fa3, Claude Opus 5.5 (claude-opus-5-5). Verify only: no product or test file in the worktree was edited, nothing committed or pushed. Evidence written only in this folder and verify-attempt-2.json.

## Bytes

- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25, branch feat/agent-isolation-8a5b5044-w5-t25, HEAD d0103dc2, change uncommitted. The sha256 of all 16 files equals attempt-2/doneclaim.json `sourceSha256` (16/16, checked at the start and again after every run).
- Against the attempt-1 doneclaim (task-25/doneclaim.json): 14 files are identical, including all 7 product files (host/omo-bridge/agent-tool-permissions.ts, src/agent/api.ts, tool-delivery.ts, tool-permission-types.ts, tool-permissions.ts, src/hub.ts, src/main.ts). Only test/unit/agent-isolation-t05.guards.ts and test/contract/agent-tool-application.contract.test.ts differ. The executor's "tests only" claim holds.
- My trees (scratch root ~/Developer/zigmini-gateway-wt/t25-verify2-root/trees, removed at the end): `headg` = git clone checked out at d0103dc2 (pristine); `finalg` = headg + the 16 files copied from the worktree (`diff -rq` against the worktree, excluding node_modules/.git/.omo: empty); `qag` = finalg + my probes; `t05p` = headg + only the B-t25-1 anchor line in the t05 guard file; `headq` = headg + the regression probe; `handmut/*` = finalg with one hand mutant each.
- node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules in every tree; bun.lock and package.json sha256 equal in worktree, int and my trees.
- Engines (own, outside $TMPDIR, built offline from the shared read-only stock 5.1.79 with verify-attempt-1's scripts): contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a, revision 10) as ZGW_CONTRACT_ENGINE_CACHE; E2 revision 3 (5.1.79-zgw.3, patches from `git archive 5a774c7f host/omo-check/patches`) as AGENT_TOOL_ENGINE_SOURCE. E2r3 digest 6ca67c08... unchanged across every run. The contract-engine digest (names, sizes, mtimes) changes on use because the fixture touches its `last-used`/prepared marker; every heavy log records it pre/post. Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: digest 253e8d12... before, after both builds and at the end (logs/shared-engine-digest.log). No "Cannot find module ...claude" (bug 449) occurred.

## 1. N1: skill-report parser and /runtime states (resolved)

- New guard `QA-T25 the runtime view reports the session's own skill report ...` (t05 GUARDS) drives the real Hub through its OmoClient over the existing `hubFixture` wire double with the extension's real `zgw.agent_skills` report: no session -> `{session:"none",skills:null}`; the real report -> applied with the report's own appliedSha and manifest and items; `ready:false` with entries -> not_ready, all null/empty; non-string appliedSha/manifest -> null, extra entry fields dropped; 6 malformed reports (entry without state, entry without name, null entry, string list, missing list, null report) -> unknown; a failed request -> unknown. Every assertion is `deepStrictEqual` on the whole value, so a wrong state, a leaked value or an extra field cannot pass.
- New contract `QA-T25-H/F: /runtime reports ...` on a real gateway process: none (no session) -> applied with exact `appliedSha` = `definitionSha` and `recordedSha` (whole body `toEqual`) -> not_ready (`toEqual`) -> unknown on a failed report. The none and unknown steps use `toMatchObject` (subset); the unknown value is pinned exactly by the guard, so this is a style note (L1), not a gap.
- Exhaustive hub.ts mutants of the t05 spec (logs/m-hub-exhaustive.log, probes/zz-b3.test.ts.txt): 18/18 killed by the t05 gateway guards: the 13 `agentSkillsReport` mutants and the 5 `appliedSkills` mutants. The 6 survivors of attempt 1 (3344 statement-deletion, 3345 logical-flip x2, 3348 equality-flip x2, 3352 literal-swap) are each killed by the new QA-T25 guard. The two 3348 flips (the mutants seed 1925273775 sampled) are killed. The todo-25 application guards still kill none of them: expected, the region belongs to the t05 spec.
- Exhaustive run of every t05 gateway candidate on the final tree (121) vs pristine + anchor (108): survivors are the same 14 lines in both trees, none in src/hub.ts (logs/m-all-gateway-final.log, m-all-gateway-pristine.log). So todo-25 regions have 0 survivors.
- Hand mutants on the final tree, each one exact unique replacement in src/hub.ts, run `bun test -t QA-T25` over the contract file and the t05 unit file (6 todo-25 cases; logs/a-hand-mutants.log, probes/hand-mutants.ts.txt). CONTROL 6/0.

| Mutant | Fails (new tests) |
| --- | --- |
| M1 `rotating: rt.rotating` -> `false` | the rotation contract only |
| M2 `agentRuntime` ignores `rt.rotating` | the rotation contract only |
| P1 ready check deleted | t05 QA-T25 guard and /runtime contract |
| P2 `typeof report.appliedSha === "string"` -> `!==` | t05 QA-T25 guard and /runtime contract |
| P3a failure state `unknown` -> `live` | t05 QA-T25 guard and /runtime contract |
| P3b failure state `unknown` -> `applied` | t05 QA-T25 guard and /runtime contract |
| X1 appliedSha taken from manifest | t05 QA-T25 guard and /runtime contract |
| X2 items passed through unfiltered | t05 QA-T25 guard |
| X3 entry validation dropped | t05 QA-T25 guard |
| X4 not_ready keeps the report's SHA | t05 QA-T25 guard and /runtime contract |
| X5 `agentRuntime` drops the omo-ready check | none (survives; see I1) |

## 2. N2: rotation (resolved)

- Contract `QA-T25-F: during a wire-level rotation ...`: the engine fixture holds `zgw.continuity_readiness`; the test sends `conversation.rotate` over the real WebSocket after registering the frame waiter, waits for the held readiness frame and the `session.transition active:true` event, then asserts the whole application `toEqual({policyRevision, state:"pending", appliedRevision:null, sessions:[{state:"pending", revision:null}]})`, `policy.appliedRevision` null and `/runtime` `session:"none", skills:null`; it releases, waits for `active:false`, then asserts applied and `open`.
- Fails on M1 and M2 (table above). No fixed sleeps: frame waiters are registered before the action, socket waits scan recorded events from an index, both bounded by `within` (10 s). src/hub.ts sets `rt.rotating = true` before emitting `active:true` (hub.ts:2305/2308) and `false` before `active:false` (2409/2410), so the asserted states cannot race the events.
- Repeated runs: `--rerun-each 5 -t "wire-level rotation|/runtime reports"` 10/10 pass (logs/a-rot-rerun5.log); plus the plan-QA run, 6 hand-mutant control/survivor runs and the tool-contract gate run (all pass).

## 3. Regression of attempt-1 behavior on the real gateway (holds)

The attempt-1 probe, re-run on the final tree as a subset (probes/zz-t25v2-probe.test.ts.txt; the V-ACK authorization value is now read at runtime from the isolated home, so no token literal is in evidence): compat, V-ROT, V-INC, V-RT, V-ACK, V-YAML 6/6 pass (logs/a-probe-final.log). With ids and hex values normalized, all six recorded outputs equal attempt 1's probe-out exactly. Compat on pristine d0103dc2 also ran (logs/a-probe-compat-pristine.log): no list or catalog key of pristine is missing on final; final adds only `application.*`, `baseline`, `mode`, `policy.appliedRevision`; catalog tool names equal (probe-out/compat-compare.txt). V-ACK: forged policy-ack POST trusted 404, LAN 401; never applied. V-RT: open_session frames 1 -> 1, LAN 403, foreign Host 403, no ACAO header.

## 4. t05 survivors outside todo-25 regions (pre-existing, wider than reported)

- Exhaustive, not sampled: gateway suite 14 survivors of 108 candidates on pristine d0103dc2 + anchor fix, the same 14 of 121 on final; engine suite 1 of 39 on both (omo-5.1.79-agent-isolation-t05.patch:156 negation-removal). Gateway survivors, all host/omo-bridge/agent-control.ts, which todo 25 does not touch: 161 boolean-flip, 198 boolean-flip, 201 boolean-flip, 231 boolean-flip, 975 boolean-flip, 978 equality-flip x2, 978 logical-flip x2, 978 negation-removal, 980 logical-flip, 980 negation-removal, 988 equality-flip, 988 logical-flip. The executor named 231, 978, 980, 988 (+ patch:156); 161, 198, 201, 975 and 978 negation-removal are new here. 198 flips a type annotation (`script?: true`), so it is equivalent and belongs in the spec's EQUIVALENT list; the others change behavior. `git blame`: lines 161-231 and 975-988 come from 3d7344f8 (todo 19); patch:156 is todo 5's t05 engine patch.
- Same seeds on pristine + anchor (logs/m-t05-pristine-seed*.log): 582908817 gateway 11/12 (988 logical-flip), engine 7/8 (patch:156); 765057836 gateway 11/12 (978 equality-flip), engine 8/8; 1925273775 gateway 10/12 (988 logical-flip, 231 boolean-flip), engine 8/8. All three fail on pristine as on final. The gateway sample is not the same mutant set as on final for the same seed, because the shuffle depends on the candidate count (108 vs 121); the exhaustive run above is the exact comparison.
- My fresh seeds on final fail only on these lines: gateway 2101469674 8/12 (198, 231, 978 equality, 980 logical), engine 1868450737 8/8; gateway 1078886903 11/12 (201), engine 1115060293 8/8; every hub.ts mutant sampled was killed.
- A 12-mutant gateway sample hits at least one of the 14 with probability 0.79, so `bun run test:mutation` (required before a dev merge) fails about 4 runs in 5 until they are guarded or declared equivalent.

## 5. Count

16 application guards + 1 unit case + 5 contract cases + 1 t05 guard = 23 new cases, 17 of them mutation guards = 74% (>= ceil(23 x 0.20) = 5). Confirmed.

## Gates on the final bytes (logs/)

| Gate | Result | Log |
| --- | --- | --- |
| tsc (`tsc --noEmit -p .`, 7.0.2) | exit 0 | g-tsc.log |
| whole unit suite (`bun scripts/test-split.ts unit`) | 6490 pass / 2 fail: T12 generate_image (8/0 alone) and bug-418 lab (same engine_hash_mismatch session-router-close.js on pristine and final, 7/1 each) | g-units.log, g-t12-alone.log, c418-*.log |
| plan QA + todo-25 files + t05 unit file | 144 pass / 8 fail; the 8 are agent-api.contract names of the known group; all 23 todo-25 cases pass | a-planqa.log |
| agent-tool-* contracts (7 files, E2r3) | 24 pass / 1 fail: agent-tool-provider-process, pre-existing flake (N9) | g-tool-contracts.log |
| policy-gate + registry with my zgw.10 engine | 2 / 0 | g-current-engine.log |
| agent-tool-engine (todo 2) | 5 / 0 | g-tool-engine.log |
| affected paths (todos 5, 18, 23, gateway-host) | 188 / 0 | g-affected.log |
| ownership x3 | 48 / 0 | g-ownership-x3.log |
| known group final / pristine d0103dc2 | 9 / 19 on both; the 19 names identical to each other and to the executor's | g-known*.log, g-known*.fails.txt |
| provider-process x3, final / pristine | 1 pass / 2 fail on each tree, same failure shape | g-provider-*-x3.log |
| mutation agent-tool-application, fresh seeds | 429762156 16/16; 30749900 16/16 | m-app-1.log, m-app-2.log |
| mutation agent-isolation-t05, fresh seeds | FAIL on pre-existing agent-control.ts lines only (section 4) | m-t05-1.log, m-t05-2.log |
| zigmini scan | see verify-attempt-2.json `gates.scan` and logs/scan-*.log | scan-*.log |

## Findings

- N1 resolved; N2 resolved; N5 count corrected and confirmed.
- N4' (low, pre-existing, not todo 25, but release-relevant): 15 t05 survivors (section 4) in todo 19 code and the todo 5 engine patch. They make `bun run test:mutation` fail about 79% of the time. Owner: todo 19 (agent-control.ts guards; add agent-control.ts:198 to EQUIVALENT) and todo 5's engine patch guard for patch:156. They must be guarded before the wave-5 dev merge, which requires `bun run test:mutation` (AGENTS.md), and at the latest before todo 30's final gate. Recommended: a separate guard-fix task on the wave-5 landing branch, not a todo-25 attempt.
- N9 (medium, pre-existing, not todo 25): test/contract/agent-tool-provider-process.contract.test.ts "a real engine process sends provider-native variants ..." is nondeterministic on d0103dc2 and final alike (1/3 pass each, plus 1 failure in the gate run): an extra main-stream Claude SDK request with an empty tool list lands in a turn's window (lines 250 and 255). Todo 25 changes nothing this test imports (enginePolicy and withSessionBaseline are unchanged; tool-delivery.ts only gains policyApplication). It is not in test/timing-sensitive.json, so `bun run test:all` can fail on it. Owner: the owner of that contract (todo 9 provider lane) or the orchestrator before the wave-5 dev merge.
- I1 (info): X5 (agentRuntime without the omo-ready check) survives every test; on the reachable paths the Hub clears `rt.sessionId` on disconnect (attempt-1 N6, V-INC shows `session:"none"` while disconnected), so I do not claim it as a gap.
- L1 (low, style): the /runtime contract checks none and unknown with `toMatchObject`; the t05 guard pins both exactly.
- Unchanged from attempt 1 and not todo 25's: N3 (owner-add widening, operator decision before todo 26), N6 (no_session/stale wording for todo 26).

## Cleanup

- Slot discipline: every heavy command ran through ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts in the foreground of its chain with a perl alarm, clean env, one command per slot. Mutation slots are exclusive, so two of my waiting mutation launchers starved my own test chain; I stopped those two waiting launchers (they had not started their commands; logs kept as *.aborted-1.log) and re-ran both steps later in chain D. No step was skipped.
- Disk free stayed between about 70 and 74 GiB (lowest 73852132 KiB at the end); fseventsd RSS 11-20 MB, CPU waits at most 18 s; no stop condition.
- No process of mine is left. ~/.zigmini was written only by the slot launcher (heavy-slots) and the scan; ~/.zigmini/data was never opened; production gateway: only the scan's read-only revision check. No real network tool, tailscale CLI, ~/.Trash or /usr/bin/trash was used.
- The scratch root ~/Developer/zigmini-gateway-wt/t25-verify2-root is removed after the scan (absolute-path check in the final log line of verify-attempt-2.json `cleanup`).
