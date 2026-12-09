# Todo 7 follow-up: engine boundary

Baseline: clean `feat/agent-isolation-8a5b5044-w2e2`, HEAD `cf0ad1d88a5e9dd265c75c56cfa54f306b274b76`. No commit.

## Confirmed cause and change

Todo 7 put a native engine ABI key (`Symbol.for("senpi.restrictedExecution")`) and its global registry implementation in `host/omo-bridge/agent-execution.ts:451–463`. The native patch reads the same key at `host/omo-check/patches/omo-5.1.79-agent-isolation-t07.patch:11–17`. The boundary guard scans transpiled executable code outside the adapter (`test/unit/engine-boundary.test.ts:7–23`) and named `agent-execution.ts` as the sole violation. Todo 7's target tests did not include `test/unit/engine-boundary.test.ts`.

`src/engine/restricted-execution.ts:3–15` now owns the unchanged registry code. `host/omo-bridge/agent-execution.ts:17` re-exports the same signature, so the registration and shutdown callers in `host/omo-bridge/agent-control.ts:989–990,1013–1015` are unchanged. Retirement still replaces only the matching executor with one that rejects with `agent_exec_retired`; it neither unregisters the session nor retires a newer registration. The engine patch, boundary test, allow-list, and all other executor logic are unchanged. `test/unit/agent-isolation-t07.guards.ts:41` points the existing mutation region at the moved function. No new test cases.

Product/test diff stat, including the untracked module: 3 files, 18 insertions, 15 deletions.

## Commands and results

Each heavy command below ran separately in the foreground from the verified worktree, with `df -k ~` first (minimum 16,375,612 KiB free), prefixed by:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$clone/omo/5.1.79-zgw" ZGW_CONTRACT_ENGINE_CACHE="$temp" env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --
```

The private engine cache was prepared with `cp -cR "$shared/5.1.79-6ba5b04bd562aab0" "$temp/zgw-contract-engine/5.1.79-6ba5b04bd562aab0"`. The cache lookup name under `$temp` was a symlink to the private clone, not the shared engine. No `ZGW_OMO_BIN`. Both engines matched all 91 patched hashes from manifest SHA-256 `6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435` before and after. `ZIGMINI-MODIFIED.md` also matched before and after (SHA-256 `e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f`).

| Command after prefix | Result |
| --- | --- |
| `bun test test/unit/engine-boundary.test.ts` (before) | Exit 1; 1 pass, 1 fail; sole violation `host/omo-bridge/agent-execution.ts`. |
| `bun test test/unit/engine-boundary.test.ts` (after) | Exit 0; 2 pass, 0 fail. |
| `bun install --offline --frozen-lockfile --ignore-scripts` | Exit 0; local compiler dependencies installed from cache; lockfile unchanged. |
| `bunx tsc --noEmit` | Exit 0. |
| `bun test test/unit/agent-tool-packaging.test.ts` | Exit 0; 13 pass, 0 fail. |
| `bun test test/unit/agent-tool-execution.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` | Exit 0; 45 pass, 0 fail across 4 files. Child suites: engine 22/0, authority boundary 9/0, restricted execution 11/0, network MCP 8/0. |
| `bun test test/contract/agent-tool-registry.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts` | Exit 0; 2 pass, 0 fail. Registry covered 81 registrations; gated execution/effects 0, granted read ran. |
| `env ZGW_MUTATION_EVIDENCE_DIR="$temp/mutation" bun test test/mutation/agent-isolation-t07.test.ts` | Exit 0; 1 pass, 0 fail; seed 1214464926, 24/24 mutants killed, 0 survivors. Direct invocation avoids the generic runner setting `ZGW_OMO_BIN`. |

Registered T07-F fork-chain receipt: `{"stopped":4,"chainRunning":0,"rootLeft":0}`; fixture receipts showed `{"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}`. The archived standalone `bun "$probe" "$scratch"` first exited 1 because its source import literally began with `~`. The archived file was left untouched. The following equivalent loader expanded that import in memory and supplied each owned scratch path. Five foreground runs exited 0: 20/20 releases, 0 groups alive immediately or one second after release, 0 roots left and 0 fallback cleanup kills.

```sh
bun -e 'const [,probe,scratch,entry]=process.argv; const code=(await Bun.file(probe).text()).replace(/^import \{ createRestrictedExecutor \} from .*;$/m,`import { createRestrictedExecutor } from ${JSON.stringify(entry)};`).replace("process.argv.slice(2)",JSON.stringify([scratch])); await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));' \
  "$probe" "$scratch" "file://$wt/host/omo-bridge/agent-execution.ts"
```

The unchanged T07 guards exercised retired-state rejection, malformed launch, pre-abort, policy refusal, and descendant teardown. No new trust input, prompt parser, or persistent state was introduced by the move. The historical comparison runs on other trees are not part of this follow-up.

## Cleanup and scan

Private engine clone, cache alias, probe scratch directories and local dependencies went to Trash. No collaboration receipts changed and no attachment model logs were created. Owned fixture processes, launchd labels, socket/temp folders, and monitors left: 0 each. The marker-based metadata check pruned `~/.zigmini/data` and `heavy-slots`; it observed five newer entries in the live home (two Git guard entries, one agent knowledge directory, two service logs). The metadata check does not attribute those entries to a process.

The privacy scan used a temporary Git index (`read-tree HEAD`, `add -A`) so the new engine module and this evidence were included. `GIT_INDEX_FILE="$index" ZGW_PORT=1 ~/.bun/bin/zigmini scan "$wt"` exited 0 (`didScan:true`, `counts.total:0`). The worktree index stayed untouched. The temporary index folder went to Trash; 0 owned temporary folders remain.
