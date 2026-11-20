# Task 2 - QA-T02-F (failure injection)

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts` -> exit 0 (logs/final-qa.log).

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit e41b12c3), changes uncommitted.
- `git diff --stat` (tracked files; new files listed in doneclaim.json):
```
host/omo-bridge/agent-control.ts                   |  93 ++++++++++++++---
 src/agent/tool-delivery.ts                         |  79 ++++++++++++--
 src/hub.ts                                         |  43 ++++++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-tool-engine.ts                 | 114 +++++++++++++++------
 test/unit/agent-tool-request.test.ts               |   2 +
 10 files changed, 268 insertions(+), 73 deletions(-)
```
- Engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only). Baseline manifest test/fixtures/agent-isolation-baseline.manifest.json sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0 (revision 8, 13 patches, 91 files; source hashes verified before cloning). Candidate manifest test/fixtures/agent-isolation-candidate.manifest.json sha256 1aefb916752f33ec6c1055878c8934c4ca0e4e3fa86b5dfa8513a716be611328 lists only host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch (sha256 7772e63f2eb9ea716eb565432fbf19c5836bab2e55f7136eeb0eaf2eca213aff, 5 files; originalSha256 of the 3 base-listed files equals their revision-8 patchedSha256). Clone: `cp -cR` on Darwin (APFS clone), `cp -R` elsewhere.
- Model: the fixture's local scripted HTTP server only; fetch to any other host throws `fixture_external_network_forbidden`. No paid or subscription model, no production gateway API, nothing under ~/.zigmini/data opened.
- Logs (git-ignored, kept in the worktree): .omo/evidence/agent-isolation/8a5b5044/task-2/logs/.

## Failing first (before the product change)
- logs/failfirst-contract.log: the same contract on E1 without the t02 patch (candidate manifest empty) and with the new gateway helpers: 1 pass / 6 fail. Key line (T02-H): `[true, "Successfully wrote to pre.txt"]` vs expected `[false, "agent_authority_pending"]`. A managed agent session under full-access wrote a file before any policy (PV-05 reproduced as real I/O, which the audit had recorded as not reproduced). The rev3/rev2 case failed with `revision: 0` because the E1 engine's ACK has no digest/binding.
- logs/failfirst-unit.log: the 9 then-new unit guards 0/9 on the pre-change gateway (missing helpers; exposure accepted without a binding; foreign and work-only names exposed; the held card used the legacy key and an opaque MCP key `ownerId: unknown`; a work-only tool got a card).
- logs/failfirst-hub-gate.log: the Hub gate test in an APFS clone of the worktree with only src/hub.ts at HEAD: 0/1, open_session was sent without `zgw_tool_binding` although the engine lacked the capability.
- First QA run after the engine patch (log overwritten by the later "qa" runs; error quoted from the run): "T02-F lost ACK" failed with `native_rpc:zgw.agent_tool_policy:agent_policy_revision_conflict`. Root cause (confirmed by code path, src/agent/tool-permissions.ts:777-788 currentRevision and tool-delivery.ts enginePolicy, both Math.max(policyRevision, 1)): store revision 0 and store revision 1 are both pushed as engine revision 1 with different content. Fixed in my files by marking the revision-0 push provisional (provisionalPush) and ordering engine and agent-control by rank = revision*2 + (provisional ? 0 : 1). logs/regression-contract.log shows the same root cause one layer up before that fix: aside-hold 3 fail with `agent_tool_tools_revision_conflict`.

## Observed after the change
- First policy RPC failure ("T02-F failed first policy"): revision 0 -> `agent_policy_revision_invalid`; a push for another durable session -> `agent_policy_session_mismatch`; the new managed session stays pending (`agent_authority_pending`), f-first.txt absent (I/O 0).
- ACK loss ("T02-F lost ACK"): the barrier `policy_acked` crashed the delivery after the engine applied the policy -> `{"rejected":"crash:policy_acked"}`; f-ack.txt absent, invocation still `ready`, agent_tool_started 0. The next delivery re-sent the same revision and content -> idempotent ACK -> resumed; started 1, result 1, write I/O 1; a third delivery ran nothing more. A late provisional push of the store's first state is `agent_policy_revision_stale`.
- rev3 deny then rev2 allow ("T02-F rev3"): rev2 raw -> `agent_policy_revision_stale`, through the production bound command -> rejects with the same; same revision 3 with other content -> `agent_policy_revision_conflict`; write refused, f-rev.txt absent (I/O 0); rev3 stays.
- Gateway side (unit guards): an ACK without digest, of other content, of another binding, or null -> revision 0, so `pushSessionPolicy` records no ACK and exposes nothing and `deliverGrantedOperation` reserves/starts/executes nothing (`policy_unacknowledged`).
- Unsupported capability ("T02 Hub"): an engine whose capabilities lack `agent_tool_authority_binding` -> no open_session for the agent conversation, an `agent_authority_unsupported` error event; nothing reaches the engine.

## Teardown
Fixture temp roots moved to ~/.Trash; the crashed delivery left no running process (`ps` check 0).
