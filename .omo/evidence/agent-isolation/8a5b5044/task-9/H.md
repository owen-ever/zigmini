# Task 9 - H (happy path): provider-native variants and native images under the current grant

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

## Change (engine, test-only candidate patch t09)
- core/extensions/builtin/permission-system/dispatch.js: `providerNativeUses(model, payload)` maps every provider-native variant of a final payload to its logical tool (P01-P06 web_search, P05 $web_search, P07 Sonar intrinsic search -> web_search, P08 generate_image, P09 bash, P10 tool_search; Google config.tools keys; anything else server-side -> no tool). `assertAgentProviderRequest(session, model, payload)` is the last check: for a session an external authority governs, each variant needs the current start decision `allow` for its logical tool, else it throws `senpi:no-turn-retry:agent_provider_authority_denied:<capability>:<tool>`. Ungoverned sessions (CLI, main, work) are unchanged.
- core/sdk.js streamFn onPayload: the check runs after every payload hook (next to the protected-original check), never as a hook. core/extensions/runner.js prepareProviderRequest().transformPayload: the same check after an extension's own request hooks (ctx.prepareProviderRequest).
- Builtin injectors consult the same authority per request (openai-web-search, anthropic-web-search, websearch incl. Moonshot -> $web_search, openai-image-gen, anthropic-bash, tool-search native search): an ungranted variant is not declared and the client tool stays (its call is held by the existing card/resume path); system-prompt sections follow the grant.
- openai-image-gen message_end (externalize.js agentImageOutput): a governed session's native image is never written by path; the current generate_image grant is checked when the image arrives, then the session's restricted executor (the host's output owner, todo 7) gives an "image" launch, the image is written under its outputs/ and published by the host's file adapter (write authority, path rules, descriptor core, never overwriting). host/omo-bridge/agent-execution.ts: ExecKind gains "image" (type and doc only).
- imagegen/state.js: the native bypass is per session (was process-wide).

## Results
| Scenario | Command (logs/) | Exit | Observed |
|---|---|---|---|
| QA-T09-H/P01-P08 (registered path, OpenAI Responses) | `bun test ./test/contract/agent-tool-provider.contract.inproc.ts` (green-provider-inproc-2, also inside qa-plan-engine-contract) | 0 | web_search + generate_image + write granted (owner grant / card decision, pushed by pushSessionPolicy): 1 wire request with exactly web_search_preview and image_generation; the native image reply -> zgw.agent_exec {phase released, kind image, published [outputs/generated-images/ig_t09_h.png]}, file bytes = the fixture PNG, no knowledge/generated-images, base64 not in the transcript, launch root trashed |
| QA-T09-H/P02, P09, P10 (Anthropic Messages, PI_ANTHROPIC_BASH=1) | same file | 0 | web_search, bash, tool_search granted: 1 request with web_search_20250305, bash_20250124, tool_search_tool_bm25_20251119 once each |
| QA-T09-H/P03-P07 (real engine process: omo-ai/bin/omo.js --mode rpc) | `bun test test/contract/agent-tool-provider-process.contract.test.ts` (green-provider-process-3) | 0 | web_search + $web_search granted (gateway enginePolicy shapes): Google googleSearch 1, OpenRouter openrouter:web_search 1, Moonshot builtin_function($web_search) 1, Z.ai web_search{enable} 1, Sonar sent unchanged (1 request, same model); host processes stopped 2, left 0 |
| Engine guards (real engine modules, fresh clone) | `bun test test/unit/agent-isolation-t09.test.ts` (green-t09-unit-6) | 0 | 6 pass: P01-P10 mapping, last check, server-search/image/bash/tool-search hooks, per-session bypass, owner-routed saving; candidate t09 hashes = buildEngineClone |
| Plan QA | `bun test test/contract/agent-tool-engine.contract.test.ts` (qa-plan-engine-contract) | 0 | 5 isolated files pass: engine 22, authority boundary 9, restricted exec 11, network 8, provider 5; every fixture receipt servers/processes/external/engineChanged/temp = 0 |
| Typecheck | `bunx tsc --noEmit` (tsc-6) | 0 | after `bun install --frozen-lockfile --ignore-scripts` (logs/bun-install.log; node_modules moved to the Trash at the end) |

Counters: effects only through the output owner (1 publication in H); releases 1 (image launch); admissions: none (no held call is delivered in these scenarios).
