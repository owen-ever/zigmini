# Task 9 - A (adversarial): hooks, timing, keys, sessions and lanes

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09, branch feat/agent-isolation-8a5b5044-w2e2-t09, HEAD e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b (uncommitted; the orchestrator commits).

`git -C <wt> diff --stat` (tracked):
```
host/omo-bridge/agent-execution.ts                 |  5 +-
 test/contract/agent-tool-engine.contract.test.ts   |  2 +
 .../agent-isolation-candidate.manifest.json        | 65 +++++++++++++++++++++-
 3 files changed, 68 insertions(+), 4 deletions(-)
```
New files: host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch (sha256 43b6ea752ebfbaf7c2b7a6924eb81a310597a8879ba05d4b6eef50e3ae477168, 514 lines, 13 engine files), test/fixtures/provider-capture.ts, test/contract/agent-tool-provider.contract.inproc.ts, test/contract/agent-tool-provider-process.contract.test.ts, test/unit/agent-isolation-t09.guards.ts, test/unit/agent-isolation-t09.test.ts, test/mutation/agent-isolation-t09.test.ts.

Engine: E2 source ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw (shipped manifest omo-5.1.79-gateway-port.manifest.json revision 1: all 91 patchedSha256 verified before use, again after the cleanup in cleanup.md); candidate = t02, t03, t05, t07, t08, t09; test/fixtures/agent-isolation-candidate.manifest.json sha256 fc88049cc07a98a5fb134309f4b43ae4caf1e555dfe8b7144867c42312c19a95. Every contract built its own clone through buildEngineClone (baseline + candidate hashes verified). Providers: local capture endpoints on 127.0.0.1 (test/fixtures/provider-capture.ts); no paid or subscription model, no other network (fixture receipts: external 0).

Command prefix of every run (logs/<label>.log keeps the exact line): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw perl -e 'alarm shift; exec @ARGV' 1700 bun run heavy test -- <command>`, foreground, one command per slot, `df -g ~` checked before each (lowest available 33 GiB).

## Results
| Scenario (class) | Run | Observed |
|---|---|---|
| A hook that throws (catch-and-continue) plus a later hook forcing image_generation (hook error) | green-provider-inproc-2 | transport 0, `...P08:generate_image`: the check is not a hook, so a hook error never skips it |
| Revoke after the server search was added, before the send (stale state, cancel) | same | transport 0, `...P01:web_search`, retry false, fallback false |
| Model switch to Anthropic (stale state) | same | the request follows the new model's variants under the same grants (none) |
| Extension's own request: ctx.prepareProviderRequest -> transformPayload (aux) | same | empty tool list stays empty; an ungranted web_search_20250305 is stripped by the governed hook; a native bash (no hook strips it) is refused `...P09:bash`; after the grant the variant passes |
| Native tool search discovery is not execution (P10) | same | a deferred schema the native search could find runs only under its own grant: executeTool -> blocked (permission_pending) |
| Key mixing P05 (prompt/grant similarity) | green-provider-process-3 | web_search alone: Moonshot request has no builtin_function; $web_search needs its own grant |
| Late -e extension adds a server-side tool nothing stands for (prompt injection via an extension) | same | transport 0, `...native:none` |
| Malformed input | guards | null/primitive tool entries, non-record payload/config, unknown builtin_function, Google codeExecution, remote MCP ({type:"mcp"}), server web_fetch_*: never a client declaration and never a grantable variant |
| Internal provider grant (B-A19, T079) | guards | a policy holding web_search_exa still refuses every web_search variant |
| Another session (stale state) | guards | another session's policy never covers this one; another session's image-gen refresh/shutdown never flips this session's bypass (was process-wide); a context without a session is ignored |
| Exact-arguments, held, pending-deny, retired authority | guards | none of them counts as a grant of a variant |
| Hung or long commands | process contract | the engine host processes that outlive the launcher get SIGTERM and their exit is awaited by kqueue (agent-execution awaitExits, 10 s bound): unexited 0, left 0 |
| Misleading success output | guards + contract | "Generated image: ..." only when the owner published exactly one file; a refusal reply carries the turn-retry suppression prefix, which the session's retry and fallback classifiers honor |
| Flaky tests | all | no sleep or polling: barrier (capture hold), RPC events and kqueue exits only |
| Dirty worktree | - | not applicable: `git status` shows only this task's files; the tracked f3-receipts.jsonl was not changed |
| Repeated interruptions | - | not applicable beyond the revoke/hold cases above (no multi-interrupt surface in provider sends) |

## Lanes the last check does not interpret (recorded, not changed)
- anthropic-subscription (Claude SDK lane, payload = SDK query options with built-in tool names such as WebSearch) and cursor-agent (binary run request): the same lanes the protected-original check skips. Outside P01-P10; needs a plan-owner decision.
- The loopless hand path (modes/rpc/loopless-loop-hooks.js) only runs user hooks for a hosted loop; that loop's own engine sends and checks.
