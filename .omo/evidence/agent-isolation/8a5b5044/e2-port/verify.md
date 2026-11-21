# Agent isolation 8a5b5044: E2 port, steps 3-6 (verification)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port, branch feat/agent-isolation-8a5b5044-e2port, HEAD 5968833b, uncommitted (no commit made). Per-run table with exit codes and durations: runs.json; logs: logs/ (home shown as ~, temp as $TMPDIR).

## E2 engine source check (before use)

- E2 source: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw.
- Shipped manifest host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json: sha256 6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435, revision 1, 14 patches, 91 files.
- All 91 files of the E2 tree equal patchedSha256: 0 missing, 0 mismatches. `omo --version`: `omo 5.1.79 (engine: senpi 2026.11.18-3)`.

## Run environment

Every heavy command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> ZGW_CONTRACT_ENGINE_CACHE=<cache> env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, foreground, one command per slot, `df -k ~` before each (lowest free 81.7 GiB, never below 15 GiB).

ZGW_CONTRACT_ENGINE_CACHE (added to the list): keeps scripts/test-split.ts and scripts/mutation-run.ts on the owned E2 tree, so the other work's $TMPDIR/zgw-contract-engine cache is neither read nor rebuilt. First value: the E2 engine folder itself. The engine guards in test/fixtures/engine/compaction-original/lab.ts, test/unit/engine-5179-patched.ts and test/unit/engine-5151-thinking-scope.guards.ts require the path to contain "zgw-contract-engine", so from test-all-r2 on the value was $TMPDIR/zgw-e2verify-cache/zgw-contract-engine, a symlink to the same E2 engine folder (removed afterwards; the engine folder is kept).

The worktree had no node_modules, so `tsc` was missing for `bun run test:all` (first attempt exit 127, logs/test-all.log is the later run). `bun install --frozen-lockfile --ignore-scripts` added the 5 locked dev dependencies (node_modules is ignored by git); moved to the Trash at the end.

## Step 3 results

| Run | Command | Result |
|---|---|---|
| qa-t01 | bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts | exit 0, 85 pass / 0 fail |
| qa-t02 (before fix) | bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts | exit 1, inproc 20 pass / 2 fail (T06 guards, Q10/Q12) |
| qa-t02-r2 (final) | same | exit 0, inproc 22/0, authority boundary 9/0, total 40 pass / 0 fail |
| qa-t03 | bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts | exit 0, races 17/0, resume 6/0, origin 8/0 |
| qa-t04 | bun test test/unit/agent-files.test.ts test/contract/agent-api.contract.test.ts test/contract/agent-control-native.contract.test.ts | exit 1, 26 pass / 8 fail (agent-api, HTTP 503; pre-existing, see A) |
| qa-t05 | bun test test/unit/agent-control.test.ts test/contract/agent-control-native.contract.test.ts | exit 0, 44 pass / 0 fail |
| qa-t06 (before fix) | bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts | exit 1, same 2 inproc failures |
| qa-t06-r2 (final) | same | exit 0, 5 pass / 0 fail (inproc 22/0, boundary 9/0) |
| isolation-units (before fix) | bun test test/unit/agent-isolation-t03/t04/t05.test.ts | exit 1, 67 pass / 1 fail (QA-T05-A MCP discovery) |
| isolation-units-r2 (final) | same | exit 0, 68 pass / 0 fail |
| tsc | bunx tsc --noEmit | exit 0 (also passed as the first step of test-all-r2) |
| test-all-r2 (final) | bun run test:all | exit 1: tsc ok; unit 5604 pass / 2 fail (Q07-T8, Q07-T11, known) + 4 alone files 66/0; the contract half did not start (`&&`) |
| test-contract (final) | bun scripts/test-split.ts contract | exit 1: shared 284 pass / 20 fail (97 files) + 3 alone files 17/0 |

The call-path set (git grep: files importing or exercising test/fixtures/agent-tool-engine.ts, test/fixtures/contract-engine.ts, the baseline/candidate manifests, agent-control.ts, the t02/t03/t05 patch names, contractEngineRoot or ENGINE_SOURCE, and their importers) reaches test/contract/harness.ts and therefore the whole unit and contract suites, so the full test:all halves were run instead of a hand-picked subset. The QA cases (QA-T02-*, QA-T03-*, QA-T05-*, QA-T06-*) are tests inside these runs; all pass in the final tree except the classified failures below.

### Failures caused by the port, fixed (test harness only, no product or patch change)

