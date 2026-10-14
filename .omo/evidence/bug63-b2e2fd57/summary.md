# Bug 63 evidence (work b2e2fd57, 2026-10-14 KST)

OMO under test: isolated `5.1.30-zgw` candidate built by `ZGW_HOME=/private/tmp/zgw-b2e2fd57-home ./check-omo.sh 5.1.30` (no `--accept`; contract 29/29 passed, one unit file failed only because the new worktree had no `node_modules`).

## Before the fix

- `repro-before/b1-*.log`, `b2-*.log`: 10 isolated runs of the affected test (scratch copy that dumps events), all pass.
- `repro-before/b3-*`: 1 run, pass, full event dump.
- `repro-before/b4-*.log`: 9 concurrent runs under 14 `yes` CPU hogs, all pass.
- `repro-before/slow-*.log`: 3 runs with every fake-model response delayed 3 s, all pass.
- `repro-before/trace-*.log`: 3 runs on a traced OMO clone (diagnostic only, never deployed), all pass. The trace showed the bundled `ast_grep` MCP registering tools 137 ms after session creation, each call to `setActiveToolsByName` invoking `abortCompaction()`, and the pre-prompt compaction at 232 ms (11 ms long).
- `repro-before/mech-0.log` + `repro-before/fail-*.json`: deterministic reproduction. Traced clone with MCP registration delayed 700 ms, fake model delaying only the summary request 1.5 s. Result: the CI error `prompt: Context remains above the compaction threshold because compaction did not complete` (4.5 s). Events: `compaction_start` (pre_prompt) then `compaction_end` `aborted: true`; between them `mcp_grep_app_searchGitHub` registration called `abortCompaction()` (stack read from the traced clone's log during the session; that log was overwritten by the after-fix run, whose trace is `scratch/trace-after-mech.log`).
- Natural local failure rate: 0/26. CI: 1 failure in PR run 38271292467, push run 38271271228 passed.

## After the fix (`disabledBuiltinExtensions: ["mcp"]` in the harness settings)

- `after-fix/run-1..30.log`: `test/contract/session-continuity.contract.test.ts` 30/30 consecutive passes (min 2.59 s, median 2.62 s, max 3.21 s).
- `after-fix/mech-after.log`: the deterministic reproduction setup passes; only the 8 binding-phase tool changes occur and the pre-prompt compaction is accepted.
- New guard `test/contract/mcp-isolation.contract.test.ts`: fails on the old harness (OMO lists MCP servers), passes on the new one.
- Mutation: seed 106384318, 4/4 mutants killed (`../mutation/2026-10-14T042256.797Z-harness-mcp-isolation-seed106384318.json`).

## Scratch tools

`scratch/bug63-diag.scratch.test.ts` (event-dumping copy of the test) and `scratch/bug63-slow-fake.scratch.ts` (delayed fake model) were used only for diagnosis and are not part of the test suite.
