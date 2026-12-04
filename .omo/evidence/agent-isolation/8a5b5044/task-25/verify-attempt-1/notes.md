# Todo 25 independent verification, attempt 1 (gateway work 8a5b5044)

Verifier: senpi-task st_01a23f0c, Claude Opus 5.5 (claude-opus-5-5). Verify only: no product or test file in the worktree was edited, nothing committed or pushed.

## Bytes

- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25, branch feat/agent-isolation-8a5b5044-w5-t25, HEAD d0103dc2, 16 changed files uncommitted. sha256 of all 16 equal doneclaim.json `sourceSha256` (0 mismatches).
- My trees (scratch, ~/Developer/zigmini-gateway-wt/t25-verify1-root/trees): `headg` = git clone at d0103dc2 (pristine); `finalg` = headg + the 16 files copied from the worktree (0 hash mismatches against doneclaim, `diff -rq` against the worktree excluding node_modules/.git/.omo empty); `ffg` = headg + the 4 new test files only (fail-first); `qag`/`qah` = finalg/headg + my probe; `t05p` = headg + only the B-t25-1 anchor line; `b3f` = finalg + a survivor probe; `hubmut/*` = qag with one hand mutant each.
- node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules into each tree; bun.lock and package.json sha256 equal to the worktree's.
- Engines (own, outside $TMPDIR): contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a, same key as the executor) built offline from the shared read-only stock 5.1.79 with the executor's build script; E2 revision 3 (5.1.79-zgw.3) from the same stock + `git archive 5a774c7f host/omo-check/patches`. Shared engine digest before/after both builds: 253e8d12... unchanged (logs/shared-engine-digest.log). Every heavy log records my engine digests pre/post; the contract engine changed once, during the first unit run, by the contract-engine fixture's own prepare step (rpc-mode.js, `.omo-engine-prepared`, `last-used`), then stayed fixed.

## Executor claims

| Claim | Verdict | Evidence |
| --- | --- | --- |
| Tool list adds `mode`, `baseline`, `application`, `policy.appliedRevision` from `policyApplication` via `Hub.agentToolApplication`; applied only with the activate ACK of the exact revision/content under the live binding; install-only, another open's ACK, earlier gateway row, no live binding, rotation never count; modelOrigin never read | CONFIRMED (behavior) | executor guards and contracts rerun green; my wire probes V-ROT (real rotation), V-INC (disconnect + reopen with the previous binding's ACK row -> `stale`/`unknown`), V-ACK (held activate) and V-YAML (other-digest install) never show `applied`; no added line reads `modelOrigin` (1 grep hit, a doc comment) |
| Catalog `all[]` with addable/baseline/not_offered/blocked/unsupported via `toolContract()` | CONFIRMED | logs/catalog-states.json: 97 rows = 7 addable, 78 not_offered, 4 unsupported (T054-T057), 4 baseline, 4 blocked |
| `GET /api/agents/:id/runtime` (definition SHA, SHA at open, applied skills), never opens a session; parsing shared with the menu filter | CONFIRMED (behavior), test gap (N1) | V-RT: open_session frames 1 -> 1 across both GETs, B answers only its own values, LAN 403, foreign Host 403; `appliedSkills` now calls `agentSkillsReport` (hub.ts:3334-3336) |
| One-step `/internal/agent-tools/policy-ack` route and bridge constant removed; resume tests ACK install then activate | CONFIRMED | route absent from `AGENT_TOOL_INTERNAL_ROUTES`; wire POST answers 404 (trusted) / 401 (LAN); the remaining writers of a session ACK are only `pushSessionPolicy` and the production deliverer (tool-delivery.ts:488-492, 604-608), both fed by the bound engine command |
| Two tests changed to the new contract, not weakened | CONFIRMED | agent-tool-client-origin D8 pin: still an exact sorted key-list `toEqual`, now with `baseline`, `mode` (stricter); agent-web source pin: the same predicate `entry.state === "ready" \|\| entry.state === "missing_resource"` retargeted from `report.skills` to `report.items`, the behavioral `allowedAgentCommands` assertions unchanged; agent-tool-resume: every former HTTP `policyAck` assertion has an equivalent ledger assertion (`toEqual({revision:1,state:"applied"})`, `toThrow("policy_conflict")`, bare calls throw on failure) |
| Fail-first 20/20 + 3 contracts on d0103dc2 | CONFIRMED | logs/fail-first.log: 0 pass / 20 fail; the 3 contracts fail at `mode`/`baseline`/`application` being undefined, not at setup |
| 21 new cases, 17 guards, 81% sentinels | MINOR MISCOUNT (N5) | the guard file has 16 GUARDS; new cases = 16 + 1 unit + 3 contract = 20 (my fail-first and plan QA runs list exactly 20); sentinels 16/20 = 80% (>= 20%) |

