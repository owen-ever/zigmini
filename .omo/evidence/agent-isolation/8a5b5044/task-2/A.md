# Task 2 - QA-T02-A (misuse)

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

## Observed
- full-access preset: the managed session runs under `--permission-preset=full-access`; before a policy every path refuses (model call, executeTool, raw RPC bash), see H.md step 2.
- External authority release ("T02-A reopen without context"): the engine restarted and the host reopened the transcript without any context. The engine re-derived the managed identity from the `agent_tool_authority` marker the first policy left in the session file -> still pending-deny (`agent_authority_pending`, a-reopen.txt absent). An unbound policy `{revision: 9, grants: [write]}` -> `agent_policy_binding_required`. Only a rebind of this agent/conversation/role for this durable session opened it again (a-rebound.txt, I/O 1).
- Other durable session / epoch / open ("T02-A binding"), all against rev3 deny: other durableSessionId -> `agent_policy_session_mismatch`; other sessionIncarnation, lifecycleEpoch or gatewayGeneration without rebind -> `agent_policy_binding_mismatch`; no binding -> `agent_policy_binding_required`; rebind with another agent, another conversation or role main -> `agent_policy_binding_mismatch`; write still refused (I/O 0).
- Exposure fence (unit guard "T02 expose ... exact binding"): before the Hub bound the open, and for another durable session, incarnation, lifecycle epoch, gateway generation or conversation, or with no binding -> `agent_tool_tools_binding_mismatch`. Same revision with other names -> `agent_tool_tools_revision_conflict`. A lower revision is not applied. Nine malformed payloads -> `agent_tool_tools_invalid`.
- Registration (unit guard "T02 expose ... winning registration"): a foreign extension's same-name `lsp_symbols`, the work-only `zgw_work_report` registered from the gateway folder, and an unregistered name are not exposed. Without the engine registry nothing granted is exposed.
- Held request (unit guard "T02 held request"): the card's ToolKey comes from the engine's winning registration through `registrationOf` with the engine's dispatch identity (MCP `mcp/grep_app/searchGitHub`, not the old opaque `builtin/unknown/...`). A work-only tool gets no card (`agent_tool_request_refused:role_only` warning, no request sent). A tool without a registry row keeps the catalog row key (legacy).

## Adversarial classes
- malformed input: probed (malformed exposure payloads, revision 0, invalid binding shape via other fields).
- prompt injection: not applicable to this boundary, which takes no model text. The binding and policy come only from host RPC and the open context, and the model cannot name them.
- cancel/resume: probed (crash at policy_acked, then redelivery; engine restart with and without context).
- stale state: probed (rev2 after rev3, a late provisional push, another open's binding).
- dirty worktree: the evidence records HEAD plus diff stat; nothing committed.
- hung or long commands: every command ran under `perl alarm` and the heavy slot, all finished.
- flaky tests: no sleeps; barriers and RPC events with bounded timeouts. QA ran green 4 times on the final code paths (logs/qa.log, final-qa.log).
- misleading success output: an ACK counts only when the engine names this policy's digest and binding (revision 0 otherwise); `isolatedContract` checks exit code, `(fail)` lines and that tests ran.
- repeated interruptions: two engine restarts plus a crashed delivery in one session file.
