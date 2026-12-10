# 2.4.0-beta release commit checks (797ef7be, work d6a14a6d)

Release commit 797ef7be on release/2.4.0-beta, base origin/dev ba8fc812. Full logs stay outside the repository (`/tmp/zgw-release-240/`).

## Commands

- test:all: `bun run heavy test --clean-env -- bun run test:all`
- Android: `bun run heavy android --clean-env -- ./android/build.sh test` (Docker Desktop started just before, stopped just after)
- Mutation: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_TOTAL_S=10800 bun run test:mutation` (fresh random seed per file)

## Results

| Check | Time (KST) | Result |
|---|---|---|
| test:all attempt 0 | 15:32 | exit 127: the new worktree had no node_modules (`tsc` not found). Fixed with `bun install --frozen-lockfile`; not a test result. |
| test:all | 15:32:26-16:54:49 | exit 1. unit shared=403 alone=5 failed=none; contract shared=143 alone=3 failed=shared. Only failure: `(fail) (unnamed) [5245.82ms]` "a beforeEach/afterEach hook timed out" right after the last shared file `work-stop-evidence`. TREE_CHECK clean. Same signature as known bug 572 (see `.omo/evidence/bugs-591-568-ef581051/test-all-verdict.txt`). |
| Android | 15:32:09-15:38:15 | BUILD SUCCESSFUL in 6m 5s. |
| Mutation, full | 15:38:24-18:01:27 | files=341 passed=332 failed=9 timedOut=0 notRun=0 seconds=3996. |
| Mutation rerun agent-android (Docker on) | 18:02 | seed 449734060, killed 12/12, passed. |
| Mutation rerun private-strings | 18:03 | seed 331215750, failed again: `mutation_control_slow: 1159 ms is over a tenth of the 10000 ms mutant limit`. |

Docker Desktop: on 15:32:04 (ready 15:32:09), off 15:38:24; on 18:02:07 (ready 18:02:11), off 18:03:57. `com.docker.backend` absent after each stop.

## Mutation failures

| File | Seed | Failure | Verdict |
|---|---|---|---|
| agent-android | 1758242377 | "Docker is off" (bug 568 message) | Environment: the run started after Docker was stopped. Rerun with Docker passed (seed 449734060, 12/12). |
| formal-verification | 197910798 | survivor `src/formal-verification.ts:244` `return this.emit();` deleted | Known bug 275 (same mutant, seeds 1779452542 and 577395203). |
| agent-isolation-t04 | 1035023234 | survivor `src/agent/file-core.ts:472` move() expected-identity check deleted (11/12) | New. The t04 guards never pass `expected` to move(); the t24 guards kill the same mutant. Guard gap, product code unchanged. |
| blocked-main-question | none | `mutation_anchor_missing:if (decision.method === "question" && !decision.permission) return null;` | New. Anchor changed by e2ccad82 (bug 591). |
| work-question-release | none | `mutation_anchor_missing:if (blockedQuestion(decision) \|\| releasedWorkQuestion(decision)) return null;` | New. Anchor changed by e2ccad82 (bug 591). |
| git-guard-allow | none | `mutation_anchor_missing:const { title: rawTitle, allow } = takeGuardAllow(` | New. Anchor changed by e2ccad82 (bug 591). |
| git-guard-recheck | 2113784691 | survivor `src/security/git-guard.ts:439` `&&` to `\|\|` (15/16) | New. A `null` allow value would throw instead of being refused; no guard sends one. Code from 7c393cac (518/519). |
| session-entries | 950850787 | survivors `src/work.ts:564` `\|\|` to `&&` and `src/housekeeping/reconcile/stall.ts:82` `\|\|` to `&&` (18/20) | New. A null page read while live, and a custom entry with null data, are not sent by any guard. Code from 0b44d26c (573). |
| private-strings | 117641945, 331215750 | `mutation_control_slow` 1149 ms, 1159 ms (limit 1000 ms) | New, repeats without load. Cause not confirmed. |

## Follow-up

Operator decision (commands 2-6): the guards were fixed first on `fix/mutation-guards-240-d6a14a6d` as bugs 599-603 (anchors, t04, git-guard-recheck, session-entries, private-strings limit; the private-strings cause is measured there) and bug 604 (the agent tool test fixture and the operator's new `~/.agents/skills`). That branch passed `test:all` with no failure and merged to dev as 1d71ff7d. Its evidence is `.omo/evidence/mutation-guards-599-603/README.md`. The 28 pre-existing private-strings survivors are recorded under bug 320 and are not fixed in this release.
