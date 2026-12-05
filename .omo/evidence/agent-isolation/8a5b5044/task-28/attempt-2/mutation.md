# Todo 28 attempt 2: mutation

New test cases in attempt 2: 4 (core 1, live 2, guard 1); sentinel: the guard Watch 13 theReusedGrantIsOnlyOfTheCurrentIncarnationAndEpoch (also run against every mutant). Totals over both attempts: 32 new cases, 7 sentinels = 21.9% >= ceil(32 x 0.2) = 7.
Watch 13 uses pairs that differ in exactly one of incarnation and authority epoch, with values that differ from each other (1/2 vs 3, 2 vs 3/4), in both directions, so negating either comparison or reading the other field fails.

| Run | Command | Seed | Result |
| --- | --- | --- | --- |
| dev | heavy-slot run mutation -- env -i ... ZGW_MUTANTS=all bash android/build.sh mutation "" dev.zigmini.app.AgentToolPermissionMutationTest | 1912590771809057 | exit 0, 0 survivors; ToolLookupMutator 63 mutants (3 new), 19 excluded by the tool's rules, 44 killed, including readToolGrant@IF_ICMPNE#0 and #1 (the two new comparisons) and IFNULL on `policy`. mutation-dev/ |
| gate | heavy-slot run mutation -- env -i ... bash android/build.sh mutation (all app *MutationTest, fresh seeds) | agent-tool-permissions 1912874432824811 | todo-28 regions 0 survivors (54 killed; ToolLookupMutator 12/12). Exit 1 only from ManualMutationTest seed 1912883953386024: `manualResultOf$default@IFEQ#0:negate` SURVIVED. gates/g2-android-mutation.log, gates/mutation/ |
| replay | ... bash android/build.sh mutation 1912883953386024 dev.zigmini.app.ManualMutationTest | 1912883953386024 | same survivor (deterministic); Manual.kt and ManualMutationTest.kt 0 diff lines vs 474dcca5: B-t28-3 (existing guard gap in manualResultOf$default, another mutant of the same bridge than attempt 1's). gates/g2-manual-replay.log, gates/manual-replay/ |

No EQUIVALENT entry added. Gate file head:

```
seed=1912874432824811
target=ToolAnswerMutator mutants=68 excluded=18 chosen=12
target=ToolRevokeMutator mutants=55 excluded=19 chosen=12
target=ToolMigrationMutator mutants=81 excluded=29 chosen=12
target=ToolDisplayMutator mutants=34 excluded=28 chosen=6
target=ToolLookupMutator mutants=63 excluded=19 chosen=12
```
