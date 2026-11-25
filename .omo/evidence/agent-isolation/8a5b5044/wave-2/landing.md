# Wave-2 landing: todos 9, 10, 12, 13 and origin/dev into feat/agent-isolation-8a5b5044

Executor: the wave-2 landing run (Claude Opus 5.5). Every merge and commit uses the owen-ever author and committer identity, no
Co-authored-by trailer, `--no-ff`, no rebase, no force, no push.

## Merges

| Step | Worktree | Commit | Parents | What |
| --- | --- | --- | --- | --- |
| 1 | w2e2 (`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2`) | `e50cec8b4275f901db734d95662a818bc373b0ce` | 3c484432 + 31af6d29 | todo 12 (t12) into the wave-2 lane |
| 2 | INT (`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int`) | `b1fa4898918fb8d47b142fc071fc505a8fae2234` | 0f60d73b + e50cec8b | wave-2 lane (todos 9, 10, 12, 13) into the integration branch |
| 3 | INT | `76b4843bc36f99ca498e3b0855a8acd396d2c962` | b1fa4898 + 5a774c7f | origin/dev 5a774c7f (merge base fdf2f755, 48 commits) |

Pre-checks: both worktrees clean on their branches; w2e2 HEAD 3c484432 and INT HEAD 0f60d73b as expected; INT HEAD is an ancestor of
w2e2 HEAD; w2e2 HEAD is an ancestor of t12 31af6d29. Steps 1 and 2 had no conflict. `git fetch origin` was used; the shared local dev
branch was not used.

## Conflicts in step 3 and their resolution

Files changed by both sides since fdf2f755: `CHANGELOG.md`, `docs/patch-notes-next.md`, `src/hub.ts`, `src/main.ts`.

| File | Git result | Resolution |
| --- | --- | --- |
| `CHANGELOG.md` | content conflict in `## Unreleased` | origin/dev's file as-is, plus the one line this branch had already added under `## Unreleased` (the wave-1 agent isolation entry), kept as the first bullet. `git diff origin/dev` of the result: that single added line. No new entry written. |
| `docs/patch-notes-next.md` | auto-merged | Result = origin/dev's file plus exactly this branch's existing changes (the confirmed-cause line of the f3-receipts.jsonl entry and the bug 410 and 411 entries); checked by comparing the changed lines of `diff origin/dev..merge` with `diff fdf2f755..HEAD` (equal). origin/dev has no 410 or 411 heading, so no number collision. No new entry written. |
| `src/hub.ts`, `src/main.ts` | auto-merged | Kept both sides; verified by `bunx tsc --noEmit` and the hub, work, reconcile and question-handoff unit files below. |
| `.omo/evidence/agent-isolation/8a5b5044/qa-index.json` | not touched by origin/dev | no union needed in step 3 |

Expected dev overlaps (754acd35/5a774c7f init-deep run claim and shipped manifest revision 3; 98cad5dd/7a159e9a git guard card in
hub/work/store/decisions/main/git-guard; 06a6d328, a5f0edac, 775360ff) produced no other text conflict.

## Shipped manifest (main command_seq 124)

- This branch never changes `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json`, `src/engine/compat.json` or any shipped
  patch; it adds only `omo-5.1.79-agent-isolation-tNN.patch` files. So the merged shipped manifest is origin/dev's revision 3 byte for
  byte (sha256 `4bd5aba13b689e013ffd8311159524004395cf84845104edbb4e36576a53a27f`, 15 patches, 91 files, candidate 5.1.79-zgw.3),
  with `omo-5.1.79-init-deep-advisor.patch` (sha256 `97fa47314636c421272133d06b329db17a8b190ba5653096d71d443f029d42de`) kept. No new shipped revision was needed: the
  agent isolation patches stay in the test-only candidate manifest until todo 30.
