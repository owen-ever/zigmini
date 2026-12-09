# Agent isolation 8a5b5044: E1 -> E2 port of todos 2, 3, 5 (steps 1-2)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port, branch feat/agent-isolation-8a5b5044-e2port, base HEAD 5968833b (parents 6f449242 = E1 integration, 1562eb52 = origin/dev with work 383c012a). Decision: plan line 107, main command_seq 42. Order change: main command_seq 52 (steps 1-2 only, no heavy command; steps 3-6 wait for main).

## Step 1: E2 engine source

E2 source (AGENT_TOOL_ENGINE_SOURCE): `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`. Kept for todos 7-12; nothing under ~/.zigmini was written or used as the base.

Build method: the repository's own contract-engine tool (test/fixtures/contract-engine.ts buildContractEngine: src/engine/install.ts installStock = `bun add --exact --ignore-scripts omo-ai@5.1.79` from the npm registry, then buildPatched = the 14 patches of host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json applied by src/engine/apply-patch.ts, both hash sets verified, relative symlinks, ZIGMINI-MODIFIED.md). Command, run in the worktree at 5968833b in a clean environment:

```
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  ZGW_CONTRACT_ENGINE_CACHE=~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine \
  perl -e 'alarm shift; exec @ARGV' 600 bun test/fixtures/contract-engine.ts
# exit 0: CONTRACT_ENGINE ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw/node_modules/.bin/omo
```

The cache key 6ba5b04bd562aab0 is the first 16 hex of the sha256 of the shipped manifest (6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435), the same key as the other work's cache $TMPDIR/zgw-contract-engine/5.1.79-6ba5b04bd562aab0 (read only, never changed).

Independent checks (this session):
- manifest omo-5.1.79-gateway-port.manifest.json: revision 1, 14 patches, 91 files, upstream omo 5.1.79 / senpi 2026.11.18-3.
- all 91 files: E2 tree = patchedSha256, the stock tree next to it (…/omo/5.1.79) = originalSha256, and byte-equal to the other work's cache: 0 mismatches.
- `omo --version` of E2: `omo 5.1.79 (engine: senpi 2026.11.18-3)`.
- 13 symlinks in E2, 0 absolute, 0 resolving outside the tree.
- After all step-2 checks: E2 source files still match both manifests (0 changed).

## Step 2: port method

For each patch in order (t02, t03, t05) and each target file, `git merge-file` with base = E1 stage k-1, other = E1 stage k (the 5.1.51 isolation patch applied by src/engine/apply-patch.ts), current = E2 stage k-1. E1 = ~/.zigmini/omo/5.1.51-zgw.8 (read only, the old E1 source). Conflict blocks were then resolved by meaning (below), and each new patch is the unified diff E2 stage k-1 -> stage k. Replaying the three new patches from E2 with the repository applier gives exactly the resolved stage texts (12/12 file results equal).

| Patch | Targets | Merge result | E1 hunks | E2 hunks | sha256 |
|---|---|---|---|---|---|
| omo-5.1.79-agent-isolation-t02.patch | agent-session.js, permission-system/dispatch.js, rpc/connection-handler.js, rpc/host-capabilities.js, main.js | clean, 0 blocks; added/removed lines identical to E1 | 10 | 10 | 0094ad4c3d2789019efdcb874a1e47494cc37587b9094ccc266a4b168f00c91d |
| omo-5.1.79-agent-isolation-t03.patch | agent-session.js, rpc/connection-handler.js | 1 block (connection-handler.js) | 6 | 6 | 1b1b0d661f115161b2974ced0cf16f3b890561a28444ca4eb522a27b86819bd3 |
| omo-5.1.79-agent-isolation-t05.patch | skill-access.js, mcp/skills.js, mcp/index.js, mcp/skill-reveal.js (new target), agent-session.js | 7 blocks (mcp/index.js 3, agent-session.js 4) | 12 | 13 | adbb44ee5914e659c64f16f77db535b368f571d46b8b837510fca375e0bf0744 |

The block counts equal main's numbers from 383c012a (t02 0, t03 1, t05 7 in 2 files).

## Overlap with 383c012a's omo-5.1.79-agent-tool-authority.patch

Of the four overlap files, t02/t03/t05 touch three (agent-session.js, permission-system/dispatch.js, rpc/connection-handler.js); none touches senpi-codemode eval-tool.ts, so that file needs no resolution.

