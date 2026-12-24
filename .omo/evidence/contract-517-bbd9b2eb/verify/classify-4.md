# classify-4: engine starts and shareability (worktree at d31dee9e5, read only, nothing was run)

46 rows, 24 files, 95 tests, 70 engine starts per run (includes 2 starts of the fake engine in agent-lock).

| shareable | rows | tests |
|---|---|---|
| yes | 2 | 3 |
| unsure | 16 | 21 |
| no | 28 | 71 |

Yes: agent-rules, work-question-release-native. No engine at all (counted in "no"): blocked-work-question, session-held-open,
memo-images, agent-collaboration-extension (in-process SDK sessions).

## Settings that occur more than once
- {"omoBin":"engine clone (E2 base + candidate patches), no bridge","modelFixture":"in-test OpenAI-responses server","modelInput":"own models.json (prov...: agent-goal-wake, agent-terminal-handles (2 rows)
- {"modelFixture":"resume-barrier-model.ts","modelGeometry":"64000/4096","compactionSettings":{"keepRecentTokens":500},"omoConfig":"categories.quick=fak...: resume-release-barrier (6 rows)
- {"modelFixture":"turn-stats-model.ts","omoBin":"ZGW_OMO_BIN required"}: turn-stats (2 rows)
- {"modelGeometry":"production Sonnet window (candidatePolicy)","extensions":["compaction-runtime-probe.ts"],"inheritedEnv":["SENPI_COMPACTION_DEBUG=1"]...: compaction-policy (3 rows)
- {"extensions":["compaction-runtime-sdk.ts","task-control.ts (second copy)"],"inheritedEnv":["CLAUDE_CODE_OAUTH_TOKEN (synthetic)"]}: compaction-policy (2 rows)
- {"agentDirMode":"default"}: provider-accounts (5 rows)
- defaults ({}): cold-session-controls, work-question-release-native, agent-rules (3 rows)

## Hardest obstacles
- The gateway address is fixed at engine start (test/contract/harness.ts:449). Every inbox test, three harness/rig sites and the terminal worlds pass their own, so sharing needs one stable router stub or gateway.
- One home and one fake model per engine (test/contract/harness.ts:198, :410): model fixtures differ and hold global plan, hold or request state.
- stop() closes every session on the engine and removes the home (test/contract/harness.ts:338-401); git-guard-recommit asserts the removal (:147).
- A reused home sends no onboarding bootstrap again, which turn-stats waits for (test/contract/turn-stats.contract.test.ts:51, :125, :168).
- Engine-wide state: auth.json (provider-accounts:28), state.json (thinking-scope:59), security baseline (git-guard-subagent:99, -recommit:50).
- processLog() and the fake request log are cumulative (compaction-policy:56, :71; agent-authority-guard-bridge:71).
- 3 files start the engine binary directly with their own world (test/fixtures/agent-terminal-engine.ts:148) and restart it.
- resume-release-barrier (6 rows) and generation-handoff (1 row) run two bridge generations with drain or update: keep their own engines.

## Observations
- Without workUrl, engine extensions fall back to ZGW_PORT or 8700 (host/omo-bridge/task-control.ts:137, src/profile-prompt.ts:15).
  test/fixtures/production-env.ts:7-12 does not strip ZGW_PORT. Read from code only; whether such a call happens in a run was not checked.
- The clone's patch list (baseline + candidate) equals the shipped 5.1.79 manifest, revision 24. So the engine copy is probably the
  contract engine; file bytes were not compared.

## Not decided
- Whether T22 (3 tests) and the terminal worlds need a separate engine copy at all (see the patch list above).
- Whether an askUser timeout of 1 minute on a shared engine changes other tests (required-question; engine default not read).
- Whether the provider-accounts cache-hit premise (:29-30) still means anything on an already warm engine.
- Whether notification-activation-native, cold-session-controls, apiNative and authority-guard can use a routed gateway URL.
- Whether the compaction geometry tests stay exact if their log and request reads start at a mark.
- Line numbers in freshState were taken from reading; only the "evidence" lines were checked by script.

Note: harness.ts line numbers are those of HEAD d31dee9e5. During this task another process edited test/contract/harness.ts and
test/fixtures/owned-processes.py ("EXPERIMENT 517"). This task did not edit them.