- Clean apply on stock 5.1.79, the repository's own way: `buildPatched("5.1.79", <clone>/omo, host/omo-check/patches)` from
  `src/engine/install.ts` (the builder of `host/omo-check` and `test/fixtures/contract-engine.ts`) on an APFS clone of the stock tree:
  91 original hashes verified, the 15 patches applied in manifest order with no unlisted file, 91 patched hashes verified, build
  `5.1.79-zgw.3`. Cross-check: the E2 (revision 1) omo.js plus only the init-deep-advisor patch gives `f70f05ca85ffcb2d`, the revision-3
  patched hash.
- compat.json: `omo` 5.1.79 and `senpi` 2026.11.18-3 equal the manifest's `upstream`; neither side changed compat.json.

## Candidate manifest re-derived on revision 3

Revision 3 changes one engine file against revision 1: `omo-ai/plugin/extensions/omo.js` (init-deep-advisor). Todo 10 (t10) also
patches that file. Both use `@@ replace @@` blocks on different functions (the advisor replaces `_0`, t10 replaces `l4`); the advisor
text does not contain t10's old text, so t10 applies unchanged. **No hunk was rebased.**

Fixture changes (this landing, data only):
- `test/fixtures/agent-isolation-baseline.manifest.json`: now a copy of the shipped revision 3 (was revision 1); its `about` names
  revision 3 and the 5a774c7f source hash. Without it `buildEngineClone` refuses (`candidate_base_mismatch` for omo.js).
- `test/fixtures/agent-isolation-candidate.manifest.json`: omo.js `originalSha256` = the revision-3 patched hash, `patchedSha256`
  recomputed; `revision` 2 -> 3; `about` names revision 3. Every other row unchanged.
- `test/fixtures/agent-tool-engine.ts`: comment only (E2 = revision 3, build 5.1.79-zgw.3).

Order (unchanged from the lane plus t12): **t02, t03, t05, t07, t08, t09, t11, t10, t13, t12**. Rehash: the shared engine
`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0` was only read and cloned with
`cp -cR` into an owned temp root; before and after: 91/91 revision-1 patched hashes, `ZIGMINI-MODIFIED.md` sha256
`e2d894921e308d76...` both times. On a fresh APFS clone of the built 5.1.79-zgw.3: every candidate original hash equals the revision-3
patched hash where the shipped manifest lists the file (0 mismatches; 51 rows are stock files), then each patch applied with
`src/engine/apply-patch.ts` in order (t02 5 files, t03 2, t05 5, t07 8, t08 7, t09 22, t11 1, t10 7, t13 14, t12 9), 62 files touched,
0 unlisted, 0 listed but untouched. Then `buildEngineClone` (test/fixtures/agent-tool-engine.ts) on the revision-3 engine passed:
"E2 5.1.79 revision 3 verified". Candidate manifest sha256: `8e3d8e27326a475c4e8705037b576c0237e6007ad77db6e3e00d25e36c0b836b`
(62 files, 10 patches).

| Patch | sha256 |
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
| omo-5.1.79-agent-isolation-t12.patch | `3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2` |

t02-t13 hashes equal the wave-2 lane-merge record; t12 is new in this landing.