## Gates on the final bytes (logs/)

| Gate | Result | Log |
| --- | --- | --- |
| tsc | exit 0 | g-tsc.log |
| whole unit suite (`bun scripts/test-split.ts unit`) | 6489 pass / 2 fail: T12 generate_image (order-dependent, passes alone) and bug-418 lab (engine_hash_mismatch session-router-close.js) - the same two as the executor | g-units.log, g-t12-alone.log, c418-*.log |
| plan QA command + todo-25 tests | 116 pass / 8 fail; the 8 are agent-api.contract known-group names; all 20 todo-25 cases pass | g-planqa.log |
| agent-tool-* contracts (9 files incl. agent-tool-application) | 2 fail = policy-gate and registry, which need the current engine; with AGENT_TOOL_ENGINE_SOURCE = my zgw.10 engine 2 pass / 0 fail | g-tool-contracts.log, g-current-engine.log |
| agent-tool-engine (todo 2) | 0 fail in every file | g-tool-engine.log |
| affected paths (todo 5 agent-control-native, todo 18 work-watch/work/stop, todo 23 tool-permission/read-engine, gateway-host) | 188 pass / 0 fail | g-affected.log |
| ownership x3 | 48 pass / 0 fail | g-ownership-x3.log |
| known-failure group final | 9 pass / 19 fail; the 19 names identical to the executor's g-known.fails.txt | g-known.log, g-known.fails.txt |
| known-failure group pristine d0103dc2 | 9 pass / 19 fail; the same 19 names as final (g-known.fails.txt = g-known-pristine.fails.txt) | g-known-pristine.log, g-known-pristine.fails.txt |
| mutation agent-tool-application, fresh seeds | seed 1597603820 16/16; seed 408038483 16/16 | m-application-1.log, m-application-2.log |
| mutation agent-tool-request (re-anchored), fresh seed | seed 1825169083 20/20 | m-tool-request.log |
| mutation agent-isolation-t05 (region list extended by todo 25), fresh seeds | FAIL: gateway seed 1925273775 9/12 (survivors hub.ts:3348 - todo-25 code - and agent-control.ts:980 x2 - todo 19); engine seed 434049263 7/8 (survivor t05.patch:156, pre-existing) | m-t05.log |
| zigmini scan (`~/.bun/bin/zigmini scan <copy> --scope tracked`, temporary GIT_INDEX_FILE with every changed and untracked file, the task-25 evidence incl. this folder and the 4 untracked mutation JSONs) | scan-1 total 1 (authorization: the fixed harness test token in my evidence copy of the probe; redacted in the copy); scan-2 exit 0, didScan true, total 0, revision 6 verified, 134 files staged (118 evidence), worktree index unchanged; scan-3 re-run after this line | scan-1.log, scan-2.log, scan-3.log |

## Findings