- agent-session.js (t02, t03, t05): t02 and t03 extend the authority patch's own methods (applyAgentToolPolicy, the held-call recording, executeAgentToolOperation, acceptAgentToolContinuation). All their hunks merged cleanly onto the 5.1.79 authority port; the identifiers they use exist in E2 (isDeepStrictEqual import, SessionManager getEntry/getLeafId/getBranch/getEntries/appendCustomEntry, _emitEntryAppended, _findAgentToolEntry, AGENT_TOOL_STARTED_ENTRY, _agentToolRunning). No logic is duplicated: the authority patch provides registerExternalPermissionAuthority / the held-call ledger and t02/t03 only add the binding fence, inspect and the binding checks on top. t05's 4 blocks are upstream refactors, see below.
- permission-system/dispatch.js (t02): clean merge; t02 adds the managed binding functions after the authority patch's imports and changes the policy revision floor (`< 1` -> `< 0`) on the same line in E2. The patched file still imports only node:crypto and ./types.js (the t02 guards load it alone with types.js).
- rpc/connection-handler.js (t02, t03): t02 clean (capability `agent_tool_authority_binding`, zgw.agent_tool_policy options, zgw.agent_tool_activate). t03's one block: see resolution 1.

## Conflict resolutions

1. t03, connection-handler.js, zgw.agent_tool_resume admission. 383c012a's 5.1.79 port added the fourth argument of 5.1.79's handleClientInput (`{ interactiveUser: false, connectionOrigin: turnOrigin() }`, the client of the admitted continuation); t03 replaced `output` with its `answer` wrapper (the admission's response frame carries operationId, continuationId, accepted, duplicate, recovered). Resolution: keep both, `{ output: answer, promptCalls }, { interactiveUser: false, connectionOrigin: turnOrigin() }`. Meaning check: 5.1.79 handleClientInput still answers through io.output with `{ id, type: "response", command, success, data }` (it only adds data.turnId and the client argument), and ClientAdmissions.record(clientMessageId) still exists, so the wrapper and t03's duplicate path keep their meaning.
2. t05, agent-session.js imports. Upstream added formatSkillReferenceBody and SKILL_INLINE_BUDGET_CHARS to the skill-invocation import; t05 extended the skill-access import. Resolution: the E2 skill-invocation line and t05's skill-access line.
3. t05, agent-session.js _expandSkillTokens start. Upstream removed unloadedTokens/skippedSkillNames (the skill cap became an inline budget with reference bodies). Resolution: only t05's binding lookup is added; the removed upstream variables stay removed.
4. t05, agent-session.js before the duplicate check. Upstream rewrote the comment of the duplicate path (debug log). Resolution: t05's bound/not_applied check first (as on E1), then the new upstream comment. t05's digest check after readSkillFileChecked and the SkillBindingError rethrow in the catch merged cleanly; the inline budget and reference bodies apply to bound skills as to any skill.
5. t05, agent-session.js _buildRuntime. Upstream moved runtime construction into bootstrapRuntime (runtime/bootstrap.js builds the ExtensionRunner with extensionsResult.eventBus). Resolution: upstream's bootstrapRuntime block, then t05's SKILL_BINDING_EVENT subscription on this._extensionRunner.eventBus right after `this._extensionRunner = runtime.extensionRunner;` (same bus object as on E1; runner.js still exposes eventBus).
6. t05, mcp/index.js imports. Upstream moved the control inventory to control-inventory.js and the skill reveal to skill-reveal.js. Resolution: upstream imports plus t05's skill-access import; safeEventBusOn is imported from wrap.js again (it still exports it).
7. t05, mcp/index.js control-inventory block. Upstream replaced the inline request/wire-status subscriptions with `forwardMcpControlInventory(...)` (per attached scope). Resolution: keep upstream's call (renamed disposeInventoryForwarding), add t05's skillBindings map and SKILL_BINDING_EVENT subscription, and compose disposeControlInventory = forwarding dispose + skill-binding unsubscribe, so all three teardown sites (session_shutdown both branches, session_extensions_removed) still drop the binding listener. No extra guard: the forwarding dispose is idempotent and the bus unsubscribe is emitter.off (idempotent).
8. t05, mcp/index.js before_agent_start. Upstream moved the per-turn declaration parse into skillReveal.startTurn(scope, skills) (per scope). Resolution: t05's binding lookup and bound-skill filter as on E1, and the same condition `skills.length > 0 || (binding !== undefined && !preview)`, so a bound session with no bound skill still resets its scope's revealable skills; the call becomes startTurn(contextKey(ctx), skills, binding).
   New target mcp/skill-reveal.js (not in the shipped manifest): startTurn takes the optional binding and passes it to parseSkillMcpDeclarations(skills, binding) (t05's bound declaration read, unchanged in mcp/skills.js). Without it the bound session would read live, unbound declarations: the E1 behavior requires this forwarding.

Raw conflict blocks (git merge-file -L E2 -L E1base -L E1patched) are in conflict-blocks.md.

## Fixture and test updates (no product code)

- test/fixtures/agent-isolation-baseline.manifest.json: now the shipped 5.1.79 manifest revision 1, verbatim, plus "about" (sha256 66264356b7294aa410db9c990c7e67ac11bb93f574f9b3ae2e88148c8b0214bf). Same file name, so the tests and mutation copy lists that name it are unchanged.
- test/fixtures/agent-isolation-candidate.manifest.json: revision 2, base = that baseline, patches omo-5.1.79-agent-isolation-t02/t03/t05, 9 files; originalSha256 = E2 patched (revision 1) hash, patchedSha256 = after the three patches; every file the baseline lists has candidate originalSha256 = baseline patchedSha256 (0 mismatches). sha256 a13fee82c83ba9bedd2d02cd6a06f14a6377d00a7f92540d598180d98525e17b.
- test/fixtures/agent-tool-engine.ts: verifies the baseline's patched hashes on the source first, refuses a candidate patch already in the base or missing, then clone, candidate original hashes, candidate patches only, candidate patched hashes (unchanged order and checks; home guard unchanged). The manifest version for the gateway's manifest reader comes from the baseline (upstream.omo) instead of the literal "5.1.51". Default source when AGENT_TOOL_ENGINE_SOURCE is unset: contractEngineRoot() instead of ~/.zigmini/omo/5.1.51-zgw.8 (see below).
- test/fixtures/contract-engine.ts: new contractEngineRoot(): the root of ZGW_OMO_BIN, else of the built contract engine of the compat pin (scripts/test-split.ts and scripts/mutation-run.ts build it and set ZGW_OMO_BIN), without an existence check so module import never throws. Reason: with the E2 baseline, the old default (the installed E1 build) fails the baseline hash check in every run that does not set AGENT_TOOL_ENGINE_SOURCE, e.g. test:all.
- Same E1 default replaced in test/unit/agent-isolation-t02.guards.ts and t05.guards.ts (contractEngineRoot), and in test/contract/agent-tool-aside-hold, -migration, -resume (now the fixture's ENGINE_SOURCE) and agent-tool-isolation (contractEngineRoot). t05.guards' manifest reader also takes the version from the baseline.
- Patch names: t02.guards PATCH, t05.guards PATCH, t06.guards T02_PATCH, agent-tool-engine.contract.inproc.ts missing-patch refusal, comments in agent-control.ts and test/mutation/agent-isolation-t02/t05.
- test/contract/agent-tool-registry.contract.test.ts (todo 1): manifestOf("5.1.51") -> manifestOf(compat pin), so its hash check follows the engine it resolves (AGENT_TOOL_ENGINE_SOURCE or ZGW_OMO_BIN).
- Removed: host/omo-check/patches/omo-5.1.51-agent-isolation-t02/t03/t05.patch (only these). src/engine/compat.json and omo-5.1.79-gateway-port.manifest.json unchanged.

Mutation regions: the t05 ENGINE_MUTATION_REGIONS anchors all exist in the new patch with the same line spans; t02's anchors are unchanged lines.

## Step-2 checks run (not the step-3 verification)

- Transpile of all 14 changed TS files: ok.
- buildEngineClone (the fixture itself) with AGENT_TOOL_ENGINE_SOURCE = E2, in my scratch folder: exit 0. engineDescription: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw (E2 5.1.79 revision 1 verified; candidate omo-5.1.79-agent-isolation-t02.patch, omo-5.1.79-agent-isolation-t03.patch, omo-5.1.79-agent-isolation-t05.patch; candidate manifest sha256 a13fee82c83ba9bedd2d02cd6a06f14a6377d00a7f92540d598180d98525e17b)`. Clone candidate files = candidate patchedSha256 (0 mismatches).
- contractEngineRoot(): with ZGW_OMO_BIN = E2 omo -> the E2 root; unset -> $TMPDIR/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw.

## Not done yet (main command_seq 52): steps 3-6

Plan QA command and todo 2/3/5 tests and QA cases on E2, todo 1/4/6 engine-fixture tests, engine contract test, `bunx tsc --noEmit`, fresh-seed mutation (t02/t03/t05), zigmini scan, doneclaim.json.
Known risk for step 3 (not changed here): test/unit/agent-isolation-t01.registry.json records E1's (5.1.51-zgw.8) tool registrations; agent-tool-registry.contract.test.ts compares the live engine with it, so on E2 it may report new or changed 5.1.79 tools. That is todo 1 content and is reported, not edited.