1. test/unit/agent-isolation-t06.guards.ts, "t06 clone: a candidate patch the baseline already carries": the guard still named omo-5.1.51-rpc-port.patch. That name is not in the E2 baseline, so the refusal under test never fired and the clone failed later at the candidate hash check (engine_hash_mismatch:.../main.js). Fix: the E2 baseline's patch omo-5.1.79-rpc-port.patch (patches[0] of the baseline manifest). The refusal now fires before any copy.
2. test/contract/agent-tool-engine.contract.inproc.ts, Q10/Q12 Cursor bridge: in 5.1.79 core/cursor-exec-bridge.js runs each call on the session's prepared tool host and calls options.getExecutionScope() (and passes options.openBatchStore). The test built the bridge with the 5.1.51 option set, so piEdit threw `options.getExecutionScope is not a function` before the preflight under test ran. Fix: pass the two options exactly as the engine's own wiring does (core/cursor-exec-bridge-session.js): `getExecutionScope: () => agent.getExecutionScope?.() ?? agent.executionScope`, `openBatchStore: () => agent.batchStoreFactory()`. Both the wired-preflight denial and the missing-preflight fail-closed assertions are unchanged and pass.
3. test/unit/agent-isolation-t05.guards.ts, QA-T05-A MCP harness: E2's MCP extension keeps the skill reveal state per execution scope in a WeakMap keyed by ctx.sessionManager (mcp/index.js contextKey, mcp/skill-reveal.js). The harness made a new sessionManager object for every event, so the /skill:a input looked up an empty scope and revealed nothing (actual [] vs [["mcp_alpha_t"]]). On E1 the state was not scope-keyed, so this did not show. Fix: one sessionManager object per session id, as the engine keeps per session. The assertions are unchanged.

sha256 after the fixes: agent-tool-engine.contract.inproc.ts 9d45b412bb3e2926ee5d47fd5db98fb1ed05fd2155ad020e4eedbce7c06da7ab, agent-isolation-t06.guards.ts 52c7b2bfdc619da05047513b7e4b61d9c53ec8ac05c52a1a6772d1686fe84b1d, agent-isolation-t05.guards.ts 5f0914b0d0eb5b56dc65858115117cd2f12578eecc14df65bd5590333ab50765. No skip, timeout change or sleep added. The three patches, the manifests and product code are unchanged by steps 3-6.

### Failures not caused by the port (compared)

A. 19 contract tests fail with `agent_authority_unsupported` (Hub gate of todo 2: the shipped contract engine has no `agent_tool_authority_binding` capability; that capability comes from the test-only t02 candidate patch, and the shipping manifest is todo 30): agent-api 8 (HTTP 503 on /api/commands), agent-collaboration-gaps-restart Q-10 x4, agent-maintenance 1, agent-session-resume 1 ("stale QA 11/12/13"), attachment-flow 5 (Q06, J01-ux/isolation/traversal/revoke).
   - E1 integration 6f449242 (clean git archive, E1 engine ~/.zigmini/omo/5.1.51-zgw.8 read only as ZGW_OMO_BIN and AGENT_TOOL_ENGINE_SOURCE): the same 19 tests fail, 13 agent_authority_unsupported lines (logs/cmp-e1-6f449242-contract6.log; qa-t04 alone: logs/cmp-e1-6f449242-qa-t04.log, the same 8).
   - Clean origin/dev 1562eb52 (git archive, ZGW_OMO_BIN = the same E2 engine): the 5 files pass, 27 pass / 0 fail (logs/cmp-dev-1562eb52-contract6.log; qa-t04: 34/0).
   - Conclusion: pre-existing on the integration branch since todo 2 (already recorded in todo 4's doneclaim for agent-api), identical on E1 and E2, absent on dev. Not caused by the port.
B. Q07-T8, Q07-T11 (test/unit/agent-collaboration-tool-permission.guards.ts): the known failures of this base, fixed separately on the integration branch (10d8cfe6). Not touched.
C. test/contract/agent-tool-registry.contract.test.ts "every tool the real engine E1 registers maps to exactly one catalog route": NOT FIXED, needs a plan-owner decision. The port pointed the test's hash check at the compat pin (manifestOf(5.1.79)), so it now runs on E2; the first assertion compares each tool's ToolInfo keys with test/unit/agent-isolation-t01.registry.json, which records E1 (5.1.51-zgw.8). E2 tools carry two more keys, renderCall and renderResult. The later assertions (names, labels, exposure, sources, dispatch identities, catalog routes) did not run, so the wider E2 registry difference is unknown. On E1 6f449242 the test passes (in cmp-e1-6f449242-contract6, 9 passing tests include it); on origin/dev the file does not exist. Re-recording todo 1's registry fixture (and any catalog routing it may need for new 5.1.79 tools) is todo 1 content outside the t02/t03/t05 port; the port notes listed it as a known risk. Options: (a) assign a todo-1 E2 re-record (dump E2's registry, update t01.registry.json and, if routes are missing, the catalog), (b) have this port lane do it with an explicit scope extension.

