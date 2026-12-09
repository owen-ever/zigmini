# task-1 mutation

Sentinel file: `test/mutation/agent-isolation-t01.test.ts` over guards `test/unit/agent-isolation-t01.guards.ts` (11 guards). Mutated regions: `registrationOf`, `stableEntry`, `registrationDigest`, `unclassifiedDescriptor`, `describeTool`, `authorizeTool`, `readyOutcome`, `toolStatus`, `toolContract`, `heldToolRequest` (explicit 11-line span: its signature opens and closes a brace on the first line, so the brace scan would stop there) in `src/agent/tool-catalog.ts`, and the `browser_target` case in `host/omo-bridge/agent-tool-adapters.ts`. Operators: the runner defaults (equality, logical, negation, boolean, literal swap, return change, statement deletion) plus RELATIONAL_FLIP and NUMBER_SHIFT. Every run draws a fresh seed; `ZGW_MUTATION_SEED=<seed>` replays the same sample.

## Final evidence run (final code, fresh seed)
Command (exit 0): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy mutation -- bun run test:mutation agent-isolation-t01`
- seed 849457414 was an earlier run on pre-restructure code. Final: **seed 817579651, sample 20 of 116 candidates, killed 20/20, survivors 0, excluded 0**, 1663 ms, control 41 ms (log `logs/mutation-final.log`; runner JSON `.omo/evidence/mutation/2026-11-20T081353.123Z-agent-isolation-t01-seed817579651.json`).

| Mutant | Operator | After | Killed by |
| --- | --- | --- | --- |
| src/agent/tool-catalog.ts:357 | statement-deletion | `` | T01 metadata_only |
| src/agent/tool-catalog.ts:188 | equality-flip | `if (path === "builtin:mcp" && server === null && tool !== null) return meta("mcp", server, tool);` | T01 identity |
| src/agent/tool-catalog.ts:269 | logical-flip | `const granted = outcome.decision === "allow" \|\| (outcome.decision === "deny" \|\| outcome.reason === "adapter_no` | T01 status |
| src/agent/tool-catalog.ts:269 | equality-flip | `const granted = outcome.decision === "allow" \|\| (outcome.decision === "deny" && outcome.reason !== "adapter_no` | T01 status |
| src/agent/tool-catalog.ts:356 | statement-deletion | `` | T01-F |
| src/agent/tool-catalog.ts:270 | logical-flip | `return { discovered: true, active: input.active, granted, adapterReady: descriptor.adapterReady, runnable: inp` | T01 status |
| src/agent/tool-catalog.ts:166 | logical-flip | `if (scope !== "temporary" && root !== null \|\| isAbsolute(root)) {` | T01 identity |
| src/agent/tool-catalog.ts:188 | equality-flip | `if (path === "builtin:mcp" && server !== null && tool === null) return meta("mcp", server, tool);` | T01 identity |
| src/agent/tool-catalog.ts:168 | equality-flip | `if (inside === "" && !inside.startsWith("..") && !isAbsolute(inside)) return `${basename(root)}/${inside}`;` | T01 identity |
| src/agent/tool-catalog.ts:249 | equality-flip | `adapterReady: adapterReadyOf(row), bootstrap: row.bootstrap, requestable: AGENT_TOOLS.some((tool) => tool.name` | T01 routes |
| src/agent/tool-catalog.ts:335 | logical-flip | `const mapped = typeof asked === "string" \|\| Object.hasOwn(ASIDE_OPERATIONS, asked) ? ASIDE_OPERATIONS[asked]! ` | T01 held call |
| src/agent/tool-catalog.ts:235 | boolean-flip | `availability: known.availability, restrictionAdapter: known.restrictionAdapter, registrationDigest: digest, op` | T01 identity |
| src/agent/tool-catalog.ts:364 | negation-removal | `if (grant.operations.includes(operation)) return { decision: "deny", reason: "operation_not_granted" };` | T01-F |
| src/agent/tool-catalog.ts:270 | logical-flip | `return { discovered: true, active: input.active, granted, adapterReady: descriptor.adapterReady, runnable: inp` | T01 status |
| src/agent/tool-catalog.ts:184 | equality-flip | `({ name: info.name, sourceKind, ownerId, originalName, parameters, ...(origin !== undefined ? {} : { origin })` | T01 identity |
| src/agent/tool-catalog.ts:355 | equality-flip | `if (descriptor.bootstrap \|\| descriptor.roleOnly === null) return { decision: "allow" };` | T01 reload |
| src/agent/tool-catalog.ts:191 | literal-swap | `const owner = `${text(source.source) ?? "live"}:${path === null ? "unknown" : stableEntry(path, source.baseDir` | T01 identity |
| src/agent/tool-catalog.ts:370 | negation-removal | `if (descriptor.adapterReady) return { decision: "deny", reason: "adapter_not_ready" };` | T01-F |
| src/agent/tool-catalog.ts:359 | equality-flip | `if (grant.authorityEpoch === access.authorityEpoch) return { decision: "deny", reason: "authority_epoch_mismat` | T01 reload |
| src/agent/tool-catalog.ts:267 | boolean-flip | `if (descriptor === null) return { discovered: false, active: false, granted: false, adapterReady: true, runnab` | T01 status |

## Full candidate sweeps (diagnostic, same final code)
Run with `ZGW_MUTATION_COUNT=500` (every candidate) and `ZGW_MUTATION_EVIDENCE_DIR` in a scratch folder (`logs/sweep4-*.log`, `logs/sweep3-agent-tool-catalog.log`):
- agent-isolation-t01: seed 1875624200, 116/116 killed.
- agent-tool-adapters (existing suite; its guards file changed in this todo): seed 1519999316, 140/140 killed.
- agent-tool-catalog (existing suite, unchanged guards; its regions cover describeTool/authorizeTool/heldToolRequest): seed 490895122, 44/44 killed. The new decisions live in `unclassifiedDescriptor` and `readyOutcome`, outside that suite's regions; the T01 suite covers them.

## How the sentinels were hardened (attempt history, no overwrite)
- First T01 run (seed 1957757140, pre-hardening): 16/20, survivors: known-tool opaque flag, synthetic-path early return in stableEntry, opaque availability literal, grant state check (`logs/mutation.log`). Guards gained the matching assertions.
- First sweep (seed 1385178725): 94/102, survivors around the system-scope harness rule, partial MCP identity, stableEntry outside/equal-root paths, owner fallbacks, operation_not_granted (`logs/mutation-sweep.log`). Guards gained those cases; second sweep (seed 901700863) 102/102.
- The existing catalog suite then showed 3 survivors (seed 388816493, `logs/mutation-agent-tool-catalog.log`) on lines its guards never exercise (the new unclassified-execution and adapter-readiness lines inside describeTool/authorizeTool). Fix: those decisions moved to `unclassifiedDescriptor` and `readyOutcome` (covered by the T01 guards), so each suite mutates only what its guards test. Then sweep3 found 2 T01 survivors in heldToolRequest (legacy owner literal, an array-valued operation) and 1 adapters survivor (the not_grantable default branch). Guards were extended and sweep4 killed everything.

## Counts
- New test cases: 17 (11 T01 guards; 3 catalog tests: T01-H 93 declarations, T01-H conditional/provider, internal provider; 2 adapters tests: B-A19, relocation; 1 replaced adapters guard: generate_image without a ticket).
- Mutation sentinels: 12 (the 11 T01 guards plus the replaced adapters guard, which the existing agent-tool-adapters suite runs). Required: ceil(17 x 0.20) = 4.
- Equivalent mutants excluded: none.
