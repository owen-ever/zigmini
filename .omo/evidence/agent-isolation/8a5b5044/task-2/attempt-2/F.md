# QA-T02-F (attempt 2): first policy failure, ACK lost, rev3 then rev2, stale rebind

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit); todo 2 changes uncommitted.
- `git -C <wt> diff --stat` at evidence time:
```
 .../agent-isolation/8a5b5044/qa-index.json         | 288 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   |  99 +++++--
 src/agent/tool-delivery.ts                         | 160 ++++++++++--
 src/agent/tool-permissions.ts                      |  99 ++++++-
 src/hub.ts                                         |  66 +++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-session.ts                     |   3 +-
 test/fixtures/agent-tool-engine.ts                 | 139 +++++++---
 test/unit/agent-tool-request.test.ts               |   8 +
 test/unit/agent-tool-resume.guards.ts              |   4 +-
 14 files changed, 771 insertions(+), 105 deletions(-)
```
  plus untracked: host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch, test/contract/agent-tool-authority-boundary.contract.inproc.ts, test/fixtures/agent-isolation-baseline.manifest.json, test/fixtures/agent-isolation-candidate.manifest.json, test/mutation/agent-isolation-t02.test.ts, test/unit/agent-isolation-t02.guards.ts.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only), baseline manifest sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0, candidate manifest sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7, t02 patch sha256 d5aae0f9730257c43b52ad241fb9f4c14a0d854f349680e7c918cb1727428d66.
- Model: local scripted HTTP fixture only (no paid or subscription model).
- Logs: attempt-2/logs/*.log (home written as ~).

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts` - exit 0 (logs/qa-final.log). Cases in test/contract/agent-tool-authority-boundary.contract.inproc.ts.

## Observed counters
- rev3 deny then delayed rev2 allow (same binding): rev2 refused agent_policy_revision_stale (raw and production bound command), same revision 3 with other content refused agent_policy_revision_conflict, write I/O 0.
- First policy RPC failure on a new managed session: revision -1 refused agent_policy_revision_invalid; another durable session refused agent_policy_session_mismatch; activate before install refused agent_policy_not_installed; activate with another digest, revision or binding refused agent_policy_activate_mismatch; activate without binding refused agent_policy_binding_required; write I/O 0 (refused agent_authority_pending).
- ACK lost (verifier probe b, now part of the test): owner allows the held write (store revision 0 -> 1); crash at policy_acked (install done, ACK not recorded): the model's own writes of the same call (f-ack.txt) and of another path (probe-other-lost.txt) are refused agent_authority_pending, I/O 0; invocation stays "ready", agent_tool_started 0, appliedRevision stays 0. Crash before_activate (install ACK recorded, activate not sent): sessionPolicyAck {state "installed", revision 1}, appliedRevision null, both probe writes I/O 0, invocation "ready", started 0. Redelivery: idempotent install, record, activate, start: "resumed", f-ack.txt written once, started 1, result 1; a further delivery does not start again. A late revision-0 push of the same binding is agent_policy_revision_stale.
- Stale rebind (verifier probe c): after rev3 deny on inc-1 (bind sequence 2), a rebind of an older open with no sequence, sequence 1, sequence 2 (equal), or a lower lifecycle epoch is agent_policy_binding_stale; write I/O 0. A newer open (inc-2, sequence 3) installs revision 0; the session stays closed until its activate (I/O 0), then opens (I/O 1). The replaced inc-1 is retired: a plain push and a rebind with sequence 99 are both agent_policy_binding_stale.
- Hub race (deterministic barrier, HUB_GUARDS): open A holds at zgw.agent_tool_bind; the connection drops and returns; open B binds and pushes; A's bind then returns: A fails stale_open_session, pushes nothing, and the session keeps B's binding (refresh pushes B's incarnation, rebind false). Same with no newer open (A's incarnation still current but its connection generation is old): A pushes nothing. A stale open's failed bind never retires B's record.

## Root causes fixed (confirmed by the failing-first runs)
1. BC2 install/activate missing: the attempt-1 engine registered the pushed policy at once (failing-first T02-H install ACK without phase; verifier probe b wrote f-ack.txt and probe-other.txt). Now the engine installs (pending-deny), the Hub stores the install ACK (binding, revision, digest; tool-permissions installPolicy), then sends zgw.agent_tool_activate; only an exact match activates (agent-session.js activateAgentToolPolicy, dispatch.js agentPolicyActivation).
2. Revision collapse: tool-permissions currentRevision, tool-delivery enginePolicy and hub policyOf used Math.max(policyRevision, 1), so store revisions 0 and 1 were both engine revision 1 (failing-first: pushSessionPolicy answered revision 1 for store revision 0). The engine floor is now 0 (dispatch.js createPolicyPermissionAuthority) and every side uses the store revision itself. The provisionalPush / rank = revision*2+provisional workaround is removed from tool-delivery, agent-control and the engine patch.
   test/unit/agent-tool-resume.guards.ts:146-147 pinned the collapse (`enginePolicy(view({ policyRevision: 0 })).revision === 1`). That pin recorded the defect, not intended behavior: it now expects 0. The guard of policyRevision 1 -> revision 1 (line 148) is unchanged.
3. Same revision, two contents through the migration switch: applyMigrationAtIdle changed the engine policy (legacy tools dropped) without a revision bump; it now bumps the policy revision (failing-first guard: revision stayed equal).
4. Stale rebind: the engine replaced the binding on any rebind of the same identity. Now dispatch.js agentPolicyFence orders a binding change: rebind required, epochs must not fall, within one gateway generation the open's bind sequence (AgentToolBindings.bind sequence) must rise, another generation is not compared by number, replaced bindings and generations are retired. Hub.bindAgentTools re-checks AgentToolBindings.isLive (latest incarnation and its live() closure: generation and session handle) before the push, and a failed bind retires only its own record.
5. Old incomplete ACK: agent_tool_session_policy gains ack_kind, installed_revision, policy_digest, binding_digest (additive ALTER, no data rewritten). A row without ack_kind is "unknown" and never counts as applied.

## Failing-first
Contract (clone, attempt-1 production): T02-F rev3 failed (no install phase), stale rebind failed (noSequence, lowerSequence, lowerEpoch accepted with revision 2 ACKs), ACK-lost failed at the revision-0 push (answered revision 1), first-policy failed ("Unknown command: zgw.agent_tool_activate"), engine guards failed (agent_policy_revision_invalid for revision 0). Unit (clone): revision, migration bump, ledger install/activate, unknown row, bound install/activate, session policy, apply, delivery, expose, Hub gate, Hub stale-open and bindings guards failed (17).
