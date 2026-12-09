# Attempt 2 test ledger

HEAD: `e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b`. Changes remain uncommitted.

All test commands used the clean HOME/PATH/USER/LOGNAME/SHELL/TMPDIR/LANG environment, AGENT_TOOL_ENGINE_SOURCE set to E2, no ZGW_OMO_BIN, and `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- <command>`. After the first baseline, TMPDIR was the owned short root; the cache link was inside it. Disk was checked before every heavy command; minimum observed free space exceeded 26 GiB.

| Run | Command after the heavy prefix | Exit | Result |
| --- | --- | --- | --- |
| Baseline | `bun test test/unit/agent-isolation-t09.test.ts` | 0 | 6 pass, 0 fail |
| First new fixture | same, `-t 'T09 E2'` | 1 | Harness error: misplaced import; corrected before product changes |
| Fail-first guards | `bun test test/unit/agent-isolation-t09.test.ts test/unit/agent-model-lanes.test.ts -t 'T09 (E2|lane)'` | 1 | 1 pass, 5 fail: save accepted, startup accepted, blocked option offered, Claude name tool accepted, Sonar direct runtime send returned stop |
| Engine fix | `bun test test/unit/agent-isolation-t09.test.ts` | 0 | 8 pass, 0 fail |
| Gateway first green attempt | `bun test test/unit/agent-model-lanes.test.ts` | 1 | 3 pass, 1 fixture failure: defaults input contained forbidden agent identity fields |
| Gateway second green attempt | `bun test test/unit/agent-model-lanes.test.ts test/unit/agent-model-web.test.ts test/unit/model-control.test.ts` | 1 | 39 pass, 1 fixture failure: absent defaults are undefined, not null |
| Latest guard run | `bun test test/unit/agent-isolation-t09.test.ts test/unit/agent-model-lanes.test.ts` | 0 | 14 pass, 0 fail: 10 engine tests and 4 gateway/UI-model guards |
| TypeScript | `bunx tsc --noEmit` | 1 | Two new test typing errors; both corrected, rerun pending |
| Real-process first fixture | `bun test test/contract/agent-tool-provider-process.contract.test.ts` with original candidate overrides | 1 | Harness error: RPC handler context differs from extension context; corrected |
| Explicit-target control | same with original candidate overrides | 0 | 1 pass, but not the intended reproduction because it passed the target model explicitly |
| Exact old side-call reproduction | same with original candidate overrides and one-argument transformPayload | 1 | 0 pass, 1 fail: expected authority error, actual stop and null error |

Original candidate overrides: T09_PATCH_DIR points to the preserved attempt-1 patch directory, T09_CANDIDATE_MANIFEST points to the preserved attempt-1 candidate manifest. Other patch files were links to this worktree, never the shared engine.

The explicit-target control's printed engineDescription incorrectly named the current default manifest although buildEngineClone used the override; this diagnostic was corrected before the exact reproduction. Do not treat that control as new-candidate real-process proof.

Sanitized output is in `logs/`. The session fixtures log `agent skills report failed ... report.skills.filter`; the same fixture warning appeared in the pre-change run. It was not suppressed or changed.

No mutation command was run: seed, killed count and survivor count are unknown, not zero. No plan QA or broad test-split command was started after the read-only cache conflict was found.

LSP could not initialize: locked TypeScript 7.0.2 has no tsserver.js; the separate Biome server is not installed. No dependency or global configuration was changed to hide that limitation.
