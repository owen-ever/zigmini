# F2 code quality, improvement 514

Reviewers: two sessions of omo-native-gate-reviewer, Claude Opus 5.5, read only.

- Engine, f8d18b2fd: REJECT with 1 blocker, 3 major and 5 minor findings (f2-engine-review.md). d0631456e: APPROVE, all solved, two new minor ones: "2/1" at a total of 1 and a comment on the git limit; both fixed in the commit of this file.
- Gateway, web, Android and mutation runner, f8d18b2fd: APPROVE with 6 minor findings (f2-gateway-review.md); four fixed, two kept with a reason (f2-gateway-fixes.txt).
- Suspected and kept: a git that leaves a child with its output open could hold the input check after the kill.

The last fix, red then green: (fail) heavy slots: 514 F4: slots in use count every total slot: an exclusive run of four is 4, an older one 2, a holder between its claims 1 [3.77ms] | 16 pass | 1 fail | SHORT_TEST exit=1 left=0 / 133 pass | 0 fail | SHORT_TEST exit=0 left=0 / 306 pass | 0 fail | SHORT_TEST exit=0 left=0

## Third look, code after the first approvals (main, command_seq 21)

- Engine, 7e5c5b061 and dbe4a2223: APPROVE. One minor point: runs that never competed with a waiter also count as overtakes; kept, the rule is now in the code.
- Gateway, web and documents, 1e3208d18 to 90568a2f8: APPROVE. One stale comment in src/cli/heavy.ts, fixed. A tick with the switch off sends no frame unless something changed.
- Branch feat/heavy-slots-514-half, d6814fbed: APPROVE, with display and naming points that are fixed on that branch before the overlap check.

## Fourth look, code and guards after the first mutation run (main, command_seq 29)

- Engine reviewer (claude-opus-5-5) on 8deb5179c: APPROVE. The three removed checks give the same result for every input; no older assertion is weaker; the six EQUIVALENT reasons hold; no guard was lost in the merge.
- Its one open point, checked by the root: the inputs of mainTurn() are rows of the events table (getEvent, eventsAfter), so input.seq and the seq of turn.completed are the same key.
- Minor, solved: the guard on the ending of a temp file name used an accidental example. It now shows the reason of the limit, the random part of a mktemp name, and still catches both mutants ({1,5} and {2,4}).
- The guards of the slot engine (guards-c.txt) get their own look.

## Fifth look, the slot engine's guards and 164c82be8

- Engine reviewer (claude-opus-5-5) on 64acd865e: APPROVE. A run stopped from outside differs in no line, record, notice or status; the three EQUIVALENT entries and the removed one are right.
- Solved, a real defect: a cancel that its runner took in the last moment before the 20 s deadline was reported as "did not take the cancel (an older copy)" with exit 1. The file now belongs to the side that removes it (takeCancel), so the canceller says "took the cancel" and exits 0. Red: (fail) heavy slot: 514 A: a cancel file that its runner takes away while the canceller looks is no error [6.22ms] | (fail) heavy slot: 514 A: a cancel file that its runner takes away while the canceller looks is no error [6.22ms] |  157 pass |  1 fail | SHORT_TEST exit=1 left=0. Green:  158 pass |  0 fail | SHORT_TEST exit=0 left=0 ||  84 pass |  0 fail | SHORT_TEST exit=0 left=0. Mutants by hand: line removed: caught, negated: caught.
- Solved: the two guards on the moment of the kill no longer depend on the poll step; one comment and one function name were wrong.
- Not taken: empty git settings for the guard that commits in a temp repository. That would also skip a commit hook set for the whole Mac, which main ruled out (command_seq 14).

## Sixth look, 129f7e431: APPROVE (2026-12-23, reviewer model Claude Opus 5.5, read only)

Scope: everything after a41e16d59. No product code changed in that range. All EQUIVALENT claims hold.
The reviewer could not see bytecode. Read afterwards with javap -c: both ICONST_4 of readToolGrant and of pairingStatusOf are GatewayException masks; ICONST_2#0 of heavyCapacityLine is the array of I18n.t and stays a candidate, #1 is the array of listOfNotNull.
Fixed after it: the wording of the load in CHANGELOG and note 514, the cause of bug 266, the missing Docker log of bug 690 (docker-690.txt), the source of the counts in note 694, the raw numbers of the overlap check (task-6-overlap-result.json).
Left as they are, because they are right today and changing test code would void the running final gate:
- joinToStringLimits would exclude a wrong zero for a call such as joinToString(transform = f(0, null)). No such call exists in the two classes that use it.
- The guard of a failed hash sync relies on syncHashes reading the terms after it has looked at the destination.
