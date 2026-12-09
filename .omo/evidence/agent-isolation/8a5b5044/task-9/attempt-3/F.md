# Task 9 attempt 3: fail-first and green runs

All runs are foreground under `env -i HOME PATH USER LOGNAME SHELL TMPDIR=<owned short root> LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<owned clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<owned root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> --`. Disk before each was at least 51 GB free. Logs are in attempt-3/logs/, sanitized (home as ~, owned roots as placeholders).

| Run | Code | Result |
|---|---|---|
| `bun test test/unit/agent-isolation-t09.test.ts` on the attempt-2 patch (logs/red-unit.log) | attempt 2 | 8 pass, 3 fail: runner, SDK runtime and E3 guards each got "sent" where a refusal was expected |
| `bun test test/contract/agent-tool-provider-process.contract.test.ts` on the attempt-2 patch (logs/red-process.log) | attempt 2 | 0/1: governed no-grant bypass, mcp, settings and in-place all sent to the capture |
| same, final test version, `T09_PATCH_DIR`/`T09_CANDIDATE_MANIFEST` = saved attempt-2 copies (logs/red-process-final.log) | attempt 2 | 0/1: also the governed `plain` turn was sent with `tools: null` (second defect) |
| t09 unit (logs/green-unit3.log) | final | 11/11 |
| process + policy-gate + isolation contracts (logs/green-process2.log) | final | 7/7; the governed claude-sdk-controls refusals as listed below |
| `bunx tsc --noEmit` (logs/tsc.log) | final | exit 0 |

Real engine V9-3b results (final): ungoverned bypass is sent unchanged. Governed with no grant: bypass, refused at permissionMode; mcp, refused at mcpServers; settings, refused at settingSources; in-place, refused at permissionMode; WebSearch, refused as claude-sdk:web_search; tools removed, refused as native:none. All of these sent 0. The plain turn sent `{permissionMode: dontAsk, host canUseTool, host deny hooks, mcpServers [custom-tools], tools []}`. With the web_search grant: WebSearch was sent with the host capture intact, and bypass was still refused. Retries 0. No Claude SDK, executable or vendor was called.

## Shared-file edits (candidate manifest patchedSha256)

Recomputed with src/engine/apply-patch.ts on the owned clone (in memory), in order t02,t03,t05,t07,t08,t09. All 37 original and patched hashes match, and 0 touched files are unlisted.

- dispatch.js (shared with t02, t07, t08): 925bf4dad211... -> 0ba87417b17c...
- extensions/runner.js (t09 only): 06b2d464aea1... -> 9aabc50c37e3...
- builtin/websearch/index.js (t09 only): 1e8d6cfce3be... -> 5ba8e4ab6617...

Candidate manifest sha256 12239ecfb6911d07808b611f3a400398f6d8b12fea4328f25519aecd83d0b965. src/engine/compat.json and the shipped gateway-port manifest are unchanged (git diff empty).
