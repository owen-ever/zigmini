# P09 (operator decision 가, work 8a5b5044): no native bash schema for a registered agent whose bash is eval-only

Branch feat/agent-isolation-8a5b5044-ffix-p09 from INT aa372c2e. Run records: `records.jsonl` (HEAD, HEAD^{tree}, the uncommitted file
list and diff hash, command, exit, log, disk and fseventsd before/after). Logs are under `logs/` (git-ignored). Scripted local models
and the local Anthropic capture provider only; no real network, browser, account or paid model. Engines were built offline from an APFS
clone of a verified stock 5.1.79 tree (all 172 `originalSha256` of the shipped manifest checked), in a contract-engine cache outside the
home folder (`$(getconf DARWIN_USER_CACHE_DIR)ffix-p09/zigmini-contract/zgw-contract-engine`).

## Finding and cause

F1-links (rows.md P09, probe `F1-links/probes/p09-native-bash-probe.diff.txt`): with the bash grant and `PI_ANTHROPIC_BASH=1`, a
registered agent's Anthropic request carried the native `bash_20250124` schema, and the model's native bash call was answered "Tool bash
not found. Run bash inside an eval cell via tool.bash(...)". Nothing ran.

Code flow (CONFIRMED, stock 5.1.79 files, paths under `node_modules/@code-yeongyu/senpi/dist/core/`):

- `extensions/builtin/anthropic-bash/index.js:63-78`: the extension adds `bash_20250124` and the native bash prompt section
  whenever `PI_ANTHROPIC_BASH` is on and the API is `anthropic-messages`. The t09 patch added only the grant check
  (`agentProviderNativeDenied`).
- `extensions/builtin/terminal/tools/bash.js:393`: the bash tool declares `exposure: "eval"`; `runtime/active-tools.js:31-40`
  (`resolveEvalOnlyToolNames`, `armedEvalOnlyToolNames`): every declared eval tool leaves the model's direct list while an `eval` tool
  is registered (codemode).
- `agent-session.js:4033-4048` (`_publishEvalOnlyToolHints`): a direct call of such a tool is answered "Run <name> inside an eval cell
  via ...". `agent-session.js:3931`: `executeTool` still reaches the eval-only tool from the registry, so eval's `tools.bash` runs.
- `extensions/builtin/eval-only-routing.js:8-15` (`isEvalOnlyRouting`): the engine's one shared condition for "bash is eval-only"
  ("an eval tool is registered"); `terminal/extension.js:238` and `bash-timeout/index.js:44` already use it for their prompts.

## Fix

`host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch` (anthropic-bash section only): one function
`agentWithholdsNativeBash(ctx)` for both hooks. It asks `agentProviderNative(session, "bash")` (dispatch.js, t09): `undefined` for an
ungoverned session (CLI, main, work), so they keep the stock behaviour; `false` (no current grant) withholds as before; `true` withholds
only while `isEvalOnlyRouting(pi)` holds. No new rule: the eval-only test is the engine's own function, and the grant test is t09's.
A governed session without codemode (codemode switched off in settings; the gateway never does this: no `disabledBuiltinExtensions` in
`src/` or `host/`) keeps the plan's behaviour: the schema under the grant, and the native call runs in the todo 7 restricted executor.

Not changed (scope): `terminal/extension.js` still steps aside from the PTY bash when `PI_ANTHROPIC_BASH` is on (stock), which only
changes its prompt text (`ptyBash`) and the bash-timeout foreground window text; eval's `tools.bash` reaches the registry tool either way
(`agent-session.js:3931`), as the pass-after case shows.

## Stock main and work (bug candidate, not changed here)

Run `fail-before-rev16-provider` (case `QA-P09 main and work stay stock`, revision 16; the same code path is stock in revision 17):
an ungoverned codemode session (host context `zgw_role` main or work, no external authority) with `PI_ANTHROPIC_BASH=1` gets the native
`bash_20250124` schema and the native bash section, and its native call is answered "Tool bash not found. Run bash inside an eval cell
via tool.bash({ command: "..." }); hooks and permissions still apply." Nothing runs. This is the same advertise-then-refuse behaviour
in stock senpi 2026.11.18-3 (CONFIRMED by the run and the code flow above: the stock extension has no eval-only check). Main and work
stay stock in this lane; the contract case keeps them stock (schema still sent, nothing runs). Bug candidate for the orchestrator.

