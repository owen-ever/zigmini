# Wave-2 lane merge: todos 9, 10 and 13 into feat/agent-isolation-8a5b5044-w2e2

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2`, start HEAD `fc71b614` (todos 1-8, 11 and the todo-7 engine-boundary fix), clean.
Every merge and commit below uses the owen-ever author and committer identity and no Co-authored-by trailer. Nothing is pushed; origin/dev is not merged.

## Merges

| Step | Commit | Parents | Lane |
| --- | --- | --- | --- |
| 1 | `617bf4b956858229374d429528e368c08a2ddd1f` | fc71b614 + 16530952 | todo 9 (t09, base e80fe5af) |
| 2 | `4505d49db92cecc3a94eec085ec0eaf50ba9d22f` | 617bf4b9 + b36b8aec | todo 10 (t10, base cf0ad1d8) |
| 3 | `ecb13527e57f25f2bfcee26781e7ac5068ba6366` | 4505d49d + 6b48c632 | todo 13 (t13, base fc71b614) |
| fix | `6c9a677a2d02a78728b7008ac01a377db6b86417` | ecb13527 | todo 13 engine guards load the merged candidate patches (see below) |

All three were `git merge --no-ff`. Text conflicts appeared in every step only in
`.omo/evidence/agent-isolation/8a5b5044/qa-index.json` and `test/fixtures/agent-isolation-candidate.manifest.json`.
`host/omo-bridge/agent-execution.ts`, `src/hub.ts` and `host/omo-bridge/agent-tool-adapters.ts` merged without conflict. The merged
`agent-execution.ts` keeps `export { installRestrictedExecution } from "../../src/engine/restricted-execution.ts"` (todo-7 fix), the
todo 9 `"image"` ExecKind and the todo 10 `lsp`/`ast` code launch.

### qa-index.json

Union of rows (exact-row identity, no row of the base removed by either side):

| Step | base | ours | theirs | removed by either side | result |
| --- | --- | --- | --- | --- | --- |
| t09 | 254 | 267 | 314 | 0 | 327 |
| t10 | 267 | 327 | 301 | 0 | 361 |
| t13 | 267 | 361 | 279 | 0 | 373 |

### Candidate manifest and patch order

Bases: t09 was written on t02, t03, t05, t07, t08; t10 on t02-t08 + t11; t13 on t02-t08 + t11. The applier
(`src/engine/apply-patch.ts`) matches hunks at exact line positions (no fuzz), so any later patch that changes a file an earlier one
changed needs its line numbers moved, whatever the order. Orders tried in memory with the applier on the E2 files:

| Order after t08 | Result |
| --- | --- |
| t09, t11, t10, t13 | t10 fails: dispatch.js context mismatch (t09 added lines above its hunk) |
| t11, t10, t09, t13 | t09 fails: agent-session.js |
| t09, t11, t13, t10 | t13 fails: dispatch.js |
| t11, t10, t13, t09 | t13 fails: dispatch.js |
| t11, t13, t10, t09 | t10 fails: agent-session.js |
| t11, t13, t09, t10 | t09 fails: agent-session.js |
| t09, t11 / t11, t09 | both apply (disjoint files) |

Final order: **t02, t03, t05, t07, t08, t09, t11, t10, t13** (t09 and t11 unchanged; t10 and t13 rebased by header only).
Rebase rule: a hunk is moved only to the single position where its whole old text (context and removed lines) matches the file
produced by the earlier patches; the hunk body is unchanged, so the behaviour is the same.

| Patch | File | Hunk move |
| --- | --- | --- |
| t10 | permission-system/dispatch.js | `-354 +355` -> `-601 +602` (t09 adds lines above) |
| t13 | permission-system/dispatch.js | `-523 +523` -> `-776 +776` (t09 and t10 add lines above) |
| t13 | core/agent-session.js | `-11020 +11025` -> `-11025 +11030` (t10 adds lines above); hunks 54, 1488, 1508 unchanged |

No test pins the old t10 or t13 patch hash (git grep of the old sha256 prefixes in test/, src/, host/: none).

Rehash: shared engine `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0` cloned with
`cp -cR` into an owned temp root (the shared folder was only read); 91/91 baseline patched hashes verified on the clone first. The
manifest at HEAD was then proven on a second fresh APFS clone: `verifyHashes` baseline patched 91/91, candidate original 55/55, then
each patch applied in order (t02 5 files, t03 2, t05 5, t07 8, t08 7, t09 22, t11 1, t10 7, t13 14; no unlisted file), candidate
patched 55/55. originalSha256 values equal the shipped manifest values of every lane (0 mismatches) and the baseline patched hashes.

Candidate manifest sha256 at HEAD: `f708359783098bc0a116721b4a637d1da1eed568de8d5f90188686b9de723262` (55 files, 9 patches).

| Patch | sha256 at HEAD |
| --- | --- |
| omo-5.1.79-agent-isolation-t02.patch | `0094ad4c3d2789019efdcb874a1e47494cc37587b9094ccc266a4b168f00c91d` |
| omo-5.1.79-agent-isolation-t03.patch | `1b1b0d661f115161b2974ced0cf16f3b890561a28444ca4eb522a27b86819bd3` |
| omo-5.1.79-agent-isolation-t05.patch | `adbb44ee5914e659c64f16f77db535b368f571d46b8b837510fca375e0bf0744` |
| omo-5.1.79-agent-isolation-t07.patch | `a6f8306856b17bd37cdab212a4ccf127e3c9ba90a43d58e92d0b99ec83e8be73` |
| omo-5.1.79-agent-isolation-t08.patch | `700fa4fa1a483c0a919695740294c07bb1e1dd1609f72792d026800ca2a3ab96` |
| omo-5.1.79-agent-isolation-t09.patch | `59fbb9a2052c94752e973fd5484721b2cee62f860aac3d46ad3e79d5353ce1e0` |
| omo-5.1.79-agent-isolation-t11.patch | `f8d3944038cba35c6d3aebe80835590205ca56adc270071f3856d72ea7f3a3d8` |
| omo-5.1.79-agent-isolation-t10.patch | `4dd321d4630b574978fd186f3de45711dd57375bdb96102b17623e5b5bd887fe` |
| omo-5.1.79-agent-isolation-t13.patch | `d6cf09fc9b2656092518d9b896aa2e3a4e8dc179c131c19cbfee6a123b9d3434` |

| File | originalSha256 | patchedSha256 (recomputed) | Compared with lane manifests |
| --- | --- | --- | --- |
| `senpi/dist/core/agent-session.js` | `49848b4b0857ba5e` | `76b3065d49201a04` | **new (combined)** |
| `senpi/dist/core/extensions/builtin/permission-system/dispatch.js` | `7dc2455df0af3425` | `49f1c209f12e708f` | **new (combined)** |
| `senpi/dist/modes/rpc/connection-handler.js` | `b1cae32b5fa7c3a5` | `8112860f55554929` | same as fc71, t09, t10, t13 |
| `senpi/dist/modes/rpc/host-capabilities.js` | `439d17914c2c24fc` | `11b1663a87010d5d` | same as fc71, t09, t10, t13 |
| `senpi/dist/main.js` | `89e80f802d14150a` | `a5a21e731828dc55` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/skill-access.js` | `21f1ab089e97c212` | `b9e208e806ba4975` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/mcp/skills.js` | `d2f652c9032a71ef` | `efc6541c1d4e1573` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/mcp/index.js` | `564c9f78d01ec1a5` | `9d5e96a01ba1ec5c` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/mcp/skill-reveal.js` | `c028ed00f5758f19` | `ae8e1a3edb850d4d` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/tools/bash.js` | `6a3cdd124d6d9850` | `c7799df37bcd44d2` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/spawn.js` | `3d2c84844a2a8840` | `a288f9315f72c260` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/bash.js` | `91a64487e0ea24af` | `85b06eb4477acf11` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/monitor.js` | `2f1d38f4b375a490` | `a13098b320f32927` | same as t13 |
| `senpi-codemode/src/tool/eval-tool.ts` | `d1a19d98170b60bb` | `7264a90b747d46af` | same as fc71, t09, t10, t13 |
| `senpi-codemode/src/tool/run-eval-cell.ts` | `b792968cf5ae3c81` | `9f4da550dee3ad2c` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/webfetch/webfetch/fetcher.js` | `4513c0bdfb0b2dbb` | `a61a729c18a31b9b` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/webfetch/webfetch/tool.js` | `da6548ac72918f7b` | `be3e11a65b35ca01` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/websearch/websearch/search.js` | `722889d028cbf201` | `efd7f7aae48226e1` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/websearch/websearch/tool.js` | `f9c8718b6b812e65` | `f40b0bf11bbb333d` | same as fc71, t09, t10, t13 |
| `senpi/dist/core/extensions/builtin/mcp/resources.js` | `ba73cf268ffbc69d` | `85a0ea7fda6a59b3` | same as fc71, t09, t10, t13 |
| `node_modules/omo-ai/plugin/extensions/omo.js` | `e1b0d4ef19dbd60e` | `afdb912b645adc2e` | same as t10 |
| `senpi/dist/core/sdk.js` | `7dc83da8a77a9dc9` | `c216940069ec720a` | same as t09 |
| `senpi/dist/core/extensions/runner.js` | `70cab62fca0b5ee5` | `9aabc50c37e350c8` | same as t09 |
| `senpi/dist/core/extensions/builtin/openai-image-gen/index.js` | `052833be43ad26f7` | `8175c7ee7807bf2c` | same as t09 |
| `senpi/dist/core/extensions/builtin/openai-image-gen/externalize.js` | `62604682922641c8` | `23f628bae9d09451` | same as t09 |
| `senpi/dist/core/extensions/builtin/imagegen/state.js` | `5f6a4aa01f68438d` | `59bdba060bc50922` | same as t09 |
| `senpi/dist/core/extensions/builtin/imagegen/tool.js` | `4f9815ab2caa5d31` | `92d9f7fda004031c` | same as t09 |
| `senpi/dist/core/extensions/builtin/anthropic-bash/index.js` | `c1f61cbcbca4863c` | `72b8f4ff0614e6e7` | same as t09 |
| `senpi/dist/core/extensions/builtin/tool-search/native-search.js` | `14f6cb7bac8b4a70` | `bb7bec8e48d74b99` | same as t09 |
| `senpi/dist/core/extensions/builtin/openai-web-search/index.js` | `73d6c2820595042a` | `f9cf9dc264a198d4` | same as t09 |
| `senpi/dist/core/extensions/builtin/anthropic-web-search/index.js` | `0a76cb520797cd7b` | `67787dbe533ebc2a` | same as t09 |
| `senpi/dist/core/extensions/builtin/websearch/index.js` | `02a01cabd11d2152` | `5ba8e4ab66172301` | same as t09 |
| `senpi/dist/core/extensions/builtin/tool-search/index.js` | `616a44c96cd55b4a` | `068369f48791ebe9` | same as t09 |
| `senpi/dist/core/extensions/builtin/compaction/speculative-summary.js` | `2d3e33488374735e` | `e0392ce3768637d4` | same as t09 |
| `senpi/dist/core/extensions/builtin/compaction/openai-remote.js` | `c05158b4467963e9` | `b7ae7321fa876182` | same as t09 |
| `senpi/dist/core/extensions/builtin/compaction/openai-remote-responses-v2.js` | `7971f9e942600b51` | `5aeff9e8d5d72793` | same as t09 |
| `senpi/dist/core/extensions/builtin/cache-keepalive/index.js` | `c525f49b153d129b` | `73a7417ff0948bd4` | same as t09 |
| `senpi/dist/core/extensions/types.d.ts` | `df7cfa9800bbc896` | `75acae3cbc7ce0ed` | same as t09 |
| `senpi/dist/core/extensions/builtin/anthropic-subscription/tools.js` | `c67a65fdaa92ad39` | `e9da0cffbd0a0261` | same as t09 |
| `senpi/dist/core/extensions/builtin/anthropic-subscription/options.js` | `35e8e4dcb80086ae` | `171ac6836b1f0b19` | same as t09 |
| `senpi/dist/core/extensions/builtin/anthropic-subscription/tools.d.ts` | `76100e0eb4ffb898` | `469c04cbe7858345` | same as t09 |
| `senpi/dist/core/extensions/builtin/mcp/expose/call.js` | `8079b8f024a2a80f` | `fa59a971d1ec6cd9` | same as t10 |
| `node_modules/omo-ai/plugin/runtime/lsp-daemon/dist/cli.js` | `384196c1984ae618` | `67ac4659f2c56a13` | same as t10 |
| `node_modules/omo-ai/plugin/runtime/ast-grep-mcp/cli.js` | `1609e7c17c8795d1` | `28c1de3320c99239` | same as t10 |
| `senpi/dist/core/extensions/builtin/permission-system/dispatch-metadata.js` | `c47c4a2ab2d5b90e` | `3c10c72b821c5e25` | same as t10 |
| `senpi/dist/core/extensions/builtin/terminal/tools/context.js` | `ef6498405ae2b74e` | `be689bb8926ce0f4` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/bash-output.js` | `621d40559bc5c24c` | `f47329b39a909dd2` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/bash-input.js` | `17443f5918704c53` | `3a9e1956e081c8f9` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/bash-resize.js` | `519fc6c22615fc88` | `58e6f46c1a52623c` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/kill-bash.js` | `4705af1830ba5680` | `85a7d286742a243c` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/tools/monitor-rpc.js` | `43764227325e7550` | `d990e32bc74af2e6` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/monitor-permission.js` | `b4a3fd115f8e102d` | `89d793bc96794fde` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/restore-handlers.js` | `90222c2f8cd65595` | `5d9ede0c0eb9336f` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/restore-session.js` | `ba550412f115fd26` | `4324230ad357ba33` | same as t13 |
| `senpi/dist/core/extensions/builtin/terminal/extension.js` | `0917f3058f6fc21d` | `dcb4711fecbd89a2` | same as t13 |

## Semantic conflicts found by the tests

1. **Fixed (6c9a677a).** `test/unit/agent-isolation-t13.guards.ts` built dispatch.js from a fixed list (t02, t07, t08, t13) and
   imported it alone next to a copied types.js. After the merges the t13 dispatch.js hunk sits on t09/t10 content
   (`patch_hunk_position`), and t09 adds `import ... from "../../../turn-retry-eligibility.js"` and
   `"../anthropic-subscription/tools.js"` to dispatch.js (`Cannot find module`). The guards now apply, for dispatch.js and the
   t09-patched tools.js, each file's sections of the candidate manifest's patches in its order (E2 hash checked first; the t13 patch
   must still change dispatch.js), and link the unpatched types.js and turn-retry-eligibility.js to the read-only E2 files. Result:
   9/9 pass, including the check that the manifest's t13 hashes match the shared contract fixture build.
2. **Open, needs the plan owner.** `test/contract/agent-tool-provider.contract.inproc.ts:208` (todo 9, QA-T09-H/F Anthropic Messages,
   P02/P09/P10) expects `executeTool(<deferred tool>, {}, { activateInactiveTool: true })` to be refused as
   `blocked:...(permission_pending|agent_tool_denied)`. On the merged engine it is refused earlier as
   `inactive_tool:Tool get_goal is registered but inactive`. Cause, confirmed by the traced code path in the patched agent-session.js:
   `executeTool` (line 4281) -> `_activateLazyTool` (4370) -> `_lazyToolActivation.activate` -> `setActiveToolsByName` (4432), where
   the t10 hunk (`zgw.agentActiveTools`) replaces the requested set with the registered agent's own set, by design ("no other caller
   (an MCP registration, a tool search or lazy activation, ...) activates a tool that agent may not hold"). The tool never runs in either
   lane; only the refusal point differs. The assertion was not changed here: choosing the integrated expectation (accept the t10
   activation fence as the refusal, or keep the t09 permission-gate path) is a plan decision. Reproduced twice (runs 1 and 2 below).

## Tests (clean env -i, heavy test slot, foreground, perl alarm)

Engine for every run: `AGENT_TOOL_ENGINE_SOURCE=<temp root>/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`,
`ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine` (contract-engine.ts expects the folder holding `5.1.79-<key>`), no ZGW_OMO_BIN.
Free disk before each heavy command 55-73 GiB; fseventsd RSS 5-11 MB.

| Command | HEAD | Result |
| --- | --- | --- |
| `bunx tsc --noEmit` (run 1) | ecb13527 | exit 1: TS2688 no type definition for 'bun' (the worktree had no node_modules) |
| `bunx tsc --noEmit` (after APFS copy of the main checkout's node_modules, same bun.lock) | ecb13527 | exit 0 |
| `bunx tsc --noEmit` (after the guard fix) | 6c9a677a (tree) | exit 0 |
| `bun test test/unit/engine-boundary.test.ts` | ecb13527 | 2 pass, 0 fail |
| `bun test` 76 unit files (todo 1, 3, 4, 5, 8, 9, 10, 11, 13 files and every unit file importing a merged file, by git grep) | ecb13527 | 1675 pass, 27 fail: T13 engine 6 (patch list, item 1), T04 20 (no engine env: "gateway OMO is not pinned"), cli-pair 1 (no jsqr: no node_modules) |
| `bun test` t13 + t04 + cli-pair with the engine env and node_modules | ecb13527 | 40 pass, 6 fail (T13 engine: missing import, item 1) |
| `bun test test/unit/agent-isolation-t13.test.ts` | 6c9a677a (tree) | 9 pass, 0 fail |
| `bun test test/contract/agent-tool-engine.contract.test.ts` (runs 1 and 2) | ecb13527 | 4 pass, 1 fail: inner engine 22/22, authority boundary 9/9, restricted exec 11/11, network 8/8, provider 5/6 (item 2) |
| `bun test test/contract/agent-tool-provider-process.contract.test.ts` | ecb13527 | 1 pass |
| `bun test test/contract/agent-code-tools.contract.test.ts` (run 1, no T10 inputs) | ecb13527 | 0/3: T10_AST_GREP_SG unset, typescript package unset |
| same, with T10_TYPESCRIPT_PACKAGE (APFS copy of the Bun cache typescript 6.0.3), T10_AST_GREP_SG (ast-grep 0.45.0 by the clone's skill install.sh in an isolated home; sg sha256 92b5c91b..., same as the t10 lane) and a short TMPDIR | ecb13527 | 3 pass; T10_REAL_AST searchFiles 3, outsideRefused 3, ungrantedRefused 2, releases 7; T10_TOOL_CHANGED changedRuns 0, staleRuns 0, regrantedRuns 1 |
| `bun test test/contract/agent-terminal-handles.contract.test.ts` | ecb13527 | 8 pass |
| `bun test test/contract/agent-memory-identity.contract.test.ts` | ecb13527 | 3 pass |
| `bun test test/contract/agent-tool-isolation.contract.test.ts` | ecb13527 | 5 pass |
| `bun test test/contract/agent-history.contract.test.ts` | ecb13527 | 1 pass |

Known failures: `agent_authority_unsupported` appears 0 times in all logs of these runs, and no todo-1 policy-gate/registry fs.watch
wait or Q06/Q12 race failed in them. Those suites (the 19 agent_authority_unsupported and the fs.watch races) were not in this scope,
so their counts are not compared here. Mutation runs were not part of this merge; no new test case was written.

## Scan

Temporary index (`GIT_INDEX_FILE=<temp> git read-tree HEAD`, `git add -A`), then `GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <worktree>`
(env -u ZIGMINI_HOME -u ZGW_HOME, default baseline lookup): exit 0,
`SECURITY_SCAN_SUMMARY {"status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}}}`.
Run on HEAD 6c9a677a plus this file, and again on its final text before the commit (same result).

## Cleanup receipt

- Moved to the Trash (absolute path checked, one rename each): the owned temp root (engine clone, second verification clone, logs, scan
  index), the owned short root under /tmp (TMPDIR of the T10 run, TypeScript copy, ast-grep install home and sg), the APFS copy of
  node_modules in the worktree, and `$TMPDIR/zgw-t10-ast-*` left by the first T10 run (it threw on the unset T10_AST_GREP_SG after its
  mkdtemp; a fixture follow-up, not changed here). Left: 0. The Trash was not emptied.
- Not touched: the shared engine folder (only read), the shared `$TMPDIR/zgw-contract-engine` cache (last changed before this run), and
  two `$TMPDIR/zgw-contract-*` folders from 16:54 and 16:59 whose layout (explicit-agent) none of these suites makes; another worktree's
  test:all ran in the same window, so they are not proven to be this run's.
- Processes left: 0. Launchd test labels: 0. Guard temp folders (`zgw-t13-engine-*`): 0 (the unit file trashes them).
- `~/.zigmini` paths newer than the run's marker, heavy-slots excluded: 15, all production or session state (gateway and bridge logs,
  housekeeping log, the running gateway's own data files, and git-guard pass records of this session's git commands); none is a test
  home. No file under ~/.zigmini/data was opened.
