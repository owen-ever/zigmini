# Todo 8 on E2 (OMO 5.1.79): verification (step 3-4)

Tree: worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2 at c7ffbc63 with the merge of 15615539 in progress (resolved, uncommitted), the ported omo-5.1.79-agent-isolation-t08.patch (sha256 700fa4fa1a483c0a919695740294c07bb1e1dd1609f72792d026800ca2a3ab96) and candidate manifest sha256 777d44e1a1f1c3ad64d66a28102dcdceb5a68484565ec4daa892c8a763b78438 (port-notes.md).
Engine: E2 source, 91 hashes verified (port-notes.md). Every engine run's clone reported candidate t02, t03, t05, t07, t08 (5.1.79) and manifest 777d44e1...
Environment: runs.json (clean env, one heavy slot per command, foreground, `df -k ~` before each: lowest free 47.1 GiB). ZGW_CONTRACT_ENGINE_CACHE = $TMPDIR/zgw-t08e2-port-cache/zgw-contract-engine, an owned symlink to the E2 engine folder (the other work's $TMPDIR/zgw-contract-engine cache was neither read nor rebuilt; the mutation runner reported its engine under the owned link). node_modules: `bun install --frozen-lockfile --ignore-scripts` (locked dev dependencies, ignored by git; moved to the Trash at the end).

| Run | Command | Result |
|---|---|---|
| tsc | bunx tsc --noEmit | exit 0 |
| qa-t08 (todo 8 plan QA) | bun test test/unit/agent-tool-adapters.test.ts test/contract/agent-tool-engine.contract.test.ts test/unit/agent-isolation-t08.test.ts test/unit/agent-tool-resume.test.ts ./test/contract/agent-tool-network.contract.inproc.ts | exit 0, 123 pass / 0 fail; inner: engine contract 22/0 (QA-T06 guards incl.), authority boundary 9/0, restricted exec 11/0, network 8/0; t08 unit: GUARDS, ENGINE_GUARDS (incl. the new E2 browser-route guard) and the candidate-hash clone test |
| qa-t07 (todo 7 plan QA + harness-cleanup) | bun test test/unit/agent-tool-execution.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts | exit 0, 45 pass / 0 fail; restricted exec 11/0 incl. T07-F timeout, escaped descendant, fork-chain |
| registry-policy-gate (todo 1) | bun test test/contract/agent-tool-registry.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts | exit 0, 2 pass / 0 fail (every E2 tool maps to one route; stored grants of thread_close, thread_archive, js_kernel_guard, thread_bind run nothing, a granted read runs) |
| failfirst-browser | the new browser-route guard against a scratch tree whose t08 patch lacks only the governed switch | exit 0: the guard fails as required (governed call read via the signed-in browser: renders ["signed-in"], route signed-in-browser) |
| sweep (call path) | the todo 7 E2 sweep list (below) | exit 1, 1458 pass / 4 fail: A (3) + B (1, fixed) |
| tsc-r2, t01-gate-r2 | bunx tsc --noEmit; bun test test/unit/agent-tool-catalog.test.ts | exit 0; 39 pass / 0 fail after the B fix |
| section-a-19 | the five section-A files | exit 1, 8 pass / 19 fail: the known 19, identical |
| mutation-t08 | bun run test:mutation agent-isolation-t08.test.ts | gateway 60/60, engine 60/60, survivors 0 (mutation.md) |

Todo 6 QA (`test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`) is a subset of qa-t07 on the same tree and input; both passed there.

## Call-path sweep

git grep of the t08 symbols and changed files (tool-delivery, tool-permissions, agent-tool-adapters, agent-tool-engine.ts, agent-tool-mcp-server, enginePolicy, agent-isolation-t08, the candidate manifest): every importer is a test/unit/agent-* file, an agent-tool-* contract (.inproc reached through its .test.ts or the engine contract), the agent-collaboration contracts, or the policy-gate/registry contracts. The todo 7 E2 sweep list covers all of them, so it was reused unchanged for a direct comparison:

`bun test test/unit/agent- test/unit/release-pack.test.ts test/unit/engine-revision.test.ts test/unit/profile-prompt.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-control-native.contract.test.ts test/contract/agent-collaboration-extension.contract.test.ts test/contract/agent-research.contract.test.ts test/contract/attachment-engine.contract.test.ts`

-> 82 files (todo 7 E2: 81; +1 = test/unit/agent-isolation-t08.test.ts), 1458 pass / 4 fail (todo 7 E2: 1433 / 3).

### A. Known, identical: 3 attachment-engine cases in the shared sweep process

`document RPC rejects a PDF with forged MIME before native admission`, `native managed RPC persists queued provenance across reopen, compaction, replay and revoke`, `actual Claude subscription adapter emits document pages through its SDK prompt boundary`: the same three names as task-7/e2/verify.md section A (c7ffbc63's own verification: present on 0f60d73b and E1 3671a372, file passes alone). Not fixed here (orchestrator: must stay identical).

### B. Caused by the merge, fixed: T01 policy gate guard

`agent isolation guard: T01 policy gate: grants of tools that must not run never reach the engine policy, the granted operations or a recipient check` (test/unit/agent-isolation-t01.guards.ts:424). Actual `["query-docs","context7","[\"context7\",\"query-docs\"]"]`, expected `["query-docs","context7","query"]`.
- c7ffbc63: the guard exists (added by 8b51d4e4, todo 1 on E2) and passes (task-7/e2 sweep: test/unit/agent- all green except the 3 of A); E1 15615539: the guard does not exist (git show: 0 matches). So it is neither pre-existing nor a port defect: todo 1 encoded the pre-todo-8 MCP grant shape, and todo 8 changes that shape by design (the engine matches an MCP call by mcp/invocation.js's operation JSON [server, tool]; with the old shape product-built MCP grants were refused, E1 verify-attempt-3 D).
- Fix (test only): the expected tuple is the dispatch identity; every gate assertion is unchanged. t01-gate-r2: 39/0. The t01 mutation suite was not re-run (outside this phase's filter); the edited line is an expected value of a guard whose control now passes.

### C. Known, identical: the 19 agent_authority_unsupported contract failures

section-a-19: 8 pass / 19 fail: agent-api 8 (trusted HTTP lifecycle; startup warnings rejected/missing/non-array/null; delete with an open native question; native close refusal; deletion admission), gaps-restart Q-10 x4, agent-maintenance 1, agent-session-resume "stale QA 11/12/13" 1, attachment-flow Q06, J01-ux/isolation/traversal/revoke 5 (agent_authority_unsupported in the turn errors). Exactly the set of e2-port/verify.md A and task-7/e2 section-a-19. Not fixed here.

## Send-time rules on E2 with the real engine (BC3 as amended 2026-11-21)

Registered path = test/contract/agent-tool-network.contract.inproc.ts (real candidate engine clone, real session, scripted model turns or session.executeTool, local fixture servers and stdio MCP servers, product-built grants through the gateway's enginePolicy); module level = ENGINE_GUARDS in test/unit/agent-isolation-t08.guards.ts (the real E2 candidate modules: dispatch.js, fetcher.js, webfetch/websearch tools, mcp/resources.js). Both in qa-t08, all green.

| Rule | Evidence (test, observed values) |
|---|---|
| First URL checked before sending | network "QA-T08-H registered webfetch": lookups exactly one per hop; "QA-T08-A encoded URLs...": encoded credential path, IPv4-mapped and numeric loopback refused with 0 lookups, 0 page and 0 gateway requests |
| Every redirect hop, auto-redirect off | network QA-T08-H: 2 calls, 3 hops -> 3 lookups / 3 requests; QA-T08-F: a redirect to the gateway refused at that hop (agent_network_protected_address, gateway requests 0); guard "webfetch governed: ... allowed same-origin redirect" (one lookup per hop) and "provider fetch: each hop is checked; 303 and a POST's 302 continue as GET, 307 keeps the POST" |
| DNS result and connected address | guard "QA-T08-F DNS": a mixed public + private-range answer and a private answer refused with 0 requests; rebinding: the first answer is checked and used, the second (a private-range address) is never asked by the connection (answers 1, requests 1); network QA-T08-F: a private DNS answer refused before a connection |
| Gateway admin, loopback, internal always denied | guard "a grant naming no origin": gateway by name and by literal, a private answer and a credential page -> 0 requests (gateway hits 0) even with a grant naming nothing; guard "encoded and literal targets": 22 URL verdicts identical in the engine (agentTargetRefusal) and the gateway adapter; network QA-T08-H: product grant naming no site, /to-gateway refused, gatewayCalls 0 |
| Siteless web grant = public web (BC3 2026-11-21) | network QA-T08-H: product-built webfetch grant (no site) reads a public page, legacy by-name grant too; guard "a grant naming no origin": two public origins and a cross-origin redirect fetched; web_search guard: a grant naming no provider searches, a provider redirect to the gateway is refused; guard "the gateway checker and the engine authority give the same verdict": 8 required allow verdicts, all others deny on both sides |
| New on E2: no browser route for a governed session | guard "QA-T08-F webfetch governed on E2": listed signed-in host + app shell -> renders [], route http, signedInSkipped/renderSkipped agent_network_fence, 1 lookup, 1 fenced request; ungoverned keeps signed-in and incognito; fail-first proves the guard fails without the switch |
| MCP final inner tool identity | network "registered document MCP": the context7/query-docs grant runs query-docs only; resolve-library-id (readOnly schema) refused and never sent; product-built grant runs it; server effects exactly 2 query-docs calls; "registered proxy MCP": the proxy runs only docsproxy/search, describe/remove refused; guard "MCP grant identity": an extension spelling the same identity and non-MCP paths never match |
| Server-omitted mcp_list_resources = allowed servers only | network "registered MCP resources": the list without a server shows only context7 (never private); product grants naming no server list/read only the servers of the agent's MCP tool grants; without an MCP tool grant the read is refused; server reads exactly 2 context7 reads; "@mcp: mentions": only the granted server is expanded, the refused mention stays as typed and is never read |

## Side effects and home markers

- Home markers (names only: `ls -A ~` and `ls -A ~/.zigmini` without data/, before the first and after the last run): 0 added, 0 removed. ~/.zigmini/data was not opened; no production gateway API was called except the scan's read-only revision GET.
- .omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl: not modified (git status clean for it).
- The untracked .omo/evidence/attachments-293/runtime/model-logs/ (9 files, written by attachment-flow in section-a-19) was moved to the Trash.