- N1 (medium, blocking): the new `Hub.agentSkillsReport` (src/hub.ts:3340-3353) is a todo-25 region (todo 25 added `private async agentSkillsReport(` to test/unit/agent-isolation-t05.guards.ts:144) with unguarded behavior. All 13 t05-spec mutants in it, run one by one (logs/b3-hub-final.log): 6 survive the t05 gateway guards (3344 statement-deletion of the `ready` check, 3345 two logical flips of the report validation, 3348 two equality flips of the `appliedSha`/`manifest` mapping, 3352 literal swap of the failure state `unknown`), and the todo-25 guards kill none of the 13 (they never call the Hub). None is equivalent for `/runtime`: each changes `skills.state`, `appliedSha` or `manifest` in its answer. The committed contract only checks a ready report with a manifest, so `not_ready`, `unknown`, malformed entries and `appliedSha` are never asserted. Effect on the gate: my fresh t05 seed sampled hub.ts:3348 and the run failed; `bun run test:mutation` (required before a dev merge) fails whenever a seed samples one of these. Fix owner: todo 25 (add guards or contract cases for the `/runtime` skill states and fields; no product change needed).
- N2 (low, non-blocking): `Hub.agentToolApplication` and `Hub.agentRuntime` wiring (rotation flag, live-binding/omo-ready/durable checks) is outside every mutation region and the committed tests prove rotation only on the pure function. Hand mutants (logs/hub-mutants.log, probes/hub-mutants.ts.txt): all 6 survive the executor's todo-25 unit + contract tests (20/0 each). M1 `rotating: false` in agentToolApplication and M2 `agentRuntime` ignoring `rt.rotating` are real behavior changes (a rotating session would show `applied` / `/runtime` `open`) and are killed only by my V-ROT wire probe. M3 (isLive dropped), M4 (omo-ready dropped), M5 (durable check dropped), M6 (rotating-without-sessionId dropped) also survive my probes; in the reachable paths I drove they are redundant with the Hub clearing `sessionId`/`toolBinding` on disconnect and rebind, so I do not claim them as defects. My wire probes V-ROT and V-INC show the current behavior is right; they are worth committing as regression cases.
- N3 (medium, non-blocking for todo 25; cross-todo): B-F01 scope, see verify-attempt-1.json `bF01`. The owner-add path `ownerGrant` only knows AGENT_TOOLS (tool-permissions.ts:1080-1081 -> tool-catalog.ts:406-407 `tool_not_found`), so todo 26's "권한 목록에 thread_close·thread_archive를 ... 허가·회수할 수 있게" (plan:561) has no owner-add API today; held-call cards are the only grant path for the 78 `not_offered` tools.
- N4 (low, pre-existing, not todo 25): t05 guard gaps in todo 19's late-binding code and the t05 engine patch survive on pristine d0103dc2 + the anchor fix only (logs/b2-pristine.log, logs/b3-pre-pristine.log): agent-control.ts:978 equality-flip x2, :980 logical-flip and negation-removal, :988 equality-flip, omo-5.1.79-agent-isolation-t05.patch:156 negation-removal. Wider than B-t25-2 (which named only :978). Owner: todo 19 / todo 5 engine patch / todo 30.
- N5 (low): evidence miscount, 16 guards and 20 new cases (not 17 and 21); ratio 80%.
- N6 (low, non-blocking): during an engine disconnect the Hub clears `rt.sessionId`, so the list says `no_session` although the native session may still exist; a one-step `revision` ACK row (unmanaged engine) shows the per-session state `stale` although the type comment reserves `stale` for another open's binding (agent state is `unknown` either way). Neither shows `applied`; todo 26 wording should not read `no_session` as "no session exists".
- N7 (info): `/runtime` has the same posture as every `/api/agents` route: trusted listener only (LAN 403), Host guard (403), no Origin check and no `Access-Control-Allow-Origin` (a cross-site page can trigger the GET but cannot read it; the GET only reads the engine's skill report). It returns only the addressed agent's values.
- N8 (info): no catalog concept "deprecated" exists; the 5.1.79-removed T054-T057 are `unsupported`, role/internal tools `blocked`; acceptance satisfied by those two states.

## Executor bugs

- B-t25-1 CONFIRMED: on pristine the old anchor occurs 0 times and the new one once (agent-control.ts:975, the same `bindFrom` function); `git log -S` shows 3d7344f8 (todo 19) changed the signature. The new anchor targets the same rule.
- B-t25-2 CONFIRMED pre-existing and wider (N4).
- B-t25-3 CONFIRMED: bug-418 lab fails with engine_hash_mismatch session-router-close.js on pristine and final alike (c418-pristine.log, c418-final.log): 7 pass / 1 fail on each tree, same error line.

## Cleanup

- No process of mine is left (ps for my root, probe and script names: 0). Every heavy command ran through the slot launcher with a perl alarm; logs carry pre/post free disk (lowest 79151804 KiB, about 75 GiB) and fseventsd CPU/RSS (RSS 11-15 MB throughout; CPU waits 0 s).
- Gateways and engine fixtures in the probes are stopped by the harness and each probe test asserts its temp home is gone.
- The shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine was only read (digest unchanged, logs/shared-engine-digest.log). ~/.zigmini was not written except what `zigmini scan` and the slot launcher do (security-scan cache, ~/.zigmini/heavy-slots); ~/.zigmini/data was never opened. Production gateway: only the scan's read-only revision check.
- Scratch root ~/Developer/zigmini-gateway-wt/t25-verify1-root (trees, engines, logs, probes) is kept for the orchestrator to re-run; nothing in the worktree except this evidence folder was written. Removal is a separate owner decision (own garbage only, absolute-path check).
