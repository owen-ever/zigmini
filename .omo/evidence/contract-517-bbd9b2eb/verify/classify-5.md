# Engine sharing classification (contract-517, part 5)

Source: read-only review of origin/dev d31dee9e5. No tests or engines were run. harness.ts lines are those of d31dee9e5; the worktree also holds someone else's uncommitted EXPERIMENT 517 edits. Rows: `classify-5.jsonl`.

"yes" = needs only harness plumbing (rebind the fake model process and the gateway URL on fixed ports) and no new-engine assertion blocks it. "unsure" = one named fact is unchecked.

## Counts
| shareable | rows | tests | engine starts |
|---|---|---|---|
| yes | 2 | 6 | 2 |
| unsure | 8 | 23 | 8 |
| no, real engine or daemon | 30 | 32 | 64 |
| no, fake native binary (bridge-continuity) | 10 | 10 | 10 |
| no engine (agent-session, manual) | 2 | 21 | 0 |

- yes: work-report-large-session, session-continuity.
- unsure: accounts-rpc, accounts-service, accounts-model-handoff, account-hold-recovery, compaction-original, harness-isolation, init-deep-work, forced-takeover.
- test-split already runs update-restart-continuity and reopened-rotation alone (test/timing-sensitive.json).

## Settings that occur in more than one file
- Defaults `{}`: update-restart-continuity, reopened-rotation, startup-generations, work-report-large-session, session-continuity, session-controls.
- `fakeAuth`: accounts-service, accounts-model-handoff (exactly); accounts-rpc adds two inherited credentials; accounts-partial-block adds a seeded auth.json.
- Extension hold-turn-start + SENPI_CODEMODE_FOREGROUND_SECONDS: update-step-handoff, update-background (values differ per test).
- `omoConfig` quick = fake/fake-1: handoff-paused-child, forced-takeover (different model fixtures).
- Window 64000 + keepRecentTokens 500: handoff-paused-child, update-step-handoff (compacting tests only).

## Hardest obstacles to sharing
1. Each start fixes its own temp home, model port and models.json (test/contract/harness.ts:198, :214, :216). A custom model is a per-harness process (harness.ts:410).
2. The gateway URL is engine process env, set at start (harness.ts:449; read in host/omo-bridge/agent-control.ts:684, src/profile-prompt.ts:15). A shared engine needs one URL that each file can serve.
3. Fixed names in the shared home would collide: session `main.jsonl` (accounts-rpc:66, accounts-service:106, accounts-model-handoff:79, reopened-rotation:174) and Store `gateway-data` (accounts-service:103, accounts-model-handoff:58).
4. Credentials are engine-global; the accounts files need none at start (accounts-rpc:117, accounts-service:144, accounts-model-handoff:95).
5. `stop()` closes every session on the engine (harness.ts:331, :340). A shared engine needs per-file cleanup, or leftover sessions can add model requests and break exact counts (compaction-original:96, account-hold-recovery:136, session-controls:127).
6. `processLog()` is all output of the harness (harness.ts:642). Absence checks would read other files' output (accounts-rpc:232, accounts-service:217).
7. startInboxServer and startMemoryEngine start their own engines; neither can take an existing one today (test/fixtures/inbox-server.ts:342, agent-memory-identity.ts:246).

## Could not decide
- accounts-*: whether logout plus session close restores a "no account" engine, including login slot names (accounts-service:206).
- compaction-original: whether compaction settings can be set per project or session instead of engine-wide.
- account-hold-recovery: whether the usage-limit hold on provider `fake` leaks to other sessions.
- init-deep-work: whether a shared engine honours the backdated onboarding marker written after start.
- forced-takeover: whether its health blockers and task list stay clean on a used engine.
- session-controls: marked "no" under the restart rule, although only its gateway restarts. Revisit if the rule means engine restarts only.
- Waits: the 30 s in handoff-paused-child:148 comes from the test comment. The duration of reopened-rotation:122-126 is unknown (longWait null).

## Follow-up (outside this task, from code reading only)
- ZGW_WORK_URL and ZGW_PORT are not in the scrub list (test/fixtures/production-env.ts). An engine started without `workUrl` in an environment without them falls back to 127.0.0.1:8700 (src/profile-prompt.ts:15). Whether any contract test sends such a request was not checked.
