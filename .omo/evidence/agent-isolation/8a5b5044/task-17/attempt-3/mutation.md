# Todo 17 attempt 3 mutation
Fresh seed 1882745402: 30 candidates, 30 killed, 0 survivors, EQUIVALENT empty (mutation-runs/2026-11-27T185022.843Z-agent-isolation-t17-seed1882745402.json,
logs/a3-mutation.log). New regions: onCommandInput and the command_input event lines; agentOwnerInput now has the extension-source check. Mutants of the
decision and the command_input origin spread were killed by "T17 engine (F1)" and "T17 wiring (F6/F7)". onCommandInput has no relational operator (no
candidate); its wiring guard drives it from the mutated patch and the real-engine and Hub contracts cover it.
An earlier run (seed 1252523643) stopped at its unmutated control, because 89 files had been deleted from my engine caches (see doneclaim risks).
Sentinel ratio: new cases 27 (attempt 1: 17, attempt 2: 5, attempt 3: engine contract 2, Hub contract 1, guards 2); mutation-watched guards 12 = 44%.
