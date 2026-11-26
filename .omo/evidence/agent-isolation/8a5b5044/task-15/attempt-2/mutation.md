# Task 15 attempt 2 mutation

Command: prefix + `bun run test:mutation agent-isolation-t15`, ZGW_MUTATION_EVIDENCE_DIR=this folder's mutation-runs.
Regions: the '+' lines of the t15 patch: workpool resolve, transfer step, refusal text + shared skill check, and (new) the Fre/zre materializer line. P6 and
wiring '+' lines have no mutable operator.
Run 1, seed 1347168244: 14/15; survivor `{recursive:!0}` -> `{recursive:0}` in the skills file mkdir (not equivalent: a non-recursive mkdir fails when the
store's skills folder's parent is missing). The guard's fs stand-in now records mkdir options and asserts a recursive create (logs/mutation.log).
Run 2, seed 1622384825: candidates 15, sample 15 (every candidate), killed 15/15, survivors [], EQUIVALENT empty (logs/mutation-2.log).
Guards: 9 pass / 0 fail after (logs/green-guards.log); before 6 / 3 (logs/fail-first-guards.log): the 3 new guards fail on the attempt-1 candidate.
New test cases over both attempts: 18 contract + 9 guards = 27; sentinels 9 (33%, >= 20%). Attempt 2 alone: 2 contract cases + 1 assertion, 3 guards.