- `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (git status clean apart from this file); no attachment model-logs.

## Semantic conflict 2: resolution (QA-T09-H/F Anthropic Messages deferred tool)

Start HEAD `4d43e982`, clean. Engine: the same candidate manifest at HEAD (sha256 `f7083597...`, order t02, t03, t05, t07, t08, t09, t11,
t10, t13), built by `buildEngineClone` on an owned APFS clone (`cp -cR`) of the shared E2 engine (the shared folder was only read).
No engine patch and no manifest changed in this step.

### Evidence on the merged engine (probe suite, not committed)

A temporary suite with the same setup as `agent-tool-provider.contract.inproc.ts` (copied, then moved out of the worktree and trashed) ran
`h.session.executeTool(<deferred>, {}, { activateInactiveTool: true })` for each case. Run 1 failed only in case (b), at the test's own
`grant()` (`tool_request_invalid`: `get_goal` is not in `CARD_OPERATIONS`, so the card had no operation; the catalog row's operation is `self`).
Run 2 (that operation supplied) passed 3/3:

| Case | Session | Grant of the deferred tool | Result | Ran | Active after |
| --- | --- | --- | --- | --- | --- |
| a | registered agent (governed) | none | `inactive_tool:Tool get_goal is registered but inactive` | no | no |
| b | registered agent (governed) | owner grant (catalog operation `self`) pushed by the Hub | lazily activated and ran (`{"goal": null}`); also declared on the wire | yes | yes |
| main | `zgw_role: main`, no external authority | n/a | ran | yes | yes |
| work | `zgw_role: work`, no external authority | n/a | ran | yes | yes |

Confirmed (by the runs and the traced path `executeTool` -> `_activateLazyTool` -> `setActiveToolsByName`, t10 hunk -> agent-control
`installActiveTools(..., () => activeTools())`, where `activeTools()` = base tools + `grantedNames()` + `requestable()`):
a granted deferred tool is still lazily activated and run; an ungranted one is refused before any execution. So todo 10 has no
regression here, and the t10 activation fence and the t09 permission gate enforce the same invariant (no run without the grant). Only
the refusal point differs: on the merged engine the agent's own active set refuses first.

### Plan acceptance (quoted from `.omo/plans/agent-isolation-review-20261114.md`)

- Todo 9 acceptance: "grant 없는 native search/image declaration·암묵적 검색 요청·host 저장이 없다. 거부 오류가 wire 송신 0으로 이어진다.
  metadata discovery는 실행 권한을 만들지 않는다."
- QA-T09-H: "허가된 OpenAI/Anthropic 및 opt-in provider payload를 실제 runner+scripted transport에서 확인한다."
- QA-T09-F: "tools 빈 목록, model switch/fallback, hook 오류, revoke 직전 송신, image 저장 실패를 주입한다."
- QA-T09-A: "Google config.tools, OpenRouter/Moonshot/Z.ai, native tool search, opt-in bash 변환으로 로컬 active 필터를 우회하지 못한다. ..."
- BC6 provider: "... native 변형은 coverage P01~P10의 정확한 논리 등록에 결속한다. 분리할 수 없는 intrinsic 검색은 권한 없을 때 명시적으로
  거부하며 모델을 교체하지 않는다. ..."

None of these names the permission gate as the required refusal point. They require that discovery creates no execution authority and
that native tool search cannot get around the local active filter. On the merged engine the local active filter is exactly what refuses
the ungranted deferred tool. So the plan requires the invariant "not run without the grant", not the permission-gate path. This is not
an operator decision.

### Test change (`test/contract/agent-tool-provider.contract.inproc.ts`)

- The ungranted deferred tool must be refused before any execution, at either gate: `inactive_tool:` (t10 active set) or
  `blocked:...(permission_pending|agent_tool_denied)` (permission gate), and it must not be in `getActiveToolNames()` afterwards.
- New, so the case is not weaker: the owner grants that same tool and the Hub pushes the policy; it must then run (`"ran"`). The owner
  revokes it and the Hub pushes again; it must be refused again before execution and be inactive.
- `grant()` takes the catalog operation (`CATALOG` builtin row, first operation) for a card tool not in `CARD_OPERATIONS`; the listed
  values are unchanged.
- Fail-first: the old assertion fails on the merged engine with identical inputs (runs 1 and 2 above in this file); the new one passes on
  it. No production code changed, so there is no production fail-first pair.

### Re-runs (clean env -i, heavy slot, foreground, perl alarm; engine env as above)

| Command | Result |
| --- | --- |
| `bun test test/contract/agent-tool-engine.contract.test.ts` | exit 0; outer 5 pass; inner engine 22/22, authority boundary 9/9, restricted exec 11/11, network 8/8, provider 6/6. Provider evidence `QA-T09-H/F/P02-P09-P10`: deferred `get_goal`, deferredRun `inactive_tool`, grantedDeferredRun `ran` |
| `bun test test/contract/agent-code-tools.contract.test.ts` (T10_TYPESCRIPT_PACKAGE: APFS copy of Bun cache typescript 6.0.3; T10_AST_GREP_SG: ast-grep 0.45.0 by the clone's skill install.sh `--method=github` in an isolated home, sg sha256 `92b5c91b...`, same as the t10 lane; short TMPDIR) | 3 pass; T10_REAL_ENGINE readers 5, outsideRefused 1, releases 8; T10_REAL_AST searchFiles 3, outsideRefused 3, ungrantedRefused 2, releases 7; T10_TOOL_CHANGED changedRuns 0, staleRuns 0, regrantedRuns 1 |
| `bun test test/contract/agent-terminal-handles.contract.test.ts` | 8 pass |
| `bun test test/unit/agent-isolation-t09.test.ts test/unit/agent-isolation-t10.test.ts test/unit/engine-boundary.test.ts` (guards load through them) | 40 pass, 0 fail |
| `bunx tsc --noEmit` (TypeScript 7.0.2 from the APFS copy of the main checkout's node_modules, same bun.lock) | exit 0 |
| `bun run test:mutation agent-isolation-t10` (fresh random seed) | seed 1255088511, sample 24 (candidates 56 code + 25 exposure), killed 24/24, survivors 0; 8 mutants in `host/omo-bridge/agent-control.ts` (the agent active-set fence). Evidence `wave-2/mutation-runs/seed-1255088511.json` |

Free disk before each heavy command 40-51 GiB; fseventsd RSS 5-12 MB.

### Cleanup receipt (this step)

- Trashed: the owned temp root under `$TMPDIR` (engine clone, probe suite, logs, scan index), the owned short root under `/tmp`
  (TMPDIR of the T10 run, TypeScript copy, ast-grep install home and sg), and the APFS copy of node_modules in the worktree. Left: 0.
- Processes left: 0. Launchd test labels: 0.
- `~/.zigmini` files newer than the run marker, heavy-slots excluded: 8, all production or session state written by the running gateway
  and this session (gateway, bridge and housekeeping logs, the gateway's own data files, git-guard state). None is a test home. Listed by
  name only; nothing under `~/.zigmini/data` was opened.