| File | originalSha256 | patchedSha256 (recomputed) | Against the candidate before this landing |
| --- | --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | `49848b4b0857ba5e` | `76b3065d49201a04` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js` | `7dc2455df0af3425` | `7b0951f72db31407` | unchanged |
| `@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js` | `b1cae32b5fa7c3a5` | `8112860f55554929` | unchanged |
| `@code-yeongyu/senpi/dist/modes/rpc/host-capabilities.js` | `439d17914c2c24fc` | `11b1663a87010d5d` | unchanged |
| `@code-yeongyu/senpi/dist/main.js` | `89e80f802d14150a` | `a5a21e731828dc55` | unchanged |
| `@code-yeongyu/senpi/dist/core/skill-access.js` | `21f1ab089e97c212` | `b9e208e806ba4975` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skills.js` | `d2f652c9032a71ef` | `efc6541c1d4e1573` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/index.js` | `564c9f78d01ec1a5` | `9d5e96a01ba1ec5c` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skill-reveal.js` | `c028ed00f5758f19` | `ae8e1a3edb850d4d` | unchanged |
| `@code-yeongyu/senpi/dist/core/tools/bash.js` | `6a3cdd124d6d9850` | `c7799df37bcd44d2` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/spawn.js` | `3d2c84844a2a8840` | `a288f9315f72c260` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash.js` | `91a64487e0ea24af` | `85b06eb4477acf11` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/monitor.js` | `2f1d38f4b375a490` | `a13098b320f32927` | unchanged |
| `@code-yeongyu/senpi-codemode/src/tool/eval-tool.ts` | `d1a19d98170b60bb` | `7264a90b747d46af` | unchanged |
| `@code-yeongyu/senpi-codemode/src/tool/run-eval-cell.ts` | `b792968cf5ae3c81` | `9f4da550dee3ad2c` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/webfetch/webfetch/fetcher.js` | `4513c0bdfb0b2dbb` | `a61a729c18a31b9b` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/webfetch/webfetch/tool.js` | `da6548ac72918f7b` | `be3e11a65b35ca01` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/websearch/search.js` | `722889d028cbf201` | `efd7f7aae48226e1` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/websearch/tool.js` | `f9c8718b6b812e65` | `f40b0bf11bbb333d` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/resources.js` | `ba73cf268ffbc69d` | `85a0ea7fda6a59b3` | unchanged |
| `omo-ai/plugin/extensions/omo.js` | `f70f05ca85ffcb2d` | `65aa1ccdd3317a47` | **changed** (was `e1b0d4ef19dbd60e` / `afdb912b645adc2e`) |
| `@code-yeongyu/senpi/dist/core/sdk.js` | `7dc83da8a77a9dc9` | `c216940069ec720a` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/runner.js` | `70cab62fca0b5ee5` | `9aabc50c37e350c8` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/openai-image-gen/index.js` | `052833be43ad26f7` | `8175c7ee7807bf2c` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/openai-image-gen/externalize.js` | `62604682922641c8` | `23f628bae9d09451` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/state.js` | `5f6a4aa01f68438d` | `59bdba060bc50922` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/tool.js` | `4f9815ab2caa5d31` | `de48ae7153411554` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-bash/index.js` | `c1f61cbcbca4863c` | `72b8f4ff0614e6e7` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/tool-search/native-search.js` | `14f6cb7bac8b4a70` | `bb7bec8e48d74b99` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/openai-web-search/index.js` | `73d6c2820595042a` | `f9cf9dc264a198d4` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-web-search/index.js` | `0a76cb520797cd7b` | `67787dbe533ebc2a` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/index.js` | `02a01cabd11d2152` | `5ba8e4ab66172301` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/tool-search/index.js` | `616a44c96cd55b4a` | `068369f48791ebe9` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/speculative-summary.js` | `2d3e33488374735e` | `e0392ce3768637d4` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/openai-remote.js` | `c05158b4467963e9` | `b7ae7321fa876182` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/openai-remote-responses-v2.js` | `7971f9e942600b51` | `5aeff9e8d5d72793` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/cache-keepalive/index.js` | `c525f49b153d129b` | `73a7417ff0948bd4` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/types.d.ts` | `df7cfa9800bbc896` | `75acae3cbc7ce0ed` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/tools.js` | `c67a65fdaa92ad39` | `e9da0cffbd0a0261` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/options.js` | `35e8e4dcb80086ae` | `171ac6836b1f0b19` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/tools.d.ts` | `76100e0eb4ffb898` | `469c04cbe7858345` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/expose/call.js` | `8079b8f024a2a80f` | `fa59a971d1ec6cd9` | unchanged |
| `omo-ai/plugin/runtime/lsp-daemon/dist/cli.js` | `384196c1984ae618` | `67ac4659f2c56a13` | unchanged |
| `omo-ai/plugin/runtime/ast-grep-mcp/cli.js` | `1609e7c17c8795d1` | `28c1de3320c99239` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch-metadata.js` | `c47c4a2ab2d5b90e` | `3c10c72b821c5e25` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/context.js` | `ef6498405ae2b74e` | `be689bb8926ce0f4` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-output.js` | `621d40559bc5c24c` | `f47329b39a909dd2` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-input.js` | `17443f5918704c53` | `3a9e1956e081c8f9` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-resize.js` | `519fc6c22615fc88` | `58e6f46c1a52623c` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/kill-bash.js` | `4705af1830ba5680` | `85a7d286742a243c` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/monitor-rpc.js` | `43764227325e7550` | `d990e32bc74af2e6` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/monitor-permission.js` | `b4a3fd115f8e102d` | `89d793bc96794fde` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore-handlers.js` | `90222c2f8cd65595` | `5d9ede0c0eb9336f` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore-session.js` | `ba550412f115fd26` | `4324230ad357ba33` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/extension.js` | `0917f3058f6fc21d` | `dcb4711fecbd89a2` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/look-at/image-input.js` | `7cd2e6872e9b7019` | `4d75d6fa8daec9d5` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/look-at/runner.js` | `91d52d779806ed97` | `82bad8458469ddaa` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/video-in/index.js` | `3e13108128b79d92` | `d8fbd60b52efb9ff` | unchanged |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/reference-images.js` | `855bfb8ff79c4eb3` | `fe78ca833daa0695` | unchanged |
| `@code-yeongyu/senpi/dist/extensions/html-render/images.js` | `4cfeb5ae9cc068a7` | `75c0bc64dab70663` | unchanged |
| `@code-yeongyu/senpi/dist/extensions/html-render/tool.js` | `a81c77c6b40f0b0c` | `73236293a9403d4b` | unchanged |
| `@code-yeongyu/senpi/dist/host-tools.js` | `c9f9614730b6eef4` | `cab20da77c6a0a6b` | unchanged |

## Tests

Clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`, `bun run heavy test` (one slot per command), foreground, perl alarm
limits. Engine: `AGENT_TOOL_ENGINE_SOURCE=<temp root>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (the revision-3 build
above), `ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine`, no ZGW_OMO_BIN. Free disk before each command 78.2-81.9 GiB;
fseventsd RSS 5-11 MB. HEAD 76b4843b plus the three fixture edits above.

| Command | Result |
| --- | --- |
| `bunx tsc --noEmit` | exit 0 |
| `bun test test/unit/engine-boundary.test.ts` | 2 pass, 0 fail |
| `bun test` 200 unit files (all todo 1-13 files, every unit file whose test or guard imports a code file changed by either side since fdf2f755, every unit test using a guard changed by either side, and engine-5179-init-deep-advisor; includes git-guard, git-guard-memory, thinking-scope, usage-command, work-question-handoff, reconcile-store, reconcile-work, decision-reconcile, hub, hub-text, work, work-watch, work-store, work-question-release, main-question-guard runners) | 3820 pass, 8 fail: all 8 in `engine-compaction-original-package` (`compaction_original_lab_needs_contract_engine`, test/fixtures/engine/compaction-original/lab.ts:40 requires the cache path to contain `zgw-contract-engine`; my first cache folder was named `cache`). Harness setup, not product. |
| same file after renaming the owned cache folder to `zgw-contract-engine` | 8 pass, 0 fail (unit total 3828/3828) |
| A: `bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` | exit 0, 8 pass across 2 files; inner engine 22/22, authority boundary 9/9, restricted exec 11/11, network 8/8, provider 6/6 (QA-T09-H/F/A, P01-P10, E2 Claude SDK names) |
| B: 15 call-path contracts (agent-tool-provider-process, agent-terminal-handles, agent-memory-identity, agent-tool-isolation, agent-history, agent-tool-policy-gate, agent-tool-registry, agent-collaboration-baseline, agent-collaboration-tool-permission, agent-tool-aside-hold, agent-tool-races, agent-tool-resume, agent-tool-migration, harness-isolation, agent-media-tools) | exit 0, 35 pass across 15 files |
| C: `bun test test/contract/agent-code-tools.contract.test.ts` with T10_TYPESCRIPT_PACKAGE (APFS copy of the Bun cache typescript 6.0.3), T10_AST_GREP_SG (ast-grep 0.45.0 by the clone's skill install.sh `--method=github` in an isolated home, sg sha256 `92b5c91bad81864b...`, same as the t10 lane), short TMPDIR | 3 pass; T10_REAL_ENGINE readers 5, outsideRefused 1, renameFilesChanged 2, releases 8; T10_REAL_AST searchFiles 3, outsideRefused 3, ungrantedRefused 2, releases 7; T10_TOOL_CHANGED changedRuns 0, staleRuns 0, regrantedRuns 1 |
| D: known-failure set (agent-api, agent-collaboration-gaps-restart, agent-maintenance, agent-session-resume, attachment-flow, agent-control-native) | 11 pass, 19 fail; 13 `agent_authority_unsupported` lines |
| E: dev's new contracts (init-deep-run-claim, init-deep-work, git-guard-recommit, thinking-scope) | exit 0, 7 pass across 4 files |

Contract totals: 8 + 35 + 3 + 30 + 7 = 83 tests run, 64 pass, 19 fail (all known).

### Known-failure comparison

The 19 failure names of run D equal `task-12/verify-attempt-1/known-failure-names.txt` exactly (19 now, 19 before, 0 new, 0 gone):
agent-api 8 (the todo-4 HTTP 503 set), gaps-restart Q-10 x4, agent-maintenance 1, agent-session-resume 1 (stale QA 11/12/13),
attachment-flow 5 (Q06, J01-ux/isolation/traversal/revoke). `agent_authority_unsupported` lines: 13, as in the t12 record.
agent-control-native: all pass. No todo-1 fs.watch readiness timeout appeared in any run.

### Mutation

No code region changed while resolving conflicts (CHANGELOG text; fixture hash data, about texts and one comment), so no
conflict-resolution mutation run was due. test:all and test:mutation were not run (final gate).

## Scan

Temporary index (`GIT_INDEX_FILE=<temp> git -C <int> read-tree HEAD`, `... add -A`, which staged this file and the three fixture
edits), then `GIT_INDEX_FILE=<temp> ~/.bun/bin/zigmini scan <int>` (env without ZIGMINI_HOME/ZGW_HOME, default baseline lookup): exit 0,
`SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"allowedRepo":0,"hashes":16}`.
Run on HEAD 76b4843b plus the draft of this file, and again on its final text before the commit (same result).

## Cleanup receipt

- Moved to the Trash (absolute path checked, one rename each, no `..`): the owned short root under /tmp (T10 TMPDIR, TypeScript copy,
  ast-grep install home and sg), one empty owned `$TMPDIR/zgw-w2land-*` folder from a failed mktemp, and 9 untracked
  `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json` files the unit runs wrote (none tracked). The owned temp
  root (engine clones, revision-3 build, logs, scan indexes) is trashed right after this commit; the final report records it. The
  Trash was not emptied.
- Not touched: the shared engine folder (only read, hashes equal before and after), the shared `$TMPDIR/zgw-contract-engine` cache.
- Processes left: 0. Launchd test labels: 0 (no launchd label was created).
- `$TMPDIR` top-level entries newer than the run marker, excluding the owned roots: 374, almost all `api-world-*`, `collaboration-store-*`,
  `retired-zgw-agent-session-*`, `admission-world-*`, `read-guard-*`, `mutable-core-*`, `artifact-*` (the known fixture leak, bug 411)
  plus engine runtime folders (`senpi-*`, `omo-lsp-*`, `omo-host-warmup-*`). Their creator cannot be proven from timestamps alone, so
  they were left in place and are reported, not deleted.
- `~/.zigmini` entries newer than the marker, heavy-slots excluded: 3, all production state (gateway log, the heavy-slots folder entry,
  one gateway data file). None is a test home. Listed by name only; nothing under `~/.zigmini/data` was opened.
- `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (not in `git status`).
