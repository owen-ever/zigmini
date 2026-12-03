# Bug 511 mutation runs (gateway guards)

Target: `test/mutation/decision-recheck-answer.test.ts` (guards in `test/unit/decision-recheck-answer.guards.ts`), 16 sampled
mutants per run, run locally with `bun run heavy mutation -- bun scripts/mutation-run.ts decision-recheck-answer.test.ts`
in a clean environment. Result files: `mutation/*.json` (seed, mutants, survivors). Logs: `mutation-*.log`.

| Run | Seed | Killed | Survivors and action |
| --- | --- | --- | --- |
| 1 (fresh) | 40808579 | 10/16 | 6 survivors (live answer send condition, control flag, rebind status, recheck refusal). Added guards: an answer that went live is never sent again; an unanswered parked question comes back as the same card. |
| replay | 40808579 | 16/16 | none |
| 2 (fresh) | 1502000082 | 14/16 | receipt lookup mode check was dead code (the command id match already decides): removed. Added guard: a recheck after a late follow-up answer still waits for a new question. |
| replay | 1502000082 | 15/16 | one mutant of the receipt filter `decision.permission \|\| answerRoute` term: listed in `EQUIVALENT` with the reason (Store never sets a command id for another route). |
| 3 (fresh) | 284396103 | 13/16 | type-only `Pick<...>` literal: signature simplified to `Decision`. Added guards: a command-sent stored answer with unknown receipt; main's later recheck receipt is not the answer's receipt. |
| replay | 284396103 | 15/16 | live check of the request id in the recheck resend: added guard for a question with a deadline. |
| 4 (fresh) | 367970793 | 13/16 | two mutants in the unchanged permission check: region narrowed to the changed lines; the duplicated "answer not sent yet" predicate in Store and DecisionService merged into `Store.undeliveredAnswer`. |
| 5 (fresh) | 259903297 | 16/16 | none |
| replay | 367970793 | 16/16 | none (after the region and predicate changes; one earlier replay attempt ended at the slot-wait time limit, exit 142, before any mutant ran) |
