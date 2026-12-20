# Improvement 477: the three survivors of final mutation run 1 (172aaf32)

Final changed-file run 1 (`final-run-1-172aaf32.txt`) passed 98 of 101 suites. Each of the three failed suites left one
surviving mutant, all on lines that came unchanged from origin/dev. This file records the dev reproduction, cause, fix and
proof for each one.

- Baseline: a detached checkout of origin/dev d5e82d48, clean before and after (`git status --short` empty). Its runs wrote
  evidence outside the repository (`ZGW_MUTATION_EVIDENCE_DIR` under `$TMPDIR/zgw477-surv`), so nothing in it changed.
- Fix tree: branch feat/scheduled-runs-477-4bbda703-mut at 00bdef1a, plus this commit. No production code changed.
- Every run: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=<seed> [ZGW_MUTATION_ID=<^escaped id$>] bun test test/mutation/<suite>`.
  `--clean-env` drops `ZGW_MUTATION_*`, so the variables are set after `--` with `env`.

## A. command21-header bundle (test/mutation/agent-model-web.test.ts)

- Mutant: `web/app.js#logical-flip#0#if (!following && !selected) modelSelect.append(new Option(t(info.sessionActive === false ? "model.notStarted" : "model.unknown"), ""));`
  (`&&` to `||`).
- Reproduction on dev: seed 1546537452, the same bundle (`-t "command21 header"`). This bundle cannot replay one id:
  `ZGW_MUTATION_ID` empties its eight per-operator strata and the test throws `command21_header_stratum_missing`. So the
  whole seeded sample was replayed: the same 38 candidates and 14 sampled mutants. Result 13/14, with this mutant
  `"verdict":"survived"`. **Survived on dev: yes (confirmed).**
- Cause (confirmed by code flow and by the run): the mutant adds the empty "not started/unknown" entry to every header that
  follows global or has a model. It never changes `modelSelect.value`. The guards only checked the selected value and the
  placeholder in the "no model, not following" case. No guard checked that the entry is absent when the header follows
  global or has a model.
- Fix: new guard `C27 a header that follows global or has a model shows no empty placeholder`
  (test/unit/agent-model-web.guards.ts). It covers three agent-conversation headers: following global with a model,
  following global with no model, and on its own choice. For each one it checks the whole option list (follow-global plus
  the three models, no `""` entry) and the selected value.
- Proof: same seed 1546537452 on the fix tree gives killed 14/14. This mutant is killed by the new guard ("Expected values
  to be strictly deep-equal").

## B. agent-tool-resume (test/mutation/agent-tool-resume.test.ts)

- Mutant: `src/agent/tool-delivery.ts#negation-removal#0#...(ledger.activatePolicy ? { policyActive: (ack: PolicyAck) => { ledger.activatePolicy!(target.durableSessionId, target.agentId,`.
- Reproduction on dev: seed 562015468 with `ZGW_MUTATION_ID` set to that id (kept 1 of 96). Result 0/1, killedBy null.
  **Survived on dev: yes (confirmed).**
- Cause (confirmed by transpiling): the removed `!` is the TypeScript non-null assertion of `ledger.activatePolicy!(...)`,
  not a logical not. Bun strips it. `Bun.Transpiler({ loader: "ts" }).transformSync` of the whole file gives byte-identical
  JavaScript before and after (19029 bytes, `Bun.hash` 28ecc8daef1da323 on both sides). No input can observe it. The other
  seven negation-removal candidates of this suite change the output (different hashes), so only this id is equivalent.
- Fix: one entry in the suite's `EQUIVALENT` list, with that reason. No guard changed and no region shrank.
- Proof: same seed 562015468 on the fix tree, full suite: `candidates=95 excluded=2`, killed 20/20, no survivors.

## C. work-question-handoff (test/mutation/work-question-handoff.test.ts)

- Mutant: `src/decisions.ts#equality-flip#1#? { kind: "cancel", reason: decision.reason === "git_guard_cleared" ? say(GIT_GUARD_CLEARED) : decision.reason === "git_guard_expired" ? say(GIT_GUARD_EXPIRED)`
  (`===` to `!==` on `git_guard_expired`).
- Reproduction on dev: seed 2037423654 with `ZGW_MUTATION_ID` (kept 1 of 171). Result 0/1, killedBy null.
  **Survived on dev: yes (confirmed).**
- Cause (confirmed by code flow and by the run): the suite's region includes this line, but its guards only checked the
  bug 419 `git_guard_cleared` text. The bug 591 expired path is checked only by test/unit/git-guard-recheck.guards.ts, which
  belongs to another suite. In this suite, a card closed as `git_guard_expired` showing the raw reason, or another closed
  card showing the expired text, went unseen.
- Fix: new guard `bug-591-a-guard-card-whose-dialog-timed-out-says-it-expired-in-the-chat`
  (test/unit/work-question-handoff.guards.ts). An unanswered git guard card's dialog times out
  (`dialogEnded(..., "timeout")`). The guard checks that the card closes as `["closed", "git_guard_expired"]` and that its
  one `action.resolved` chat event is a cancel whose reason is the `GIT_GUARD_EXPIRED` text.
- Proof: same seed and id on the fix tree give killed 1/1. This mutant is killed by the new guard.

## Fresh-seed runs on the fix tree (whole suites, no seed set)

| Suite | Seed | Killed | Survivors |
| --- | --- | --- | --- |
| agent-model-web (agent-model-web bundle) | 2127220859 | 12/12 | 0 |
| agent-model-web (command21-header bundle) | 584390612 | 14/14 | 0 |
| agent-tool-resume | 2021111310 | 20/20 | 0 |
| work-question-handoff | 1539168346 | 16/16 | 0 |

## Other checks

- Unit guards in a clean `env -i` environment with its own `mktemp -d` TMPDIR:
  `bun test test/unit/agent-model-web.test.ts test/unit/work-question-handoff.test.ts test/unit/agent-tool-resume.test.ts`
  gave 98 pass, 0 fail. The two new guards pass by name.
- `bunx tsc --noEmit`: exit 0.
- `bun scripts/mutation-run.ts --list`: `MUTATION_ANCHORS checked=3250 missing=0`. The select evidence is committed with this file.
- Observation, not changed here (estimate): the command21 bundle counts some mutants as killed by the 10 s timeout
  (`scoped-put-off`, `follow-global-hidden`, once also an `equality-flip`), on dev as well as on this tree. A guard there
  waits for a request that never arrives instead of failing on an assertion. That is a follow-up for the bundle's owner.