## Revision 17

- Revision check (2026-12-08, after `git fetch origin`): origin/dev 6d14d9cb has revision 14; across 951 local and origin refs (226 with
  the 5.1.79 manifest) the highest committed revision is 16 (6 refs, one content); across 48 worktree manifests (52 worktrees) none is
  above 16. Revision 17 is free. ffix-g19 runs in parallel; if it also changes engine patches it needs another number.
- Derivation: `ffix-p09-root/scripts/chain.ts` replays the manifest's patch list with the repository's own `src/engine/apply-patch.ts`
  on the stock clone and writes every `originalSha256` (stock) and `patchedSha256` (after all 39 patches); the fixtures the same way
  (baseline: its 23 patches; candidate and pre-t14: original after the 23 base patches, patched after base plus their own). Check first:
  on HEAD aa372c2e it reproduces the manifest and all three fixtures byte for byte.
- Result: revision 17 (`5.1.79-zgw.17`), same 39 patches, 172 files. Changed hashes against revision 16: only the patched hash of
  `@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-bash/index.js`, in the manifest and both candidate fixtures; baseline
  fixture unchanged. Memory-receipts fixture unchanged (no change to `omo.js`). Compaction guard pin: revision 17 and the t09 patch
  hash `09ff2ebd...`. Patches README: new revision-17 section. Manifest sha256 `e552e78c1429dc5d...`, so the contract-engine cache
  key is `5.1.79-e552e78c1429dc5d`. `buildPatched` verified every hash when the engine was seeded (`seed-rev17`).

## Fail-before and pass-after

Fail-before ran the new tests on the unchanged revision-16 patches; pass-after on revision 17.

| Case | Fail-before (revision 16) | Pass-after (revision 17) |
| --- | --- | --- |
| `QA-T07/P09 codemode agent` (provider contract): granted bash + eval, `PI_ANTHROPIC_BASH=1` | FAIL: schema `[bash_20250124]`, section sent; native call answered "Tool bash not found ..." | pass: no schema or section in either request; the native call still runs nothing; eval's `tools.bash` released once in the restricted executor (`kind bash`, HOME the owned `zgw-agent-exec-` root, no ZGW_/ZIGMINI_/PI_/OMO_/token names); without the bash grant the cell's `tools.bash` is refused and nothing runs |
| `QA-T09-H/F Anthropic Messages` (adjusted: codemode bash grant now declares no `bash_`) | FAIL (bash_20250124 declared) | pass |
| `QA-T07/P09 agent without codemode` | pass | pass: schema and section under the grant; the native call released once in the restricted executor; without the grant no schema, the call is held (`permission_pending`) |
| `QA-P09 main and work stay stock` | pass (schema sent, call refused, nothing runs) | pass (unchanged) |
| Unit guard `T09/P09 Anthropic bash` (ENGINE_GUARDS) | FAIL: granted codemode row `bash_20250124/section` | pass: granted/none/stock = `none/no-section`, `none/no-section`, `bash_20250124/section` in codemode; `bash_20250124/section`, `none/no-section`, `bash_20250124/section` without |

