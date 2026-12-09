# Task 8 attempt 3 - A (adversarial)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t08, branch feat/agent-isolation-8a5b5044-w2-t08, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (all lane changes uncommitted).
- Engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (read only; baseline revision 8 verified by the fixture). Candidate = t02, t03, t05, t08 through test/fixtures/agent-isolation-candidate.manifest.json (sha256 690bc0203bad9d7fce406c2f8ae13034899819a11950652c466da8818cad2fe5); t08 patch sha256 aa78f0dfaf6d9b2a4a3d43d053e6127318a7b8ecb3d5e57f244e2571c6dc7dd1; patched dispatch.js bcee569cd0f7c5b9323dc5e80beb622c46e047a3df49d3b15b9a44b3ebc2f444, resources.js 85a0ea7fda6a59b379f2e0e8befbe405836ab5f9d80f0055a086f59d09ec9927 (other t08 files unchanged from attempt 2).
- src/engine/compat.json, host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json, test/fixtures/agent-isolation-baseline.manifest.json: (no diff). ~/.zigmini/omo untouched.
- Env prefix of every run: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8"`, then `bun run heavy <test|mutation> -- ...`, foreground, from the worktree root. Logs: attempt-3/logs/<name>.log (home paths written as ~).
- git diff --stat (tracked files):
```
 .../agent-isolation/8a5b5044/qa-index.json         | 306 +++++++++++++++++++++
 host/omo-bridge/agent-tool-adapters.ts             | 121 +++++++-
 src/agent/tool-delivery.ts                         |  12 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../agent-isolation-candidate.manifest.json        |  32 ++-
 test/fixtures/agent-tool-engine.ts                 |   8 +-
 test/unit/agent-tool-resume.guards.ts              |   6 +-
 7 files changed, 472 insertions(+), 15 deletions(-)
```

## Confirmed by runs
- An extension tool named like the inner tool that spells the MCP identity strings (owner "context7", operation JSON ["context7","query-docs"], ownerPath of an extension): does not match the gateway's MCP grant (guard "QA-T08-H/A MCP grant identity"). Same for path nested without the MCP source and a builtin read call. Inferred from the code (not run as a separate mutant): without the MCP-source condition the generic branch (toolName, owner, operation all equal) would have matched it.
- Renamed exposure (mcp_context7_query-docs_1a2b) of the same server tool: allowed (the exposed name is display only, as in the gateway's BC3 registration identity); another tool of the server or the same tool of another server: denied; a proxy call whose operation is not a [server, tool] pair (describe): denied.
- Encoded/mapped/numeric loopback URLs, deferred activation, opaque HTTP tool exact arguments: unchanged and green in the registered contract (QA-T08-A).
- Prompt injection: the model's text cannot widen anything; grants come only from the host policy, and the fence decides from the URL, the policy and the DNS answer.

## Adversarial classes
| Class | Result |
| --- | --- |
| malformed input | covered: malformed MCP operations, empty server, three-part operation, malformed policy resources (attempt 2) |
| prompt injection | covered by construction: model text never reaches the policy; registered contract drives model calls |
| cancel/resume | covered: abort and revoke during the response (unchanged) |
| stale state | covered: revoked / old-epoch / old-incarnation / other-agent MCP tool grants are not allowed servers (adapter); the engine only receives usable grants (enginePolicy) |
| dirty worktree | checked: branch and HEAD verified before edits; only allowed files changed; verify-attempt-*.json untouched; f3-receipts.jsonl untouched |
| hung or long commands | every run foreground with heavy slots and bounded mutation limits; no hang |
| flaky tests | no sleeps added; contract waits on the engine's inventory event (bounded) as before |
| misleading success output | survivors were read from evidence JSON, not the exit line; red runs recorded before green |
| repeated interruptions | the stopped verifier's run was checked first (ps), none left before edits |
