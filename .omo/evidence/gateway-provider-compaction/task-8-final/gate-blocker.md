# Final mutation gate blocker

Source under test: `1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299`. Latest fetched origin/dev is `a547f246ff9a787bee9795b173dc2700424f7930`, already an ancestor. No dev integration has occurred.

The full mutation run with seed 4081065684 found one survivor in `agent-request-rules.test.ts`: `src/agent-request-rules.ts:74`, logical AND changed to OR in the custom string-array system-prompt condition. Fifteen of sixteen sampled mutants were killed. Evidence: `mutation/agent-request-rules-4081065684.json`.

The source file, guard file and mutation driver are byte-identical to origin/dev. This is a pre-existing guard gap, not a compaction source regression. The existing unknown-shape guard checks `{type: "future"}` but not a future type carrying a string-array prompt, nor a custom type carrying a non-string-array prompt. Those inputs distinguish the original AND from the mutated OR.

No product rule, allowlist, mutation exclusion, expected behavior or test has been changed. The failed receipt remains a failure. Main was notified while the full test and mutation commands continued collecting their results. Any scoped correction must preserve the original behavior and kill this exact observed mutant; it must not hide the failure with a different random sample.