No-grant and off cases: without the bash grant no schema is sent (both modes); with `PI_ANTHROPIC_BASH` off the extension adds nothing
(stock `addAnthropicBashToPayload`, unchanged; the guard's other T09 case covers `PI_ANTHROPIC_BASH` unset).

## Runs

| Run | What | Exit | Result |
| --- | --- | --- | --- |
| chain-check-head | chain replay on HEAD | 0 | manifest and 3 fixtures reproduced byte for byte |
| seed-rev16 | revision-16 engine (omo-check slot) | 0 | key `5.1.79-fb16ea40801f06a2` (same as F1-r4), base zgw.14 |
| fail-before-rev16 | unit-t09 (+ provider step VOID: bun needs `./` for an `.inproc.ts` path) | 1 | 13 pass / 1 fail (the new P09 guard) |
| fail-before-rev16-provider | provider contract | 1 | 7 pass / 2 fail, as in the table |
| chain-write, chain-check-rev17 | hash derivation | 0 | as above |
| seed-rev17 | revision-17 engine (omo-check slot) | 0 | key `5.1.79-e552e78c1429dc5d`, base zgw.14, hashes verified |
| pass-after-rev17 | smoke, tsc, unit, provider, engine contracts, isolation, chain (test slot; about 50 min slot wait) | 2 | provider 9/0, agent-tool-engine contracts 0 (5 isolated files), agent-tool-isolation 5/0, agent-isolation-chain 1/0. VOID steps: smoke (my smoke home under the per-user temp dir made the engine socket 104 bytes, over the 103-byte limit; moved to /tmp), tsc (2 x TS7006 in my new `resultText`; annotated), unit (22 fails, all "gateway OMO is not pinned": my runner did not set `ZGW_OMO_BIN` as `scripts/test-split.ts` does) |
| pass-after-rev17-b | smoke, tsc, unit (test slot) | 0 | smoke `5.1.79-zgw.17` SMOKE_OK [agent_tool_authority, agent_tool_authority_binding]; `5.1.79-zgw.14` refused `engine_capability_missing:agent_tool_authority_binding` (expected); tsc 0; unit 1090 pass / 0 fail (agent-isolation-*, agent-tool-*, contract-engine, engine-5179-*, engine-compaction-original*, engine-revision, omo-check-patched, release-pack, engine-request-rules) |
| mutation-rev17 | 21 mutation specs, fresh seeds (mutation slot) | 0 | `files=21 passed=21 failed=0 timedOut=0 notRun=0 seconds=490`, 0 survivors |
| mutation-p09-all | all new-region mutants (VOID: engine variables missing in my command, control failed) | 1 | no mutant ran |
| mutation-p09-all-b | all 8 mutants of the three new anthropic-bash regions | 0 | killed 8/8 |

## Mutation

New test cases: 4 (3 provider contract cases, 1 unit guard); 1 adjusted (QA-T09-H/F). Mutation-watch guards among the new: the unit
guard (ENGINE_GUARDS of `test/unit/agent-isolation-t09.guards.ts`, watched by `test/mutation/agent-isolation-t09.test.ts`) = 1 of 4 =
25 %. New mutation regions in `ENGINE_MUTATION_REGIONS`: `agentWithholdsNativeBash` (body), its `before_provider_request` call, the
`before_agent_start` condition (the latter replaces the old `agentProviderNativeDenied` anchor). t09 candidates 146 -> 152.

The seeded t09 sample (seed 1497954637, 14 of 152) did not draw a new mutant, so `mutation-p09-all-b` ran every mutant of the three new
regions with the repository's `enumerateMutants`/`runControl`/`runMutant` and the t09 spec (`mutation/*p09-anthropic-bash-all-mutants.json`):
8/8 killed. The two `granted === true` flips are killed only by the new P09 guard; the others also by the older T09 hook guard.

| Spec (mutation-rev17) | Seed | Killed |
| --- | --- | --- |
| agent-isolation-t02 | 810495276 | 32/32 |
| agent-isolation-t05 (gateway, engine) | 1475584763, 2012831065 | 12/12, 8/8 |
| agent-isolation-t06 | 884006144 | 12/12 |
| agent-isolation-t07 | 1275402160 | 24/24 |
| agent-isolation-t08 (gateway, engine) | 774078697, 372685760 | 2/2, 10/10 |
| agent-isolation-t09 (engine, lanes) | 1497954637, 1028907246 | 14/14, 10/10 |
| agent-isolation-t11 (gateway, engine) | 2089835462, 1555025202 | 1/1, 10/10 |
| agent-isolation-t12 | 1134957270 | 16/16 |
| agent-isolation-t13 | 568210187 | 14/14 |
| agent-isolation-t14 | 458432974 | 24/24 |
| agent-isolation-t15 | 1623475853 | 16/16 |
| agent-isolation-t16 | 364522441 | 33/33 |
| agent-isolation-t17 | 2075100995 | 40/40 |
| agent-isolation-t18 | 1392368703 | 36/36 |
| agent-tool-packaging | 530850820 | 16/16 |
| contract-engine | 1789370523 | 24/24 |
| engine-5179-failover | 1649616772 | 17/17 |
| engine-5179-git-master-original | 790110658 | 16/16 |
| engine-5179-memory-receipts | 835354438 | 5/5 |
| engine-5179-required-question | 142966819 | 5/5 |
| engine-5179-session-held-reopen | 817538272 | 6/6 |

Replay one with `ZGW_MUTATION_SEED=<seed>`; per-file evidence in `mutation/`.
