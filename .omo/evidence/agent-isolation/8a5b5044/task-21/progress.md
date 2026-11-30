# Todo 21 progress (attachment selection, admission and final release bound to the 294 authority)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t21, branch feat/agent-isolation-8a5b5044-w4-t21 from 39bcd9d2
(wave-3 landing; contains origin/dev 54101fd7). core.hooksPath .githooks.
Model: claude-opus-5-5. Disk at start 84 GiB free. fseventsd RSS about 3 MB, CPU 0.4% at start.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t21-root (OWNER marker inside): engine caches, logs, scratch.
Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read only, AGENT_TOOL_ENGINE_SOURCE):
digest (find + stat size, sha256 first 16) before: fe02032d9c0e04aa, 63344 files.

## Code read (2026-11-29)
- PV-25 confirmed on this tree: `AttachmentService.current` (src/attachments/service.ts) returns `{convEpoch, recipient, ownerActive}` and never
  `authority`. `AttachmentStore.modelAccess` (src/attachments/store.ts) checks accessState/authority epoch only when `authority` is present, and
  admission stores `recipient_authority_epoch = current.authority?.epoch ?? null`, so every grant carries null and every release passes the
  authority check. The 294 ledger (`access()` in src/agent/tool-permissions.ts, table agent_permission_epochs) is never consulted.
- revoke-all (tool-permissions.ts revokeAll) sets access_state blocked and authority_epoch + 1; an owner grant or inbox allow reopens access at
  that new epoch (ownerGrant, answer). The engine policy keeps zgw_attachment_read as a baseline tool for an open agent (tool-delivery.ts
  SESSION_BASELINE_TOOLS), so after a reopen the old Send-bound grant is read again; the gateway route decides alone.
- Lifecycle: the attachment recipient epoch (attachment_recipient_epochs) advances on agent delete (retireRecipient revokes every grant); a
  restore advances the 292 lifecycle. Both happen on the delete/restore path, so no attachment grant survives a lifecycle change. Not changed.

## BC1 / agent_tool_authority_binding in the attachment test engine (code check)
- Confirmed: host/omo-check/patches/attachments-293 (5.1.51-zgw.4) carries omo-5.1.51-agent-tool-authority.patch (capability
  `agent_tool_authority`) but not `agent_tool_authority_binding` (grep count 0 in both patches of that folder). The binding comes only from
  omo-5.1.79-agent-isolation-t02.patch (candidate manifest).
- Effect (confirmed by code and earlier evidence): the Hub (src/hub.ts, managed agent open) refuses a managed agent session with
  `agent_authority_unsupported` on an engine without it; that is why the 5 agent cases of attachment-flow are in the 19 known failures.
- Todo 21 does not need it added (not added): the fix is gateway-side (src/attachments). The real-Hub agent cases run on the isolation candidate (E2 + t02..t18,
  which has the binding); the main-recipient native document flow runs on the attachment candidate; the release-barrier cases run on the
  real engine and bridge through the contract harness.

## Engines (owned root, all removed at the end)
- rev-7 contract engine 5.1.79-zgw.7 (ZGW_CONTRACT_ENGINE_CACHE), attachment candidate 5.1.51-zgw.4 (ATTACHMENT_ENGINE_CACHE).
- The shared E2 folder is revision 1, but the baseline manifest is revision 3 (buildEngineClone: engine_hash_mismatch omo.js). Built E2
  revision 3 from the 5a774c7f patch set on an APFS clone of my stock 5.1.79; baseline patched hashes verified; used as AGENT_TOOL_ENGINE_SOURCE.

## Fail-first (pre-fix tree = base + new tests only)
- Units: H pass, 4 F fail (leaks). Engine+bridge run 1 invalid (fixture: the scripted model parsed text after the script line; fixed);
  run 2/3: revoke_all and epoch released bytes, digest/binding/selection/read_failure refused, A refused. Real Hub: blocked Send admitted,
  stale and rotated reads leaked, H parts pass.

## Fix and gates (2026-11-29, final bytes)
- service.ts current() supplies the agent's 294 view; store.ts accepts policy revision 0; types.ts comment. No engine patch.
- Post-fix all T21 cases 8/8; units 995/0; contracts 41/5 (known); known failures same 19; mutation seed 52319166 12/12 (run 1 seed
  78619588 11/16, fixed by narrowing the region to changed lines and one guard); tsc 0; re-derive 78/78/78; plan QA fresh copy 32/5
  (known); scan exit 0 total 0. Details: H.md, F.md, A.md, mutation.md, cleanup.md, doneclaim.json. Not committed (orchestrator commits).
