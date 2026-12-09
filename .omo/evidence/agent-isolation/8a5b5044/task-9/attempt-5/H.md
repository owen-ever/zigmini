# Todo 9 attempt 5: runs (H)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09, branch feat/agent-isolation-8a5b5044-w2e2-t09, HEAD e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b (uncommitted).
Every command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- <command>`, foreground, after `df -k ~` (lowest 25.7 GiB free). No ZGW_OMO_BIN. Engine: owned APFS clone of the shared E2 root,
91/91 patched hashes against host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (re-verified after the session break; shared root 91/91 too).
The run was interrupted by the account usage limit on 2026-11-23 and resumed 2026-11-24; nothing was re-run whose evidence was complete.

## Fail-first on the real engine (same inputs before and after)

Probe: the attempt-4 verifier's real-lane probe (omo-ai/bin/omo.js --mode rpc; anthropic-subscription/stream.js -> auth-attempt.js ->
sdk-boundary query -> the real Claude Agent SDK), with CLAUDE_CODE_EXECUTABLE set to a local fake that only records argv and the
initialize line and exits 7; no real claude on PATH, isolated HOME, OMO_OFFLINE, no credentials, no vendor or model call. Name-form order
(ZV4_ORDER=names): the verifier's exact forms plus own-join, allowed-arraylike and space-names; governed with no grants, then with web_search granted.
Compact results: probe-summary.json (fakeClaudeSpawned = argv records; toolFlags = the --tools/--allowedTools argv).

| form (governed, no grants) | attempt 4 (one-shot and resident) | attempt 5 (one-shot and resident) |
|---|---|---|
| comma-allowed `mcp__custom-tools__zv4,WebSearch` | spawned, --allowedTools=mcp__custom-tools__zv4,WebSearch | refused native:none, 0 spawns |
| comma-tools | spawned, --tools=mcp__custom-tools__zv4,WebSearch | refused native:none, 0 spawns |
| comma-both `...,WebSearch,WebFetch,Task` | spawned, --allowedTools and --tools = mcp__custom-tools__zv4,WebSearch,WebFetch,Task | refused native:none, 0 spawns |
| new String("WebSearch") | spawned, --allowedTools=WebSearch --tools=WebSearch | refused native:none, 0 spawns |
| ["WebSearch"] | spawned, same | refused native:none, 0 spawns |
| { toString: () => "WebSearch" } | spawned, same | refused native:none, 0 spawns |
| own join on tools | spawned, --tools=WebSearch,WebFetch,Task | refused native:none, 0 spawns |
| array-like allowedTools | sent to query() (the SDK then threw in its own filter) | refused native:none, 0 queries |
| whitespace name | spawned, --allowedTools=mcp__custom-tools__zv4 WebSearch | refused native:none, 0 spawns |
| plain WebSearch / allowedTools WebSearch / Task (controls) | refused claude-sdk:web_search / web_search / native:none | same |
| plain turn (control) | spawned, --tools= | spawned, --tools= |

With web_search granted, attempt 5: the plain name (`tools [WebSearch], allowedTools [WebSearch]`) is sent (--allowedTools=WebSearch --tools=WebSearch),
the comma, String, toString, nested, own-join and array-like forms are refused native:none. Ungoverned (main/work shape): every form is sent
unchanged on both attempts. Retry events 0, HTTP 0, processes left 0 in every run.
On the resident lane (resumeMode auto) the refused comma-both turn shows one query record with the plain host capture (tools [], dontAsk,
deny hooks intact, no WebSearch) and no argv: the resident session's own query, not the hooked request (inferred from its attribution).

| run | log | result |
|---|---|---|
| attempt 4 one-shot / resident | logs/probe-a4red-off.log, probe-a4red-auto.log | exit 0, forms sent (above) |
| attempt 5 one-shot | logs/probe-a5green-off.log | exit 0, forms refused |
| attempt 5 resident, first run | logs/probe-a5green-auto.log | timeout:prompt on the FIRST ungoverned plain turn (before any hook, no argv); the check returns before it for ungoverned sessions |
| attempt 5 resident, re-run | logs/probe-a5green-auto-rerun.log | exit 0, forms refused |

Unit fail-first (new guard): a scratch APFS copy of the worktree with the attempt-4 patch and manifest -> 12 pass, 1 fail ("String object":
[sent, sent, sent]) (logs/unit-red.log); worktree -> 13/13 (logs/unit-green.log).

## Gates

| check | command | result | log |
|---|---|---|---|
| plan QA | bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts | outer 8/8; inner 22, 9, 11, 8, 6 (QA-T09-E2 included), 0 fail | logs/planqa.log |
| t09 real process + isolation | bun test test/contract/agent-tool-provider-process.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts | 6/6 (2026-11-23) | logs/process-iso.log |
| unit call path (12 files) | bun test test/unit/{agent-isolation-t01-gate,-t03,-t04,-t05,-t08,-t09,agent-tool-execution,agent-tool-catalog,agent-tool-adapters,agent-tool-packaging,agent-model-lanes,engine-boundary}.test.ts | 253 pass, 1 fail = engine-boundary listing only host/omo-bridge/agent-execution.ts (inherited; none added) | logs/unit-callpath.log |
| typecheck | bunx tsc --noEmit | exit 0 after the last code edit | logs/tsc.log |
| contract sweep | bun scripts/test-split.ts contract | shared 99 files: 286 pass, 1 skip, 24 fail; alone: 2/2, 1 pass 1 fail (bug 118, timing-listed), 13/13 | logs/sweep.log |

Sweep failures: the 19 known agent_authority_unsupported (agent-api 8, collaboration-gaps-restart Q-10 4, agent-maintenance 1, agent-session-resume
stale QA 1, attachment-flow Q06 + J01 x4 5), unchanged; todo-1 policy-gate (1, known fs.watch wait); and 4 more, each re-run alone on the worktree and
on the attempt-4 scratch tree:

| test | worktree alone | attempt-4 tree alone | reading |
|---|---|---|---|
| git-guard-work: work commit card | fail (no denial record, fs.watch wait) | fail, same | pre-existing, not this change |
| git-guard: main commit with a baseline value | fail (ECONNRESET / inbox_event_timeout; bridge "inbox watch ... was not confirmed") | fail, same | pre-existing, not this change |
| agent-tool-provider-process (t09) | fail: an extra plain host-capture send (tools [], full capture, no WebSearch) tagged streamKind main lands in the turn window | fail, same | pre-existing harness attribution (the F-H1 area; not fixed as instructed); the sent request is correct |
| agent-collaboration-chain Q-09 | fail once (descendant drain did not complete within 30000ms), pass on re-run | pass | timing flake; the test uses no Claude SDK lane |

Logs: logs/sweep-alone-1.log, sweep-alone-q09.log, sweep-alone-q09-rerun.log, a4-scratch-alone-1.log, a4-scratch-alone-q09.log.

## Home and production

No production gateway API was called except the scan's read-only revision GET. ~/.zigmini/data was never opened. f3-receipts.jsonl was rewritten by
the sweep and restored from HEAD (git show HEAD:<path>, index untouched).
