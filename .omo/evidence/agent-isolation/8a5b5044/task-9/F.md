# Task 9 - F (failure paths): refusal sends nothing, saves nothing, is never retried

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

## Fail first (recorded before the change)
| Run (logs/) | Tree | Exit | Result |
|---|---|---|---|
| red-provider-inproc-2 | worktree, candidate manifest still without t09 | 1 | 0/6 pass: without grants the wire carried 4 native entries; a forced variant was sent; a native image was written to generated-images/ under the knowledge folder ("Generated image: generated-images/ig_t09_nowrite.png") - PV-15 reproduced |
| red-final-t09-unit, red-final-provider-inproc, red-final-provider-process | scratch tree = `git archive HEAD` + the final t09 test files, no t09 patch/manifest change | 1, 1, 1 | unit 1/6 (only the hash check), in-process 0/5, real process 0/1 |
(green-t09-unit-3-rerun, green-provider-inproc-3-rerun, green-provider-process-4-rerun are worktree reruns: a helper bug ran them in the worktree, so they are green evidence, not fail-first.)

## Results after the change
| Scenario | Exit | Observed |
|---|---|---|
| QA-T09-F/P01 no grant (green-provider-inproc-2) | 0 | wire request has no native entry |
| QA-T09-F/P01 forced by a later hook (web_search_preview; code_interpreter) | 0 | transport 0 for each; reply stopReason error, errorMessage `...agent_provider_authority_denied:P01:web_search` / `:native:none`; the session's own classifiers: retry false, fallback false; the next turn sends normally |
| QA-T09-F/P08 no write grant | 0 | "Generated image could not be saved: agent_exec_write_not_granted"; no file |
| QA-T09-F/P08 generate_image revoked between request and answer (capture hold + Store revoke + push) | 0 | request carried image_generation; at message_end "could not be saved: agent_provider_authority_denied:P08:generate_image"; no file anywhere; base64 not in the transcript |
| QA-T09-F/P02,P09,P10 revoke (Anthropic) | 0 | after revoking bash + tool_search only web_search_20250305; after revoking web_search none |
| QA-T09-F/P03-P07 nothing granted (real process) | 0 | Google, OpenRouter, Z.ai, Responses: 1 request each, no native entry; Sonar: 0 requests, `agent_provider_authority_denied:P07:web_search`, no fallback request although a chain perplexity/sonar-fixture -> openrouter/fixture-or and auto-retry were set; auto_retry_start events 0 |
| QA-T09-F/P08 no output owner (real process, governed, generate_image granted) | 0 | wire carried image_generation; "Generated image could not be saved: agent_output_owner_unavailable"; no generated-images under the working folder |
| Engine guard (no grant, no owner, owner refusal, more than one published) | 0 | refused before the owner is asked; nothing claimed as saved |