Side effects of the contract run in the worktree, reverted: the tracked .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl (rewritten by agent-collaboration-read-engine.contract.test.ts; restored to HEAD, the rewritten copy is in the Trash) and the untracked .omo/evidence/attachments-293/runtime/model-logs/ (9 files from test/fixtures/attachments/runtime/world.ts; moved to the Trash).

## Step 4: mutation (fresh random seeds, final tree)

See mutation.md: t02 32/32, t03 16/16, t05 gateway 12/12 + engine 8/8, survivors 0.

## Step 5: scan

`GIT_INDEX_FILE=$TMPDIR/zgw-e2verify-scan-index git -C <wt> read-tree HEAD; GIT_INDEX_FILE=<same> git -C <wt> add -A; GIT_INDEX_FILE=<same> ~/.bun/bin/zigmini scan <wt>` (temporary index: HEAD + all 30 changed/untracked paths of the worktree, evidence included; real index sha256 unchanged) -> exit 0:

```
SECURITY_FINDING_COUNTS {"total":0,"byRule":{}}
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"allowedRepo":0,"hashes":16}
```

Run again after the final evidence writes (same result, see doneclaim.json). No scanner rule, allowlist or baseline was touched; only the read-only baseline revision GET was made.


## Registry re-record on E2 (todo 1 fixture vs E2), 2026-11-21

Brief: record E2's tool registry the way todo 1 did, diff it against test/unit/agent-isolation-t01.registry.json, and update the fixture only if the sole difference is display-only ToolInfo keys.

- E2 hash check: verifyHashes(<E2 source>, manifestOf("5.1.79"), "patchedSha256") passed, 91 files, revision 1.
- Recording: a scratch copy of test/contract/agent-tool-registry.contract.test.ts (same engine clone, isolated home, dump extension and MCP fixtures; assertions replaced by a JSON write), run once through `bun run heavy test` with AGENT_TOOL_ENGINE_SOURCE=<E2 source>: 1 pass, dumps session_start 76 / mcp_inventory 82 (with probe), processesLeft 0. The scratch test and its output went to the Trash.
- Full diff: registry-diff.md. E2 registers 81 tools (E1 82): removed thread_bind, thread_unbind, thread_rebind, thread_bindings (all four in the audited 93, routed adapter on E1); added js_kernel_guard, thread_close, thread_archive (exposure eval, no dispatch identity, not in the 93, no catalog row: opaque); exposure changed on 26 common tools (13 direct->search, 13 search->eval); labels, sources, dispatch identities and catalog routes of the 78 common tools are unchanged; ToolInfo gains renderCall, renderResult and evalOnly (git grep in src/ and host/ finds no reader).
- Decision: STOP branch. Tools were added and removed and exposures changed, so the fixture, catalog and tests were left unchanged (the registry contract test still fails on E2, as in section C). The 93-tool contract is a plan item for main; with E2 the T01-H count would see 15 audited names absent from the real registry instead of 11, and three engine tools would be opaque.
- Not run because the fixture did not change: fail-first on old/new fixture, broken-route check, mutation.
- Scan: `GIT_INDEX_FILE=<temp> git -C <wt> read-tree HEAD; GIT_INDEX_FILE=<temp> git -C <wt> add -A; GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <wt>` (temporary index: HEAD + 32 changed/untracked paths, evidence included; real index sha256 unchanged; temporary index moved to the Trash) -> exit 0, `SECURITY_FINDING_COUNTS {"total":0,"byRule":{}}`, summary complete, baseline revision 6, verified. Run again after this line was written: same result (doneclaim.json RegistryReRecordE2.scan).
- Cleanup: created 3 (scratch recorder test, scratch output directory, temporary scan index; plus a second scan index for the re-run), all moved to the Trash; left 0. The tracked f3-receipts.jsonl was not touched (git status clean for .omo/evidence/agent-collaboration-292).
