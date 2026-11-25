# Todo 10, attempt 4: fail first, then pass (same inputs)

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t10`, branch `feat/agent-isolation-8a5b5044-w2e2-t10`, HEAD `cf0ad1d88a5e9dd265c75c56cfa54f306b274b76` plus the uncommitted attempts 2-4. Engine: an APFS clone of the shared E2 root in the owned temp root (91/91 shipped-manifest hashes on the shared source and on the clone, `logs/shared-hash-before.log`, `logs/clone-hash.log`). `AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw`, `ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine`, no `ZGW_OMO_BIN`. The candidate engine (test-only manifest, patches t02, t03, t05, t07, t08, t11, t10) is built per test by `buildEngineClone`. Attempt 4 changes no engine patch.

Command prefix of every run (foreground, one heavy slot each, `df -k ~` checked first, 23-27 GiB free):
`env -i HOME PATH USER LOGNAME SHELL TMPDIR=<owned /tmp/zt10a4.*> LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=... ZGW_CONTRACT_ENGINE_CACHE=... T10_TYPESCRIPT_PACKAGE=<temp>/typescript T10_AST_GREP_SG=<temp>/ast/bin/sg ZGW_MUTATION_EVIDENCE_DIR=<temp>/mutation-runs env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <s> bun run heavy <test|mutation> -- <command>`

The attempt-3 sources that the fail-first runs used are kept by hash (sha256): tool-catalog.ts `6e2aaf5c...`, tool-delivery.ts `622b5850...`, agent-control.ts `92d57ed9...`, agent-isolation-t10.guards.ts `0e0208a5...`.

## V1: a changed MCP registration ran under the old grant

Inputs (the verifier's probe inputs): grant `shifty/lookup` registered with schema `{q}`; the server then reports `tools/list_changed` and lists `lookup` with `{cmd, target}` and description `shift lookup v2`. The contract case `T10 a granted MCP tool its server re-registers with another schema is suspended as tool_changed...` in `test/contract/agent-code-tools.contract.test.ts` waits for the probe's exact `t10.mcp_inventory` event that reports the new schema, then runs a model turn calling `mcp_shifty_lookup {"cmd":"rm","target":"x"}`.

| Code | Log | Result |
| --- | --- | --- |
| attempt 3 (product unchanged, new contract) | `logs/ffB-contract.log` | the call ran: `shift answer lookup v2 {"cmd":"rm","target":"x"}`; `expect(...).not.toContain("shift answer")` fails at line 415. LSP case pass; AST case body passed (`T10_REAL_AST` printed) but its harness stop failed `owned process ... descendant drain did not complete within 30000ms` (see "Observed once" below) |
| attempt 4 | `logs/contract-after.log` | 3 pass / 0 fail. The changed `lookup` and `find` and the stale-digest `mcp_stale_lookup` end `Tool ... not found` (not offered, nothing runs), with and without the next push; warnings `tool_changed:mcp_shifty_lookup`, `tool_changed:mcp_shifty_find` and `tool_changed:mcp_stale_lookup` arrive as `zgw.agent_warning` events; no model request after the change offered any of them. After the owner revokes the old `find` grant and grants the new registration, `find` runs as v2 (`shift answer find v2 {"topic":"u"}`) and `lookup` stays refused. `T10_TOOL_CHANGED {"changedRuns":0,"staleRuns":0,"regrantedRuns":1,"offeredChanged":0}` |

The two earlier cases now grant real registration digests: each grant's key comes from the engine registry through the probe (`t10.registry` / `t10.mcp_inventory`, computed with the product's `registrationOf` and `describeTool`). The late `late_docs/lookup` grant is made before its server registers it, with the digest of the same schema as registered by `context7/query-docs`; it activates only because that digest equals the live one. The old placeholder digest `"d".repeat(64)` is gone from the contract.

Unit sentinels on the attempt-3 product code (`logs/ffC-unit-sentinels.log`): 22 pass / 3 fail. The exposure-rule sentinel fails (`exposureOf` missing, exposure without digest); the re-registration sentinel fails (the changed registration stays active and its call is not refused); the spawn counter fails because a failing guard throws. After the fix (`logs/unit-after.log`): 25 pass / 0 fail.

## V2: the guard module started 8 processes

Spawn counter (`T10 the guard module starts no process...` in `test/unit/agent-isolation-t10.test.ts`): it runs every guard with `Bun.spawn`, `Bun.spawnSync` and `node:child_process` `spawn`, `spawnSync`, `exec`, `execSync`, `execFile`, `execFileSync`, `fork` wrapped to record each call.

| Code | Log | Result |
| --- | --- | --- |
| attempt-3 guards | `logs/ffA-unit-spawn.log` | fail: 8 calls `spawn:["/usr/bin/trash","<tmp>/zgw-t10-guard-..."]` |
| attempt-4 guards | `logs/unit-after.log` | pass: 0 calls |

Mutation control (the unmutated guard module timed against a tenth of the 20000 ms mutant limit): attempt 3 measured 1517 ms and 1682 ms (verifier L-G1, L-G2). Attempt 4: 259 ms (`logs/mut-t10-1.log`), 235 ms (`logs/mut-t10-2.log`), 158 ms (`logs/mut-t10-3.log`), and 180-262 ms in the two exhaustive runs. The ceiling was not changed.

## Observed once, not caused by this change

- The attempt-3 fail-first AST case failed in its harness stop (`owned process <pid> descendant drain did not complete within 30000ms`) after every assertion passed. The same case passed on the next two full runs of the file (`logs/contract-after.log`, `logs/contract-final.log`). Cause not determined (inferred: machine load from the other executors sharing the heavy slots).
