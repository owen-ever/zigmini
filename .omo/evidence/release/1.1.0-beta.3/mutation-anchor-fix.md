# 1.1.0-beta.3 release check: mutation watcher anchor fix

Date: 2026-11-13 KST. Branch: `release/1.1.0-beta.3` (release commit b033ce34 on origin/dev f8c88a7a).
Operator decision 7c6d6c7b (q1): fix only the watcher anchors to the current code; no product code change.

## Cause (CONFIRMED, code)

Bug 337 commit dc951b3e changed two source lines that mutation watchers use as anchors. The watchers threw before they made any mutant:

| Watcher | Anchor file | Error before the fix |
| --- | --- | --- |
| `test/mutation/agent-collaboration-baseline.test.ts` (mutant list in `test/unit/agent-collaboration-baseline.guards.ts`) | `src/agent/tool-delivery.ts` (`SESSION_BASELINE_TOOLS` split over lines; `withSessionBaseline` gained the legacy branch) | `baseline_mutation_anchor_missing:baseline-adds-aside` |
| `test/mutation/agent-control.test.ts` (regions in `test/unit/agent-control.guards.ts`) | `host/omo-bridge/agent-control.ts` (`systemPrompt` line gained `TOOL_REQUEST_RULES`) | `mutation_anchor_missing:return { systemPrompt: [base, prompt, selected, ...` |

## Change

- `agent-collaboration-baseline.guards.ts`: `baseline-adds-aside` now edits `"zgw_agent_files",`; `blocked-gets-baseline`, `baseline-drops-own-grants` and `baseline-names-owner` anchor on the current `withSessionBaseline` lines. The mutant meaning is unchanged (blocked non-legacy agent gets the baseline; own grants dropped; owner named; Aside added to the baseline).
- `agent-control.guards.ts`: the system prompt region anchor includes `TOOL_REQUEST_RULES`.
- All 8 baseline mutant anchors resolve in the current `src/agent/tool-delivery.ts` (lines 54, 66, 67).

## Runs (same seed before and after, then a fresh seed)

"Before" ran in a clean origin/dev worktree (f8c88a7a). Its test and src files are identical to the release branch before the fix (`git diff f8c88a7a release/1.1.0-beta.3 -- test src` is empty).

| Watcher | Run | Seed | Result |
| --- | --- | --- | --- |
| agent-collaboration-baseline | before | 1342114974 | fail: `baseline_mutation_anchor_missing:baseline-adds-aside` |
| agent-collaboration-baseline | after | 1342114974 | pass: 6 sampled of 8 (baseline-drops-result, baseline-drops-collaboration, baseline-adds-aside, baseline-drops-own-grants, baseline-drops-cancel, baseline-names-owner), 6 killed, 0 survivors |
| agent-collaboration-baseline | fresh | 2968912539 | pass: 6 sampled (baseline-adds-aside, blocked-gets-baseline, baseline-drops-collaboration, baseline-names-owner, baseline-drops-own-grants, baseline-drops-files), 6 killed, 0 survivors |
| agent-control | before | 4048966158 | fail: `mutation_anchor_missing` (system prompt region) |
| agent-control | after | 4048966158 | pass: 42 killed, 0 survived |
| agent-control | fresh | 17723297 | pass: 42 sampled, 0 survivors |

Replay: `ZGW_MUTATION_SEED=<seed> bun test test/mutation/<watcher>.test.ts`.

Unit tests that load the two guard modules (`test/unit/agent-collaboration-baseline.test.ts`, `test/unit/agent-control.test.ts`): 45 pass, 0 fail.
